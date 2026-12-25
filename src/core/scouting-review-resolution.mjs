import { readScoutingArchive } from "./scouting-review-archive.mjs";
import { teamCoversScoutingDraft } from "./scouting-review-coverage.mjs";
import { createWindowProbe } from "./storage-maintenance-window.mjs";

const key = "football-scouting-v1";
const stale = "Stale scouting data was not saved";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// After a deliberate choice only. Do not forge a save receipt, rebase an edit
// or pass through the normal storage hook, which would enqueue a team write.
function install({ storageKey, read, put, bridge, hashString, copy, id, scope }, ready) {
  const { entry, raw, team, latest } = copy;
  const before = read(storageKey);
  const manifest = JSON.parse(before);
  if (!same(manifest?.entries?.[key], entry) || !ready()) return "changed";
  const next = { ...entry, pendingCentralSync: false, serverRevision: latest,
    hash: hashString(team), size: team.length, reviewedArchiveId: id, reviewedAt: new Date().toISOString() };
  delete next.pendingBaseRevision;
  manifest.entries[key] = next;
  if (manifest.lastCentralError?.startsWith(stale)) manifest.lastCentralError = "";
  const after = JSON.stringify(manifest);
  // Keep the marker until the new cache has been read back. Never roll back
  // across a changed generation, even if another window opened in the meantime.
  if (!ready() || read(storageKey) !== before || read(key) !== raw) return "changed";
  try {
    put(key, team);
    if (read(key) !== team || read(storageKey) !== before) throw new Error();
    put(storageKey, after);
    if (read(storageKey) !== after || read(key) !== team) throw new Error();
  } catch {
    if (read(key) === team && same(JSON.parse(read(storageKey))?.entries?.[key], entry)) {
      put(key, raw);
      if (read(key) !== raw) return "check";
    }
    return read(key) === raw && same(JSON.parse(read(storageKey))?.entries?.[key], entry) ? "storage" : "check";
  }
  if (!bridge.setCachedValue(key, team, {
    source: "central-hydration", durable: true, serverBacked: true, readScope: scope,
  }) || bridge.getCachedValue(key) !== team) {
    bridge.removeCachedValue(key);
    return "check";
  }
  return "applied";
}

export async function useArchivedTeamVersion(options) {
  const { win, scope, copy, current, bridge, hashString, id } = options;
  if (!win.navigator?.locks?.request || !win.navigator.serviceWorker) return "unavailable";
  const ready = () => {
    if (!current() || !options.ready() || !scope || bridge.getReadScope() !== scope ||
        !bridge.canAutoSyncKey(key) || !bridge.isKeyHydrated(key)) return false;
    const status = bridge.getStatus(), cache = bridge.getCachedValueInfo(key);
    return !status.hydrating && !status.lastError && !status.lastWriteError &&
      status.metadata?.[key]?.revision === copy.latest && !status.cacheFallbackKeys?.includes(key) &&
      (cache.value === undefined || (cache.durable === true && cache.value === copy.raw &&
        (!cache.readScope || cache.readScope === scope)));
  };
  return win.navigator.locks.request("footballscience-read-maintenance", { ifAvailable: true }, async lock => {
    if (!lock) return "locked";
    if (!ready()) return "changed";
    const archived = await readScoutingArchive({ indexedDB: win.indexedDB, scope, isCurrent: ready, id });
    if (!same(archived, copy) || !teamCoversScoutingDraft(archived, hashString)) return "changed";
    let blocked = "unverified";
    const exclusive = await createWindowProbe(win, (windows, embedded, label, background) => {
      blocked = windows ? { windows, embedded, label, background } : "unverified";
    });
    if (!await exclusive()) return blocked;
    if (!ready()) return "changed";
    const fresh = await bridge.readScoutingForReview();
    if (fresh?.revision !== archived.latest || fresh.value !== archived.team || !ready()) return "changed";
    if (!await exclusive()) return blocked;
    return install({ ...options, copy: archived }, ready);
  });
}
