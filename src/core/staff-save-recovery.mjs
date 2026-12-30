import { hashString } from "./data-safety-hash.mjs";

// Only the normal save path can consume a verified read receipt.
// Journal operations, clinical data, library merges, removals, first writes
// and automatic replays retain their own protocols.
const eligible = new Map([
  ["football-schedule-v1", "schedule"], ["football-periodization-v2", "periodization"],
  ["football-scouting-v1", "scouting"], ["football-transfer-room-v1", "transfer-room"],
  ["football-gameplan-v1", "gameplan"],
]);
const fields = ["principalScope", "writes", "updatedAt", "hash", "size", "pendingBaseRevision", "serverRevision"];

export function pendingReadback({ write, actor, baseline, current, entry, canRead, nativeValue, commit }) {
  const { key, principalScope, pendingEntry: original, baseRevision, value } = write;
  if (!eligible.has(key) || !actor || !principalScope || write.removed || write.automatic ||
      write.retainedGeneration || write.followsActiveWrite || write.retryAfterFailure || write.retryCount ||
      !Number.isSafeInteger(baseRevision) || baseRevision <= 0 || baseline?.revision !== baseRevision ||
      !baseline.organizationId || baseline.moduleId !== eligible.get(key) || !original?.pendingCentralSync ||
      original.pendingBaseRevision !== baseRevision || original.principalScope !== principalScope ||
      !original.hash || !original.updatedAt || !Number.isSafeInteger(original.writes) || original.writes < 1 ||
      typeof value !== "string" || !value || original.size !== value.length ||
      !Number.isSafeInteger(original.serverRevision) || original.serverRevision < 0 || original.serverRevision > baseRevision) return;

  function exact(active, saved = false) {
    return current() && canRead() && active?.pendingCentralSync === !saved && !active.localWritePrepared &&
      !active.deletedAt && fields.every(field => active[field] ===
        (saved && field === "serverRevision" ? baseRevision + 1 : original[field])) && nativeValue() === value;
  }
  const unchanged = () => exact(entry());
  return async function confirm(read) {
    // A second read may never initiate replay, unlink an edit, or replace a cache.
    try {
      if (!unchanged() || hashString(value) !== original.hash) return;
      const result = await read(unchanged);
      const proof = result?.payload;
      const meta = proof?.metadata?.[key];
      if (result?.ok !== true || result.status !== 200 || proof?.ok !== true ||
          !meta || meta.removed || meta.updatedBy !== actor || meta.organizationId !== baseline.organizationId ||
          meta.moduleId !== baseline.moduleId || !Number.isSafeInteger(meta.revision) ||
          meta.revision !== baseRevision + 1 || proof.entries?.[key] !== value ||
          (proof.deniedKeys !== undefined && (!Array.isArray(proof.deniedKeys) || proof.deniedKeys.length)) ||
          (proof.absentKeys !== undefined && (!Array.isArray(proof.absentKeys) || proof.absentKeys.length)) ||
          !unchanged()) return;
      return { metadata: meta, accept: onStorageFailure => {
        try {
          // Change only this pending marker and revision together. A disk failure
          // or a successor, even with identical bytes, cannot be called saved.
          return commit(manifest => {
            const active = manifest.entries?.[key];
            if (!exact(active)) return false;
            active.serverRevision = meta.revision;
            active.pendingCentralSync = false;
            return true;
          }, onStorageFailure) && exact(entry(), true);
        } catch { return false; }
      } };
    } catch {
      // An unreadable manifest, a denial or a failed GET leaves the original error pending.
    }
  };
}
