import { centralReadLimit } from "./central-read-policy.mjs";
import { exclusiveWindow } from "./storage-maintenance-window.mjs";

// Clinical records, journal-backed modules, private dashboards and UI preferences
// have separate recovery contracts. Never relocate those here.
const supported = [
  "football-player-profiles-v1", "football-schedule-v1", "football-periodization-v2",
  "football-scouting-v1", "football-transfer-room-v1", "football-gameplan-v1",
  "football-simulator-sequence-v1", "football-simulator-sequence-library-v2",
];

export function backedReadKeys({ database, latestStore, snapshotStore, scope, candidates }) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction([latestStore, snapshotStore], "readonly");
    let keys = [];
    tx.oncomplete = () => resolve(keys);
    tx.onabort = () => reject(tx.error || new Error("Could not verify recovery history."));
    const latest = tx.objectStore(latestStore).get("latest");
    latest.onsuccess = () => {
      const id = latest.result?.sourceSnapshotId;
      if (!id || latest.result?.saveContext?.scope !== scope) return;
      const history = tx.objectStore(snapshotStore).get(id);
      history.onsuccess = () => {
        const row = history.result;
        if (row?.id !== id || row.saveContext?.scope !== scope) return;
        keys = candidates.filter(({ key, value, revision }) => {
          const entry = row.saveContext.entries?.[key];
          return entry?.principalScope === scope && entry.serverRevision === revision && !entry.pendingCentralSync &&
            !entry.localWritePrepared && !entry.deletedAt && row.storage?.[key] === value &&
            latest.result.storage?.[key] === value;
        }).map(item => item.key);
      };
    };
  });
}

export async function releaseVerifiedReads({ win, scope, entries, metadata, isCurrent, read, release, verify,
  exclusive = exclusiveWindow }) {
  const locks = win.navigator?.locks;
  if (!locks || !scope || !verify || !isCurrent()) return;
  const candidates = [];
  function eligible({ key, revision, value, generation }) {
    if (!isCurrent() || read(key) !== value) return false;
    const bridge = win.footballScienceCentralState;
    const cache = bridge.getCachedValueInfo(key);
    if (!bridge.canAutoSyncKey(key) || cache.source !== "central-hydration" ||
        !cache.serverBacked || !cache.durable || cache.readScope !== scope || cache.value !== value ||
        bridge.getStatus().metadata[key]?.revision !== revision) return false;
    const manifest = JSON.parse(read("football-data-safety-v1"));
    const entry = manifest?.entries?.[key];
    if (entry?.principalScope !== scope || entry.pendingCentralSync !== false || entry.localWritePrepared ||
        entry.deletedAt || entry.serverRevision !== revision || manifest.lastKey === key && manifest.lastError ||
        manifest.localSaveIssues?.some(issue => issue.key === key)) return false;
    return !generation || generation === JSON.stringify(entry);
  }
  for (const key of supported) {
    const value = entries[key], revision = metadata[key]?.revision;
    if (typeof value !== "string" || value.length * 2 < centralReadLimit(key) ||
        !Number.isSafeInteger(revision) || revision < 1 || metadata[key]?.removed) continue;
    const candidate = { key, value, revision };
    if (!eligible(candidate)) continue;
    const generation = JSON.stringify(JSON.parse(read("football-data-safety-v1")).entries[key]);
    if (generation) candidates.push({ ...candidate, generation });
  }
  if (!candidates.length) return;
  await locks.request("footballscience-read-maintenance", { ifAvailable: true }, async lock => {
    if (!lock || !isCurrent() || !await exclusive(win)) return;
    const verified = await verify(scope, candidates);
    if (!verified?.length || !await exclusive(win)) return;
    for (const item of candidates) {
      if (verified.includes(item.key) && eligible(item)) release(item);
    }
  });
}
