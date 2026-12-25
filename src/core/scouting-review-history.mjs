import { openArchiveDatabase, readStore, storedKeys } from "./browser-archive-read.mjs";
import { decodeArchived, isArchived } from "./browser-archive-codec.mjs";

const key = "football-scouting-v1";
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const timestamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const automatic = new Set(["autosave", "startup", "central-merge", "pagehide"]);

function isTeamScope(scope) {
  try {
    const identity = JSON.parse(scope);
    return Array.isArray(identity) && identity.length === 5 && identity.every(part => typeof part === "string") &&
      Boolean(identity[0].trim() && identity[3].trim() && identity[4].trim());
  } catch { return false; }
}

// This is a local receipt, not a server history API. Only the Scouting part of a
// snapshot is eligible. Other modules may have pending work or a different owner.
function acknowledgedValue(row, scope, base, hashString) {
  const context = row?.saveContext;
  const entry = context?.entries?.[key];
  if (context?.scope !== scope || entry?.principalScope !== scope || entry.serverRevision !== base) return undefined;
  if (entry.pendingCentralSync !== false || !automatic.has(row.reason)) return null;
  // Hydration can advance serverRevision without updating the native bytes.
  // Only the direct successor of this write's actual base is a usable receipt.
  if (entry.pendingBaseRevision !== base - 1 || entry.deletedAt !== "" ||
      (entry.localWritePrepared !== undefined && entry.localWritePrepared !== false) ||
      !Number.isSafeInteger(entry.writes) || entry.writes < 1 || !timestamp(entry.updatedAt)) return null;
  if (row.schema !== "football-science-backup-v1" || row.app !== "Football Science" ||
      !timestamp(row.createdAt) || row.retainedOrphan || row.recovery || row.archiveFormat ||
      !record(context.entries) || !record(row.storage) || !record(row.recoveryState) ||
      Object.hasOwn(row.recoveryState, key) || !Array.isArray(row.recoverySeparations) ||
      row.recoverySeparations.includes(key) || !record(row.recoveryCopies) ||
      !Array.isArray(row.summary?.entries)) throw new Error("Unverified history format");
  const text = row.storage[key];
  const summaries = row.summary.entries.filter(item => item?.key === key);
  if (typeof text !== "string" || summaries.length !== 1 || summaries[0].size !== text.length ||
      typeof entry.hash !== "string" || !entry.hash || summaries[0].hash !== entry.hash ||
      hashString(text) !== entry.hash) throw new Error("Scouting copy did not match its receipt");
  const value = JSON.parse(text);
  if (!record(value) || !Array.isArray(value.lists) || !record(value.shadowXi) || !record(value.myTeam) ||
      !Array.isArray(value.reports)) throw new Error("Unsupported Scouting copy");
  return text;
}

// Each transaction yields to the browser. Release each full envelope here so
// even the first match cannot pin another module's payload during the scan.
async function readReceipt(db, store, id, scope, current, base, hashString) {
  let row = await readStore(db, store, objectStore => objectStore.get(id));
  if (!current()) return;
  if (row?.id !== id) throw new Error("History changed");
  if (isArchived(row)) {
    if (row.scope !== scope) return;
    row = await decodeArchived(db, row, store);
    if (!current()) return;
  }
  return acknowledgedValue(row, scope, base, hashString);
}

// Explicit review only. Never create a store, restore a backup or expose the
// surrounding envelope. Scan all candidates: two different copies at one
// revision are ambiguous even when their short integrity hashes coincide.
export async function findScoutingBase({ indexedDB, databaseName, storeName = "snapshots",
  scope, base, hashString, isCurrent, onProgress }) {
  const current = () => {
    try { return isCurrent() === true; } catch { return false; }
  };
  const stale = { status: "stale" };
  let unverified = 0;
  const result = status => unverified ? { status, unverified } : { status };
  if (!current() || !isTeamScope(scope)) return stale;
  if (!Number.isSafeInteger(base) || base <= 0 || !databaseName || typeof hashString !== "function") return result("partial");
  let db;
  try {
    const databases = await indexedDB.databases();
    if (!current()) return stale;
    if (!databases.some(item => item.name === databaseName)) return { status: "missing" };
    db = await openArchiveDatabase(indexedDB, databaseName);
    if (!current()) return stale;
    const count = () => readStore(db, storeName, store => {
      if (store.keyPath !== "id") throw new Error("Unknown history store");
      return store.count();
    });
    const total = await count();
    let scanned = 0, match = null;
    for await (const id of storedKeys(db, storeName, current)) {
      if (!current()) return stale;
      scanned++;
      if (typeof id !== "string" || !id || scanned > total) return result("partial");
      if (!id.startsWith("!fs-block-v1:")) {
        const text = await readReceipt(db, storeName, id, scope, current, base, hashString);
        if (!current()) return stale;
        if (text === null) unverified++;
        if (typeof text === "string") {
          if (match !== null && text !== match) return result("ambiguous");
          match = text;
        }
      }
      if (scanned === 1 || scanned % 10 === 0 || scanned === total) onProgress?.(scanned, total);
    }
    if (!current()) return stale;
    const finalCount = await count();
    if (!current()) return stale;
    if (scanned !== total || finalCount !== total) return result("partial");
    return match === null ? result("missing") : { ...result("found"), value: match };
  } catch {
    return current() ? result("partial") : stale;
  } finally { db?.close(); }
}
