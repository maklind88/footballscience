// Maintenance reads never create or upgrade a database. Only hold one payload at a time.
export function openArchiveDatabase(indexedDB, name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let stopped = false;
    request.onupgradeneeded = () => request.transaction.abort();
    request.onblocked = request.onerror = () => { stopped = true; reject(new Error("Unavailable database")); };
    request.onsuccess = () => {
      const db = request.result;
      if (stopped) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export function readStore(db, name, read) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, "readonly");
    const request = read(tx.objectStore(name));
    tx.onabort = () => reject(new Error("Read interrupted"));
    tx.oncomplete = () => resolve(request.result);
  });
}

export async function* storedKeys(db, name, current) {
  let range;
  while (current()) {
    const keys = await readStore(db, name, store => store.getAllKeys(range, 64));
    for (const key of keys) {
      if (!current()) throw new Error("Inspection cancelled");
      yield key;
    }
    if (keys.length < 64) return;
    range = IDBKeyRange.lowerBound(keys.at(-1), true);
  }
  throw new Error("Inspection cancelled");
}

export function archivePins(latest) {
  return new Set([latest?.sourceSnapshotId, ...(latest?.recentSnapshotRefs || []).map(ref => ref.id)].filter(Boolean));
}
