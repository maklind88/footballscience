import { verifySessionJournalReplay } from "./session-journal-replay-guard.mjs";
import { pendingReadback } from "./staff-save-recovery.mjs";
import { acceptMedicalQuotaReceipt, canSendMedicalQuotaSave, linkMedicalStatusCopy } from "../modules/medical/medical-quota-save.mjs";
import { dashboardNotificationSeenStorageKey, medicalTeamStorageKey, transferRoomStorageKey } from "./app-runtime-constants.mjs";

// All five shared Home documents use revisioned writes. Only the read marker
// has a monotone merge that is safe even without the original team snapshot.
const homeDocument = key => typeof key === "string" && key.startsWith("football-dashboard-") &&
  key !== "football-dashboard-chat-v1";

export function createCentralSyncRuntimeService(deps = {}) {
  const {
    getActiveWorkspaceId = () => "",
    getCurrentUser = () => null,
    getDataSafetyNow = () => new Date().toISOString(),
    getStorageLabel = (key) => String(key || ""),
    handleSyncStatus = () => {},
    handleSyncedStateValue = () => {},
    hashString = (value) => String(value ?? "").length.toString(36),
    isProtectedStorageKey = () => false,
    mergeDashboardPresentationStatePreservingLocalEdits = (_currentValue, syncedValue) => syncedValue,
    mergePeriodizationStatePreservingLocalUi = (_currentValue, syncedValue) => syncedValue,
    mergeScheduleStatePreservingLocalUi = (_currentValue, syncedValue) => syncedValue,
    mutateManifest = () => ({}),
    readManifest = () => ({}),
    queueStatusRefresh = () => {},
    queueSnapshot = () => {},
    rawGetItem = () => null,
    rawSetItem = () => {},
    cacheAcknowledgedValue = rawSetItem,
    retryConflictStorageKeys = [],
    dashboardPresentationStorageKey = "",
    getSessionPlannerLocalUiState = () => ({ state: {} }),
    sessionPlannerStorageKey = "",
    setPiecesRoomStorageKey = "",
    gameplanStorageKey = "",
    scheduleStorageKey = "",
    scoutingStorageKey = "",
    periodizationStorageKey = "",
    setAutosaveStatusForKey = () => {},
    showSessionPlannerToast = () => {},
    win = globalThis,
  } = deps;

  let centralStateWriteTimer = null;
  let centralStateWriteFlushPromise = null;
  let pendingManifestRetry = null;
  const conflictedWrites = new Map();
  const centralStateWriteQueue = new Map();
  const centralStateActiveWrites = new Map();
  const centralStateWriteSuppressionKeys = new Set();
  let sessionPlannerCentralSyncNoticeAt = 0;
  const centralStateHydrationRetryMs = 250;
  const successorPersistenceIssue = "Local save metadata could not be verified. Retry when browser storage is available.";
  function isConflictedWrite(write) {
    const previous = conflictedWrites.get(write.key);
    if ((write.key === scoutingStorageKey || (homeDocument(write.key) && write.key !== dashboardNotificationSeenStorageKey)) &&
        !write.predecessorAckRevision) {
      // An edit made on top of the rejected draft still has the same stale base.
      if (previous && previous.principalScope === write.principalScope && previous.baseRevision === write.baseRevision) return true;
      if (Number.isInteger(write.baseRevision) && getCentralStateRevisionForKey(write.key) > write.baseRevision) return true;
    }
    return previous && previous.value === write.value && previous.removed === write.removed &&
      previous.principalScope === write.principalScope && previous.baseRevision === write.baseRevision;
  }

  function isTransferRetry(write) {
    return write.key === transferRoomStorageKey && (write.retainedGeneration || write.retryAfterFailure) && !write.persistReceipt;
  }

  function requiresDraftMatch(write) {
    return write.key === scoutingStorageKey || write.key === periodizationStorageKey ||
      isTransferRetry(write) ||
      (write.principalScope && (homeDocument(write.key) ||
        (write.key === "football-medical-team-v1" && !write.medicalQuota && !write.removed)));
  }

  function isCurrentPendingDraft(write) {
    const entry = readManifest()?.entries?.[write.key];
    // Verify the original disk copy before applying a receipt. After a
    // successful merge the authorized server view may be memory-only.
    if (write.key === "football-medical-team-v1" && rawGetItem(write.key, { nativeOnly: true }) !== write.value) return false;
    return Boolean(write.principalScope && entry?.pendingCentralSync && !entry.localWritePrepared &&
      entry.principalScope === write.principalScope && write.pendingEntry &&
      ["hash", "writes", "updatedAt", "deletedAt", "pendingBaseRevision"].every(field => entry[field] === write.pendingEntry[field]) &&
      isCentralStateWriteGenerationCurrent(write));
  }

  function reportSyncStatus(key, state, message) {
    setAutosaveStatusForKey(key, state, message);
    handleSyncStatus(key, state, message);
  }

  function getCentralStateBridge() { return win.footballScienceCentralState ?? null; }

  function getCentralStateMetadataForKey(key) {
    const metadata = getCentralStateBridge()?.getStatus?.()?.metadata;
    const entry = metadata?.[String(key || "")];
    return entry && typeof entry === "object" ? entry : {};
  }

  function getCentralStateRevisionForKey(key) {
    const revision = Number(getCentralStateMetadataForKey(key).revision);
    return Number.isInteger(revision) && revision >= 0 ? revision : 0;
  }

  function isCentralStateBridgeHydrated(bridge = getCentralStateBridge()) {
    return typeof bridge?.isHydrated === "function" ? Boolean(bridge.isHydrated()) : true;
  }

  function isCentralWriteReady(bridge, write) {
    // Only a module with its own verified, scoped baseline may bypass an unrelated failed read.
    return !write.removed && typeof bridge?.isKeyHydrated === "function"
      ? bridge.isKeyHydrated(write.key) === true : isCentralStateBridgeHydrated(bridge);
  }

  function getCentralStateWriteBaseRevision(write = {}) {
    const currentRevision = getCentralStateRevisionForKey(write.key);
    if (write.baseRevision !== null && write.baseRevision !== undefined && write.baseRevision !== "") {
      const revision = Number(write.baseRevision);
      if (Number.isInteger(revision) && revision >= 0) {
        return revision;
      }
    }
    return currentRevision;
  }

  // The Medical event log can finish while the matching document is in flight.
  // Its status may follow our exact receipt. Any clinical change still goes
  // through the server's stale-document merge against the original revision.
  function isMedicalStatusSuccessor(previous, next) {
    if (previous.medicalQuota || next.medicalQuota || previous.automatic || next.automatic ||
        previous.retainedGeneration || !previous.pendingEntry || !next.pendingEntry ||
        next.pendingEntry.writes !== previous.pendingEntry.writes + 1) return false;
    try {
      const before = JSON.parse(previous.value), after = JSON.parse(next.value);
      if (before.dataSafety?.lastDatabaseSyncStatus !== "pending" || !after.dataSafety?.lastDatabaseSyncAt ||
          !["stored", "duplicate", "legacy", "failed"].includes(after.dataSafety.lastDatabaseSyncStatus)) return false;
      for (const field of ["lastDatabaseSyncAt", "lastDatabaseSyncStatus", "lastPayloadHash"]) {
        delete before.dataSafety[field];
        delete after.dataSafety[field];
      }
      return JSON.stringify(before) === JSON.stringify(after);
    } catch { return false; }
  }

  function advanceQueuedWriteBaseRevision(key, result = {}, queuedWrite = centralStateWriteQueue.get(String(key || "")), predecessor) {
    const normalizedKey = String(key || "");
    const medical = normalizedKey === medicalTeamStorageKey;
    if (!normalizedKey || !(medical || homeDocument(key) || [scheduleStorageKey, gameplanStorageKey, scoutingStorageKey, periodizationStorageKey].includes(normalizedKey))) {
      return false;
    }
    if (!queuedWrite?.followsActiveWrite) {
      return false;
    }
    const acknowledgedRevision = getCentralSyncResultRevision(result);
    if (!acknowledgedRevision) {
      return false;
    }
    if (medical && (getCentralStateBridge()?.canAutoSyncKey?.(key) !== true ||
        getCentralStateRevisionForKey(key) !== acknowledgedRevision ||
        rawGetItem(key, { nativeOnly: true }) !== queuedWrite.value)) return false;
    if ((medical || key === periodizationStorageKey || homeDocument(key)) && !queuedWrite.predecessorAckRevision) {
      // Only our exact first edit can advance a second edit typed in flight.
      // A merge, a different owner or a skipped revision may contain team work.
      if (!predecessor?.principalScope || predecessor.principalScope !== queuedWrite.principalScope ||
          predecessor.removed || queuedWrite.removed || queuedWrite.retainedGeneration ||
          !Number.isSafeInteger(predecessor.baseRevision) || queuedWrite.baseRevision !== predecessor.baseRevision ||
          (medical && (result.revision !== acknowledgedRevision || result.metadata?.revision !== acknowledgedRevision ||
            result.metadata.removed || result.removed || !isMedicalStatusSuccessor(predecessor, queuedWrite))) ||
          (homeDocument(key) && (!queuedWrite.continuesDraft || result.metadata?.revision !== acknowledgedRevision)) ||
          result.key !== key || result.merged !== false || result.value !== predecessor.value ||
          acknowledgedRevision !== predecessor.baseRevision + 1 ||
          (result.metadata?.revision != null && result.metadata.revision !== acknowledgedRevision)) return false;
    }
    const nextBaseRevision = Math.max(Number(queuedWrite.baseRevision) || 0, acknowledgedRevision);
    let advanced = false;
    const expected = queuedWrite.pendingEntry;
    const fields = ["hash", "writes", "updatedAt", "deletedAt", "principalScope", "pendingBaseRevision"];
    mutateManifest((manifest) => {
      const entry = manifest.entries[normalizedKey];
      if (medical && (entry?.localWritePrepared || entry?.deletedAt || entry?.serverRevision > acknowledgedRevision ||
          entry?.principalScope !== queuedWrite.principalScope || entry?.principalScope !== getCentralStateBridge()?.getReadScope?.())) return;
      if (!entry?.pendingCentralSync || !expected || fields.some((field) => field !== "pendingBaseRevision" && entry[field] !== expected[field]) ||
          ![expected.pendingBaseRevision, nextBaseRevision].includes(entry.pendingBaseRevision) ||
          !matchesQueuedWriteValue(rawGetItem(normalizedKey), queuedWrite)) return;
      entry.pendingBaseRevision = nextBaseRevision;
      advanced = true;
      return true;
    }, medical ? { compareBeforeWrite: true } : undefined);
    if (!advanced) return null;
    queuedWrite.predecessorAckRevision = acknowledgedRevision;
    const persisted = readManifest()?.entries?.[normalizedKey];
    if (!persisted?.pendingCentralSync || fields.some((field) => persisted[field] !==
        (field === "pendingBaseRevision" ? nextBaseRevision : expected[field])) ||
        !matchesQueuedWriteValue(rawGetItem(normalizedKey), queuedWrite)) return false;
    queuedWrite.baseRevision = nextBaseRevision;
    queuedWrite.pendingEntry = { ...persisted };
    queuedWrite.followsActiveWrite = false;
    delete queuedWrite.predecessorAckRevision;
    return true;
  }

  function isCentralStateWriteGenerationCurrent(write = {}, allowOwnQueuedWrite = false) {
    const key = String(write.key || "");
    if (!key || (centralStateWriteQueue.has(key) && (!allowOwnQueuedWrite || centralStateWriteQueue.get(key) !== write))) {
      return false;
    }
    const currentValue = rawGetItem(key);
    const viewToken = getCentralStateBridge()?.getCachedValueInfo?.(key)?.sessionViewToken;
    if (write.sessionViewToken && viewToken && write.sessionViewToken !== viewToken) return false;
    return write.removed ? currentValue === null : currentValue === write.value;
  }

  function wasWriteAcknowledgedByRead(write) {
    const bridge = getCentralStateBridge();
    // Retire a lost receipt only after reading this exact committed generation.
    if ((!write.removed && !homeDocument(write.key) && !["football-medical-team-v1", scheduleStorageKey, transferRoomStorageKey, scoutingStorageKey].includes(write.key)) ||
        !write.pendingEntry || (write.key === scoutingStorageKey && !write.principalScope) ||
        (write.principalScope && write.principalScope !== bridge?.getReadScope?.()) ||
        bridge?.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline") return false;
    const entry = readManifest()?.entries?.[write.key];
    const fields = ["hash", "writes", "updatedAt", "deletedAt", "principalScope", "pendingBaseRevision"];
    return entry?.pendingCentralSync === false && !entry.localWritePrepared && Number.isInteger(entry.serverRevision) &&
      entry.serverRevision > Math.max(getCentralStateWriteBaseRevision(write), Number(write.pendingEntry.serverRevision) || 0) &&
      fields.every((field) => entry[field] === write.pendingEntry[field]) && isCentralStateWriteGenerationCurrent(write, true);
  }

  function canWriteCentralBackedCache() {
    if (win.__footballScienceCentralHydrating) {
      return true;
    }
    const bridge = getCentralStateBridge();
    return Boolean(getCurrentUser() && bridge?.syncKey);
  }

  function createCentralBackedStorageError() { return new Error("Central sync is not ready."); }

  function setCentralSyncPendingState(key, isPending = false, isRemoved = false, principalScope = "", baseRevision) {
    const normalizedKey = String(key || "");
    const updated = mutateManifest((manifest) => {
      const currentEntry = manifest.entries[normalizedKey] || {};
      if (isPending && currentEntry.localWritePrepared) manifest.lastSavedAt = currentEntry.updatedAt;
      manifest.entries[normalizedKey] = {
        ...(currentEntry?.label ? currentEntry : { label: getStorageLabel(normalizedKey), writes: 0, size: 0, hash: "", updatedAt: "", deletedAt: "" }),
        ...currentEntry,
        pendingCentralSync: Boolean(isPending),
        ...(currentEntry.localWritePrepared ? { localWritePrepared: false } : {}),
        ...(isPending && principalScope ? { principalScope } : {}),
        ...(isPending && Number.isInteger(baseRevision) && baseRevision >= 0 ? {
          pendingBaseRevision: baseRevision,
          ...(Number.isInteger(Number(currentEntry.serverRevision)) ? {} : { serverRevision: baseRevision }),
        } : {}),
        deletedAt: isRemoved ? currentEntry.deletedAt || getDataSafetyNow() : "",
      };
    });
    queueStatusRefresh();
    const expected = updated?.entries?.[normalizedKey];
    if (!expected || JSON.stringify(readManifest()?.entries?.[normalizedKey]) !== JSON.stringify(expected)) return null;
    return { ...expected };
  }

  function queueCentralStateStatus(error = "") {
    mutateManifest((manifest) => {
      if (error) {
        manifest.lastCentralError = error;
        return;
      }
      manifest.lastCentralError = "";
      manifest.lastCentralSyncedAt = getDataSafetyNow();
    });
    queueStatusRefresh();
  }

  function hasPendingCentralStateWrites(readManifest) {
    if (centralStateWriteTimer || centralStateWriteQueue.size) {
      return true;
    }
    const manifest = typeof readManifest === "function" ? readManifest() : {};
    return Object.values(manifest.entries || {}).some((entry) => entry?.pendingCentralSync);
  }

  // A flush may already have drained the queue into a private batch.
  function canReviewScoutingCache() {
    return Boolean(scoutingStorageKey && getActiveWorkspaceId() === "home" && !win.__footballScienceCentralHydrating &&
      !centralStateWriteFlushPromise && !pendingManifestRetry && !centralStateWriteQueue.has(scoutingStorageKey) &&
      !centralStateActiveWrites.has(scoutingStorageKey) && !centralStateWriteSuppressionKeys.has(scoutingStorageKey));
  }

  async function reportRetainedSessionReview(bridge, scope) {
    const key = sessionPlannerStorageKey;
    if (!scope || !bridge?.isKeyHydrated?.(key) || !bridge.getSessionSaveReviews) return;
    const reviews = await bridge.getSessionSaveReviews();
    // A newer edit may have become memory-only while the review was loading.
    if (reviews.length && scope === bridge.getReadScope?.() && bridge.isKeyHydrated(key) && !bridge.getSessionWorkingCopy?.()) {
      reportSyncStatus(key, "issue", "Local changes need review");
    }
  }

  function mayReplayWarmUp(write, bridge) {
    return write.key === sessionPlannerStorageKey && write.stageKind === "session" &&
      write.sessionReplay === true && bridge.canManageSessionWarmUp?.() === true;
  }

  async function retryVerifiedSessionRead(readKeys) {
    const bridge = getCentralStateBridge(), key = sessionPlannerStorageKey;
    if (!readKeys.includes(key) || !bridge?.isKeyHydrated?.(key) || !bridge.getSessionPendingState) return;
    const scope = bridge.getReadScope?.();
    if (!scope) return;
    try {
      const pending = await bridge.getSessionPendingState();
      if (scope !== bridge.getReadScope?.() || !bridge.isKeyHydrated(key)) return;
      if (!pending) { await reportRetainedSessionReview(bridge, scope); return; }
      if (centralStateWriteQueue.has(key)) {
        if (!centralStateWriteTimer) centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, 120);
      } else if (!centralStateActiveWrites.has(key)) {
        queueCentralStateWrite(key, rawGetItem(key) ?? pending, { automatic: true, sessionReplay: true });
      }
    } catch {
      if (scope === bridge.getReadScope?.()) reportSyncStatus(key, "issue", "Local save queue unavailable");
    }
  }

  async function retryCentral(readManifest, options = {}) {
    if (Array.isArray(options.readKeys)) return retryVerifiedSessionRead(options.readKeys);
    if (!getCurrentUser() || !getCentralStateBridge()?.syncKey) return;
    // Retire the exact read receipt at the ready event, before later hydration cache bookkeeping.
    for (const [key, write] of [...centralStateWriteQueue, ...centralStateActiveWrites]) {
      if (!wasWriteAcknowledgedByRead(write)) continue;
      if (centralStateWriteQueue.get(key) === write) centralStateWriteQueue.delete(key);
      if (centralStateActiveWrites.get(key) === write) write.readAcknowledged = true;
      conflictedWrites.delete(key);
      reportSyncStatus(key, "saved", "Saved");
    }
    if (typeof readManifest === "function") pendingManifestRetry = { readManifest, denied: options.denied || new Set() };
    if (centralStateWriteTimer || centralStateWriteFlushPromise || win.__footballScienceCentralHydrating) return;
    if (centralStateWriteQueue.size) {
      // Resume retained writes on an external recovery event, never a failure loop.
      centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, 120);
      return;
    }
    const userId = getCurrentUser()?.id;
    const principalScope = getCentralStateBridge()?.getReadScope?.();
    const retryRequest = pendingManifestRetry;
    let durableState = null;
    let setPiecesDurableState = null;
    try {
      durableState = getCentralStateBridge()?.getSessionPendingState ? await getCentralStateBridge().getSessionPendingState() : null;
      if (getCurrentUser()?.id !== userId || getCentralStateBridge()?.getReadScope?.() !== principalScope) return;
      if (!durableState && getCentralStateBridge()?.getSessionSaveReviews) {
        await reportRetainedSessionReview(getCentralStateBridge(), principalScope);
      }
      setPiecesDurableState = getCentralStateBridge()?.getSetPiecesPendingState
        ? await getCentralStateBridge().getSetPiecesPendingState() : null;
    } catch {
      if (getCurrentUser()?.id === userId && getCentralStateBridge()?.getReadScope?.() === principalScope) {
        reportSyncStatus(sessionPlannerStorageKey, "issue", "Local save queue unavailable");
        if (setPiecesRoomStorageKey) reportSyncStatus(setPiecesRoomStorageKey, "issue", "Local save queue unavailable");
      }
    }
    if (getCurrentUser()?.id !== userId || getCentralStateBridge()?.getReadScope?.() !== principalScope || centralStateWriteQueue.size || centralStateWriteFlushPromise) return;
    if (pendingManifestRetry === retryRequest) pendingManifestRetry = null;
    if (durableState && !retryRequest?.denied.has(sessionPlannerStorageKey))
      queueCentralStateWrite(sessionPlannerStorageKey, rawGetItem(sessionPlannerStorageKey) ?? durableState, { automatic: true, sessionReplay: true });
    if (setPiecesDurableState && !retryRequest?.denied.has(setPiecesRoomStorageKey))
      queueCentralStateWrite(setPiecesRoomStorageKey, rawGetItem(setPiecesRoomStorageKey) ?? setPiecesDurableState, { automatic: true, setPiecesReplay: true });
    const manifest = typeof readManifest === "function" ? readManifest() : {};
    for (const [key, entry] of Object.entries(manifest.entries || {})) {
      // An earlier ready event waiting on this flush cannot restore a permission
      // just denied by the server. Leave that entry for a later recovery event.
      if (retryRequest?.denied.has(key)) continue;
      if (entry.principalScope && entry.principalScope !== getCentralStateBridge()?.getReadScope?.()) continue;
      if (getCentralStateBridge()?.getCachedValueInfo?.(key)?.source === "central-readonly-baseline") continue;
      // New Sessions retries use immutable journal entries, never an old whole-calendar cache.
      if (key === sessionPlannerStorageKey && getCentralStateBridge()?.stageSessionWrite) continue;
      if (key === setPiecesRoomStorageKey && getCentralStateBridge()?.getSetPiecesPendingState) continue;
      if (key === sessionPlannerStorageKey &&
          getCentralStateBridge()?.getCachedValueInfo?.(key)?.source === "central-pending-baseline") continue;
      const value = rawGetItem(key);
      // Another tab can own a newer pending Medical generation on disk.
      // Do not replay this tab's older in-memory projection as that edit.
      if (key === "football-medical-team-v1" && entry?.pendingCentralSync && entry.principalScope &&
          !entry.deletedAt && value !== rawGetItem(key, { nativeOnly: true })) continue;
      if (key === "football-medical-team-v1" && entry?.pendingCentralSync && !entry.deletedAt &&
          entry.writes === 0 && entry.size === 0 && entry.hash === "" && entry.updatedAt === "") {
        const cache = getCentralStateBridge()?.getCachedValueInfo?.(key);
        if (cache?.serverBacked && !cache.durable) continue;
      }
      if (
        entry?.pendingCentralSync &&
        (entry.deletedAt || value !== null) &&
        getCentralStateBridge()?.canAutoSyncKey?.(key) !== false
      ) {
        const revision = Number(entry.pendingBaseRevision ?? entry.serverRevision);
        if (homeDocument(key) && (!entry.principalScope || entry.localWritePrepared ||
            !Number.isSafeInteger(revision) || revision < 0 ||
            (!entry.deletedAt && entry.hash && entry.hash !== hashString(value)) ||
            (key !== dashboardNotificationSeenStorageKey && getCentralStateRevisionForKey(key) > revision))) {
          reportSyncStatus(key, "issue", "Local changes need review");
          continue;
        }
        if (key === transferRoomStorageKey && getCentralStateRevisionForKey(key) > revision) {
          // A known older whole plan cannot be replayed at a newer revision.
          reportSyncStatus(key, "issue", "Transfer Room has a newer team version. Review local changes.");
          queueStatusRefresh();
          continue;
        }
        if (key === transferRoomStorageKey) {
          // A ready event alone is not evidence that the user can still edit
          // this room. Never claim an unscoped copy or replay another tab's view.
          if (!entry.principalScope || entry.localWritePrepared || !Number.isSafeInteger(entry.pendingBaseRevision ?? entry.serverRevision) || revision < 0 ||
              value !== rawGetItem(key, { nativeOnly: true }) ||
              (entry.deletedAt ? value !== null : entry.hash !== hashString(value))) {
            reportSyncStatus(key, "issue", "Local changes need review");
            continue;
          }
          if (!getCentralStateBridge()?.canRetryTransferRoom?.(revision, Boolean(entry.deletedAt))) continue;
        }
        // A newer server view is not a receipt for a retained Scouting draft.
        // Leave its original base and ownership untouched for review.
        if (key === scoutingStorageKey && (!entry.principalScope || entry.localWritePrepared ||
            (!entry.deletedAt && entry.hash && entry.hash !== hashString(value)) ||
            !Number.isInteger(revision) || revision < 0 || getCentralStateRevisionForKey(key) > revision)) {
          reportSyncStatus(key, "issue", "Local changes need review");
          continue;
        }
        queueCentralStateWrite(key, value ?? "", { removed: !!entry.deletedAt, automatic: true,
          retainedGeneration: true, principalScope: entry.principalScope, baseRevision: Number.isInteger(revision) && revision >= 0 ? revision : 0 });
      }
    }
  }

  function applyCentralSyncedStateValue(write = {}, syncedValue) {
    const key = String(write.key || "");
    if (!key || write.removed || typeof syncedValue !== "string") {
      return;
    }
    if (!isCentralStateWriteGenerationCurrent(write) ||
        (syncedValue === write.value && key !== sessionPlannerStorageKey)) {
      return;
    }
    const valueToApply =
      key === scheduleStorageKey
        ? mergeScheduleStatePreservingLocalUi(rawGetItem(key), syncedValue)
        : key === periodizationStorageKey
          ? mergePeriodizationStatePreservingLocalUi(rawGetItem(key), syncedValue)
          : key === dashboardPresentationStorageKey
            ? mergeDashboardPresentationStatePreservingLocalEdits(rawGetItem(key), syncedValue)
            : syncedValue;
    let phase = "cache";
    let appliedValue = write.value;
    try {
      const wasHydrating = win.__footballScienceCentralHydrating;
      win.__footballScienceCentralHydrating = true;
      try {
        // A verified receipt must refresh the view even when native cache is full.
        // The shared helper retains the disk copy and marks a quota fallback as
        // server-backed memory, never as a durable local save.
        cacheAcknowledgedValue(key, valueToApply);
        appliedValue = valueToApply;
      } finally {
        win.__footballScienceCentralHydrating = wasHydrating;
      }
      phase = "manifest";
      const cacheInfo = getCentralStateBridge()?.getCachedValueInfo?.(key);
      const memoryOnly = cacheInfo?.durable === false && cacheInfo?.serverBacked === true;
      // Backup capture reads the native bytes. Keep their generation metadata
      // when only the in-memory read view was refreshed by this receipt.
      if (!write.journalOnlyReplay && !memoryOnly) mutateManifest((manifest) => {
        const currentEntry = manifest.entries[key] || {};
        manifest.entries[key] = {
          ...(currentEntry?.label ? currentEntry : { label: getStorageLabel(key), writes: 0 }),
          ...currentEntry,
          updatedAt: getDataSafetyNow(),
          size: valueToApply.length,
          hash: hashString(valueToApply),
          pendingCentralSync: false,
        };
      });
      phase = "snapshot";
      queueSnapshot("central-merge");
      phase = "view";
      handleSyncedStateValue(key, valueToApply);
      return { appliedValue };
    } catch (error) {
      const errorType = ["QuotaExceededError", "SecurityError", "ReferenceError", "TypeError"].includes(error?.name) ? error.name : "Error";
      try { win.console?.warn?.("Central save acknowledgement refresh failed", { key, phase, errorType }); } catch {}
      const prefix = key === sessionPlannerStorageKey ? "Training saved centrally" : "Changes saved centrally";
      const issue = phase === "view" ? `${prefix}; the view could not be refreshed.`
        : phase === "cache" ? `${prefix}; browser cache could not be refreshed.`
          : `${prefix}; local recovery metadata could not be refreshed.`;
      return { appliedValue, issue };
    }
  }

  function matchesQueuedWriteValue(value, write) {
    if (write.removed) return value === null;
    if (value === write.value) return true;
    if (write.key !== scheduleStorageKey) return false;
    // Ignore only local UI fields and object key order, never shared data or array order.
    const ordered = (item) => Array.isArray(item) ? item.map(ordered)
      : item && typeof item === "object" ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, ordered(item[key])])) : item;
    try {
      const current = JSON.stringify(ordered(JSON.parse(value)));
      if (current === JSON.stringify(ordered(JSON.parse(write.value)))) return true;
      return current === JSON.stringify(ordered(JSON.parse(mergeScheduleStatePreservingLocalUi(value, write.value))));
    } catch { return false; }
  }

  function reconcileScheduleAcknowledgementOrder(write) {
    if (write.key !== scheduleStorageKey || write.removed || !write.pendingEntry) return write;
    const value = rawGetItem(write.key), entry = readManifest()?.entries?.[write.key];
    const fields = ["hash", "writes", "updatedAt", "deletedAt", "principalScope", "pendingBaseRevision"];
    if (value === write.value || !entry?.pendingCentralSync || entry.localWritePrepared ||
        fields.some((field) => entry[field] !== write.pendingEntry[field]) ||
        !isCentralStateWriteGenerationCurrent({ ...write, value })) return write;
    if (matchesQueuedWriteValue(value, write)) return { ...write, value };
    return write;
  }

  function finishAcknowledgedWrite(write, result) {
    if (write.key === sessionPlannerStorageKey && getCentralStateBridge()?.getSessionWorkingCopy?.()) {
      const issue = "Newer training changes are not saved on this device. Keep this page open and retry.";
      reportSyncStatus(write.key, "issue", issue);
      return issue;
    }
    write = reconcileScheduleAcknowledgementOrder(write);
    write = useCurrentSessionProjection(write);
    advanceQueuedWriteBaseRevision(write.key, result, centralStateWriteQueue.get(write.key), write);
    const successorIssue = centralStateWriteQueue.get(write.key)?.predecessorAckRevision ? successorPersistenceIssue : "";
    if (successorIssue) reportSyncStatus(write.key, "issue", successorIssue);
    // Another tab can replace the pending generation with identical bytes while a request is in flight.
    if (requiresDraftMatch(write) && !isCurrentPendingDraft(write)) return successorIssue;
    if (!write.journalOnlyReplay) persistCentralStateServerRevision(write.key, result);
    const currentBeforeApply = isCentralStateWriteGenerationCurrent(write);
    const applied = applyCentralSyncedStateValue(write, result.value);
    // Refresh callbacks can create a newer edit. Never acknowledge it with A's receipt.
    if (currentBeforeApply && isCentralStateWriteGenerationCurrent({ ...write, value: applied?.appliedValue ?? write.value })) {
      if (!write.journalOnlyReplay) setCentralSyncPendingState(write.key, false, write.removed);
      const centralReceipt = (write.key === sessionPlannerStorageKey && result.centralAcknowledged === true) ||
        (write.key === gameplanStorageKey && getCentralSyncResultRevision(result) > 0);
      const label = centralReceipt ? "Saved centrally" : "Saved";
      reportSyncStatus(write.key, applied?.issue ? "issue" : "saved", applied?.issue || label);
    }
    return applied?.issue || successorIssue;
  }

  function useCurrentSessionProjection(write) {
    const cached = getCentralStateBridge()?.getCachedValueInfo?.(write.key);
    // Hydration can update the projection without creating a new local edit.
    if (write.key === sessionPlannerStorageKey && write.sessionViewToken &&
        cached?.sessionViewToken === write.sessionViewToken && cached.source === "session-journal-pending") {
      return { ...write, value: cached.value };
    }
    return write;
  }

  function isLatestSessionWrite(write, bridge) {
    return isCentralStateWriteGenerationCurrent(useCurrentSessionProjection(write)) && !bridge.getSessionWorkingCopy?.();
  }

  function persistCentralStateServerRevision(key, result = {}) {
    const revision = getCentralSyncResultRevision(result);
    if (!Number.isInteger(revision) || revision <= 0) {
      return;
    }
    const normalizedKey = String(key || "");
    if (!normalizedKey) {
      return;
    }
    mutateManifest((manifest) => {
      const currentEntry = manifest.entries[normalizedKey] || {};
      const currentRevision = Number(currentEntry.serverRevision);
      const serverRevision =
        Number.isInteger(currentRevision) && currentRevision > revision ? currentRevision : revision;
      manifest.entries[normalizedKey] = {
        ...(currentEntry?.label
          ? currentEntry
          : {
              label: getStorageLabel(normalizedKey),
              writes: 0,
              size: 0,
              hash: "",
              updatedAt: "",
              deletedAt: "",
            }),
        ...currentEntry,
        serverRevision,
      };
    });
  }

  function getCentralSyncResultValue(result = {}) {
    const candidates = [
      result?.value,
      result?.currentValue,
      result?.serverValue,
      result?.data?.value,
      result?.record?.value,
    ];
    return candidates.find((value) => typeof value === "string") ?? "";
  }

  function getCentralSyncResultRevision(result = {}) {
    const revision = Number(result?.currentRevision ?? result?.revision ?? result?.metadata?.revision);
    return Number.isInteger(revision) && revision > 0 ? revision : 0;
  }

  function showSessionPlannerCentralSyncNotice(message = "Session synced with the latest team changes.", tone = "warning") {
    const now = Date.now();
    if (now - sessionPlannerCentralSyncNoticeAt < 12000) {
      return;
    }
    sessionPlannerCentralSyncNoticeAt = now;
    if (getActiveWorkspaceId() === "session-planner") {
      showSessionPlannerToast(message, tone);
    }
  }

  function shouldRetryCentralStateWriteAfterConflict(write = {}) {
    if (write.retainedGeneration || write.key === scoutingStorageKey) return false;
    const key = String(write.key || "");
    const retryableKeys = new Set([sessionPlannerStorageKey, ...retryConflictStorageKeys].filter(Boolean));
    return retryableKeys.has(key) && !write.removed && Number(write.retryCount || 0) <= 0;
  }

  function canRetryMedicalRevisionRace(write, result, bridge) {
    // A database CAS race is not a clinical conflict. Preserve the original base
    // so the server MUST merge against current clinical state on this one retry.
    if (write.key !== "football-medical-team-v1" || write.removed || write.retainedGeneration ||
        Number(write.retryCount || 0) > 0 || result.status !== 409 ||
        result.reason !== "Central app-state revision changed before save." ||
        !Number.isInteger(write.baseRevision) || write.baseRevision < 0 ||
        !Number.isInteger(result.currentRevision) || result.currentRevision <= write.baseRevision ||
        !getCurrentUser() || !write.principalScope || write.principalScope !== bridge?.getReadScope?.() ||
        bridge.canAutoSyncKey?.(write.key) === false ||
        bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline" ||
        !isCentralStateWriteGenerationCurrent(write)) return false;
    const entry = readManifest()?.entries?.[write.key];
    return entry?.pendingCentralSync === true && !entry.localWritePrepared && write.pendingEntry &&
      ["hash", "writes", "updatedAt", "deletedAt", "principalScope", "pendingBaseRevision"].every(
        field => entry[field] === write.pendingEntry[field]);
  }

  async function retryCentralStateWriteAfterConflict(write = {}, result = {}, bridge = getCentralStateBridge()) {
    if (homeDocument(write.key) && write.principalScope) return null;
    if (write.principalScope && write.principalScope !== bridge?.getReadScope?.()) return { ok: false, staleContext: true };
    const medicalRace = canRetryMedicalRevisionRace(write, result, bridge);
    if (!medicalRace && !shouldRetryCentralStateWriteAfterConflict(write)) {
      return null;
    }
    const retryBaseRevision = medicalRace ? write.baseRevision : getCentralSyncResultRevision(result);
    if ((!medicalRace && !retryBaseRevision) || !bridge?.syncKey) {
      return null;
    }
    if (medicalRace) write.retryCount = 1;
    centralStateActiveWrites.set(write.key, write);
    let retryResult;
    try {
      retryResult = await bridge.syncKey(write.key, write.value, {
        removed: false,
        baseRevision: retryBaseRevision,
        ...(write.journalOnlyReplay || mayReplayWarmUp(write, bridge) ? { sessionStaged: true } : {}),
      });
    } finally {
      centralStateActiveWrites.delete(write.key);
    }
    if (write.principalScope && write.principalScope !== bridge?.getReadScope?.()) return { ok: false, staleContext: true };
    if (!retryResult?.ok) {
      return retryResult || null;
    }
    if (String(write.key || "") === sessionPlannerStorageKey && retryResult?.merged) {
      showSessionPlannerCentralSyncNotice("Session synced with the latest team changes.");
    }
    return retryResult;
  }

  function registerSessionPlannerCentralSyncConflict(write = {}, result = {}) {
    if (String(write.key || "") !== sessionPlannerStorageKey) {
      return;
    }
    getSessionPlannerLocalUiState().state.sessionPlannerCentralSyncConflict = null;
    showSessionPlannerCentralSyncNotice(
      result?.reason ? `Session sync needs attention: ${result.reason}` : "Session sync needs attention. Your latest edit stayed local.",
      "warning"
    );
  }

  function queueCentralStateWrite(key, value, options = {}) {
    if (win.__footballScienceCentralHydrating) {
      return;
    }
    const normalizedKey = String(key || "");
    if (!isProtectedStorageKey(normalizedKey)) {
      return;
    }
    const bridge = getCentralStateBridge();
    if (typeof bridge?.isCentralKey === "function" && !bridge.isCentralKey(normalizedKey)) {
      return;
    }
    if (bridge?.getCachedValueInfo?.(normalizedKey)?.source === "central-readonly-baseline") return;
    if (!getCurrentUser() || !bridge?.syncKey) {
      queueCentralStateStatus("Central sync unavailable.");
      reportSyncStatus(normalizedKey, "issue", "Central sync unavailable.");
      return;
    }
    const principalScope = options.principalScope || bridge.getReadScope?.();
    if (typeof bridge.getReadScope === "function" && (!principalScope || principalScope !== bridge.getReadScope())) return;
    const prepared = readManifest()?.entries?.[normalizedKey];
    if (prepared?.localWritePrepared && (prepared.hash !== hashString(String(value ?? "")) ||
        rawGetItem(normalizedKey) !== (options.removed ? null : String(value ?? "")))) {
      reportSyncStatus(normalizedKey, "issue", successorPersistenceIssue);
      return false;
    }
    const retainBase = (normalizedKey === scoutingStorageKey || (homeDocument(normalizedKey) && principalScope)) && prepared?.pendingCentralSync;
    if (retainBase && (!principalScope || prepared.principalScope !== principalScope)) return false;
    const baseRevision = retainBase ? Number(prepared.pendingBaseRevision ?? prepared.serverRevision ?? 0)
      : Number.isInteger(options.baseRevision) && options.baseRevision >= 0 ? options.baseRevision
      : isCentralWriteReady(bridge, { key: normalizedKey, removed: options.removed }) ? getCentralStateRevisionForKey(normalizedKey) : null;
    if (retainBase && (!Number.isInteger(baseRevision) || baseRevision < 0)) return false;
    const medicalQuota = options.medicalQuota;
    if (medicalQuota && !canSendMedicalQuotaSave({ ...options, key: normalizedKey, principalScope, baseRevision },
      bridge, prepared, rawGetItem(normalizedKey))) return false;
    reportSyncStatus(normalizedKey, "saving", "Saving");
    // No pending marker for a Medical edit that was never written to disk.
    const pendingEntry = medicalQuota ? null :
      setCentralSyncPendingState(normalizedKey, true, Boolean(options.removed), principalScope, baseRevision);
    // A committed module journal can own replay durability when cache metadata fails.
    // Ordinary cached writes must still persist their pending metadata first.
    const journalOnlyReplay = !pendingEntry && normalizedKey === sessionPlannerStorageKey && !options.removed &&
      options.sessionReplay === true && Boolean(principalScope) && typeof bridge.stageSessionWrite === "function" &&
      typeof bridge.getSessionPendingState === "function" && typeof bridge.getSessionWorkingCopy === "function";
    if (!pendingEntry && !journalOnlyReplay && !medicalQuota) {
      reportSyncStatus(normalizedKey, "issue", successorPersistenceIssue);
      return false;
    }
    let stage = null;
    let stageKind = "";
    if (normalizedKey === sessionPlannerStorageKey && !options.removed && bridge.stageSessionWrite) {
      stageKind = "session";
      stage = () => options.sessionReplay
        ? journalOnlyReplay ? verifySessionJournalReplay(bridge, normalizedKey, principalScope) : Promise.resolve({ ok: true })
        : bridge.stageSessionWrite(String(value ?? ""), {
            previousValue: options.previousValue,
            previousPending: options.previousPending,
          });
    } else if (normalizedKey === setPiecesRoomStorageKey && !options.removed &&
        !options.setPiecesReplay && bridge.stageSetPiecesWrite) {
      stageKind = "set-pieces";
      stage = () => bridge.stageSetPiecesWrite(String(value ?? ""), {
        previousValue: options.previousValue,
      });
    }
    if (medicalQuota) linkMedicalStatusCopy(centralStateWriteQueue.get(normalizedKey), medicalQuota, value);
    const active = centralStateActiveWrites.get(normalizedKey);
    const queued = centralStateWriteQueue.get(normalizedKey);
    const continuesDraft = homeDocument(normalizedKey) && active && !options.automatic &&
      !options.removed && !active.removed && principalScope === active.principalScope &&
      (queued ? queued.continuesDraft && queued.value === options.previousValue : active.value === options.previousValue);
    centralStateWriteQueue.set(normalizedKey, {
      continuesDraft,
      key: normalizedKey,
      value: String(value ?? ""),
      removed: Boolean(options.removed),
      automatic: Boolean(options.automatic),
      retainedGeneration: Boolean(options.retainedGeneration),
      // Retained writes with read receipts must wait for an active reconciliation read.
      retryAfterFailure: Boolean(options.retainedGeneration &&
        (options.removed || normalizedKey === "football-medical-team-v1" ||
          normalizedKey === scoutingStorageKey || normalizedKey === transferRoomStorageKey)),
      principalScope,
      baseRevision,
      pendingEntry,
      ...(medicalQuota ? { medicalQuota } : {}),
      ...(journalOnlyReplay ? { journalOnlyReplay: true } : {}),
      followsActiveWrite: Boolean(active && (normalizedKey !== scoutingStorageKey ||
        (principalScope && principalScope === active.principalScope && baseRevision === active.baseRevision))),
      ...(normalizedKey === sessionPlannerStorageKey ? { sessionViewToken: options.sessionViewToken || bridge.getCachedValueInfo?.(normalizedKey)?.sessionViewToken } : {}),
      previousValue: typeof options.previousValue === "string" ? options.previousValue : undefined,
      sessionReplay: options.sessionReplay === true,
      setPiecesReplay: Boolean(options.setPiecesReplay || stageKind === "set-pieces"),
      ...(stage ? {
        stage,
        stageKind,
        staged: Promise.resolve().then(stage).catch((error) => ({ ok: false, reason: error.message })),
      } : {}),
    });
    if (centralStateWriteTimer) {
      win.clearTimeout(centralStateWriteTimer);
    }
    centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, 120);
    // Acceptance is not a server receipt or proof of local durability.
    return true;
  }

  async function runCentralStateWriteFlush() {
    const bridge = getCentralStateBridge();
    if (!bridge?.syncKey || !centralStateWriteQueue.size) {
      return true;
    }
    if ((bridge.getStatus?.()?.hydrating && Array.from(centralStateWriteQueue.values()).some((write) => write.retryAfterFailure)) ||
        !Array.from(centralStateWriteQueue.values()).some((write) => isCentralWriteReady(bridge, write))) {
      queueCentralStateStatus("Central sync is loading.");
      if (!centralStateWriteTimer) {
        centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, centralStateHydrationRetryMs);
      }
      return false;
    }
    const writes = Array.from(centralStateWriteQueue.values());
    let flushIssue = "";
    let retryBlocked = false;
    centralStateWriteQueue.clear();
    for (let index = 0; index < writes.length; index += 1) {
      const write = writes[index];
      if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
      if (!isCentralWriteReady(bridge, write)) {
        if (!centralStateWriteQueue.has(write.key)) centralStateWriteQueue.set(write.key, write);
        flushIssue = "Central sync is loading.";
        continue;
      }
      if (wasWriteAcknowledgedByRead(write)) {
        conflictedWrites.delete(write.key);
        reportSyncStatus(write.key, "saved", "Saved");
        continue;
      }
      if (isConflictedWrite(write)) {
        flushIssue = "Local changes need review";
        reportSyncStatus(write.key, "issue", flushIssue);
        continue;
      }
      if (bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline") continue;
      if (write.automatic && bridge.canAutoSyncKey?.(write.key) === false && !mayReplayWarmUp(write, bridge)) {
        continue;
      }
      if (write.predecessorAckRevision) {
        const advanced = advanceQueuedWriteBaseRevision(write.key, { revision: write.predecessorAckRevision }, write);
        if (advanced === null) continue; // A newer generation superseded this queued successor.
        if (!advanced) {
          if (!centralStateWriteQueue.has(write.key)) centralStateWriteQueue.set(write.key, write);
          flushIssue = successorPersistenceIssue;
          reportSyncStatus(write.key, "issue", flushIssue);
          continue;
        }
      }
      if ((requiresDraftMatch(write) || write.requireSameDraft) && !isCurrentPendingDraft(write)) continue;
      centralStateActiveWrites.set(write.key, write);
      let result;
      try {
        const staged = write.stage ? await (write.staged || write.stage()) : { ok: true };
        write.staged = null;
        if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
        // Earlier requests can yield while a read starts or acknowledges this retry.
        if (write.readAcknowledged || wasWriteAcknowledgedByRead(write)) {
          reportSyncStatus(write.key, "saved", "Saved");
          continue;
        }
        if (write.retryAfterFailure && bridge.getStatus?.()?.hydrating) {
          for (const retained of writes.slice(index)) {
            if (!centralStateWriteQueue.has(retained.key)) centralStateWriteQueue.set(retained.key, retained);
          }
          if (!centralStateWriteTimer) {
            centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, centralStateHydrationRetryMs);
          }
          return false;
        }
        let retryReadOk = true;
        if (write.retryAfterFailure && write.removed) {
          // A failed response may hide a committed deletion. Read its receipt before resending.
          retryReadOk = await Promise.resolve().then(() => bridge.hydrate?.({ fresh: true })).catch(() => false);
          if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
          if (write.readAcknowledged || wasWriteAcknowledgedByRead(write)) {
            reportSyncStatus(write.key, "saved", "Saved");
            continue;
          }
          const entry = readManifest()?.entries?.[write.key];
          if (!isCentralStateWriteGenerationCurrent(write) || !entry?.pendingCentralSync ||
              ["hash", "writes", "updatedAt", "deletedAt", "principalScope", "pendingBaseRevision"].some(
                (field) => entry[field] !== write.pendingEntry?.[field])) continue;
          if (bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline" ||
              (write.automatic && bridge.canAutoSyncKey?.(write.key) === false && !mayReplayWarmUp(write, bridge))) continue;
        }
        if (write.medicalQuota && !canSendMedicalQuotaSave(write, bridge, readManifest().entries?.[write.key], rawGetItem(write.key))) {
          if (write.medicalQuota.current()) reportSyncStatus(write.key, "issue", "Review the Medical draft before saving.");
          continue;
        }
        // Access or the pending generation may have changed while the queue waited.
        if (isTransferRetry(write) &&
            (!bridge.canRetryTransferRoom?.(write.baseRevision, write.removed) ||
              !isCurrentPendingDraft(write) || rawGetItem(write.key, { nativeOnly: true }) !== (write.removed ? null : write.value))) continue;
        const actor = getCurrentUser()?.id;
        const baseline = getCentralStateMetadataForKey(write.key);
        const confirmPending = pendingReadback({
          write, actor, baseline,
          current: () => actor === getCurrentUser()?.id && bridge === getCentralStateBridge() &&
            bridge.getReadScope?.() === write.principalScope && !write.readAcknowledged &&
            !centralStateWriteQueue.has(write.key) && !win.__footballScienceCentralHydrating &&
            !bridge.getStatus?.()?.hydrating && getCentralStateRevisionForKey(write.key) === write.baseRevision,
          canRead: () => bridge.canAutoSyncKey?.(write.key) === true && isCentralWriteReady(bridge, write) &&
            bridge.getCachedValueInfo?.(write.key)?.source !== "central-readonly-baseline",
          entry: () => readManifest()?.entries?.[write.key],
          nativeValue: () => rawGetItem(write.key, { nativeOnly: true }),
          commit: (change, onStorageFailure) => Boolean(mutateManifest(change, { compareBeforeWrite: true, onStorageFailure })),
        });
        if (confirmPending) write.requireSameDraft = true;
        result = !staged.ok ? staged : !retryReadOk
          ? { ok: false, reason: "Central deletion could not be verified. Local changes were retained." }
          : write.persistReceipt ? write.persistReceipt()
          : await bridge.syncKey(write.key, write.value, {
          removed: write.removed,
          baseRevision: getCentralStateWriteBaseRevision(write),
          ...(confirmPending ? { confirmPending } : {}),
          ...(write.medicalQuota ? { medicalQuotaId: write.medicalQuota.id } : {}),
          ...(write.previousValue !== undefined ? { previousValue: write.previousValue } : {}),
          ...(write.setPiecesReplay ? { setPiecesReplay: true } : {}),
          ...(write.stageKind === "session" ? { sessionStaged: true } : {}),
        });
      } catch (error) {
        result = { ok: false, reason: error?.message || "Central sync failed. Local changes were retained." };
      } finally {
        centralStateActiveWrites.delete(write.key);
      }
      // Hydration can separate the server view while this older write is awaiting a response.
      if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
      if (write.readAcknowledged) continue;
      if (result?.staleContext) continue;
      if (write.key === scoutingStorageKey && wasWriteAcknowledgedByRead(write)) {
        reportSyncStatus(write.key, "saved", "Saved");
        continue;
      }
      if (bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline") continue;
      if (write.medicalQuota) {
        const state = acceptMedicalQuotaReceipt(write, result, bridge, readManifest().entries?.[write.key],
          rawGetItem(write.key), centralStateWriteQueue.get(write.key));
        if (state === "saved") {
          persistCentralStateServerRevision(write.key, result);
          reportSyncStatus(write.key, "saved", "Saved centrally");
        } else if (state === "review") {
          flushIssue ||= "Medical save not confirmed. Check Medical recovery.";
          reportSyncStatus(write.key, "issue", flushIssue);
        }
        continue;
      }
      if (write.key === sessionPlannerStorageKey && result?.centralAcknowledged === true && result.localCheckpointPending === true) {
        // The server accepted the edit; the original journal is still the retry
        // source. Do not treat this as a conflict or finalize a local save.
        if (isLatestSessionWrite(write, bridge)) {
          const projectedOperation = bridge.getCachedValueInfo?.(write.key)?.sessionOnlyPendingOperationId;
          // The tab's draft token can also identify a projection that includes
          // peer journal entries. Match the operation, not the rendered bytes.
          const exactProjection = projectedOperation === undefined || projectedOperation === result.acknowledgedOperationId;
          const confirmedLatest = result.allPendingAcknowledged && exactProjection;
          flushIssue = result.allPendingAcknowledged && !exactProjection
            ? "A change was saved centrally. The offline copy could not be updated. Check other changes for pending sync."
            : result.reason;
          reportSyncStatus(write.key, confirmedLatest ? "checkpoint-pending" : "issue", flushIssue);
        }
        write.retryAfterFailure = true;
        if (!centralStateWriteQueue.has(write.key)) centralStateWriteQueue.set(write.key, write);
        retryBlocked = true;
        continue;
      }
      if (!result?.ok) {
        if (result?.reviewRequired) {
          if (write.key === sessionPlannerStorageKey && !isLatestSessionWrite(write, bridge)) continue;
          flushIssue = result.reason;
          if (!write.journalOnlyReplay) setCentralSyncPendingState(write.key, true, false);
          queueCentralStateStatus(result.reason);
          reportSyncStatus(write.key, "issue", result.reason);
          continue;
        }
        if (result?.conflict || result?.status === 409) {
          const retryResult = await retryCentralStateWriteAfterConflict(write, result, bridge);
          if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
          if (write.readAcknowledged || retryResult?.staleContext) continue;
          if (bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline") continue;
          if (retryResult?.ok) {
            flushIssue = finishAcknowledgedWrite(write, retryResult) || flushIssue;
            continue;
          }
          if (write.key === transferRoomStorageKey) {
            // Check for a lost acknowledgement without replacing local work or resubmitting it.
            await bridge.hydrate?.({ fresh: true, keys: [write.key] }).catch(() => false);
            if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
            if (wasWriteAcknowledgedByRead(write)) {
              conflictedWrites.delete(write.key);
              reportSyncStatus(write.key, "saved", "Saved");
              continue;
            }
          } else if (write.key === "football-player-profiles-v1" || write.key === scoutingStorageKey ||
                     write.key === periodizationStorageKey || write.key === scheduleStorageKey ||
                     homeDocument(write.key) || write.key === gameplanStorageKey) {
            // These are revision-guarded views. A forced hydration
            // here would replace the unsynced local edit, while retrying the
            // whole blob at a newer revision could overwrite a colleague.
          } else if (write.key !== sessionPlannerStorageKey && !write.retainedGeneration) {
            const hydrated = await bridge.hydrate?.({ forceApply: true, keys: [write.key] }).catch(() => false);
            if (write.principalScope && write.principalScope !== bridge.getReadScope?.()) continue;
            if (bridge.getCachedValueInfo?.(write.key)?.source === "central-readonly-baseline") continue;
            // A Medical read can preserve the pending draft; it is not a write receipt.
            if (hydrated && write.key !== "football-medical-team-v1") {
              persistCentralStateServerRevision(write.key, {
                revision: getCentralStateRevisionForKey(write.key),
              });
              if (isCentralStateWriteGenerationCurrent(write)) {
                setCentralSyncPendingState(write.key, false, write.removed);
                queueCentralStateStatus("");
                reportSyncStatus(write.key, "saved", "Saved");
                continue;
              }
            }
          }
          flushIssue = result?.reason || "Central newer.";
          queueCentralStateStatus(flushIssue);
          conflictedWrites.set(write.key, write);
          registerSessionPlannerCentralSyncConflict(write, result);
          reportSyncStatus(write.key, "issue", "Sync needs attention");
          continue;
        }
        if (result?.status === 403 || (write.key === transferRoomStorageKey && result?.accessDenied)) {
          pendingManifestRetry?.denied.add(write.key);
          // Stop this queued attempt without blocking permitted keys. A denial
          // is not a receipt: retain durable retry/recovery intent for a later
          // explicit edit or external recovery event after access is restored.
          if (write.key === sessionPlannerStorageKey && result.durablePending) {
            if (!isLatestSessionWrite(write, bridge)) continue;
            if (!write.journalOnlyReplay) setCentralSyncPendingState(write.key, true, false);
            flushIssue = "Saved locally. Access to central saving was denied.";
            reportSyncStatus(write.key, "issue", flushIssue);
            continue;
          } else if (write.key !== scoutingStorageKey && write.key !== transferRoomStorageKey && isCentralStateWriteGenerationCurrent(write)) {
            setCentralSyncPendingState(write.key, true, write.removed);
          }
          reportSyncStatus(write.key, "issue", result?.reason || "Not authorized for this data.");
          continue;
        }
        // Retain this failed generation, but let other verified modules finish.
        // A failed pass must not schedule itself again; external recovery can retry.
        if (write.requireSameDraft && typeof result?.persistReceipt === "function")
          write.persistReceipt = result.persistReceipt;
        const supersededSessionWrite = write.key === sessionPlannerStorageKey && result?.durablePending && !isLatestSessionWrite(write, bridge);
        write.retryAfterFailure = true;
        if (!centralStateWriteQueue.has(write.key)) centralStateWriteQueue.set(write.key, write);
        retryBlocked = true;
        if (supersededSessionWrite) continue;
        const failedMessage = result?.reason || "Sync failed.";
        const message = write.key === sessionPlannerStorageKey && result?.durablePending
          ? `Saved locally. Central save not confirmed. ${failedMessage}` : failedMessage;
        flushIssue ||= message;
        queueCentralStateStatus(flushIssue);
        reportSyncStatus(write.key, "issue", message);
        continue;
      }
      if (result.verifiedByRead) {
        if (isCentralStateWriteGenerationCurrent(write) && !readManifest()?.entries?.[write.key]?.pendingCentralSync)
          reportSyncStatus(write.key, "saved", "Saved centrally");
        continue;
      }
      flushIssue = finishAcknowledgedWrite(write, result) || flushIssue;
      if (result?.merged && write.key === sessionPlannerStorageKey && getActiveWorkspaceId() === "session-planner") {
        showSessionPlannerToast("Central sync merged.", "warning");
      }
    }
    queueCentralStateStatus(flushIssue);
    return !retryBlocked && !Array.from(centralStateWriteQueue.values()).some((write) => write.predecessorAckRevision);
  }

  function flushCentralStateWrites() {
    centralStateWriteTimer = null;
    if (centralStateWriteFlushPromise) {
      return centralStateWriteFlushPromise;
    }
    centralStateWriteFlushPromise = runCentralStateWriteFlush().then(
      (canContinue) => {
        centralStateWriteFlushPromise = null;
        if (canContinue && centralStateWriteQueue.size && !centralStateWriteTimer) {
          centralStateWriteTimer = win.setTimeout(flushCentralStateWrites, 120);
        }
        if (canContinue && pendingManifestRetry && !centralStateWriteQueue.size && !centralStateWriteTimer) {
          return retryCentral(pendingManifestRetry.readManifest, { denied: pendingManifestRetry.denied }).then(() => canContinue);
        }
        return canContinue;
      },
      (error) => {
        centralStateWriteFlushPromise = null;
        throw error;
      }
    );
    return centralStateWriteFlushPromise;
  }

  function clearCentralStateWriteTimer() {
    if (!centralStateWriteTimer) {
      return false;
    }
    win.clearTimeout(centralStateWriteTimer);
    centralStateWriteTimer = null;
    return true;
  }

  return {
    applyCentralSyncedStateValue,
    canWriteCentralBackedCache,
    centralStateWriteSuppressionKeys,
    clearCentralStateWriteTimer,
    createCentralBackedStorageError,
    flushCentralStateWrites,
    getCentralStateBridge,
    getCentralStateMetadataForKey,
    getCentralStateRevisionForKey,
    getCentralStateWriteBaseRevision,
    getCentralSyncResultRevision,
    getCentralSyncResultValue,
    hasPendingCentralStateWrites,
    canReviewScoutingCache,
    queueCentralStateStatus,
    queueCentralStateWrite,
    registerSessionPlannerCentralSyncConflict,
    retryCentral,
    retryCentralStateWriteAfterConflict,
  };
}
