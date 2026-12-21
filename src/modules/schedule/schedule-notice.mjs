import { cloneScheduleState } from "./schedule-state.mjs";

export function createScheduleNotices({
  canEdit, doc, getState, options, plannerDateSelection, plannerSelection, render, scheduleNoticeDurationMs,
  viewState, win, writeState,
}) {
  let scheduleNoticeTimer = 0;

  function captureScheduleUndo(label = "Last change") {
    const state = getState();
    viewState.undoSnapshot = state
      ? {
          label,
          weekNote: viewState.weekOpen && Boolean(viewState.plannerNoteDate),
          state: cloneScheduleState(state),
          editingEventId: viewState.editingEventId,
          plannerEditingEventId: viewState.plannerEditingEventId,
          plannerEditingDate: viewState.plannerEditingDate,
          selectedPlannerEventIds: plannerSelection.values(),
          selectedPlannerDates: plannerDateSelection.values(),
          dayPanelMode: viewState.dayPanelMode,
        }
      : null;
  }

  function setScheduleNotice(message, options = {}) {
    clearScheduleNoticeTimer();
    if (!message) {
      viewState.scheduleNotice = null;
      return;
    }
    viewState.scheduleNotice = {
      message,
      tone: options.tone || "success",
      canUndo: Boolean(options.canUndo && viewState.undoSnapshot),
    };
  }

  function updateSyncStatus(status, message) {
    if (viewState.hasUnsavedLocalChanges && status === "saved") return;
    clearScheduleNoticeTimer();
    viewState.scheduleSyncNotice = {
      status,
      message: status === "saved" ? "Saved to team" : (message || "Not saved to team"),
    };
    if (options.isActive?.()) renderScheduleNoticePortal();
  }

  function dismissScheduleNotice({ shouldRender = true } = {}) {
    clearScheduleNoticeTimer();
    viewState.scheduleNotice = null;
    if (viewState.scheduleSyncNotice?.status === "saved") viewState.scheduleSyncNotice = null;
    if (shouldRender) {
      render();
    }
  }

  function clearScheduleNoticeTimer() {
    if (scheduleNoticeTimer) win.clearTimeout?.(scheduleNoticeTimer);
    scheduleNoticeTimer = 0;
  }

  function scheduleNoticeDismissal(portal) {
    if (scheduleNoticeTimer || (viewState.scheduleSyncNotice && viewState.scheduleSyncNotice.status !== "saved")) return;
    scheduleNoticeTimer = win.setTimeout?.(() => {
      scheduleNoticeTimer = 0;
      if (portal.matches?.(":hover, :focus-within")) {
        scheduleNoticeDismissal(portal);
        return;
      }
      dismissScheduleNotice({ shouldRender: false });
      removeScheduleNoticePortal();
    }, scheduleNoticeDurationMs) || 0;
  }

  function removeScheduleNoticePortal() {
    clearScheduleNoticeTimer();
    doc?.getElementById?.("schedulePlannerFeedbackPortal")?.remove?.();
  }

  function renderScheduleNoticePortal(state = getState()) {
    const notice = viewState.scheduleSyncNotice?.status === "issue"
      ? { ...viewState.scheduleNotice, message: viewState.scheduleSyncNotice.message, tone: "warning" }
      : { ...viewState.scheduleNotice, message: [viewState.scheduleNotice?.message, viewState.scheduleSyncNotice?.message].filter(Boolean).join(" · ") };
    if (!doc?.body || !notice.message || state?.viewMode !== "planner") {
      removeScheduleNoticePortal();
      return;
    }

    let portal = doc.getElementById?.("schedulePlannerFeedbackPortal") || null;
    if (!portal) {
      portal = doc.createElement?.("div");
      if (!portal) {
        return;
      }
      portal.id = "schedulePlannerFeedbackPortal";
      portal.setAttribute("role", "status");
      portal.dataset.scheduleFeedbackPortal = "true";
      doc.body.append?.(portal);
    }

    portal.className = `schedule-planner-feedback is-${notice.tone || "neutral"}`;
    portal.setAttribute("aria-label", notice.message);
    portal.replaceChildren?.();

    const message = doc.createElement?.("span");
    if (message) {
      message.textContent = notice.message;
      portal.append?.(message);
    }

    if (notice.canUndo && canUndoFromNotice()) {
      const undoButton = doc.createElement?.("button");
      if (undoButton) {
        undoButton.type = "button";
        undoButton.dataset.scheduleUndo = "true";
        undoButton.textContent = "Undo";
        portal.append?.(undoButton);
      }
    }

    const closeButton = doc.createElement?.("button");
    if (closeButton && (!viewState.scheduleSyncNotice || viewState.scheduleSyncNotice.status === "saved")) {
      closeButton.type = "button";
      closeButton.dataset.scheduleDismissNotice = "true";
      closeButton.setAttribute("aria-label", "Dismiss notification");
      closeButton.textContent = "×";
      portal.append?.(closeButton);
    }
    scheduleNoticeDismissal(portal);
  }

  function canUndoFromNotice() {
    return canEdit() && (!viewState.weekOpen || (viewState.undoSnapshot?.weekNote && !viewState.plannerNoteDate));
  }

  function undoLastScheduleChange() {
    const state = getState();
    if (!state || !viewState.undoSnapshot?.state) {
      return false;
    }
    Object.assign(state, cloneScheduleState(viewState.undoSnapshot.state));
    viewState.editingEventId = viewState.undoSnapshot.editingEventId || "";
    viewState.plannerEditingEventId = viewState.undoSnapshot.plannerEditingEventId || "";
    viewState.plannerEditingDate = viewState.undoSnapshot.plannerEditingDate || "";
    plannerSelection.restore(viewState.undoSnapshot.selectedPlannerEventIds || []);
    plannerDateSelection.restore(viewState.undoSnapshot.selectedPlannerDates || []);
    viewState.plannerNoteDate = "";
    viewState.plannerNoteAnchor = null;
    viewState.plannerMenu = null;
    viewState.dayPanelMode = viewState.undoSnapshot.dayPanelMode || "view";
    viewState.undoSnapshot = null;
    setScheduleNotice("Undone", { tone: "neutral" });
    writeState();
    render();
    return true;
  }

  return {
    canUndoFromNotice, captureScheduleUndo, dismissScheduleNotice, renderScheduleNoticePortal,
    setScheduleNotice, undoLastScheduleChange, updateSyncStatus,
  };
}
