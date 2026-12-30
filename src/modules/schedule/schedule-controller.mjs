import { bindReloadView } from "../../core/workspace-reload-position.mjs";
import { createScheduleWorkspaceRenderer } from "./schedule-renderer.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createScheduleEventSelection } from "./schedule-selection.mjs";
import { selectScheduleStateDate, getScheduleNavigationStepForState } from "./schedule-actions.mjs";
import { bindScheduleAgenda } from "./schedule-agenda.mjs";
import { bindScheduleDateJump } from "./schedule-date-jump.mjs";
import { bindPlannerDragKeys, bindSchedulePlannerDateDrag } from "./schedule-planner-date-drag.mjs";
import { parseScheduleDateValue } from "./schedule-state.mjs";
import { createScheduleNotices } from "./schedule-notice.mjs";
import { createScheduleLayout } from "./schedule-layout.mjs";
import { createScheduleClickTimers } from "./schedule-clicks.mjs";
import { createScheduleNoteActions } from "./schedule-notes.mjs";
import { createScheduleClipboard } from "./schedule-clipboard.mjs";
import { createScheduleDateNavigation } from "./schedule-dates.mjs";
import { createScheduleEventEditor } from "./schedule-editor.mjs";
import { createScheduleDragHandlers } from "./schedule-drag.mjs";
import { createSchedulePlannerEvents } from "./schedule-planner-events.mjs";

const scheduleNoticeDurationMs = 6000;

function defaultIsEditableKeyboardTarget(target) {
  const element = typeof Element !== "undefined" && target instanceof Element ? target : null;
  if (!element) {
    return false;
  }
  return Boolean(element.closest("input, textarea, select, [contenteditable='true']"));
}

function getClosest(target, selector) {
  return target?.closest?.(selector) || null;
}

function inferScheduleTypeFromPlannerTitle(title = "", fallbackType = "training") {
  const text = String(title).trim().toLowerCase();
  if (!text) {
    return fallbackType;
  }
  if (/\b(training|train|lift|gym|idp)\b/.test(text)) {
    return "training";
  }
  if (/\b(match|game|fixture|vs|v)\b/.test(text) || /\s-\s/.test(text)) {
    return "match";
  }
  if (/\b(travel|departure|depart|flight|bus|hotel|resa|resor)\b/.test(text)) {
    return "travel";
  }
  if (/\b(recovery|recover|regen)\b/.test(text)) {
    return "recovery";
  }
  if (/\b(meeting|meet|video|analysis)\b/.test(text)) {
    return "meeting";
  }
  if (/\b(off|ledig)\b/.test(text)) {
    return "off";
  }
  return fallbackType;
}

const plannerQuickActions = Object.freeze([
  Object.freeze({ key: "training", label: "Training", title: "Training", type: "training" }),
  Object.freeze({ key: "lift", label: "Lift", title: "Lift", type: "training" }),
  Object.freeze({ key: "idp", label: "IDP", title: "IDP", type: "training" }),
  Object.freeze({ key: "match", label: "Match", title: "Match", type: "match" }),
  Object.freeze({ key: "travel", label: "Travel", title: "Travel", type: "travel" }),
  Object.freeze({ key: "other", label: "Other", type: "other" }),
]);

function getPlannerQuickAction(actionKey) {
  return plannerQuickActions.find((action) => action.key === actionKey) || null;
}

function formatNoticeDate(dateValue) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }).format(
    parseScheduleDateValue(dateValue)
  );
}

function formatPlanCount(count) {
  return `${count} plan${count === 1 ? "" : "s"}`;
}

function formatBatchDayCount(changed, total) {
  return changed === total ? `${total} days` : `${changed} of ${total} days`;
}

