import { archivePins } from "./browser-archive-read.mjs";
import { serialize, bytesEqual } from "./snapshot-compact-write-codec.mjs";
import { assembleArchive, isArchived } from "./browser-archive-codec.mjs";

const reasons = new Set(["startup", "pagehide", "autosave", "central-merge", "after-remove", "before-remove", "before-clear"]);
const plain = data => data && typeof data === "object" && !Array.isArray(data);

// Only change the representation of ordinary cold history. An unchanged
// marker, including one without a principal, never grants review or replay.
export function eligibleHistory(row, scope, pins) {
  if (!scope || !plain(row) || row.app !== "Football Science" || row.schema !== "football-science-backup-v1" ||
      typeof row.id !== "string" || !/^\d{13}-[0-9a-f]+$/.test(row.id) || pins.has(row.id) ||
      !Number.isFinite(Date.parse(row.createdAt)) || !reasons.has(row.reason) ||
      row.recovery || row.retainedOrphan || row.archiveFormat || !plain(row.storage) ||
      row.saveContext?.scope !== scope || !plain(row.saveContext.entries)) return false;
  const owners = [...Object.values(row.saveContext.entries),
    ...Object.values(row.recoveryState || {}).map(record => record?.entry)];
  return owners.every(entry => !entry?.principalScope || entry.principalScope === scope);
}

function sameBlock(saved, prepared) {
  if (!(saved?.bytes instanceof ArrayBuffer) || saved.bytes.byteLength !== prepared.bytes.byteLength) return false;
  return JSON.stringify({ ...saved, bytes: null }) === JSON.stringify({ ...prepared, bytes: null }) &&
    bytesEqual(new Uint8Array(saved.bytes), new Uint8Array(prepared.bytes));
}

// Decompress and check the complete version BEFORE entering the transaction.
// The transaction checks the actual reread bytes against that verified packet,
// including reused data. Never overwrite a block, even after a digest match.
export async function replaceHistory(db, prepared, current, exclusive, expand = false) {
  const { manifest, blocks, text } = prepared;
  if (!current() || !isArchived(manifest) ||
      serialize(await assembleArchive(manifest, () => blocks)) !== text) throw new Error("Round trip failed");
  if (!current() || !await exclusive() || !current()) throw new Error("Exclusive access required");
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["snapshots", "latest"], "readwrite", { durability: "strict" });
    const history = tx.objectStore("snapshots");
    let written = false, added = 0, images = 0;
    tx.oncomplete = () => resolve({ written, added, images });
    tx.onabort = () => reject(new Error("Archive transaction cancelled"));
    const check = (request, callback) => {
      request.onsuccess = () => {
        try {
          if (!current()) throw new Error("Changed access");
          callback(request.result);
        } catch { tx.abort(); }
      };
    };
    const id = manifest.id;
    const swap = () => {
      const value = expand ? JSON.parse(text) : manifest;
      const expected = expand ? text : serialize(manifest);
      check(history.put(value), () => check(history.get(id), copy => {
        if (serialize(copy) !== expected) throw new Error("Stored version differs");
        written = true;
      }));
    };
    check(tx.objectStore("latest").get("latest"), latest => {
      if (latest?.id !== "latest" || archivePins(latest).has(id)) return;
      check(history.get(id), source => {
        if (!source || serialize(source) !== (expand ? serialize(manifest) : text)) return;
        if (!eligibleHistory(expand ? JSON.parse(text) : source, manifest.scope, new Set())) return;
        let remaining = blocks.size;
        for (const [key, block] of blocks) {
          const verify = saved => {
            if (!sameBlock(saved, block)) throw new Error("Block mismatch");
            if (--remaining === 0) swap();
          };
          check(history.get(key), saved => {
            if (saved !== undefined || expand) { verify(saved); return; }
            added += block.bytes.byteLength;
            if (key.includes(":image:")) images++;
            check(history.add(block), () => check(history.get(key), verify));
          });
        }
      });
    });
  });
}
