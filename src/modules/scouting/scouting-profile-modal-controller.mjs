function normalizeControllerText(value = "", limit = 160, normalizeText = null) {
  if (typeof normalizeText === "function") {
    return normalizeText(value, limit);
  }
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function getTimerApi(deps = {}) {
  const windowRef = deps.windowRef || (typeof globalThis !== "undefined" ? globalThis.window : null);
  return {
    clearTimeout: deps.clearTimeout || windowRef?.clearTimeout?.bind(windowRef) || globalThis.clearTimeout,
    setTimeout: deps.setTimeout || windowRef?.setTimeout?.bind(windowRef) || globalThis.setTimeout,
  };
}

export function createScoutingProfileModalController(deps = {}) {
  const timers = getTimerApi(deps);
  let pendingFocusRecordId = "";
  let pendingFocusUntil = 0;
  let focusTimer = 0;
  let postOpenTimer = 0;
  let postOpenGuardModal = null;
  let postOpenGuardListener = null;
  let returnPosition = null;

  function normalizeText(value = "", limit = 160) {
    return normalizeControllerText(value, limit, deps.normalizeText);
  }

  function getState() {
    return deps.ensureState?.() || {};
  }

  function focusModal() {
    const modal = deps.getProfileModal?.();
    if (!modal || typeof modal.focus !== "function") {
      return false;
    }
    const activeElement = deps.documentRef?.activeElement || null;
    if (activeElement !== modal && modal.contains?.(activeElement)) {
      return false;
    }
    try {
      modal.focus({ preventScroll: true });
    } catch {
      modal.focus();
    }
    if (deps.documentRef?.activeElement !== modal) {
      deps.focusElementWithoutScroll?.(modal);
    }
    return true;
  }

  function shouldFocus(recordId) {
    const id = normalizeText(recordId, 160);
    return Boolean(id && pendingFocusRecordId === id && (deps.now?.() ?? Date.now()) <= pendingFocusUntil);
  }

  function clearFocusQueue() {
    timers.clearTimeout?.(focusTimer);
    focusTimer = 0;
  }

  function queueFocus(recordId) {
    const targetId = normalizeText(recordId, 160);
    clearFocusQueue();
    const applyFocus = () => {
      if (normalizeText(getState().selectedRecordId, 160) !== targetId || !shouldFocus(targetId)) {
        clearFocusQueue();
        return;
      }
      focusModal();
      focusTimer = 0;
      pendingFocusRecordId = "";
      pendingFocusUntil = 0;
    };
    focusTimer = timers.setTimeout?.(applyFocus, 40) || 0;
    return focusTimer;
  }

  function clearPostOpenQueue() {
    if (postOpenTimer) {
      timers.clearTimeout?.(postOpenTimer);
      postOpenTimer = 0;
    }
  }

  function clearPostOpenGuard() {
    if (postOpenGuardModal && postOpenGuardListener) {
      postOpenGuardModal.removeEventListener?.("click", postOpenGuardListener, true);
    }
    postOpenGuardModal = null;
    postOpenGuardListener = null;
  }

  function bindPostOpenGuard(recordId) {
    clearPostOpenGuard();
    const modal = deps.getProfileModal?.();
    if (!modal?.addEventListener) {
      return;
    }
    const targetId = normalizeText(recordId, 160);
    postOpenGuardListener = () => {
      if (normalizeText(getState().selectedRecordId, 160) === targetId) {
        queuePostOpen(targetId);
      }
    };
    postOpenGuardModal = modal;
    modal.addEventListener("click", postOpenGuardListener, true);
  }

  function completePostOpen(targetId) {
    postOpenTimer = 0;
    const state = getState();
    if (normalizeText(state.selectedRecordId, 160) !== targetId) {
      return;
    }
    if (deps.isProfileInteractionActive?.()) {
      postOpenTimer = timers.setTimeout?.(() => completePostOpen(targetId), 180) || 0;
      return;
    }
    clearPostOpenGuard();
    if (normalizeText(state.profileTab, 40) === "overview" && deps.needsPostOpenOverview?.() !== false) {
      deps.renderProfileModal?.(targetId);
    }
    deps.writeState?.({ syncCentral: false });
    deps.queueProfileHydration?.(targetId);
  }

  function queuePostOpen(recordId) {
    const targetId = normalizeText(recordId, 160);
    clearPostOpenQueue();
    postOpenTimer = timers.setTimeout?.(() => completePostOpen(targetId), 700) || 0;
    return postOpenTimer;
  }

  function openRecord(recordId) {
    const state = getState();
    const normalizedRecordId = normalizeText(recordId, 160);
    if (!normalizedRecordId) {
      return { changed: false, recordId: normalizedRecordId, status: "empty" };
    }
    const hasModal = deps.hasProfileModal?.();
    if (hasModal && normalizeText(state.selectedRecordId, 160) === normalizedRecordId) {
      queueFocus(normalizedRecordId);
      return { changed: false, recordId: normalizedRecordId, status: "already-open" };
    }
    if (!hasModal) {
      returnPosition = deps.captureReturnPosition?.(normalizedRecordId) || null;
    }
    state.selectedRecordId = normalizedRecordId;
    state.profileTab = "overview";
    state.profileRoleProfileId = "auto";
    state.profileSpiderSeasonMode = "latest";
    state.profileSpiderSeasonValue = "";
    pendingFocusRecordId = normalizedRecordId;
    pendingFocusUntil = (deps.now?.() ?? Date.now()) + 1500;
    deps.ensureFocusObserver?.();
    deps.renderProfileModal?.(normalizedRecordId, { lightweightOverview: true });
    bindPostOpenGuard(normalizedRecordId);
    focusModal();
    queueFocus(normalizedRecordId);
    queuePostOpen(normalizedRecordId);
    return { changed: true, recordId: normalizedRecordId, status: "opened" };
  }

  function closeRecord() {
    const state = getState();
    clearPostOpenQueue();
    clearPostOpenGuard();
    const position = returnPosition;
    returnPosition = null;
    state.selectedRecordId = "";
    deps.writeState?.({ syncCentral: false });
    const backdrop = deps.getProfileBackdrop?.();
    if (backdrop) {
      backdrop.remove?.();
      deps.refreshSummaryMetrics?.();
      if (position) deps.restoreReturnPosition?.(position);
      return { changed: true, surface: "profile-modal", status: "closed" };
    }
    deps.renderWorkspace?.();
    if (position) deps.restoreReturnPosition?.(position);
    return { changed: true, surface: "workspace", status: "closed" };
  }

  function getFocusState() {
    return {
      focusTimer,
      postOpenTimer,
      pendingFocusRecordId,
      pendingFocusUntil,
    };
  }

  return {
    closeRecord,
    focusModal,
    getFocusState,
    openRecord,
    queueFocus,
    queuePostOpen,
    shouldFocus,
  };
}
