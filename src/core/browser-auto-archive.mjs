import { archivePins, openArchiveDatabase, readStore } from "./browser-archive-read.mjs";
import { createArchiveEncoder, isArchived } from "./browser-archive-codec.mjs";
import { eligibleHistory, replaceHistory, validLatest } from "./browser-archive-store.mjs";
import { withSnapshotHistoryLock } from "./snapshot-history-lock.mjs";
import { recordLimit } from "./snapshot-retention-store.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";
import { withinRange } from "./browser-archive-range.mjs";
import { keyFor, maintenanceLock, minAge, readSetting, saveSetting, validCursor } from "./browser-auto-archive-policy.mjs";
export { setAutoArchive, readAutoArchive } from "./browser-auto-archive-policy.mjs";

const databaseName = "football-science-data-safety-v1";
const pointers = row => JSON.stringify([row.sourceSnapshotId, row.recentSnapshotRefs]);
const latest = db => readStore(db, "latest", store => store.get("latest"));
const count = db => readStore(db, "snapshots", store => store.count());
const maxReads = 16, maxConversions = 4;

// The old rotating writer stops above 3,000 rows. A conversion never reduces
// the row count. On smaller stores require confirmed one-tab use for every swap.
async function windowGuard(win, db) {
  if (await count(db) > recordLimit) return async () => await count(db) > recordLimit;
  return createWindowProbe(win);
}

async function processBatch({ win, scope, current, idle, db, setting, report, valid }) {
  const lower = String(setting.since + 1) + "-";
  const before = Date.now() - minAge;
  if (before <= setting.since + 1) return;
  const start = setting.cursor && setting.cursor >= lower ? setting.cursor : lower;
  const end = String(before) + "-";
  if (start >= end) return;
  // Read bounded keys, never walk the image pool or decode the existing archives.
  const range = win.IDBKeyRange.bound(start, end, true, true);
  const ids = await readStore(db, "snapshots", store => store.getAllKeys(range, maxReads + 1));
  if (!ids.length) return;
  if (!valid() || !idle()) { report.status = "deferred"; return; }
  const initial = await latest(db);
  if (!validLatest(initial, scope)) { report.status = "deferred"; return; }
  const pins = archivePins(initial), anchor = pointers(initial);
  const sameLatest = row => validLatest(row, scope) && pointers(row) === anchor;
  const checkWindow = await windowGuard(win, db);
  const encode = createArchiveEncoder(scope);
  for (const id of ids) {
    if (report.scanned >= maxReads || report.converted >= maxConversions ||
        !valid() || !idle()) { report.more = true; break; }
    // Advance past other timestamped keys without reading their contents.
    // Never persist arbitrary data from an unrecognised key in preferences.
    if (!validCursor(id)) throw new Error("Unexpected history key");
    report.scanned++;
    if (!/^\d{13}-[0-9a-f]+$/.test(id)) { setting.cursor = id; continue; }
    const row = await readStore(db, "snapshots", store => store.get(id));
    if (!valid() || !row || row.id !== id) { report.status = "deferred"; break; }
    // Revisit a pinned newest save when a newer one takes its place.
    if (pins.has(id) && id === ids.at(-1)) break;
    if (!isArchived(row) && Date.parse(row.createdAt) > setting.since && withinRange(row, before)
        && eligibleHistory(row, scope, pins)) {
      let prepared;
      try { prepared = await encode(row); }
      catch { report.unchanged++; } // Oversized or unsupported envelopes remain raw.
      if (prepared) {
        if (!valid() || !idle() || !await checkWindow()) { report.status = "deferred"; break; }
        // Stop starting work on activity. Once committed, always finish readback
        // and any guarded recovery before releasing the normal history write lock.
        const result = await withSnapshotHistoryLock(async () => {
          if (!valid() || !idle()) return null;
          const retry = new Error("Busy before archive transaction");
          let started = false;
          const allowed = async () => {
            const ok = valid() && await checkWindow() && sameLatest(await latest(db));
            if (!started && (!ok || !idle())) throw retry;
            started = true;
            return ok;
          };
          return replaceHistory(db, prepared, current, allowed, false, sameLatest).catch(error => {
            if (error === retry) return null;
            throw error;
          });
        }, { locks: win.navigator.locks, ifAvailable: true });
        if (result?.restored) throw new Error("Readback failed and was restored");
        if (!result?.written) { report.status = "deferred"; break; }
        report.converted++;
        setting.converted++;
      }
    }
    setting.cursor = id;
    if (report.converted) await new Promise(resolve => win.setTimeout(resolve, 0));
  }
}

export async function runAutoArchive({ win, scope, current, idle = () => true }) {
  const report = { status: "idle", scanned: 0, converted: 0, unchanged: 0, more: false };
  const locks = win.navigator.locks;
  if (!scope || !locks?.request || !win.crypto?.subtle || !win.indexedDB || !win.IDBKeyRange ||
      !win.CompressionStream || !win.DecompressionStream || !current() || !idle()) return report;
  const key = await keyFor(scope);
  return locks.request(maintenanceLock, { ifAvailable: true }, async lock => {
    if (!lock || !current() || !idle()) return { ...report, status: "deferred" };
    const setting = readSetting(win, key);
    if (!setting?.enabled) return report;
    const previous = win.localStorage.getItem(key);
    const valid = () => current() && win.localStorage.getItem(key) === previous;
    let db;
    try {
      if (setting.since + minAge < Date.now()) {
        db = await openArchiveDatabase(win.indexedDB, databaseName);
        const tx = db.transaction(["latest", "snapshots"], "readonly");
        if (["latest", "snapshots"].some(name => tx.objectStore(name).keyPath !== "id"))
          throw new Error("Unexpected archive schema");
        await processBatch({ win, scope, current, idle, db, setting, report, valid });
      }
    } catch {
      // Never retry an uncertain write unattended. A human can verify the
      // original and the independent readback through Storage health.
      setting.enabled = false;
      setting.failed = true;
      report.status = "paused";
    } finally { db?.close(); }
    if (!valid()) return { ...report, status: "deferred" };
    if (report.status === "idle") report.status = "complete";
    saveSetting(win, key, { ...setting, checkedAt: Date.now(), status: report.status });
    return report;
  });
}
