import { projectGoalkeeperPlanWrite } from "./session-goalkeeper-plan.mjs";
import { applySharingToView, projectPlayerSharingWrite } from "./session-player-sharing.mjs";
import { openSessionSaveReview } from "./session-save-review.mjs";
import { createSessionPlannerRecoveryController, getSessionPlannerQuotaSnapshotId } from "./session-planner-recovery-controller.mjs";
import { createSessionLocalReviewService } from "./session-local-review-service.mjs";
import { sessionStateForStorage } from "./session-tactical-storage.mjs";
import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { projectWarmUpWrite, warmUpEditableFields, warmUpFieldValue } from "./session-planner-warm-up-write.mjs";

export function createSessionPlannerRuntimeStateService(deps = {}) {
  const {
    canWriteCentralBackedCache = () => false,
    captureBoardHistoryFromState = () => {},
    clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value))),
    cloneState = (state) => state,
    createDefaultState = () => ({}),
    dataSafetySnapshotStoreName = "snapshots",
    findWorkspaceFieldElements = () => [],
    formatMultiValue = (value) => value,
    getActiveWorkspaceId = () => "",
    getRecoveryContext = () => null,
    getSaveContext = getRecoveryContext,
    isWarmUpOnlyWriter = () => false,
    getSelectedBlock = () => null,
    getSessionPlannerState = () => null,
    logEvent = () => {},
    markBlockFieldsUpdated = () => {},
    mergeStateForWrite = (_existingState, nextState) => nextState,
    mergeStateFromBackup = (currentState) => ({ state: currentState, recoveredSessions: 0 }),
    openDataSafetyDatabase = async () => null,
    rawDataSafetyGetItem = () => null,
    rawDataSafetySetItem = () => {},
    recordDataSafetyWrite = () => {},
    renderWorkspace = () => {},
    sessionPlannerAutosaveBoundary = {
      markSessionPlannerWrite: () => {},
      setStatusForKey: () => false,
    },
    sessionPlannerMultiSelectFields = new Set(),
    sessionPlannerStorageKey = "football-session-planner-v3",
    setSessionPlannerState = () => {},
    shouldDeferRecovery = () => false,
    showToast = () => {},
    win = globalThis,
  } = deps;

  let pendingQuotaFallback = null;
  let quotaFallbackDrainPromise = null;
  let quotaFallbackLastResult = true;
  const recovery = createSessionPlannerRecoveryController({
    cloneState,
    getContext: getRecoveryContext,
    getState: getSessionPlannerState,
    getStorageValue: () => rawDataSafetyGetItem(sessionPlannerStorageKey),
    hasPendingWrite: () => Boolean(pendingQuotaFallback || quotaFallbackDrainPromise),
    mergeState: (current, fallback) => mergeQuotaFallbackState(current, fallback, true),
    openDatabase: openDataSafetyDatabase,
    reportIssue: (message) => setSaveStatus("issue", message),
    restoreState: (state) => {
      const previousState = getSessionPlannerState();
      setSessionPlannerState(state);
      if (!writeState()) {
        setSessionPlannerState(previousState);
        return false;
      }
      if (getActiveWorkspaceId() === "session-planner") {
        renderWorkspace({ preserveDateStripScroll: true });
        showToast("Local session changes recovered; syncing.");
      }
      return true;
    },
    shouldDefer: shouldDeferRecovery,
    snapshotStoreName: dataSafetySnapshotStoreName,
    storageKey: sessionPlannerStorageKey,
  });

  function isStorageQuotaError(error) {
    return (
      error?.name === "QuotaExceededError" ||
      error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      Number(error?.code) === 22 ||
      Number(error?.code) === 1014 ||
      /quota/i.test(String(error?.message || ""))
    );
  }

  function setSaveStatus(state, message) {
    sessionPlannerAutosaveBoundary.setStatusForKey?.(
      sessionPlannerStorageKey,
      state,
      message
    );
  }

  function cacheQuotaFallbackValue(value, draftToken) {
    return Boolean(win.footballScienceCentralState?.setCachedValue?.(
      sessionPlannerStorageKey,
      value,
      { source: usesSessionJournal() ? "session-journal-pending" : "local-write", durable: false, serverBacked: false,
        ...(draftToken ? { sessionViewToken: draftToken } : {}) }
    ));
  }

  function usesSessionJournal() {
    const bridge = win.footballScienceCentralState;
    return Boolean(bridge?.stageSessionWrite && !win.platformAuthStore?.isDevMode?.() && !bridge.getStatus?.().localDev);
  }

  async function persistQuotaFallbackSnapshot(fallback) {
    const { value, context, previousValue } = fallback;
    const bridge = win.footballScienceCentralState;
    if (usesSessionJournal()) {
      if (!context?.scope || getSaveContext()?.scope !== context.scope) throw new Error("Account or team changed. Local changes were retained.");
      const result = await bridge.stageSessionWrite(value, { previousValue, previousPending: fallback.previousPending, draftToken: fallback.draftToken });
      if (!result.ok) throw new Error(result.reason || "Local save storage failed.");
      fallback.journaled = true;
      return;
    }
    const database = await openDataSafetyDatabase();
    if (!database) throw new Error("Local backup storage is not available.");
    const snapshot = {
      id: getSessionPlannerQuotaSnapshotId(sessionPlannerStorageKey, context),
      schema: "football-science-backup-v1",
      app: "Football Science",
      createdAt: new Date().toISOString(),
      reason: "session-planner-quota-fallback",
      recovery: context ? { scope: context.scope, baseRevision: context.revision } : null,
      storage: { [sessionPlannerStorageKey]: value },
    };
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(dataSafetySnapshotStoreName, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Local backup failed."));
      transaction.onabort = () => reject(transaction.error || new Error("Local backup was cancelled."));
      transaction.objectStore(dataSafetySnapshotStoreName).put(snapshot);
    });
    return snapshot;
  }

  async function drainQuotaFallbackWrites() {
    let succeeded = true;
    while (pendingQuotaFallback) {
      const currentFallback = pendingQuotaFallback;
      pendingQuotaFallback = null;
      try {
        await persistQuotaFallbackSnapshot(currentFallback);
        if (pendingQuotaFallback && pendingQuotaFallback.context?.scope === currentFallback.context?.scope) continue;
        if (!canWriteCentralBackedCache() || !currentFallback.context?.scope ||
            getSaveContext()?.scope !== currentFallback.context.scope) {
          succeeded = false;
          setSaveStatus("issue", "Saved locally; sync pending");
          continue;
        }
        recordDataSafetyWrite(sessionPlannerStorageKey, currentFallback.value, {
          previousValue: currentFallback.previousValue, sessionReplay: Boolean(currentFallback.journaled),
          sessionViewToken: currentFallback.draftToken,
        });
        setSaveStatus("saving", "Saved locally; syncing");
      } catch (error) {
        succeeded = false;
        const workingCopy = win.footballScienceCentralState?.getSessionWorkingCopy?.();
        setSaveStatus("issue", workingCopy
          ? "Not saved on this device. Keep this page open. Open Review local saves to retry or download a copy."
          : "Not saved on this device. Keep this page open and retry.");
        logEvent(`Session planner fallback save failed: ${error?.message || "Unknown error"}`);
      }
    }
    quotaFallbackLastResult = succeeded;
    return succeeded;
  }

  function ensureQuotaFallbackDrain() {
    if (quotaFallbackDrainPromise) return quotaFallbackDrainPromise;
    quotaFallbackDrainPromise = drainQuotaFallbackWrites().finally(() => {
      quotaFallbackDrainPromise = null;
      if (pendingQuotaFallback) ensureQuotaFallbackDrain();
    });
    return quotaFallbackDrainPromise;
  }

  function queueQuotaFallback(value, previousValue) {
    const context = getSaveContext();
    const draftToken = usesSessionJournal() ? win.footballScienceCentralState.rememberSessionDraft?.(value, previousValue) : null;
    let previousPending = false;
    try { previousPending = Boolean(JSON.parse(rawDataSafetyGetItem("football-data-safety-v1") || "{}").entries?.[sessionPlannerStorageKey]?.pendingCentralSync); } catch {}
    // Coalesced drafts must keep the baseline of the earliest unstaged edit.
    if (pendingQuotaFallback && pendingQuotaFallback.context?.scope === context?.scope) {
      previousValue = pendingQuotaFallback.previousValue;
      previousPending = previousPending || pendingQuotaFallback.previousPending;
    }
    pendingQuotaFallback = { value, previousValue, previousPending, draftToken, context: context ? { ...context } : null };
    cacheQuotaFallbackValue(value, draftToken);
    setSaveStatus("saving", "Saving");
    ensureQuotaFallbackDrain();
    return true;
  }

  async function flushQuotaFallback() {
    while (quotaFallbackDrainPromise || pendingQuotaFallback) {
      await (quotaFallbackDrainPromise || ensureQuotaFallbackDrain());
    }
    return quotaFallbackLastResult;
  }


  function areBlockFieldValuesEqual(previousValue, nextValue) {
    if (Object.is(previousValue, nextValue)) {
      return true;
    }
    if (
      !previousValue ||
      !nextValue ||
      typeof previousValue !== "object" ||
      typeof nextValue !== "object"
    ) {
      return false;
    }
    try {
      return JSON.stringify(previousValue) === JSON.stringify(nextValue);
    } catch {
      return false;
    }
  }

  function assignBlockFieldValue(block, field, rawValue) {
    if (!block || !(field in block)) return false;
    if (field === "minutes") {
      block[field] = Math.max(0, Number(rawValue) || 0);
    } else if (field === "intensity") {
      block[field] = clamp(Number(rawValue) || 1, 1, 5);
    } else if (sessionPlannerMultiSelectFields.has(field)) {
      block[field] = formatMultiValue(rawValue);
    } else {
      block[field] = rawValue;
    }
    return true;
  }

  function syncSelectedBlockFieldsFromDom() {
    const block = getSelectedBlock();
    if (!block) return;
    const warmUp = isSessionPlannerWarmUpBlock(block);
    if (isWarmUpOnlyWriter() && !warmUp) return;
    const changedFields = [];
    findWorkspaceFieldElements().forEach((field) => {
      const fieldKey = field.dataset.sessionField;
      if (!fieldKey || !(fieldKey in block) || (warmUp && !warmUpEditableFields.includes(fieldKey))) return;
      const previousValue = block[fieldKey];
      const value = warmUp ? warmUpFieldValue(fieldKey, field.value) : field.value;
      if (value === undefined) return;
      if (
        assignBlockFieldValue(block, fieldKey, value) &&
        !areBlockFieldValuesEqual(previousValue, block[fieldKey])
      ) {
        changedFields.push(fieldKey);
      }
    });
    if (changedFields.length) {
      markBlockFieldsUpdated(block, changedFields);
      writeState(warmUp ? { warmUp: { blockId: block.id, fields: changedFields } } : undefined);
    }
  }

  function readCentralCacheFallbackState() {
    try {
      const cachedValue = win.footballScienceCentralState?.getCachedValue?.(sessionPlannerStorageKey);
      if (typeof cachedValue !== "string" || !cachedValue) return null;
      return cloneState(JSON.parse(cachedValue));
    } catch {
      return null;
    }
  }

  function readState() {
    try {
      const raw = win.localStorage.getItem(sessionPlannerStorageKey);
      if (!raw) {
        // Local storage can be evicted for this key when the browser's
        // storage quota is exhausted (see cacheCentralStateValue's
        // quota-error path), even though the server copy is intact and was
        // already loaded into the in-memory central cache during
        // hydration. Prefer that cache over silently rendering an empty
        // planner, which otherwise looks like saved exercises disappeared.
        const fallbackState = readCentralCacheFallbackState();
        if (fallbackState) return fallbackState;
        return createDefaultState();
      }
      const storedState = JSON.parse(raw);
      // Defaults belong to the view until an actual edit is saved. Rewriting
      // the cache during receipt rendering invalidates the in-flight ack's generation.
      return cloneState(storedState);
    } catch {
      return readCentralCacheFallbackState() || createDefaultState();
    }
  }

  function persistNormalizedState(nextState, previousState = null) {
    const nextValue = JSON.stringify(sessionStateForStorage(nextState, previousState));
    try {
      rawDataSafetySetItem(sessionPlannerStorageKey, nextValue);
    } catch {
    }
  }

  async function findStateInSnapshots(currentState) {
    try {
      const database = await openDataSafetyDatabase();
      const snapshots = await new Promise((resolve, reject) => {
        const transaction = database.transaction(dataSafetySnapshotStoreName, "readonly");
        const request = transaction.objectStore(dataSafetySnapshotStoreName).getAll();
        request.onsuccess = () => resolve(Array.from(request.result || []));
        request.onerror = () => reject(request.error);
      });
      const orderedSnapshots = snapshots.sort((a, b) =>
        String(b?.createdAt || b?.id || "").localeCompare(String(a?.createdAt || a?.id || ""))
      );
      let recoveredState = cloneState(currentState);
      let recoveredSessions = 0;
      orderedSnapshots.forEach((snapshot) => {
        const storage = snapshot?.storage && typeof snapshot.storage === "object" ? snapshot.storage : {};
        const rawState = storage[sessionPlannerStorageKey];
        if (typeof rawState !== "string") return;
        try {
          const backupState = cloneState(JSON.parse(rawState));
          if (snapshot?.reason === "session-planner-quota-fallback") {
            const previousValue = JSON.stringify(recoveredState);
            recoveredState = mergeQuotaFallbackState(recoveredState, backupState);
            if (JSON.stringify(recoveredState) !== previousValue) recoveredSessions += 1;
            return;
          }
          const mergeResult = mergeStateFromBackup(recoveredState, backupState);
          recoveredState = mergeResult.state;
          recoveredSessions += mergeResult.recoveredSessions;
        } catch {
        }
      });
      return recoveredSessions ? recoveredState : null;
    } catch {
      return null;
    }
  }

  function queueSnapshotRecovery() {
    return recovery.queue();
  }

  async function retryWorkingCopy(token, expectedScope) {
    await flushQuotaFallback();
    const context = getSaveContext();
    const draft = win.footballScienceCentralState?.getSessionWorkingCopy?.();
    if (!context?.ready || context.scope !== expectedScope || !draft || draft.token !== token) {
      return { ok: false, reason: "Work or access changed. Review the latest unsaved work before retrying." };
    }
    // Reuse the exact draft token and original edit baseline. Do not create a
    // replacement operation against a colleague's newer accepted version.
    pendingQuotaFallback = { value: draft.value, previousValue: draft.previousValue,
      draftToken: draft.token, previousPending: false, context: { ...context } };
    cacheQuotaFallbackValue(draft.value, draft.token);
    setSaveStatus("saving", "Saving");
    const ok = await ensureQuotaFallbackDrain();
    return { ok };
  }

  async function openLocalSaveReview(returnFocus = win.document.activeElement) {
    const scoped = isWarmUpOnlyWriter();
    const getReviewContext = scoped ? getSaveContext : getRecoveryContext;
    const context = getReviewContext();
    const centralBridge = win.footballScienceCentralState;
    const bridge = centralBridge?.hydrateSessionState
      ? { ...centralBridge, hydrate: centralBridge.hydrateSessionState,
          ...(scoped ? { prepareSessionLocalReview: undefined } : {}) } : centralBridge;
    if (!context?.ready || !bridge?.getSessionCentralValue) return;
    let expectedLocalValue;
    try { expectedLocalValue = win.localStorage.getItem(sessionPlannerStorageKey); } catch {}
    const legacy = scoped ? { list: async () => [] } : createSessionLocalReviewService({
      openDatabase: openDataSafetyDatabase, getContext: getRecoveryContext,
      getCentralValue: () => bridge.getSessionCentralValue(),
      save: (value) => bridge.syncKey(sessionPlannerStorageKey, value), storageKey: sessionPlannerStorageKey,
    });
    return openSessionSaveReview({ document: win.document, bridge, legacy, returnFocus,
      allowUseLocal: !scoped,
      canReview: () => isWarmUpOnlyWriter() === scoped && getReviewContext()?.scope === context.scope && getReviewContext()?.ready,
      working: { get: () => centralBridge.getSessionWorkingCopy?.(), retry: (token) => retryWorkingCopy(token, context.scope) },
      onResolved: async () => {
        await bridge.hydrate({ fresh: true });
        if (!(await legacy.list()).length && !(await bridge.getSessionSaveReviews()).length && !(await bridge.getSessionPendingState())) {
          if (expectedLocalValue !== undefined && await bridge.finishSessionLocalReview?.(expectedLocalValue)) setSaveStatus("saved", "Local review complete");
        }
      },
    });
  }

  function mergeQuotaFallbackState(currentState, fallbackState, preferCurrent = false) {
    const currentSelectedDate = currentState?.selectedDate || "";
    const currentSelectedBlockIds = Object.fromEntries(
      Object.entries(currentState?.sessions || {}).map(([dateValue, session]) => [
        dateValue,
        session?.selectedBlockId || "",
      ])
    );
    const mergedState = preferCurrent
      ? mergeStateForWrite(fallbackState, currentState)
      : mergeStateForWrite(currentState, fallbackState);
    mergedState.selectedDate = currentSelectedDate || mergedState.selectedDate;
    Object.entries(currentSelectedBlockIds).forEach(([dateValue, selectedBlockId]) => {
      const mergedSession = mergedState.sessions?.[dateValue];
      if (selectedBlockId && mergedSession?.blocks?.some((block) => block.id === selectedBlockId)) {
        mergedSession.selectedBlockId = selectedBlockId;
      }
    });
    return mergedState;
  }

  function writeState({ warmUp, goalkeeperPlan, playerSharing } = {}) {
    const state = getSessionPlannerState();
    if (!state) return false;
    const restricted = isWarmUpOnlyWriter();
    const isolated = goalkeeperPlan || playerSharing;
    if (restricted && (isolated || !warmUp || !getSaveContext()?.ready)) return false;
    if (isolated && usesSessionJournal() && !getRecoveryContext()?.ready) {
      setSaveStatus("issue", "Central training is still loading. Try saving again.");
      return false;
    }
    let nextValue = "";
    let previousValue = null;
    try {
      let existingState = null;
      let storedState = null;
      let rawExistingState = null;
      try {
        rawExistingState = win.localStorage.getItem(sessionPlannerStorageKey);
        if (isolated && !rawExistingState) {
          rawExistingState = win.footballScienceCentralState?.getCachedValue?.(sessionPlannerStorageKey) ?? null;
        }
        previousValue = rawExistingState;
        storedState = rawExistingState ? JSON.parse(rawExistingState) : null;
        existingState = storedState && !isolated ? cloneState(storedState) : null;
      } catch (error) {
        if (isolated) throw error;
        existingState = null;
        rawExistingState = null;
      }
      const date = state.selectedDate;
      const projected = goalkeeperPlan
        ? projectGoalkeeperPlanWrite(storedState, date, state.sessions?.[date]?.goalkeeperPlan)
        : playerSharing ? projectPlayerSharingWrite(storedState, state, playerSharing)
        : restricted ? projectWarmUpWrite(storedState || {}, state, warmUp) : null;
      const nextState = goalkeeperPlan ? state
        : playerSharing ? applySharingToView(state, projected)
        : projected ? cloneState(projected)
        : existingState ? mergeStateForWrite(existingState, state) : cloneState(state);
      nextValue = JSON.stringify(projected || sessionStateForStorage(nextState, storedState, existingState));
      if (rawExistingState === nextValue) {
        setSessionPlannerState(nextState);
        if (usesSessionJournal() && !quotaFallbackLastResult && canWriteCentralBackedCache()) {
          return queueQuotaFallback(nextValue, previousValue);
        }
        return true;
      }
      captureBoardHistoryFromState();
      if (usesSessionJournal() && !canWriteCentralBackedCache()) {
        setSaveStatus("issue", "Central sync is not ready.");
        return false;
      }
      setSessionPlannerState(nextState);
      sessionPlannerAutosaveBoundary.markSessionPlannerWrite();
      // The immutable journal is the durable write path. localStorage is only
      // a read cache; its quota must not determine whether an edit can be saved.
      if (usesSessionJournal()) return queueQuotaFallback(nextValue, previousValue);
      win.localStorage.setItem(sessionPlannerStorageKey, nextValue);
      return true;
    } catch (error) {
      if (isStorageQuotaError(error)) {
        logEvent("Session planner write moved to durable fallback storage.");
        return queueQuotaFallback(nextValue, previousValue);
      }
      setSaveStatus("issue", "Save failed");
      logEvent("Session planner could not be written to local storage.");
      return false;
    }
  }

  return {
    areBlockFieldValuesEqual,
    assignBlockFieldValue,
    findStateInSnapshots,
    flushQuotaFallback,
    persistNormalizedState,
    queueSnapshotRecovery,
    openLocalSaveReview,
    readState,
    syncSelectedBlockFieldsFromDom,
    writeState,
  };
}