export function createScheduleWorkspaceController(options = {}) {
  const ui = { ...(options.ui || {}) };
  const win = options.window || globalThis.window || {};
  const doc = options.document || globalThis.document || null;
  ui.schedulePlannerGrid = ui.schedulePlannerGrid || doc?.getElementById?.("schedulePlannerGrid") || null;
  ui.scheduleWeek = ui.scheduleWorkspace?.querySelector?.("#scheduleWeek");
  ui.scheduleView = ui.scheduleWorkspace?.querySelector?.("[data-schedule-view]");
  // View choice is local to the workspace. Synced planning data always uses planner mode.
  const viewState = {
    weekOpen: false,
    clipboard: null,
    editingEventId: "",
    plannerEditingEventId: "",
    plannerEditingDate: "",
    plannerNoteDate: "",
    plannerNoteAnchor: null,
    plannerMenu: null,
    scheduleNotice: null,
    undoSnapshot: null,
    draggedPlannerEventId: "",
    plannerPointerDrag: null,
    suppressPlannerClick: false,
    dayPanelMode: "view",
    scheduleSyncNotice: null,
    hasUnsavedLocalChanges: false,
  };
  const renderer = options.renderer || createScheduleWorkspaceRenderer(options.rendererOptions);
  const confirmAction =
    typeof options.confirmAction === "function"
      ? options.confirmAction
      : (config) => confirmPlatformAction({ win, ...config });
  const isEditableKeyboardTarget =
    typeof options.isEditableKeyboardTarget === "function"
      ? options.isEditableKeyboardTarget
      : defaultIsEditableKeyboardTarget;

  const plannerSelection = createScheduleEventSelection();
  const plannerDateSelection = createScheduleEventSelection();
  let isBound = false;

  function getState() {
    return typeof options.getState === "function" ? options.getState() : null;
  }

  function getSelectedPlannerEvents(state = getState()) {
    const events = Array.isArray(state?.events) ? state.events : [];
    plannerSelection.retain(events.map((event) => event.id));
    return events.filter((event) => plannerSelection.has(event.id));
  }

  function getPlannerTargetDates(dateValue) {
    return plannerDateSelection.has(dateValue) ? plannerDateSelection.values() : [dateValue];
  }

  function confirmScheduleAction(config = {}) {
    return Promise.resolve(
      confirmAction({
        eyebrow: "Schedule",
        cancelLabel: "Cancel",
        ...config,
      })
    );
  }

  function ensureState() {
    return typeof options.ensureState === "function" ? options.ensureState() : getState();
  }

  function writeState(writeOptions = {}) {
    if (typeof options.writeState === "function") {
      if (writeOptions.syncCentral !== false) updateSyncStatus("saving", "Saving to team...");
      const result = options.writeState(writeOptions);
      if (writeOptions.syncCentral !== false) {
        viewState.hasUnsavedLocalChanges = result === false;
        if (viewState.hasUnsavedLocalChanges) {
          updateSyncStatus("issue", "Not saved to team. Keep this page open; your changes remain in this view.");
        }
      }
      return result;
    }
  }

  function canEdit() {
    return Boolean(options.canEdit?.());
  }

  function isPlannerActive() {
    return !viewState.weekOpen && Boolean(options.isActive?.());
  }

  function getEventsForDate(dateValue) {
    return typeof options.getEventsForDate === "function" ? options.getEventsForDate(dateValue) : [];
  }

  function getPlannerWindowSnapshot(state) {
    return state?.viewMode === "planner"
      ? {
          selectedYear: state.selectedYear,
          selectedMonthIndex: state.selectedMonthIndex,
        }
      : null;
  }

  function restorePlannerWindow(state, snapshot) {
    if (!state || !snapshot) {
      return;
    }
    state.selectedYear = snapshot.selectedYear;
    state.selectedMonthIndex = snapshot.selectedMonthIndex;
  }

  function getPlannerVisibleMonthCount() {
    const monthCount = Number(ui.schedulePlannerGrid?.dataset?.months);
    return [2, 3, 4].includes(monthCount) ? monthCount : 3;
  }

  function render() {
    const previous = bindReloadView(win, "schedule", () => ({ week: viewState.weekOpen }));
    if (previous && ui.scheduleWeek) viewState.weekOpen = previous.week === true;
    // Both layout changes and delayed reads can rebuild the grid after
    // a menu or note has returned focus. Follow the date across that render.
    const focused = doc?.activeElement;
    const focusedDate = ui.schedulePlannerGrid?.contains?.(focused) && focused?.matches?.(".schedule-planner-date")
      ? focused.dataset.scheduleDate : "";
    const state = ensureState();
    const canEditWorkspace = canEdit();

    if (typeof options.prepareRender === "function") {
      options.prepareRender();
    }
    if (!canEditWorkspace) {
      viewState.clipboard = null;
      viewState.editingEventId = "";
      viewState.dayPanelMode = "view";
      plannerSelection.clear();
      plannerDateSelection.clear();
    }
    plannerSelection.retain((state?.events || []).map((event) => event.id));

    renderer.renderWorkspace({
      ui,
      state,
      weekOpen: viewState.weekOpen,
      weekSources: viewState.weekOpen ? options.getWeekSources?.() : null,
      teamIdentity: options.getTeamIdentity?.(),
      clipboard: viewState.clipboard,
      editingEventId: viewState.editingEventId,
      plannerEditingEventId: viewState.plannerEditingEventId,
      plannerEditingDate: viewState.plannerEditingDate,
      selectedPlannerEventId: plannerSelection.primary(),
      selectedPlannerEventIds: plannerSelection.values(),
      selectedPlannerDates: new Set(plannerDateSelection.values()),
      cutDates: viewState.clipboard?.cut && viewState.clipboard.days ? new Set(viewState.clipboard.days.map((day) => day.date)) : null,
      cutEventIds: viewState.clipboard?.cut && viewState.clipboard.events ? new Set(viewState.clipboard.events.map((event) => event.id)) : null,
      plannerNoteDate: viewState.plannerNoteDate,
      plannerNoteAnchor: viewState.plannerNoteAnchor,
      plannerMenu: viewState.plannerMenu,
      plannerQuickActions,
      dayPanelMode: viewState.dayPanelMode,
      canEdit: canEditWorkspace,
      canCreateSession: Boolean(options.canCreateSession?.()),
      formatBlockSummary: options.formatBlockSummary,
      getEventsForDate,
      getSelectedDayContext: options.getSelectedDayContext,
      getSessionForDate: options.getSessionForDate,
      getVisibleEvents: options.getVisibleEvents,
      getVisibleMonthEvents: options.getVisibleMonthEvents,
      isSessionEvent: options.isSessionEvent,
    });
    if (focusedDate && !viewState.weekOpen && !viewState.plannerMenu && !viewState.plannerNoteDate &&
        !viewState.plannerEditingDate && !viewState.plannerEditingEventId &&
        (doc.activeElement === doc.body || doc.activeElement === focused)) {
      focusPlannerDate(focusedDate);
    }
    renderScheduleNoticePortal(state);
    schedulePlannerLayoutSync();
  }

  function isDayEditing() {
    return viewState.dayPanelMode === "edit" && canEdit();
  }

  function toggleWeek(next) {
    if (!ui.scheduleWeek || next === viewState.weekOpen) return;
    flushPlannerSingleClick();
    if (viewState.plannerNoteDate || viewState.plannerEditingDate || viewState.plannerEditingEventId || viewState.plannerMenu?.other) return;
    clearPlannerLayoutSync();
    viewState.plannerMenu = null;
    plannerSelection.clear();
    plannerDateSelection.clear();
    viewState.weekOpen = next;
    if (!viewState.weekOpen) {
      const state = getState();
      selectScheduleStateDate(state, state.selectedDate, { plannerWindowMonths: getExpectedPlannerVisibleMonthCount() });
    }
    render();
  }

  function handleWeekClick(event) {
    if (!viewState.weekOpen || !options.isActive?.()) return;
    if (handleNoteClick(event) || viewState.plannerNoteDate) return;
    const button = getClosest(event.target, "[data-schedule-week-date]");
    if (!button) return;
    selectDate(button.dataset.scheduleWeekDate, { plannerWindowMonths: getPlannerVisibleMonthCount() });
    ui.scheduleWeek.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  function handleWeekNoteRequest(event) {
    if (!viewState.weekOpen || !options.isActive?.()) return;
    if (event.type === "keydown") {
      if (handleNoteKeydown(event)) return;
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    }
    if (viewState.plannerNoteDate || !canEdit()) return;
    const day = getClosest(event.target, ".schedule-week-row-wrap")?.querySelector("[data-schedule-week-date]");
    if (!day) return;
    event.preventDefault();
    const rect = day.getBoundingClientRect();
    const anchor = event.type === "contextmenu" && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY }
      : { x: rect.right - 18, y: rect.top + rect.height / 2 };
    openPlannerNote(day.dataset.scheduleWeekDate, anchor);
  }

  function bind() {
    if (isBound) {
      return;
    }
    isBound = true;

    ui.scheduleView?.addEventListener("change", () => toggleWeek(ui.scheduleView.value === "week"));
    ui.scheduleWeek?.addEventListener("click", handleWeekClick);
    ui.scheduleWeek?.addEventListener("contextmenu", handleWeekNoteRequest);
    ui.scheduleWeek?.addEventListener("submit", handleNoteSubmit);
    ui.scheduleWeek?.addEventListener("keydown", handleWeekNoteRequest);
    bindScheduleAgenda(ui.scheduleWeek, options);
    ui.schedulePrevMonthButton?.addEventListener?.("click", () => {
      shiftWindow(-getScheduleNavigationStepForState(getState()));
    });
    ui.scheduleNextMonthButton?.addEventListener?.("click", () => {
      shiftWindow(getScheduleNavigationStepForState(getState()));
    });
    ui.scheduleTodayButton?.addEventListener?.("click", jumpToToday);
    bindScheduleDateJump(ui.scheduleWorkspace, {
      getDate: () => ensureState()?.selectedDate,
      onSelect: (dateValue) => {
        selectDate(dateValue, {
          plannerWindowMonths: getPlannerVisibleMonthCount(),
          scrollIntoView: true,
        });
        if (viewState.weekOpen) ui.scheduleWeek.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        else focusPlannerDate(dateValue);
      },
    });
    ui.schedulePlannerGrid?.addEventListener?.("click", handlePlannerClick);
    ui.schedulePlannerGrid?.addEventListener?.("dblclick", handlePlannerDblClick);
    ui.schedulePlannerGrid?.addEventListener?.("submit", handlePlannerSubmit);
    ui.schedulePlannerGrid?.addEventListener?.("keydown", handlePlannerKeydown);
    ui.schedulePlannerGrid?.addEventListener?.("contextmenu", handlePlannerContextMenu);
    ui.schedulePlannerGrid?.addEventListener?.("dragstart", handlePlannerDragStart);
    ui.schedulePlannerGrid?.addEventListener?.("dragover", handlePlannerDragOver);
    ui.schedulePlannerGrid?.addEventListener?.("dragleave", handlePlannerDragLeave);
    ui.schedulePlannerGrid?.addEventListener?.("drop", handlePlannerDrop);
    ui.schedulePlannerGrid?.addEventListener?.("dragend", handlePlannerDragEnd);
    ui.schedulePlannerGrid?.addEventListener?.("pointerdown", handlePlannerPointerDown);
    ui.schedulePlannerGrid?.addEventListener?.("pointermove", handlePlannerPointerMove);
    ui.schedulePlannerGrid?.addEventListener?.("pointerup", handlePlannerPointerUp);
    ui.schedulePlannerGrid?.addEventListener?.("pointercancel", handlePlannerPointerCancel);
    bindPlannerDragKeys(doc, {
      active: () => viewState.plannerPointerDrag?.dragging && !viewState.plannerPointerDrag.cancelled,
      changeMode: setPlannerEventDragMode,
      cancel: () => stopPlannerEventDragVisual({ cancelled: true }),
    });
    win.addEventListener?.("blur", handlePlannerPointerCancel);
    bindSchedulePlannerDateDrag(ui.schedulePlannerGrid, {
      doc, win,
      canSelect: () => isPlannerActive() && canEdit() && !viewState.plannerMenu && !viewState.plannerNoteDate,
      isMoveStart: isPlannerGroupDrag,
      onMoveStart: startPlannerGroupDrag,
      onStart: flushPlannerSingleClick,
      onFinish: finishPlannerDateDrag,
    });
    ui.scheduleDayCard?.addEventListener?.("click", handleDayCardClick);
    ui.scheduleEventList?.addEventListener?.("click", handleEventListClick);
    ui.scheduleCopyDayButton?.addEventListener?.("click", copySelectedDay);
    ui.schedulePasteDayButton?.addEventListener?.("click", pasteClipboardToSelectedDay);
    ui.scheduleEventCancelButton?.addEventListener?.("click", () => clearEventEditor({ returnToView: true }));
    ui.scheduleEventForm?.addEventListener?.("submit", submitEventForm);
    doc?.addEventListener?.("keydown", handleDocumentKeydown);
    doc?.addEventListener?.("click", handleDocumentClick);
    doc?.addEventListener?.("copy", handleDocumentCopy);
    doc?.addEventListener?.("cut", handleDocumentCopy);
    doc?.addEventListener?.("paste", handleDocumentPaste);
    win?.addEventListener?.("resize", handleScheduleResize);
    win?.addEventListener?.("beforeunload", (event) => {
      if (!viewState.hasUnsavedLocalChanges) return;
      event.preventDefault?.();
      event.returnValue = "";
    });
  }

  const {
    canUndoFromNotice, captureScheduleUndo, dismissScheduleNotice, renderScheduleNoticePortal,
    setScheduleNotice, undoLastScheduleChange, updateSyncStatus,
  } = createScheduleNotices({
    canEdit, doc, getState, options, plannerDateSelection, plannerSelection, render, scheduleNoticeDurationMs,
    viewState, win, writeState,
  });
  const {
    clearPlannerLayoutSync, getExpectedPlannerVisibleMonthCount, handleScheduleResize,
    schedulePlannerLayoutSync,
  } = createScheduleLayout({
    getPlannerVisibleMonthCount, getState, isPlannerActive, render, renderer, ui, viewState, win,
  });
  const {
    clearPlannerClickTimer, flushPlannerSingleClick, schedulePlannerSingleClick, suppressNextPlannerClick,
  } = createScheduleClickTimers({ viewState, win });
  const {
    closePlannerMenu, focusPlannerChip, focusPlannerDate, focusPlannerOtherEditor, getPlannerGridElement,
    handleNoteClick, handleNoteKeydown, handleNoteSubmit, openPlannerMenu, openPlannerNote,
  } = createScheduleNoteActions({
    canEdit, captureScheduleUndo, clearPlannerClickTimer, confirmScheduleAction, doc, formatNoticeDate,
    getClosest, getState, plannerDateSelection, plannerSelection, render, setScheduleNotice, ui, viewState,
    win, writeState,
  });
  const {
    captureSelection, copyEvent, copySelectedDay, pasteClipboardToDate, pasteClipboardToSelectedDay,
    removeEvent, removePlannerEvent, removeSelectedPlannerDays, removeSelectedPlannerEvents,
  } = createScheduleClipboard({
    canEdit, captureScheduleUndo, closePlannerMenu, confirmScheduleAction, focusPlannerChip, focusPlannerDate,
    formatBatchDayCount, formatNoticeDate, formatPlanCount, getEventsForDate, getPlannerTargetDates,
    getSelectedPlannerEvents, getState, isDayEditing, plannerDateSelection, plannerSelection, render,
    renderScheduleNoticePortal, setScheduleNotice, viewState, writeState,
  });
  const {
    finishPlannerDateDrag, isPlannerGroupDrag, jumpToToday, selectDate, selectPlannerDay, shiftWindow,
    startPlannerGroupDrag,
  } = createScheduleDateNavigation({
    canEdit, clearPlannerClickTimer, ensureState, flushPlannerSingleClick, focusPlannerDate, getClosest,
    getEventsForDate, getPlannerVisibleMonthCount, getState, pasteClipboardToDate, plannerDateSelection,
    plannerSelection, render, suppressNextPlannerClick, ui, viewState, win, writeState,
  });
  const {
    addPlannerEvent, clearEventEditor, handleDayCardClick, handleEventListClick, savePlannerEvent,
    selectPlannerEvent, startEditingEvent, startPlannerDateInlineAdd, startPlannerInlineEdit, submitEventForm,
  } = createScheduleEventEditor({
    canEdit, captureScheduleUndo, closePlannerMenu, confirmScheduleAction, focusPlannerDate,
    formatBatchDayCount, formatNoticeDate, getClosest, getPlannerGridElement, getPlannerTargetDates,
    getPlannerWindowSnapshot, getState, inferScheduleTypeFromPlannerTitle, isDayEditing, openPlannerMenu,
    options, plannerDateSelection, plannerSelection, removeEvent, render, restorePlannerWindow,
    setScheduleNotice, ui, viewState, win, writeState,
  });
  const {
    handlePlannerContextMenu, handlePlannerDragEnd, handlePlannerDragLeave, handlePlannerDragOver,
    handlePlannerDragStart, handlePlannerDrop, handlePlannerPointerCancel, handlePlannerPointerDown,
    handlePlannerPointerMove, handlePlannerPointerUp, reorderPlannerEvent, setPlannerEventDragMode,
    stopPlannerEventDragVisual,
  } = createScheduleDragHandlers({
    canEdit, captureScheduleUndo, clearPlannerClickTimer, confirmScheduleAction, doc, focusPlannerChip,
    formatNoticeDate, getClosest, getSelectedPlannerEvents, getState, isPlannerActive, isPlannerGroupDrag,
    openPlannerMenu, pasteClipboardToDate, plannerDateSelection, plannerSelection, render, setScheduleNotice,
    suppressNextPlannerClick, ui, viewState, writeState,
  });
  const {
    handleDocumentClick, handleDocumentCopy, handleDocumentKeydown, handleDocumentPaste, handlePlannerClick,
    handlePlannerDblClick, handlePlannerKeydown, handlePlannerSubmit,
  } = createSchedulePlannerEvents({
    addPlannerEvent, canEdit, canUndoFromNotice, captureSelection, clearPlannerClickTimer, closePlannerMenu,
    dismissScheduleNotice, doc, flushPlannerSingleClick, focusPlannerDate, focusPlannerOtherEditor,
    getClosest, getEventsForDate, getPlannerQuickAction, getState, handleNoteClick, handleNoteKeydown,
    handleNoteSubmit, isEditableKeyboardTarget, isPlannerActive, openPlannerMenu, options,
    pasteClipboardToDate, pasteClipboardToSelectedDay, plannerDateSelection, plannerSelection,
    removePlannerEvent, removeSelectedPlannerDays, removeSelectedPlannerEvents, render, reorderPlannerEvent,
    savePlannerEvent, schedulePlannerSingleClick, selectPlannerDay, selectPlannerEvent, setScheduleNotice,
    startPlannerDateInlineAdd, startPlannerInlineEdit, undoLastScheduleChange, viewState,
  });

  return Object.freeze({
    bind,
    clearEventEditor,
    copyEvent,
    copySelectedDay,
    getUiState: () => ({
      syncStatus: viewState.scheduleSyncNotice ? { ...viewState.scheduleSyncNotice } : null,
      clipboard: viewState.clipboard,
      editingEventId: viewState.editingEventId,
      plannerNoteDate: viewState.plannerNoteDate,
      selectedPlannerEventId: plannerSelection.primary(),
      selectedPlannerEventIds: plannerSelection.values(),
      dayPanelMode: viewState.dayPanelMode,
    }),
    handleDocumentKeydown,
    isDayEditing,
    pasteClipboardToSelectedDay,
    render,
    selectDate,
    startEditingEvent,
    updateSyncStatus,
  });
}
