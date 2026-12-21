import { isGoalkeeperOnlyDateShell } from "./session-goalkeeper-plan.mjs";

export function createSessionPlannerHistoryActions({
  confirmSessionPlannerAction, deps, local, renderSessionPlannerWorkspace,
}) {
  const {
    getActiveWorkspaceId = () => "", canEditSessionPlanner, escapeHtml,
    formatSessionPlannerHistoryTimeFromModule, getPlatformAuthStore,
    getSessionPlannerHistoryActionLabelFromModule, getSessionPlannerHistoryActorLabelFromModule,
    isCurrentPlatformUserAdmin, queueCentralStateWrite, rawDataSafetySetItem, readSessionPlannerState,
    readSessionPlannerStatePreservingUiSelection, sessionPlannerAutosaveBoundary, sessionPlannerStorageKey,
    setPlatformAutosaveStatusForKey, showSessionPlannerToast, win,
  } = deps;

  function renderSessionPlannerCentralSyncConflictOverlay() {
    if (!local.sessionPlannerCentralSyncConflict) {
      return "";
    }
    return `
    <div class="session-library-overlay session-save-conflict-overlay" data-session-central-conflict-overlay>
      <section class="session-library-modal session-save-conflict-modal session-central-conflict-modal" role="dialog" aria-modal="true" aria-label="Session sync conflict">
        <header class="session-library-modal-head">
          <div>
            <span>Autosave</span>
            <h2>Someone saved this session first</h2>
          </div>
          <button
            type="button"
            class="session-library-close-button"
            data-session-central-conflict-action="keep-central"
            aria-label="Keep synced version"
          >
            Keep synced
          </button>
        </header>
        <div class="session-save-conflict-copy">
          <strong>Sync issue</strong>
          <p>${escapeHtml(local.sessionPlannerCentralSyncConflict.reason || "The central version changed while you were editing.")}</p>
          <p>Choose the synced version, or save your local board changes again if you want them to replace the latest version.</p>
        </div>
        <div class="session-save-conflict-actions">
          <button type="button" class="session-save-conflict-secondary" data-session-central-conflict-action="keep-central">
            Use synced version
          </button>
          <button type="button" class="session-save-conflict-primary" data-session-central-conflict-action="save-local">
            Save my version
          </button>
        </div>
      </section>
    </div>
  `;
  }
  function resolveSessionPlannerCentralSyncConflict(action = "keep-central") {
    if (!local.sessionPlannerCentralSyncConflict) {
      return;
    }
    const conflict = local.sessionPlannerCentralSyncConflict;
    local.sessionPlannerCentralSyncConflict = null;
    sessionPlannerAutosaveBoundary.markSessionPlannerWrite();
    if (action === "save-local" && conflict.localValue) {
      win.__footballScienceCentralHydrating = true;
      try {
        rawDataSafetySetItem(sessionPlannerStorageKey, conflict.localValue);
      } finally {
        win.__footballScienceCentralHydrating = false;
      }
      local.sessionPlannerState = readSessionPlannerStatePreservingUiSelection();
      queueCentralStateWrite(sessionPlannerStorageKey, conflict.localValue);
      setPlatformAutosaveStatusForKey(sessionPlannerStorageKey, "saving", "Saving");
    } else if (conflict.centralValue) {
      win.__footballScienceCentralHydrating = true;
      try {
        rawDataSafetySetItem(sessionPlannerStorageKey, conflict.centralValue);
      } finally {
        win.__footballScienceCentralHydrating = false;
      }
      local.sessionPlannerState = readSessionPlannerStatePreservingUiSelection();
      setPlatformAutosaveStatusForKey(sessionPlannerStorageKey, "saved", "Saved");
    } else {
      setPlatformAutosaveStatusForKey(sessionPlannerStorageKey, "saved", "Saved");
    }
    if (getActiveWorkspaceId() === "session-planner") {
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    }
  }

  function formatSessionPlannerHistoryTime(value) {
    return formatSessionPlannerHistoryTimeFromModule(value);
  }
  function getSessionPlannerHistoryActorLabel(entry = {}) {
    return getSessionPlannerHistoryActorLabelFromModule(entry);
  }
  function getSessionPlannerHistoryActionLabel(action = "") {
    return getSessionPlannerHistoryActionLabelFromModule(action);
  }
  function getSessionPlannerHistoryPanelContext() {
    const dateValue = local.sessionPlannerState?.selectedDate || "";
    return {
      entries: local.sessionPlannerHistoryEntries,
      isAdmin: isCurrentPlatformUserAdmin(),
      canEdit: canEditSessionPlanner(),
      isLoading: local.sessionPlannerHistoryLoading,
      loadedDate: local.sessionPlannerHistoryLoadedDate,
      loadError: local.sessionPlannerHistoryLoadError,
      open: local.sessionPlannerHistoryOpen,
      selectedDate: dateValue,
      formatHistoryTime: formatSessionPlannerHistoryTime,
      getHistoryActionLabel: getSessionPlannerHistoryActionLabel,
      getHistoryActorLabel: getSessionPlannerHistoryActorLabel,
    };
  }
  async function loadSessionPlannerHistory(dateValue = local.sessionPlannerState?.selectedDate, options = {}) {
    const cleanDate = String(dateValue || "").trim();
    if (!cleanDate || local.sessionPlannerHistoryLoading || !isCurrentPlatformUserAdmin()) {
      return;
    }
    if (!options.force && local.sessionPlannerHistoryLoadedDate === cleanDate) {
      return;
    }
    const authStore = getPlatformAuthStore();
    if (!authStore?.getSessionHistory) {
      local.sessionPlannerHistoryLoadError = "Session history is not ready yet.";
      local.sessionPlannerHistoryLoadedDate = cleanDate;
      return;
    }
    local.sessionPlannerHistoryLoading = true;
    local.sessionPlannerHistoryLoadError = "";
    try {
      const result = await authStore.getSessionHistory(cleanDate, 50);
      if (!result?.ok) {
        local.sessionPlannerHistoryLoadError = result?.reason || "Session history could not be loaded.";
        local.sessionPlannerHistoryLoadedDate = cleanDate;
        return;
      }
      local.sessionPlannerHistoryEntries = Array.isArray(result.entries) ? result.entries : [];
      local.sessionPlannerHistoryLoadedDate = cleanDate;
    } catch (error) {
      local.sessionPlannerHistoryLoadError = error?.message || "Session history could not be loaded.";
      local.sessionPlannerHistoryLoadedDate = cleanDate;
    } finally {
      local.sessionPlannerHistoryLoading = false;
      if (getActiveWorkspaceId() === "session-planner" && local.sessionPlannerState?.selectedDate === cleanDate) {
        renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      }
    }
  }
  async function restoreSessionPlannerHistoryEntry(entryId) {
    if (!canEditSessionPlanner()) {
      showSessionPlannerToast("You do not have edit access for Session Planner.", "error");
      return;
    }
    const historyEntry = local.sessionPlannerHistoryEntries.find((entry) => entry.id === entryId);
    if (!historyEntry) {
      showSessionPlannerToast("History entry could not be found.", "error");
      return;
    }
    const willRemoveSession = !historyEntry.beforeSession;
    const undoGoalkeeperCreation = willRemoveSession && isGoalkeeperOnlyDateShell(historyEntry.afterSession, historyEntry.date);
    const restoresGoalkeeperPlan = Object.hasOwn(historyEntry.beforeSession || {}, "goalkeeperPlan");
    const hasGoalkeeperPlan = Boolean(local.sessionPlannerState?.sessions?.[historyEntry.date]?.goalkeeperPlan);
    const keepsGoalkeeperPlan = hasGoalkeeperPlan && !undoGoalkeeperCreation && !restoresGoalkeeperPlan;
    const formattedTime = formatSessionPlannerHistoryTime(historyEntry.createdAt);
    const restoreAction = undoGoalkeeperCreation
      ? `Undo the GK plan created at ${formattedTime}? This clears the GK plan for ${historyEntry.date}.`
      : willRemoveSession
        ? `Undo the session created at ${formattedTime}?\n\nThis will remove the current ${keepsGoalkeeperPlan ? "Team plan" : "session"} for ${historyEntry.date}.`
        : `Restore the previous version from ${formattedTime}?\n\nThis will replace the current ${restoresGoalkeeperPlan ? "Team and GK plans" : keepsGoalkeeperPlan ? "Team plan" : "session"} for ${historyEntry.date}.`;
    const confirmed = await confirmSessionPlannerAction({
      title: undoGoalkeeperCreation ? "Undo created GK plan?" : willRemoveSession ? "Undo created session?" : "Restore previous version?",
      message: keepsGoalkeeperPlan ? restoreAction + " The current GK plan will be kept." : restoreAction,
      confirmLabel: willRemoveSession ? "Undo" : "Restore",
      tone: "warning",
    });
    if (!confirmed) {
      return;
    }
    const authStore = getPlatformAuthStore();
    if (!authStore?.restoreSessionHistory) {
      showSessionPlannerToast("Session history restore is not ready yet.", "error");
      return;
    }
    try {
      const result = await authStore.restoreSessionHistory(entryId, "before");
      if (!result?.ok) {
        showSessionPlannerToast(result?.reason || "Session could not be restored.", "error");
        return;
      }
      if (result.value) {
        win.__footballScienceCentralHydrating = true;
        try {
          win.localStorage.setItem(sessionPlannerStorageKey, result.value);
        } finally {
          win.__footballScienceCentralHydrating = false;
        }
      }
      local.sessionPlannerState = readSessionPlannerState();
      if (result.date) {
        local.sessionPlannerState.selectedDate = result.date;
      }
      local.sessionPlannerHistoryLoadedDate = "";
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      loadSessionPlannerHistory(local.sessionPlannerState.selectedDate, { force: true }).catch(() => {});
      showSessionPlannerToast("Session restored from version history.");
    } catch (error) {
      showSessionPlannerToast(error?.message || "Session could not be restored.", "error");
    }
  }

  return {
    formatSessionPlannerHistoryTime, getSessionPlannerHistoryActionLabel, getSessionPlannerHistoryActorLabel,
    getSessionPlannerHistoryPanelContext, loadSessionPlannerHistory,
    renderSessionPlannerCentralSyncConflictOverlay, resolveSessionPlannerCentralSyncConflict,
    restoreSessionPlannerHistoryEntry,
  };
}
