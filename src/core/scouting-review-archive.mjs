// Intentionally separate from autosave, history rotation and central sync.
// The caller supplies a live admin/session guard, including invalidation on account changes.
const database = "football-science-scouting-review-v1";
const storeName = "copies";
const maxCopies = 32, maxBytes = 16 * 1024 * 1024, timeoutMs = 5000;
const encoder = new TextEncoder();
const validId = id => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = () => new Error("Scouting archive unavailable or unverified. Keep the original copies.");
const requireValid = condition => { if (!condition) throw fail(); };

function guard({ scope, isCurrent }) {
  let parts;
  try { parts = JSON.parse(scope); } catch { throw fail(); }
  requireValid(typeof scope === "string" && Array.isArray(parts) && parts.length === 5 &&
    parts.every(part => typeof part === "string") && parts[0].trim() && parts[3].trim() && parts[4] === "admin");
  return () => {
    try { return isCurrent() === true; } catch { return false; }
  };
}

function validate(copy, scope) {
  const allowed = ["raw", "team", "entry", "latest", "base", "original", "pendingValue", "baseCandidate"];
  requireValid(object(copy) && Object.keys(copy).every(name => allowed.includes(name)));
  const { base, latest, entry } = copy;
  requireValid(Number.isSafeInteger(base) && base >= 0 && Number.isSafeInteger(latest) && latest > base &&
    object(entry) && entry.principalScope === scope && entry.pendingCentralSync === true &&
    !entry.localWritePrepared && !entry.deletedAt && (entry.pendingBaseRevision ?? entry.serverRevision) === base);
  for (const name of ["raw", "team", "original", "pendingValue", "baseCandidate"]) {
    if (name !== "raw" && name !== "team" && !Object.hasOwn(copy, name)) continue;
    const text = copy[name];
    requireValid(typeof text === "string" && object(JSON.parse(text)));
  }
  // A stale marker is evidence. Never substitute its hash for the actual draft bytes.
  return copy;
}

async function digest(parts) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

async function open(indexedDB, current, write) {
  requireValid(current() && indexedDB);
  if (!write) {
    let timer;
    const found = await Promise.race([indexedDB.databases(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(fail()), timeoutMs);
    })]).finally(() => clearTimeout(timer));
    requireValid(current());
    if (!found.some(item => item.name === database)) return null;
  }
  return new Promise((resolve, reject) => {
    const request = write ? indexedDB.open(database, 1) : indexedDB.open(database);
    let ended = false;
    const stop = () => {
      ended = true;
      clearTimeout(timer);
      try { request.transaction?.abort(); } catch {}
      reject(fail());
    };
    const timer = setTimeout(stop, timeoutMs);
    request.onblocked = request.onerror = stop;
    request.onupgradeneeded = event => {
      // The database may have disappeared since databases(). A read must never recreate it.
      if (!write || ended || !current() || event.oldVersion !== 0) return stop();
      const store = request.result.createObjectStore(storeName, { keyPath: "id" });
      store.createIndex("owner", "scope");
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      db.onversionchange = () => db.close();
      if (ended || !current() || db.version !== 1 || db.objectStoreNames.length !== 1 ||
          db.objectStoreNames[0] !== storeName) { db.close(); reject(fail()); return; }
      resolve(db);
    };
  });
}

// A single transaction serializes duplicate checks, limits and add. Never evict a previous draft.
async function access({ indexedDB, scope }, current, { insert, id } = {}) {
  const db = await open(indexedDB, current, Boolean(insert));
  if (!db) return [];
  try {
    requireValid(current());
    return await new Promise((resolve, reject) => {
      const tx = insert ? db.transaction(storeName, "readwrite", { durability: "strict" })
        : db.transaction(storeName, "readonly");
      let result;
      const abort = () => {
        clearTimeout(timer);
        try { tx.abort(); } catch {}
        reject(fail());
      };
      const timer = setTimeout(abort, timeoutMs);
      tx.onerror = tx.onabort = () => { clearTimeout(timer); reject(fail()); };
      tx.oncomplete = () => {
        clearTimeout(timer);
        if (current() && result) resolve(result);
        else reject(fail());
      };
      try {
        const store = tx.objectStore(storeName), owner = store.index("owner");
        requireValid(store.keyPath === "id" && owner.keyPath === "scope" && !owner.unique);
        const request = id ? store.get(id) : owner.getAll(scope, maxCopies + 1);
        request.onsuccess = () => {
          try {
            const rows = id ? [request.result] : request.result;
            requireValid(current() && rows.length <= maxCopies &&
              rows.every(row => row?.scope === scope && typeof row.text === "string" && validId(row.id)));
            result = rows;
            if (!insert) return;
            const existing = rows.find(row => row.id === insert.id);
            if (existing) { requireValid(existing.text === insert.text); return; }
            requireValid(rows.length < maxCopies &&
              encoder.encode(JSON.stringify([...rows, insert])).length <= maxBytes && current());
            store.add(insert);
          } catch { abort(); }
        };
      } catch { abort(); }
    });
  } finally { db.close(); }
}

async function verify(row, scope, current) {
  requireValid(current() && row?.scope === scope && typeof row.createdAt === "string" &&
    new Date(row.createdAt).toISOString() === row.createdAt &&
    row.id === await digest([database, scope, row.text]) &&
    row.seal === await digest([row.id, row.createdAt]) && current());
  return validate(JSON.parse(row.text), scope);
}

export async function saveScoutingArchive({ indexedDB, scope, isCurrent, copy }) {
  try {
    const current = guard({ scope, isCurrent });
    requireValid(current());
    // Freeze the exact input before yielding. Keep raw JSON strings, including whitespace.
    const text = JSON.stringify(copy);
    requireValid(encoder.encode(text).length <= maxBytes / 2);
    validate(JSON.parse(text), scope);
    const id = await digest([database, scope, text]), createdAt = new Date().toISOString();
    const insert = { id, scope, text, createdAt, seal: await digest([id, createdAt]) };
    const env = { indexedDB, scope };
    await access(env, current, { insert });
    // Re-open from disk in a new readonly transaction, including when the row already existed.
    const [saved] = await access(env, current, { id });
    requireValid(saved?.id === id && saved.text === text);
    await verify(saved, scope, current);
    requireValid(current());
    return { id, createdAt: saved.createdAt };
  } catch { throw fail(); }
}

export async function listScoutingArchives({ indexedDB, scope, isCurrent }) {
  try {
    const current = guard({ scope, isCurrent });
    const result = [];
    for (const row of await access({ indexedDB, scope }, current)) {
      const { base, latest } = await verify(row, scope, current);
      result.push({ id: row.id, createdAt: row.createdAt, base, latest });
    }
    requireValid(current());
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  } catch { throw fail(); }
}

export async function readScoutingArchive({ indexedDB, scope, isCurrent, id }) {
  try {
    const current = guard({ scope, isCurrent });
    requireValid(validId(id));
    const [row] = await access({ indexedDB, scope }, current, { id });
    requireValid(row?.id === id);
    const copy = await verify(row, scope, current);
    requireValid(current());
    return copy;
  } catch { throw fail(); }
}
