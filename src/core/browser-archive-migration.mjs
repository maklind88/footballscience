import { archivePins, openArchiveDatabase, readStore, storedKeys } from "./browser-archive-read.mjs";
import { createArchiveEncoder, decodeArchived, isArchived } from "./browser-archive-codec.mjs";
import { eligibleHistory, replaceHistory, validLatest, verifyPrepared } from "./browser-archive-store.mjs";
import { withSnapshotHistoryLock } from "./snapshot-history-lock.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";
import { exactOriginalJson } from "./snapshot-compact-write-codec.mjs";

const databaseName = "football-science-data-safety-v1";
const read = (db, id) => readStore(db, "snapshots", store => store.get(id));
const latest = db => readStore(db, "latest", store => store.get("latest"));
const references = row => JSON.stringify([row.sourceSnapshotId, row.recentSnapshotRefs]);

async function versionIds(db, current) {
  const ids = [];
  for await (const key of storedKeys(db, "snapshots", current)) {
    if (typeof key === "string" && !key.startsWith("!fs-block-v1:")) ids.push(key);
    if (ids.length > 20000) throw new Error("Too many versions");
  }
  return ids;
}

// Verify all existing archives before expanding the first one. Allow for
// UTF-16 storage and transaction overhead. The strict transaction remains
// authoritative if the browser's estimate is optimistic or quota changes.
async function expansionFits({ db, ids, current, scope, navigator, progress }) {
  let required = 0, scanned = 0;
  for (const id of ids) {
    if (!current()) return false;
    const row = await read(db, id);
    progress?.({ sizing: true, scanned: ++scanned, total: ids.length });
    if (!isArchived(row) || row.scope !== scope) continue;
    await decodeArchived(db, row);
    required += 2 * row.rawBytes + 4096;
  }
  if (!required) return true;
  const space = await navigator.storage?.estimate?.().catch(() => null);
  return Number.isFinite(space?.quota) && Number.isFinite(space.usage) && space.usage >= 0 &&
    space.quota - space.usage >= required;
}

// For untouched originals, test only the device's existing JSON representation.
// This proves neither ownership nor permission to open, convert or import it.
// Only aggregate counts leave the worker. Never attempt a foreign archive.
function unchanged(row, { result, verifyOnly }, reason) {
  result[reason]++;
  if (verifyOnly && !row.archiveFormat && row.schema === "football-science-backup-v1" && row.app === "Football Science") {
    result.originals++;
    if (exactOriginalJson(row)) result.exactOriginals++;
  }
  return true;
}

async function visitVersion(row, run) {
  const { db, result, scope, pins, expand, verifyOnly, current, check, navigator, encode } = run;
  if (isArchived(row) && row.scope === scope) {
    const saved = { manifest: row };
    const source = await decodeArchived(db, row, "snapshots", saved);
    if (expand) {
      saved.text = JSON.stringify(source);
      const committed = await withSnapshotHistoryLock(() =>
        replaceHistory(db, saved, current, check, true), { locks: navigator.locks });
      if (!committed.written) return false;
      result.migrated++;
    }
    result.verified++;
    return true;
  }
  if (expand) return true;
  if (pins.has(row.id)) return unchanged(row, run, "pinned");
  if (!eligibleHistory(row, scope, pins)) return unchanged(row, run, "skipped");
  let prepared;
  try { prepared = await encode(row); }
  catch { return unchanged(row, run, "unsupported"); }
  if (!current()) return false;
  if (verifyOnly) {
    await verifyPrepared(prepared);
    result.rehearsed++;
  } else {
    const committed = await withSnapshotHistoryLock(() =>
      replaceHistory(db, prepared, current, check), { locks: navigator.locks });
    if (committed.restored) result.status = "restored";
    if (!committed.written) return false;
    result.migrated++;
    result.verified++;
    result.newImages += committed.images;
    result.encodedBytes += committed.added;
  }
  result.images += prepared.manifest.imageRefs.length;
  result.rawBytes += prepared.manifest.rawBytes;
  return true;
}

export async function migrateHistory({ win, scope, current, progress, probe = createWindowProbe,
  expand = false, verifyOnly = false }) {
  const { indexedDB, navigator } = win;
  const result = { migrated: 0, verified: 0, rehearsed: 0, originals: 0, exactOriginals: 0,
    skipped: 0, pinned: 0, unsupported: 0, images: 0,
    newImages: 0, rawBytes: 0, encodedBytes: 0, scanned: 0, total: 0, status: "stopped" };
  if (!scope || !current() || (verifyOnly ? expand : !navigator.locks?.request) ||
      !win.CompressionStream || !win.DecompressionStream || !win.crypto?.subtle) return result;
  const db = await openArchiveDatabase(indexedDB, databaseName);
  try {
    const tx = db.transaction(["snapshots", "latest"], "readonly");
    if (["snapshots", "latest"].some(name => tx.objectStore(name).keyPath !== "id")) return result;
    const initial = await latest(db);
    if (!validLatest(initial, scope)) { result.status = "ownership"; return result; }
    const pins = archivePins(initial);
    const ids = await versionIds(db, current);
    result.total = ids.length;
    const exclusive = verifyOnly ? null : await probe(win);
    const check = async () => {
      if (!current() || !await exclusive()) { result.status = "busy"; return false; }
      return current();
    };
    if (!verifyOnly && !await check()) return result;
    if (expand && !await expansionFits({ db, ids, current, scope, navigator, progress })) {
      if (current()) result.status = "space";
      return result;
    }
    const encode = createArchiveEncoder(scope);
    const run = { db, result, scope, pins, expand, verifyOnly, current, check, navigator, encode };
    for (const id of ids) {
      if (!current()) return result;
      const row = await read(db, id);
      if (!current() || !row || row.id !== id) return result;
      result.scanned++;
      progress?.({ ...result });
      if (!current() || !await visitVersion(row, run)) return result;
    }
    const final = await latest(db);
    if (!validLatest(final, scope) || references(final) !== references(initial)) return result;
    const after = await versionIds(db, current);
    if (after.length !== ids.length || ids.some((id, index) => id !== after[index])) return result;
    if (current() && result.scanned === result.total) result.status = "complete";
  } catch {
    // No exception text or record metadata leaves this local maintenance action.
    // Completed versions are individually recoverable, even after interruption.
  } finally { db.close(); }
  return result;
}
