import { openArchiveDatabase, readStore } from "./browser-archive-read.mjs";
import { decodeArchived, isArchived, isArchiveBlock } from "./browser-archive-codec.mjs";
import { createInventory, databases } from "./indexeddb-storage-health.mjs";

const safety = databases.find(spec => spec.stores.includes("snapshots"));
const changed = () => new Error("Recheck storage");
const references = value => JSON.stringify([value?.sourceSnapshotId, value?.recentSnapshotRefs]);

// Capture keys and latest references together, without keeping a transaction
// open across the payload scan. No payloads or keys enter the UI report.
function checkpoint(db, names, summaries) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, "readonly");
    const requests = names.map(name => [name, tx.objectStore(name).getAllKeys(
      undefined, summaries.get(name).totalRecords + 1,
    )]);
    const latest = names.includes("latest") ? tx.objectStore("latest").get("latest") : null;
    tx.onabort = () => reject(changed());
    tx.oncomplete = () => {
      try {
        const keys = new Map();
        for (const [name, request] of requests) {
          if (request.result.length !== summaries.get(name).totalRecords) throw changed();
          keys.set(name, request.result);
        }
        resolve({ keys, refs: references(latest?.result) });
      } catch { reject(changed()); }
    };
  });
}

// Inventory measures the original stored records. Only a scoped comparison
// reads through a manifest. An integrity failure must stop the entire review.
async function compareVersion(db, value, scope, inspect) {
  if (isArchiveBlock(value)) return inspect(null, "block");
  if (!isArchived(value)) return inspect(value);
  if (!scope || value.scope !== scope) return inspect(null);
  return inspect(await decodeArchived(db, value), "verified");
}

export async function inspectSafetyHistory({ indexedDB, expected, snapshotPolicy, onProgress, analyzeSnapshot, analysisScope }) {
  if (expected.label !== safety.label || expected.unknownStores || !Number.isSafeInteger(expected.totalRecords) ||
      !(await indexedDB.databases()).some(entry => entry.name === safety.name && entry.version > 0)) throw changed();
  const db = await openArchiveDatabase(indexedDB, safety.name);
  try {
    const names = safety.stores.filter(name => db.objectStoreNames.contains(name));
    if (names.length !== db.objectStoreNames.length || names.length !== expected.stores.length ||
        !names.includes("snapshots")) throw changed();
    const { register, report, summaries, record, summarize } = createInventory(safety, snapshotPolicy);
    names.forEach((name, index) => {
      const summary = register(name), previous = expected.stores[index];
      if (summary.label !== previous.label || !Number.isSafeInteger(previous.totalRecords)) throw changed();
      summary.totalRecords = previous.totalRecords;
    });
    const before = await checkpoint(db, names, summaries);
    // Check work and latest pointers before classifying history. Each value
    // gets its own short read transaction, so queued saves can proceed.
    for (const name of [...names.filter(name => name !== "snapshots"), "snapshots"]) {
      const summary = summaries.get(name);
      for (const key of before.keys.get(name)) {
        const value = await readStore(db, name, store => store.get(key));
        const isLatestCache = name === "latest" && key === "latest";
        if (isLatestCache && references(value) !== before.refs) throw changed();
        record(name, value, { isLatestCache });
        if (name === "snapshots" && analyzeSnapshot) await compareVersion(db, value, analysisScope, analyzeSnapshot);
        onProgress?.({ records: report.records, totalRecords: expected.totalRecords });
      }
      summary.status = "complete";
    }
    const after = await checkpoint(db, names, summaries);
    if (before.refs !== after.refs || report.records !== expected.totalRecords) throw changed();
    for (const [name, keys] of before.keys) {
      const current = after.keys.get(name);
      if (keys.some((key, i) => indexedDB.cmp(key, current[i]) !== 0)) throw changed();
    }
    return summarize();
  } finally { db.close(); }
}
