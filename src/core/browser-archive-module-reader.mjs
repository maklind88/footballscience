import { decodeArchived, isArchived, isArchiveBlock } from "./browser-archive-codec.mjs";

const order = row => String(row?.createdAt || row?.id || "");

function read(request) {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// Creation order is not necessarily primary-key order. Keep only the sort
// metadata during the first pass, then load one candidate at a time.
async function candidates(db, name) {
  const transaction = db.transaction(name, "readonly");
  const store = transaction.objectStore(name);
  if (!store.openCursor) {
    // Minimal read adapters without cursors may supply a single legacy copy.
    const rows = await read(store.getAll(undefined, 2));
    if (rows.length > 1) throw new Error("Storage needs a cursor to read history.");
    return rows.map(row => ({ row, order: order(row) }));
  }
  return new Promise((resolve, reject) => {
    const rows = [];
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(rows.sort((a, b) => b.order.localeCompare(a.order)));
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (typeof cursor.key === "string" && cursor.key.startsWith("!fs-block-v1:")) {
        cursor.continue("!fs-block-v1;");
        return;
      }
      const row = cursor.value;
      if (!isArchiveBlock(row)) rows.push({ id: cursor.primaryKey, order: order(row) });
      cursor.continue();
    };
  });
}

export async function* readModuleSnapshots(db, name, { scope, currentScope, keys }) {
  const check = () => {
    if (currentScope() !== scope) throw new Error("Storage access changed.");
  };
  check();
  for (const candidate of await candidates(db, name)) {
    check();
    let row = candidate.row ?? await read(db.transaction(name, "readonly").objectStore(name).get(candidate.id));
    check();
    if (!row || order(row) !== candidate.order || isArchiveBlock(row)) throw new Error("History changed.");
    if (isArchived(row)) {
      if (!scope || row.scope !== scope) continue;
      row = await decodeArchived(db, row, name);
      check();
      if (row.saveContext?.scope !== scope || keys.some(key => {
        const owner = row.saveContext.entries?.[key]?.principalScope;
        return owner && owner !== scope;
      })) continue;
    }
    yield row;
  }
  check();
}
