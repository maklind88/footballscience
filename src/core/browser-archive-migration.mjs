import { archivePins, openArchiveDatabase, readStore, storedKeys } from "./browser-archive-read.mjs";
import { createArchiveEncoder, decodeArchived, isArchived } from "./browser-archive-codec.mjs";
import { eligibleHistory, replaceHistory, validLatest, verifyPrepared } from "./browser-archive-store.mjs";
import { withSnapshotHistoryLock } from "./snapshot-history-lock.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";
import { exactOriginalJson } from "./snapshot-compact-write-codec.mjs";
import { confirmRetained, exceedsLegacyBudget, retainedSize, selectRange, withinRange } from "./browser-archive-range.mjs";
import { digest } from "./snapshot-compact-codec.mjs";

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
// Never attempt a foreign archive or return a protected row's own digest.
function unchanged(row, { result, verifyOnly }, reason) {
  result[reason]++;
  if (verifyOnly && !row.archiveFormat && row.schema === "football-science-backup-v1" && row.app === "Football Science") {
    result.originals++;
    if (exactOriginalJson(row)) result.exactOriginals++;
  }
  return true;
}

async function visitVersion(row, run) {
  const { db, result, scope, pins, expand, verifyOnly, current, check, navigator, encode, range } = run;
  const index = result.scanned - 1;
  if (range && !verifyOnly && range.values[index] === null && !isArchived(row)) {
    return unchanged(row, run, pins.has(row.id) ? "pinned" :
      eligibleHistory(row, scope, pins) ? "unsupported" : "skipped");
  }
  if (isArchived(row) && row.scope === scope) {
    const saved = { manifest: row };
    const source = await decodeArchived(db, row, "snapshots", saved);
    if (range && !verifyOnly && range.values[index] !== null && range.values[index] !== row.originalDigest) return false;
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
  if (!eligibleHistory(row, scope, pins)) return range && !verifyOnly ? false : unchanged(row, run, "skipped");
  let prepared;
  try { prepared = await encode(row); }
  catch { return range && !verifyOnly ? false : unchanged(row, run, "unsupported"); }
  if (!current()) return false;
  if (verifyOnly) {
    await verifyPrepared(prepared);
    if (range) range.values[index] = prepared.manifest.originalDigest;
    result.rehearsed++;
  } else {
    if (range && prepared.manifest.originalDigest !== range.values[index]) return false;
    const committed = await withSnapshotHistoryLock(() =>
      replaceHistory(db, prepared, current, check, false, run.acceptLatest), { locks: navigator.locks });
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

export async function migrateHistory(options) {
  if (!options.shared) return runHistory(options);
  const stopped = { status: "stopped", migrated: 0, verified: 0 };
  const locks = options.win.navigator.locks;
  if (!locks?.request || options.expand || options.verifyOnly || !options.before ||
      !options.plan?.allowShared || !options.current()) return stopped;
  // Exclude other maintenance, without tying up the per-version autosave lock.
  return locks.request("footballscience-read-maintenance", { ifAvailable: true }, lock =>
    lock ? runHistory(options, lock) : { ...stopped, status: "maintenance" });
}

async function runHistory({ win, scope, current, progress, probe = createWindowProbe,
  expand = false, verifyOnly = false, before = null, plan = null }, maintenance) {
  const { indexedDB, navigator } = win;
  const result = { migrated: 0, verified: 0, rehearsed: 0, originals: 0, exactOriginals: 0,
    skipped: 0, pinned: 0, unsupported: 0, images: 0,
    newImages: 0, rawBytes: 0, encodedBytes: 0, scanned: 0, total: 0, status: "stopped" };
  if ((expand && before !== null) || (plan && before === null) ||
      !scope || !current() || (verifyOnly ? expand : !navigator.locks?.request) ||
      !win.CompressionStream || !win.DecompressionStream || !win.crypto?.subtle) return result;
  const db = await openArchiveDatabase(indexedDB, databaseName);
  try {
    const tx = db.transaction(["snapshots", "latest"], "readonly");
    if (["snapshots", "latest"].some(name => tx.objectStore(name).keyPath !== "id")) return result;
    const initial = await latest(db);
    if (!validLatest(initial, scope)) { result.status = "ownership"; return result; }
    const pins = archivePins(initial);
    const all = await versionIds(db, current);
    const range = before === null ? null : await selectRange({ all, before, scope, current,
      read: id => read(db, id), pins, verifyOnly, plan, references: references(initial) });
    const ids = range?.ids || all;
    if (range) {
      result.later = all.length - ids.length;
      result.originalBytes = 0;
    }
    result.total = ids.length;
    if (maintenance && (!range || !await confirmRetained(range, plan, id => read(db, id), current, before))) return result;
    const acceptLatest = maintenance ? row => validLatest(row, scope) && references(row) === references(initial) : null;
    const exclusive = verifyOnly ? null : maintenance ? async () => acceptLatest(await latest(db)) : await probe(win);
    const check = async () => {
      if (!current() || !await exclusive()) { result.status = maintenance ? "stopped" : "busy"; return false; }
      return current();
    };
    if (!verifyOnly && !await check()) return result;
    if (expand && !await expansionFits({ db, ids, current, scope, navigator, progress })) {
      if (current()) result.status = "space";
      return result;
    }
    if (expand) {
      // An explicit return to original storage must survive the next idle run.
      const { setAutoArchive } = await import("./browser-auto-archive-policy.mjs");
      await setAutoArchive({ win, scope, current, enabled: false });
    }
    const encode = createArchiveEncoder(scope);
    const run = { db, result, scope, pins, expand, verifyOnly, current, check, navigator, encode, range, acceptLatest };
    const counter = range && verifyOnly && new TextEncoder();
    const checksums = [];
    let retained = 0, originalFormatBytes = 0;
    for (const id of ids) {
      if (!current()) return result;
      const row = await read(db, id);
      if (!current() || !row || row.id !== id) return result;
      if (range && !withinRange(row, before)) return result;
      result.scanned++;
      progress?.({ ...result });
      if (!current() || !await visitVersion(row, run)) return result;
      if (counter) {
        const text = isArchived(row) ? null : JSON.stringify(row);
        const bytes = text ? counter.encode(text) : null;
        if (bytes && range.values[result.scanned - 1] === null) {
          originalFormatBytes += bytes.length;
          retained += retainedSize(text, bytes.length);
        }
        result.originalBytes += bytes ? bytes.length : row.rawBytes;
        checksums.push(bytes ? range.values[result.scanned - 1] ?? await digest(bytes) : row.originalDigest);
      }
    }
    const final = await latest(db);
    if (!validLatest(final, scope) || references(final) !== references(initial)) return result;
    const after = await versionIds(db, current);
    if (after.length !== all.length || all.some((id, index) => id !== after[index])) return result;
    if (current() && result.scanned === result.total) {
      result.status = "complete";
      if (counter && result.scanned === result.rehearsed + result.verified + result.exactOriginals) {
        result.recoveryDigest = await digest(counter.encode(JSON.stringify(checksums)));
        result.originalFormatBytes = originalFormatBytes;
        result.plan = { fingerprint: range.fingerprint, values: range.values, recoveryDigest: result.recoveryDigest,
          allowShared: result.rehearsed > 0 && exceedsLegacyBudget(retained) };
      }
    }
  } catch {
    // No exception text or record metadata leaves this local maintenance action.
    // Completed versions are individually recoverable, even after interruption.
  } finally { db.close(); }
  return result;
}
