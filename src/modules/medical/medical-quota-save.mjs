import { medicalTeamStorageKey as key } from "../../core/app-runtime-constants.mjs";

// When a cache write fails, the bytes on disk belong to an older generation.
// Keep this edit in the scoped Medical recovery flow, never in disk replay.
function available(bridge, entry, scope) {
  return Boolean(scope && bridge.getReadScope?.() === scope && bridge.canAutoSyncKey?.(key) === true &&
    bridge.isKeyHydrated?.(key) === true && bridge.getCachedValueInfo?.(key)?.source !== "central-readonly-baseline" &&
    !entry?.pendingCentralSync && !entry?.localWritePrepared && !entry?.deletedAt &&
    (!entry?.principalScope || entry.principalScope === scope));
}

export function canSendMedicalQuotaSave(write, bridge, entry, cached) {
  const { medicalQuota: quota, principalScope: scope, baseRevision } = write;
  return write.key === key && !write.removed && !write.automatic && available(bridge, entry, scope) &&
    quota.id && quota.current?.() === true && quota.baseline?.scope === scope && typeof cached === "string" &&
    cached === quota.previousValue && cached === quota.baseline.value && Number.isSafeInteger(baseRevision) && baseRevision > 0 &&
    baseRevision === quota.baseline.revision && baseRevision === bridge.getStatus()?.metadata?.[key]?.revision &&
    !(entry?.serverRevision > baseRevision);
}

// The event log can finish before the queue flushes. Its status replaces
// the pending status for this edit, without making a second clinical change.
export function linkMedicalStatusCopy(queued, quota, value) {
  const earlier = queued?.medicalQuota;
  if (!earlier || earlier.baseline !== quota.baseline) return;
  try {
    const before = JSON.parse(queued.value), after = JSON.parse(value);
    if (before.dataSafety?.lastDatabaseSyncStatus !== "pending" || !after.dataSafety?.lastDatabaseSyncAt) return;
    for (const field of ["lastDatabaseSyncAt", "lastDatabaseSyncStatus", "lastDatabaseSyncEvent", "lastPayloadHash"]) {
      delete before.dataSafety[field];
      delete after.dataSafety[field];
    }
    if (JSON.stringify(before) === JSON.stringify(after)) quota.previousStatus = earlier.noteReceipt;
  } catch { /* Unknown formats remain available for review. */ }
}

export function acceptMedicalQuotaReceipt(write, result, bridge, entry, cached, successor) {
  const { medicalQuota: quota, principalScope: scope, baseRevision, value } = write;
  const revision = result?.metadata?.revision;
  const next = successor?.medicalQuota;
  if (successor && (!next || next.baseline !== quota.baseline || next.previousValue !== quota.previousValue ||
      successor.principalScope !== scope)) return "superseded";
  if (!(next || quota).current?.()) return "superseded";
  if (result?.ok !== true || result.key !== key || result.value !== value || result.metadata?.removed || result.merged ||
      result.medicalRetry?.id !== quota.id || result.medicalRetry?.protocol !== "medical-recovery-retry-v1" ||
      !Number.isSafeInteger(revision) || revision !== baseRevision + 1 || (result.revision != null && result.revision !== revision) ||
      bridge.getStatus()?.metadata?.[key]?.revision !== revision || entry?.serverRevision > revision ||
      (cached !== quota.previousValue && cached !== value) || !available(bridge, entry, scope)) return "review";
  if (!bridge.setCachedValue?.(key, value, {
    source: "central-acknowledgement", readScope: scope, durable: false, serverBacked: true,
  })) return "review";
  quota.noteReceipt(revision);
  quota.previousStatus?.(revision, true);
  if (next) {
    // The same editor has already made another edit. Only advance its base
    // across this exact receipt. Never resolve the newer draft or its warning.
    next.baseline = { scope, value, revision };
    next.previousValue = value;
    successor.baseRevision = revision;
    return "superseded";
  }
  quota.advance(revision);
  quota.confirm();
  return "saved";
}
