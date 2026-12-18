import {
  createScheduleDaysClipboard,
  createScheduleEventClipboard,
  createScheduleEventsClipboard,
  getScheduleClipboardReplacementCount,
  getScheduleClipboardText,
  getScheduleEventMoveConflict,
  getScheduleEventUpsertConflict,
  getScheduleEventsReorderedWithinDay,
  getScheduleNavigationStepForState,
  getSchedulePasteTargets,
  moveScheduleEventToDate,
  pasteScheduleClipboard,
  removeScheduleEventsById,
  selectScheduleStateDate,
  setScheduleDayNote,
  shiftScheduleStateWindow,
  startScheduleEventEdit,
  upsertScheduleEventFromValues,
} from "./schedule-actions.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { asScheduleCut, prepareScheduleMove } from "./schedule-cut.mjs";
import { bindScheduleDateJump } from "./schedule-date-jump.mjs";
import { bindPlannerDragKeys, bindSchedulePlannerDateDrag, positionPlannerDragGhost } from "./schedule-planner-date-drag.mjs";
import { createScheduleWorkspaceRenderer } from "./schedule-renderer.mjs";
import { shiftScheduleWeek } from "./schedule-week.mjs";
import { bindScheduleAgenda } from "./schedule-agenda.mjs";
import { createScheduleEventSelection } from "./schedule-selection.mjs";
import { cloneScheduleState, formatScheduleDateValue, parseScheduleDateValue } from "./schedule-state.mjs";

const scheduleNoticeDurationMs = 6000;

function defaultIsEditableKeyboardTarget(target) {
  const element = typeof Element !== "undefined" && target instanceof Element ? target : null;
  if (!element) {
    return false;
  }
  return Boolean(element.closest("input, textarea, select, [contenteditable='true']"));
}

function noop() {}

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
  ui.scheduleModes = ui.scheduleWorkspace?.querySelectorAll?.("[data-schedule-mode]") || [];
  // View choice is local to the workspace. Synced planning data always uses planner mode.
  let weekOpen = false;
  const renderer = options.renderer || createScheduleWorkspaceRenderer(options.rendererOptions);
  const confirmAction =
    typeof options.confirmAction === "function"
      ? options.confirmAction
      : (config) => confirmPlatformAction({ win, ...config });
  const isEditableKeyboardTarget =
    typeof options.isEditableKeyboardTarget === "function"
      ? options.isEditableKeyboardTarget
      : defaultIsEditableKeyboardTarget;

  let clipboard = null;
  let editingEventId = "";
  let plannerEditingEventId = "";
  let plannerEditingDate = "";
  const plannerSelection = createScheduleEventSelection();
  const plannerDateSelection = createScheduleEventSelection();
  let plannerNoteDate = "";
  let plannerNoteAnchor = null;
  let plannerMenu = null;
  let scheduleNotice = null;
  let scheduleNoticeTimer = 0;
  let undoSnapshot = null;
  let draggedPlannerEventId = "";
  let plannerPointerDrag = null;
  let plannerDragGhost = null;
  let suppressPlannerClick = false;
  let plannerResizeTimer = 0;
  let plannerLayoutSyncFrame = 0;
  let plannerLayoutSyncTimer = 0;
  let plannerClickTimer = 0;
  let pendingPlannerClick = null;
  let dateGridClickTimer = 0;
  let pendingDateGridClick = null;
  let dayPanelMode = "view";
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
        hasUnsavedLocalChanges = result === false;
        if (hasUnsavedLocalChanges) {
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
    return !weekOpen && Boolean(options.isActive?.());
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

  function captureScheduleUndo(label = "Last change") {
    const state = getState();
    undoSnapshot = state
      ? {
          label,
          state: cloneScheduleState(state),
          editingEventId,
          plannerEditingEventId,
          plannerEditingDate,
          selectedPlannerEventIds: plannerSelection.values(),
          selectedPlannerDates: plannerDateSelection.values(),
          dayPanelMode,
        }
      : null;
  }

  function setScheduleNotice(message, options = {}) {
    clearScheduleNoticeTimer();
    if (!message) {
      scheduleNotice = null;
      return;
    }
    scheduleNotice = {
      message,
      tone: options.tone || "success",
      canUndo: Boolean(options.canUndo && undoSnapshot),
    };
  }

  let scheduleSyncNotice = null;
  let hasUnsavedLocalChanges = false;
  function updateSyncStatus(status, message) {
    if (hasUnsavedLocalChanges && status === "saved") return;
    clearScheduleNoticeTimer();
    scheduleSyncNotice = {
      status,
      message: status === "saved" ? "Saved to team" : (message || "Not saved to team"),
    };
    if (options.isActive?.()) renderScheduleNoticePortal();
  }

  function dismissScheduleNotice({ shouldRender = true } = {}) {
    clearScheduleNoticeTimer();
    scheduleNotice = null;
    if (scheduleSyncNotice?.status === "saved") scheduleSyncNotice = null;
    if (shouldRender) {
      render();
    }
  }

  function clearScheduleNoticeTimer() {
    if (scheduleNoticeTimer) win.clearTimeout?.(scheduleNoticeTimer);
    scheduleNoticeTimer = 0;
  }

  function scheduleNoticeDismissal(portal) {
    if (scheduleNoticeTimer || (scheduleSyncNotice && scheduleSyncNotice.status !== "saved")) return;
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
    const notice = scheduleSyncNotice?.status === "issue"
      ? { ...scheduleNotice, message: scheduleSyncNotice.message, tone: "warning" }
      : { ...scheduleNotice, message: [scheduleNotice?.message, scheduleSyncNotice?.message].filter(Boolean).join(" · ") };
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

    if (notice.canUndo && !weekOpen) {
      const undoButton = doc.createElement?.("button");
      if (undoButton) {
        undoButton.type = "button";
        undoButton.dataset.scheduleUndo = "true";
        undoButton.textContent = "Undo";
        portal.append?.(undoButton);
      }
    }

    const closeButton = doc.createElement?.("button");
    if (closeButton && (!scheduleSyncNotice || scheduleSyncNotice.status === "saved")) {
      closeButton.type = "button";
      closeButton.dataset.scheduleDismissNotice = "true";
      closeButton.setAttribute("aria-label", "Dismiss notification");
      closeButton.textContent = "×";
      portal.append?.(closeButton);
    }
    scheduleNoticeDismissal(portal);
  }

  function undoLastScheduleChange() {
    const state = getState();
    if (!state || !undoSnapshot?.state) {
      return false;
    }
    Object.assign(state, cloneScheduleState(undoSnapshot.state));
    editingEventId = undoSnapshot.editingEventId || "";
    plannerEditingEventId = undoSnapshot.plannerEditingEventId || "";
    plannerEditingDate = undoSnapshot.plannerEditingDate || "";
    plannerSelection.restore(undoSnapshot.selectedPlannerEventIds || []);
    plannerDateSelection.restore(undoSnapshot.selectedPlannerDates || []);
    plannerNoteDate = "";
    plannerNoteAnchor = null;
    plannerMenu = null;
    dayPanelMode = undoSnapshot.dayPanelMode || "view";
    undoSnapshot = null;
    setScheduleNotice("Undone", { tone: "neutral" });
    writeState();
    render();
    return true;
  }

  function clearPlannerLayoutSync() {
    if (plannerLayoutSyncFrame) {
      win.cancelAnimationFrame?.(plannerLayoutSyncFrame);
      plannerLayoutSyncFrame = 0;
    }
    if (plannerLayoutSyncTimer) {
      win.clearTimeout?.(plannerLayoutSyncTimer);
      plannerLayoutSyncTimer = 0;
    }
  }

  function getPlannerLayoutWidth() {
    const grid = ui.schedulePlannerGrid;
    return (
      Number(grid?.clientWidth) ||
      Number(grid?.parentElement?.clientWidth) ||
      Number(ui.scheduleWorkspace?.clientWidth) ||
      0
    );
  }

  function getExpectedPlannerVisibleMonthCount() {
    const layoutWidth = getPlannerLayoutWidth();
    if (!layoutWidth || typeof renderer.getPlannerMonthCountForWidth !== "function") {
      return getPlannerVisibleMonthCount();
    }
    return renderer.getPlannerMonthCountForWidth(layoutWidth);
  }

  function runPlannerLayoutSync() {
    plannerLayoutSyncFrame = 0;
    plannerLayoutSyncTimer = 0;
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner" || plannerNoteDate || plannerMenu) {
      return;
    }
    if (getExpectedPlannerVisibleMonthCount() !== getPlannerVisibleMonthCount()) {
      render();
    }
  }

  function schedulePlannerLayoutSync() {
    clearPlannerLayoutSync();
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner") {
      return;
    }
    if (typeof win.requestAnimationFrame === "function") {
      plannerLayoutSyncFrame = win.requestAnimationFrame(() => {
        plannerLayoutSyncFrame = 0;
        plannerLayoutSyncFrame =
          typeof win.requestAnimationFrame === "function"
            ? win.requestAnimationFrame(runPlannerLayoutSync)
            : 0;
        if (!plannerLayoutSyncFrame) {
          runPlannerLayoutSync();
        }
      });
      return;
    }
    plannerLayoutSyncTimer = win.setTimeout?.(runPlannerLayoutSync, 0) || 0;
    if (!plannerLayoutSyncTimer) {
      runPlannerLayoutSync();
    }
  }

  function render() {
    const state = ensureState();
    const canEditWorkspace = canEdit();

    if (typeof options.prepareRender === "function") {
      options.prepareRender();
    }
    if (!canEditWorkspace) {
      clipboard = null;
      editingEventId = "";
      dayPanelMode = "view";
      plannerSelection.clear();
      plannerDateSelection.clear();
    }
    plannerSelection.retain((state?.events || []).map((event) => event.id));

    renderer.renderWorkspace({
      ui,
      state,
      weekOpen,
      weekSources: weekOpen ? options.getWeekSources?.() : null,
      teamIdentity: options.getTeamIdentity?.(),
      clipboard,
      editingEventId,
      plannerEditingEventId,
      plannerEditingDate,
      selectedPlannerEventId: plannerSelection.primary(),
      selectedPlannerEventIds: plannerSelection.values(),
      selectedPlannerDates: new Set(plannerDateSelection.values()),
      cutDates: clipboard?.cut && clipboard.days ? new Set(clipboard.days.map((day) => day.date)) : null,
      cutEventIds: clipboard?.cut && clipboard.events ? new Set(clipboard.events.map((event) => event.id)) : null,
      plannerNoteDate,
      plannerNoteAnchor,
      plannerMenu,
      plannerQuickActions,
      dayPanelMode,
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
    renderScheduleNoticePortal(state);
    schedulePlannerLayoutSync();
  }

  function scrollDateIntoView(dateValue) {
    const state = getState();
    const root = ui.schedulePlannerGrid;
    if (weekOpen || !root || !dateValue) {
      return;
    }
    const prefersReducedMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const run = () => {
      root.querySelector?.(`[data-schedule-date="${dateValue}"]`)?.scrollIntoView?.({
        block: "center",
        inline: "nearest",
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    };

    if (typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(run);
      return;
    }
    run();
  }

  function shiftWindow(delta) {
    const state = ensureState();
    if (!state) {
      return;
    }
    if (weekOpen) {
      selectDate(shiftScheduleWeek(state.selectedDate, delta), { plannerWindowMonths: getPlannerVisibleMonthCount() });
      return;
    }
    clearPlannerClickTimer();
    plannerDateSelection.clear();
    shiftScheduleStateWindow(state, delta);
    writeState({ syncCentral: false });
    render();
  }

  function selectDate(dateValue, selectOptions = {}) {
    const state = ensureState();
    if (!state) {
      return;
    }
    dayPanelMode = "view";
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    clearPlannerClickTimer();
    if (selectOptions.selectPlannerDay && canEdit()) {
      plannerDateSelection.replace(dateValue);
    } else if (!selectOptions.preservePlannerDates) {
      plannerDateSelection.clear();
    }
    plannerNoteDate = "";
    plannerMenu = null;
    draggedPlannerEventId = "";
    selectScheduleStateDate(state, dateValue, selectOptions);
    writeState({ syncCentral: false });
    render();
    if (selectOptions.scrollIntoView) {
      scrollDateIntoView(state.selectedDate);
    }
  }

  function selectPlannerDay(dateValue, toggle) {
    if (toggle && canEdit()) {
      flushPlannerSingleClick();
      plannerDateSelection.toggle(dateValue);
      selectDate(plannerDateSelection.primary() || dateValue, {
        preservePlannerDates: true,
        plannerWindowMonths: getPlannerVisibleMonthCount(),
      });
    } else {
      selectDate(dateValue, {
        selectPlannerDay: true,
        plannerWindowMonths: getPlannerVisibleMonthCount(),
      });
    }
    focusPlannerDate(dateValue);
  }

  function isPlannerGroupDrag(event) {
    if (event.pointerType === "touch" || event.metaKey || event.ctrlKey || event.shiftKey ||
        plannerDateSelection.size() < 2) return false;
    const day = getClosest(event.target, ".schedule-planner-day[data-schedule-date]");
    return day && plannerDateSelection.has(day.dataset.scheduleDate);
  }

  function startPlannerGroupDrag(anchorDate) {
    clearPlannerClickTimer();
    if (plannerDateSelection.size() < 2 || !plannerDateSelection.has(anchorDate)) return null;
    return createScheduleDaysClipboard(plannerDateSelection.values(), getEventsForDate, getState()?.dayNotes);
  }

  function finishPlannerDateDrag(dates, anchorDate, move) {
    suppressNextPlannerClick();
    if (move) {
      if (move.date && move.date !== anchorDate) void pasteClipboardToDate(move.date, move);
      return;
    }
    if (!dates.length) return;
    plannerDateSelection.restore([...plannerDateSelection.values(), ...dates]);
    const dateValue = dates.includes(anchorDate) ? anchorDate : dates[0];
    selectDate(dateValue, {
      preservePlannerDates: true,
      plannerWindowMonths: getPlannerVisibleMonthCount(),
    });
    focusPlannerDate(dateValue);
  }

  function clearPendingDateGridClick() {
    if (dateGridClickTimer) {
      win.clearTimeout?.(dateGridClickTimer);
      dateGridClickTimer = 0;
    }
    pendingDateGridClick = null;
  }

  function rememberDateGridClick(dateValue) {
    clearPendingDateGridClick();
    pendingDateGridClick = {
      dateValue,
      clickedAt: Date.now(),
    };
    dateGridClickTimer =
      win.setTimeout?.(() => {
        dateGridClickTimer = 0;
        pendingDateGridClick = null;
      }, 420) || 0;
  }

  function consumeDateGridDoubleClick(dateValue) {
    if (!pendingDateGridClick || pendingDateGridClick.dateValue !== dateValue) {
      return false;
    }
    if (Date.now() - pendingDateGridClick.clickedAt > 420) {
      clearPendingDateGridClick();
      return false;
    }
    clearPendingDateGridClick();
    return true;
  }

  function focusDayEditor() {
    const run = () => {
      ui.scheduleEventTitle?.focus?.();
      ui.scheduleEventTitle?.select?.();
    };
    if (typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(run);
      return;
    }
    run();
  }

  function openDayEditorForDate(dateValue) {
    const state = ensureState();
    if (!state || !dateValue) {
      return;
    }
    if (!canEdit()) {
      selectDate(dateValue);
      return;
    }
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    draggedPlannerEventId = "";
    selectScheduleStateDate(state, dateValue);
    const dayEvents = getEventsForDate(state.selectedDate);
    editingEventId = dayEvents.length === 1 ? dayEvents[0].id : "";
    dayPanelMode = "edit";
    writeState({ syncCentral: false });
    render();
    focusDayEditor();
  }

  function jumpToToday() {
    selectDate(formatScheduleDateValue(new Date()), {
      keepOverviewWindow: false,
      keepPlannerWindow: false,
      scrollIntoView: true,
    });
  }

  function copyEvent(eventId) {
    const state = getState();
    if (!state || !canEdit()) {
      return;
    }
    const event = state.events.find((item) => item.id === eventId);
    if (!event) {
      return;
    }
    clipboard = createScheduleEventClipboard(event);
    setScheduleNotice(`Copied ${event.title || "plan"}`, { tone: "neutral" });
    render();
  }

  function copySelectedDay() {
    captureSelection({ dayOnly: true });
  }

  function captureSelection({ cut = false, dayOnly = false } = {}) {
    const state = getState();
    if (!state || !canEdit()) return;
    const events = !dayOnly && state.viewMode === "planner" ? getSelectedPlannerEvents(state) : [];
    const dates = getPlannerTargetDates(state.selectedDate);
    let label;
    if (events.length) {
      clipboard = events.length === 1 ? createScheduleEventClipboard(events[0]) : createScheduleEventsClipboard(events);
      label = events.length === 1 ? events[0].title || "plan" : formatPlanCount(events.length);
    } else {
      clipboard = createScheduleDaysClipboard(dates, getEventsForDate, state.dayNotes);
      label = dates.length > 1 ? `${dates.length} days` : "day";
      if (!cut && clipboard?.kind === "day") {
        label = clipboard.note ? "day with note" : formatPlanCount(clipboard.events.length);
      }
    }
    if (cut) clipboard = asScheduleCut(clipboard, state.selectedDate);
    const message = !clipboard ? (cut ? "Nothing to cut" : "Nothing to copy")
      : cut ? `Cut ${label}` : `Copied ${label}`;
    setScheduleNotice(message, { tone: "neutral" });
    render();
  }

  function pasteClipboardToSelectedDay() {
    return pasteClipboardToDate(getState()?.selectedDate);
  }

  function commitPlannerPaste(state, draft, dateValue, changedDays, total, move, dragTargets) {
    const fromMenu = Boolean(plannerMenu);
    const content = dragTargets?.[0]?.content;
    const activityDrag = content?.kind === "event" || content?.kind === "events";
    // A move keeps the original IDs; a copy appends only newly created activities.
    const dropped = activityDrag ? (move ? content.events : draft.events.slice(state.events.length)) : null;
    const batch = !move && !dragTargets && total > 1 && clipboard?.kind === "events";
    const added = batch ? draft.events.length - state.events.length : 0;
    const skipped = batch ? clipboard.events.length * total - added : 0;
    captureScheduleUndo(move ? "Move plans" : "Paste plans");
    state.events = draft.events;
    state.dayNotes = draft.dayNotes;
    if (move || dragTargets || fromMenu) plannerSelection.clear();
    if (dragTargets) {
      if (dropped) {
        plannerDateSelection.clear();
        plannerSelection.restore(dropped.map((event) => event.id));
      } else {
        plannerDateSelection.restore(dragTargets.map(({ date }) => date));
      }
      state.selectedDate = dateValue;
    }
    if (move && (!dragTargets || clipboard?.cut)) clipboard = null;
    plannerMenu = null;
    const destination = total > 1 ? formatBatchDayCount(changedDays, total) : formatNoticeDate(dateValue);
    const action = move ? "Moved" : dragTargets ? "Copied" : "Pasted";
    const count = content?.kind === "events" ? dropped.length : added;
    const plans = count ? ` ${formatPlanCount(count)}` : "";
    const suffix = skipped ? ` (${skipped} skipped)` : "";
    setScheduleNotice(`${action}${plans} to ${destination}${suffix}`, { canUndo: true });
    writeState();
    render();
    if (dropped) focusPlannerChip(plannerSelection.primary());
    else if (move || fromMenu || total > 1) focusPlannerDate(dateValue);
    return true;
  }

  async function pasteClipboardToDate(dateValue, drag = null) {
    const state = getState();
    // Alt can change during the drag. Only turn the snapshot into a cut at drop.
    const copied = drag ? (drag.copy ? drag.source : asScheduleCut(drag.source)) : clipboard;
    if (!state || !canEdit() || !copied || !dateValue) {
      return false;
    }
    const targets = drag?.targets ?? getSchedulePasteTargets(copied, getPlannerTargetDates(dateValue));
    if (!targets.length || copied.cut) {
      const result = copied.cut ? prepareScheduleMove(state, copied, targets)
        : { error: `Select a start date or ${copied.days.length} days to paste` };
      if (result.changedDays) {
        return commitPlannerPaste(state, result.draft, dateValue, result.changedDays, targets.length, true, drag?.targets);
      }
      if (!drag && (result.stale || !result.error)) clipboard = null;
      setScheduleNotice(result.error || "Nothing moved", { tone: "neutral" });
      plannerMenu = null;
      render();
      focusPlannerDate(dateValue);
      return false;
    }
    const appendOnly = targets.length > 1;
    const replacementCount = appendOnly ? 0 : getScheduleClipboardReplacementCount(state, copied, dateValue);
    if (replacementCount) {
      const confirmedEvents = state.events.filter((event) => event.date === dateValue);
      if (!(await confirmScheduleAction({
        title: `Replace plans for ${formatNoticeDate(dateValue)}?`,
        message: `${formatPlanCount(replacementCount)} will be removed before the copied day is pasted. You can undo this change afterwards.`,
        tone: "danger",
        confirmLabel: "Replace plans",
      }))) return false;
      const currentDay = state.events.filter((event) => event.date === dateValue);
      if (currentDay.length !== confirmedEvents.length ||
          currentDay.some((event, index) => event !== confirmedEvents[index])) return false;
    }
    if (state !== getState() || !canEdit()) return false;
    const draft = { ...state, events: [...state.events] };
    let changedDays = 0;
    for (const { date, content } of targets) {
      if (!content) continue;
      const before = draft.events.length;
      pasteScheduleClipboard(draft, content, { date, appendOnly, allowRemoval: replacementCount > 0 });
      if (replacementCount || draft.events.length !== before || draft.dayNotes?.[date] !== state.dayNotes?.[date]) changedDays++;
    }
    if (!changedDays) {
      const batch = copied.kind === "events" && targets.length > 1;
      if (batch || (drag && (copied.kind === "event" || copied.kind === "events"))) {
        const where = batch ? `on all ${targets.length} days` : `for ${formatNoticeDate(dateValue)}`;
        const canUndo = batch && scheduleNotice?.canUndo && undoSnapshot?.label === "Paste plans";
        setScheduleNotice(`Already planned ${where}`, { tone: "neutral", canUndo });
        renderScheduleNoticePortal(state);
      }
      closePlannerMenu({ restoreFocus: true });
      return false;
    }
    return commitPlannerPaste(state, draft, dateValue, changedDays, targets.length, false, drag?.targets);
  }

  function startEditingEvent(eventId) {
    const state = getState();
    if (!state || !canEdit()) {
      return;
    }
    const event = startScheduleEventEdit(state, eventId);
    if (!event) {
      return;
    }
    editingEventId = event.id;
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    dayPanelMode = "edit";
    writeState({ syncCentral: false });
    render();
  }

  function clearEventEditor({ returnToView = false } = {}) {
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    if (returnToView) {
      dayPanelMode = "view";
    }
    ui.scheduleEventForm?.reset?.();
    render();
  }

  function isDayEditing() {
    return dayPanelMode === "edit" && canEdit();
  }

  function toggleDayEditMode() {
    if (!canEdit()) {
      return;
    }
    dayPanelMode = dayPanelMode === "edit" ? "view" : "edit";
    if (dayPanelMode === "view") {
      editingEventId = "";
    }
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    render();
  }

  async function removeScheduleEvents(eventIds, { requireDayEdit = false, dateCount = 0 } = {}) {
    const state = getState();
    if (!state || !canEdit() || (requireDayEdit && !isDayEditing())) {
      return false;
    }
    const ids = new Set(Array.from(eventIds || []).filter(Boolean));
    const removedEvents = state.events.filter((item) => ids.has(item.id));
    if (!removedEvents.length) {
      return false;
    }
    const confirmed = await confirmScheduleAction({
      title: removedEvents.length === 1 ? "Delete plan?" : `Delete ${formatPlanCount(removedEvents.length)}?`,
      message: dateCount > 1
        ? `${formatPlanCount(removedEvents.length)} will be removed from ${dateCount} selected days. Notes will be kept. You can undo this change afterwards.`
        : removedEvents.length === 1
          ? `"${removedEvents[0].title || "Plan"}" will be removed. You can undo this change afterwards.`
          : `${formatPlanCount(removedEvents.length)} will be removed. You can undo this change afterwards.`,
      tone: "danger",
      confirmLabel: removedEvents.length === 1 ? "Delete plan" : "Delete plans",
    });
    if (!confirmed || !canEdit() || state !== getState() ||
        (dateCount > 0 && state.events.filter((item) => ids.has(item.id))
          .some((item) => !removedEvents.includes(item)))) {
      return false;
    }
    captureScheduleUndo(removedEvents.length === 1 ? "Remove plan" : "Remove plans");
    const result = removeScheduleEventsById(state, ids, { allowRemoval: true });
    if (!result.changed) {
      undoSnapshot = null;
      return false;
    }
    if (ids.has(editingEventId)) {
      editingEventId = "";
      dayPanelMode = "view";
    }
    if (ids.has(plannerEditingEventId)) {
      plannerEditingEventId = "";
    }
    plannerSelection.remove(ids);
    plannerEditingDate = "";
    plannerMenu = null;
    setScheduleNotice(
      removedEvents.length === 1 ? `Removed ${removedEvents[0].title || "plan"}` : `Removed ${formatPlanCount(removedEvents.length)}`,
      { canUndo: true }
    );
    writeState();
    render();
    if (dateCount) focusPlannerDate(state.selectedDate);
    return true;
  }

  function removeEvent(eventId) {
    return removeScheduleEvents([eventId], { requireDayEdit: true });
  }

  function removePlannerEvent(eventId) {
    return removeScheduleEvents([eventId]);
  }

  function removeSelectedPlannerEvents() {
    return removeScheduleEvents(plannerSelection.values());
  }

  function removeSelectedPlannerDays() {
    const events = getState()?.events || [];
    const dates = new Set(plannerDateSelection.values());
    const selected = events.filter((event) => dates.has(event.date));
    return removeScheduleEvents(selected.map((event) => event.id), { dateCount: dates.size });
  }

  function focusPlannerEditor(eventId) {
    const run = () => {
      const input = ui.schedulePlannerGrid?.querySelector?.(`[data-schedule-planner-edit-event="${eventId}"] input`);
      input?.focus?.();
      input?.select?.();
    };
    if (typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(run);
      return;
    }
    run();
  }

  function startPlannerInlineEdit(eventId) {
    const state = getState();
    if (!state || !canEdit() || !eventId) {
      return;
    }
    const event = state.events.find((item) => item.id === eventId);
    if (!event) {
      return;
    }
    if (event.type === "other") {
      const date = getPlannerGridElement()?.querySelector?.(`.schedule-planner-date[data-schedule-date="${event.date}"]`);
      const rect = date?.getBoundingClientRect?.();
      openPlannerMenu(event.date, rect ? { x: rect.right, y: rect.top } : null, event);
      return;
    }
    editingEventId = "";
    plannerEditingEventId = event.id;
    plannerEditingDate = "";
    plannerDateSelection.clear();
    plannerSelection.replace(event.id);
    plannerNoteDate = "";
    plannerMenu = null;
    dayPanelMode = "view";
    state.selectedDate = event.date;
    writeState({ syncCentral: false });
    render();
    focusPlannerEditor(event.id);
  }

  function focusPlannerDateEditor(dateValue) {
    const run = () => {
      const input = ui.schedulePlannerGrid?.querySelector?.(`[data-schedule-planner-add-date="${dateValue}"] input`);
      input?.focus?.();
    };
    if (typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(run);
      return;
    }
    run();
  }

  function startPlannerDateInlineAdd(dateValue) {
    const state = getState();
    if (!state || !canEdit() || !dateValue) {
      return;
    }
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = dateValue;
    plannerDateSelection.clear();
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    dayPanelMode = "view";
    state.selectedDate = dateValue;
    writeState({ syncCentral: false });
    render();
    focusPlannerDateEditor(dateValue);
  }

  async function confirmDuplicateUpsert(state, values, eventId) {
    const conflict = getScheduleEventUpsertConflict(state, values, eventId);
    if (!conflict) {
      return { confirmed: true, conflict: null };
    }
    const confirmed = await confirmScheduleAction({
      title: "Merge duplicate plans?",
      message: `An identical plan already exists on ${formatNoticeDate(conflict.candidate.date)}. Saving this edit will remove "${conflict.event.title || "Plan"}" and keep the existing plan.`,
      tone: "danger",
      confirmLabel: "Merge plans",
    });
    return { confirmed, conflict };
  }

  async function savePlannerEvent(eventId, title, color) {
    const state = getState();
    const event = state?.events?.find?.((item) => item.id === eventId);
    const cleanTitle = String(title || "").trim();
    if (!state || !event || !canEdit() || !cleanTitle) {
      return false;
    }
    const values = {
      date: event.date,
      time: event.time,
      type: event.type === "other" ? "other" : inferScheduleTypeFromPlannerTitle(cleanTitle, event.type),
      title: cleanTitle,
      note: event.note,
      color,
    };
    const duplicateCheck = await confirmDuplicateUpsert(state, values, event.id);
    if (!duplicateCheck.confirmed) {
      return false;
    }
    const plannerWindow = getPlannerWindowSnapshot(state);
    captureScheduleUndo("Edit plan");
    const result = upsertScheduleEventFromValues(
      state,
      values,
      event.id,
      { allowDuplicateRemoval: Boolean(duplicateCheck.conflict) }
    );
    if (!result.changed) {
      undoSnapshot = null;
      return false;
    }
    restorePlannerWindow(state, plannerWindow);
    plannerEditingEventId = "";
    plannerEditingDate = "";
    editingEventId = "";
    plannerSelection.replace(duplicateCheck.conflict?.duplicateEvent.id || event.id);
    plannerNoteDate = "";
    plannerMenu = null;
    dayPanelMode = "view";
    setScheduleNotice(`Updated ${cleanTitle}`, { canUndo: true });
    writeState();
    render();
    return true;
  }

  function addPlannerEvent(dateValue, title, { type, color, quick = false } = {}) {
    const state = getState();
    const cleanTitle = String(title || "").trim();
    if (!state || !canEdit() || !dateValue || !cleanTitle) {
      return false;
    }
    const dates = quick ? getPlannerTargetDates(dateValue) : [dateValue];
    const draft = { ...state, events: [...state.events] };
    for (const date of dates) {
      upsertScheduleEventFromValues(draft, {
        date,
        time: "",
        type: type || inferScheduleTypeFromPlannerTitle(cleanTitle, "training"),
        title: cleanTitle,
        note: "",
        color,
      }, "", { appendToPlannerDay: quick });
    }
    const addedDays = draft.events.length - state.events.length;
    if (!addedDays) {
      if (quick) closePlannerMenu({ restoreFocus: true });
      else {
        plannerEditingDate = "";
        render();
        focusPlannerDate(dateValue);
      }
      return false;
    }
    captureScheduleUndo("Add plan");
    state.events = draft.events;
    state.selectedDate = dateValue;
    dayPanelMode = "view";
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerNoteDate = "";
    plannerMenu = null;
    const destination = dates.length > 1
      ? ` to ${formatBatchDayCount(addedDays, dates.length)}`
      : quick ? ` to ${formatNoticeDate(dateValue)}` : "";
    setScheduleNotice(`Added ${cleanTitle}${destination}`, { canUndo: true });
    writeState();
    render();
    return true;
  }

  function selectPlannerEvent(eventId, { toggle = false } = {}) {
    const state = getState();
    if (!state || !eventId) {
      return;
    }
    const event = state.events.find((item) => item.id === eventId);
    if (!event) {
      return;
    }
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerDateSelection.clear();
    if (toggle) {
      plannerSelection.toggle(event.id);
    } else {
      plannerSelection.replace(event.id);
    }
    plannerNoteDate = "";
    plannerMenu = null;
    dayPanelMode = "view";
    state.selectedDate = event.date;
    writeState({ syncCentral: false });
    render();
  }

  function clearPlannerClickTimer() {
    if (plannerClickTimer) {
      win.clearTimeout?.(plannerClickTimer);
      plannerClickTimer = 0;
    }
    pendingPlannerClick = null;
  }

  function flushPlannerSingleClick() {
    if (!pendingPlannerClick) {
      return;
    }
    const action = pendingPlannerClick.action;
    clearPlannerClickTimer();
    action();
  }

  function schedulePlannerSingleClick(action, key = "") {
    if (pendingPlannerClick && pendingPlannerClick.key !== key) {
      flushPlannerSingleClick();
    } else {
      clearPlannerClickTimer();
    }
    pendingPlannerClick = { action, key };
    plannerClickTimer = win.setTimeout?.(() => {
      plannerClickTimer = 0;
      pendingPlannerClick = null;
      action();
    }, 180) || 0;
    if (!plannerClickTimer) {
      pendingPlannerClick = null;
      action();
    }
  }

  function focusPlannerNoteEditor(dateValue) {
    const run = () => {
      const input = ui.schedulePlannerGrid?.querySelector?.(`[data-schedule-day-note="${dateValue}"]`);
      input?.focus?.();
      input?.select?.();
    };
    if (typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(run);
      return;
    }
    run();
  }

  function getPlannerGridElement() {
    if (!ui.schedulePlannerGrid?.isConnected) {
      ui.schedulePlannerGrid = doc?.getElementById?.("schedulePlannerGrid") || ui.schedulePlannerGrid || null;
    }
    return ui.schedulePlannerGrid || doc?.getElementById?.("schedulePlannerGrid") || null;
  }

  function getPlannerNoteAnchor(point = null) {
    if (!point) {
      return null;
    }

    const rawX = Number(point.x ?? point.clientX);
    const rawY = Number(point.y ?? point.clientY);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
      return null;
    }

    const viewportWidth = Number(win.innerWidth) || 0;
    const viewportHeight = Number(win.innerHeight) || 0;
    if (!viewportWidth || !viewportHeight) {
      return {
        x: Math.max(12, Math.round(rawX - 12)),
        y: Math.max(72, Math.round(rawY - 12)),
      };
    }

    const margin = 16;
    const overlayWidth = Math.min(344, Math.max(288, viewportWidth - margin * 2));
    const overlayHeight = Math.min(280, Math.max(252, viewportHeight - margin * 2));
    const minLeft = margin;
    const minTop = Math.min(72, Math.max(margin, viewportHeight - overlayHeight - margin));
    const maxLeft = Math.max(minLeft, viewportWidth - overlayWidth - margin);
    const maxTop = Math.max(minTop, viewportHeight - overlayHeight - margin);
    const opensLeft = rawX > viewportWidth - overlayWidth - margin;
    const opensUp = rawY > viewportHeight - overlayHeight - margin;
    const preferredLeft = opensLeft ? rawX - overlayWidth + 18 : rawX + 12;
    const preferredTop = opensUp ? rawY - overlayHeight + 28 : rawY - 16;
    const left = Math.min(Math.max(minLeft, preferredLeft), maxLeft);
    const top = Math.min(Math.max(minTop, preferredTop), maxTop);
    const arrowX = Math.min(Math.max(18, rawX - left), overlayWidth - 22);
    const frame = getPlannerGridElement()?.closest?.(".schedule-board-card")?.getBoundingClientRect?.();
    const frameLeft = Number.isFinite(frame?.left) ? frame.left : 0;
    const frameTop = Number.isFinite(frame?.top) ? frame.top : 0;

    return {
      arrowX: Math.round(arrowX),
      x: Math.round(Math.max(0, left - frameLeft)),
      y: Math.round(Math.max(0, top - frameTop)),
    };
  }

  function getPlannerMenuAnchor(point = null) {
    if (!point) {
      return null;
    }

    const rawX = Number(point.x ?? point.clientX);
    const rawY = Number(point.y ?? point.clientY);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
      return null;
    }

    const viewportWidth = Number(win.innerWidth) || 0;
    const viewportHeight = Number(win.innerHeight) || 0;
    if (!viewportWidth || !viewportHeight) {
      return { x: Math.max(12, Math.round(rawX)), y: Math.max(72, Math.round(rawY)) };
    }

    const margin = 12;
    const gap = 8;
    // Match the menu's CSS size limits, including on short screens.
    const overlayWidth = Math.min(216, viewportWidth - margin * 2);
    const overlayHeight = Math.min(plannerDateSelection.size() > 1 ? 352 : 320, viewportHeight - margin * 2);
    const left = rawX + overlayWidth + gap + margin <= viewportWidth ? rawX + gap : rawX - overlayWidth - gap;
    const top = rawY + overlayHeight + gap + margin <= viewportHeight ? rawY + gap : rawY - overlayHeight - gap;
    return {
      x: Math.round(Math.min(Math.max(margin, left), viewportWidth - overlayWidth - margin)),
      y: Math.round(Math.min(Math.max(margin, top), viewportHeight - overlayHeight - margin)),
    };
  }

  function focusPlannerDate(dateValue) {
    getPlannerGridElement()?.querySelector?.(`.schedule-planner-date[data-schedule-date="${dateValue}"]`)
      ?.focus?.({ preventScroll: true });
  }

  function closePlannerMenu({ shouldRender = true, restoreFocus = false } = {}) {
    if (!plannerMenu) {
      return;
    }
    const { dateValue } = plannerMenu;
    plannerMenu = null;
    if (shouldRender) {
      render();
      if (restoreFocus) focusPlannerDate(dateValue);
    }
  }

  function focusPlannerOtherEditor() {
    getPlannerGridElement()?.querySelector?.(".schedule-planner-other-editor [name='plannerTitle']")
      ?.focus?.({ preventScroll: true });
  }

  function openPlannerMenu(dateValue, anchor = null, other = null) {
    const state = getState();
    if (!state || !dateValue || !canEdit()) {
      return;
    }
    clearPlannerClickTimer();
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    if (other || !plannerDateSelection.has(dateValue)) plannerDateSelection.clear();
    plannerNoteDate = "";
    plannerNoteAnchor = null;
    plannerMenu = {
      dateValue,
      anchor: getPlannerMenuAnchor(anchor),
      other,
    };
    dayPanelMode = "view";
    state.selectedDate = dateValue;
    writeState({ syncCentral: false });
    render();
    if (other) {
      focusPlannerOtherEditor();
    } else {
      getPlannerGridElement()?.querySelector?.('.schedule-planner-context-menu [role="menuitem"]:enabled')
        ?.focus?.({ preventScroll: true });
    }
  }

  function openPlannerNote(dateValue, anchor = null) {
    const state = getState();
    if (!state || !dateValue) {
      return;
    }
    clearPlannerClickTimer();
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerSelection.clear();
    plannerDateSelection.clear();
    plannerNoteDate = dateValue;
    plannerNoteAnchor = getPlannerNoteAnchor(anchor);
    plannerMenu = null;
    dayPanelMode = "view";
    state.selectedDate = dateValue;
    writeState({ syncCentral: false });
    render();
    focusPlannerNoteEditor(dateValue);
  }

  function closePlannerNote() {
    if (!plannerNoteDate) {
      return;
    }
    plannerNoteDate = "";
    plannerNoteAnchor = null;
    render();
  }

  async function savePlannerNote(dateValue, note) {
    const state = getState();
    if (!state || !canEdit() || !dateValue) {
      return false;
    }
    const normalizedNote = String(note ?? "").replace(/\r\n?/g, "\n").trim();
    const removesExistingNote = Boolean(state.dayNotes?.[dateValue]) && !normalizedNote;
    if (
      removesExistingNote &&
      !(await confirmScheduleAction({
        title: "Clear note?",
        message: `The note for ${formatNoticeDate(dateValue)} will be removed. You can undo this change afterwards.`,
        tone: "danger",
        confirmLabel: "Clear note",
      }))
    ) {
      return false;
    }
    captureScheduleUndo("Edit note");
    const changed = setScheduleDayNote(state, dateValue, normalizedNote, {
      allowRemoval: removesExistingNote,
    });
    plannerNoteDate = "";
    plannerNoteAnchor = null;
    plannerMenu = null;
    if (changed) {
      setScheduleNotice(
        normalizedNote ? `Saved note for ${formatNoticeDate(dateValue)}` : `Cleared note for ${formatNoticeDate(dateValue)}`,
        { canUndo: true }
      );
      writeState();
    } else {
      undoSnapshot = null;
    }
    render();
    return changed;
  }

  function clearPlannerNote(dateValue) {
    return savePlannerNote(dateValue, "");
  }

  async function dropPlannerEventOnDate(eventId, dateValue, copy, group) {
    const state = getState();
    if (!state || !isPlannerActive() || !canEdit() || !eventId || !dateValue) {
      return false;
    }
    if (group) {
      // Only combine the selected chips; keep activities already on the target in place.
      const events = group.events.filter((event) => event.date !== dateValue);
      if (!events.length) return false;
      const source = { ...group, events };
      return pasteClipboardToDate(dateValue, { source, copy, targets: getSchedulePasteTargets(source, [dateValue]) });
    }
    if (copy) {
      const original = state.events.find((item) => item.id === eventId);
      if (!original || original.date === dateValue) return false;
      const source = createScheduleEventClipboard(original);
      return pasteClipboardToDate(dateValue, { source, copy: true, targets: getSchedulePasteTargets(source, [dateValue]) });
    }
    const conflict = getScheduleEventMoveConflict(state, eventId, dateValue);
    if (
      conflict &&
      !(await confirmScheduleAction({
        title: "Merge duplicate plans?",
        message: `An identical plan already exists on ${formatNoticeDate(conflict.targetDate)}. Moving "${conflict.event.title || "Plan"}" will remove the moved copy and keep the existing plan.`,
        tone: "danger",
        confirmLabel: "Merge plans",
      }))
    ) {
      return false;
    }
    captureScheduleUndo("Move plan");
    const result = moveScheduleEventToDate(state, eventId, dateValue, {
      allowDuplicateRemoval: Boolean(conflict),
    });
    editingEventId = "";
    plannerEditingEventId = "";
    plannerEditingDate = "";
    plannerNoteDate = "";
    plannerMenu = null;
    plannerSelection.replace(result.eventId || eventId);
    dayPanelMode = "view";
    if (result.changed) {
      plannerDateSelection.clear();
      setScheduleNotice(`Moved to ${formatNoticeDate(dateValue)}`, { canUndo: true });
      writeState();
    } else {
      undoSnapshot = null;
      writeState({ syncCentral: false });
    }
    render();
    return result.changed;
  }

  function clearPlannerDropTargets() {
    ui.schedulePlannerGrid?.querySelectorAll?.(".is-drop-target, .is-drop-blocked")?.forEach?.((element) => {
      element.classList.remove("is-drop-target", "is-drop-blocked");
    });
    ui.schedulePlannerGrid?.querySelector?.("[data-planner-insert]")?.removeAttribute("data-planner-insert");
  }

  function reorderPlannerEvent(eventId, targetId, after) {
    const state = getState();
    if (!state || !canEdit()) return false;
    const events = getScheduleEventsReorderedWithinDay(state.events, eventId, targetId, after);
    if (!events) return false;

    captureScheduleUndo("Reorder plans");
    state.events = events;
    state.selectedDate = events.find((event) => event.id === eventId).date;
    plannerDateSelection.clear();
    plannerSelection.replace(eventId);
    setScheduleNotice("Updated activity order", { canUndo: true });
    writeState();
    render();
    focusPlannerChip(eventId);
    return true;
  }

  function focusPlannerChip(eventId) {
    Array.from(getPlannerGridElement()?.querySelectorAll?.("[data-planner-event-id]") || [])
      .find((chip) => chip.dataset.plannerEventId === eventId)?.focus?.({ preventScroll: true });
  }

  function startPlannerEventDragVisual(drag) {
    const { eventId, chip } = drag;
    clearPlannerClickTimer();
    plannerNoteDate = "";
    draggedPlannerEventId = eventId;
    const grouped = plannerSelection.has(eventId) && plannerSelection.size() > 1;
    drag.group = grouped ? createScheduleEventsClipboard(getSelectedPlannerEvents()) : null;
    drag.chips = grouped
      ? Array.from(ui.schedulePlannerGrid.querySelectorAll("[data-planner-event-id].is-selected"))
      : [chip];
    for (const item of drag.chips) item.classList.add("is-dragging");
    ui.scheduleWorkspace?.classList.add("is-dragging-planner-event");
  }

  function removePlannerDragGhost() {
    plannerDragGhost?.remove?.();
    plannerDragGhost = null;
  }

  function setPlannerEventDragMode(copy) {
    if (!plannerPointerDrag || plannerPointerDrag.copy === copy) return;
    plannerPointerDrag.copy = copy;
    const { chip, chips, group } = plannerPointerDrag;
    for (const item of chips) item.classList.toggle("is-copying", copy);
    if (copy) ui.schedulePlannerGrid?.querySelector?.("[data-planner-insert]")?.removeAttribute("data-planner-insert");
    const title = group ? `${group.events.length} activities` : chip.querySelector("strong")?.textContent || "Plan";
    if (plannerDragGhost) plannerDragGhost.textContent = `${copy ? "Copy" : "Move"} ${title}`;
  }

  function createPlannerDragGhost(chip) {
    removePlannerDragGhost();
    if (!doc?.createElement || !chip) {
      return;
    }
    const ghost = doc.createElement("div");
    ghost.className = `schedule-planner-drag-ghost ${Array.from(chip.classList || [])
      .filter((className) => className.startsWith("is-"))
      .join(" ")}`;
    const otherColor = chip.style?.getPropertyValue?.("--schedule-other-color");
    if (otherColor) ghost.style.setProperty("--schedule-other-color", otherColor);
    doc.body?.append?.(ghost);
    plannerDragGhost = ghost;
  }

  function stopPlannerEventDragVisual({ cancelled = false } = {}) {
    draggedPlannerEventId = "";
    // After Escape, keep the captured pointer until release to suppress its click.
    if (cancelled && plannerPointerDrag) plannerPointerDrag.cancelled = true;
    else plannerPointerDrag = null;
    removePlannerDragGhost();
    clearPlannerDropTargets();
    ui.scheduleWorkspace?.classList.remove("is-dragging-planner-event");
    ui.schedulePlannerGrid?.querySelectorAll?.(".schedule-planner-event-chip.is-dragging")?.forEach?.((chip) => {
      chip.classList.remove("is-dragging", "is-copying");
    });
  }

  function getPlannerPointerDrop(event, sourceChip) {
    const element = doc?.elementFromPoint?.(event.clientX, event.clientY);
    const day = getClosest(element, ".schedule-planner-day[data-schedule-date]");
    if (!day || !ui.schedulePlannerGrid.contains(day)) return null;
    if (day !== getClosest(sourceChip, ".schedule-planner-day")) return { day };
    if (event.altKey || plannerPointerDrag?.group) return null;

    const chip = getClosest(element, "[data-planner-event-id]");
    if (!chip || chip === sourceChip) return null;
    const rect = chip.getBoundingClientRect();
    return { chip, after: event.clientX >= rect.left + rect.width / 2 };
  }

  function markPlannerDropTarget(day) {
    clearPlannerDropTargets();
    day?.classList?.add("is-drop-target");
  }

  function suppressNextPlannerClick() {
    suppressPlannerClick = true;
    win.setTimeout?.(() => {
      suppressPlannerClick = false;
    }, 0);
  }

  function handlePlannerContextMenu(event) {
    if (
      !isPlannerActive() ||
      !canEdit() ||
      getClosest(
        event.target,
        ".schedule-planner-note-overlay, .schedule-planner-context-menu, .schedule-planner-add, .schedule-planner-edit, [data-planner-event-id]"
      )
    ) {
      return;
    }
    const day = getClosest(event.target, ".schedule-planner-day[data-schedule-date]");
    if (!day) {
      return;
    }
    event.preventDefault?.();
    openPlannerMenu(day.dataset.scheduleDate, { x: event.clientX, y: event.clientY });
  }

  function handlePlannerDragStart(event) {
    event.preventDefault?.();
  }

  function handlePlannerDragOver(event) {
    if (!draggedPlannerEventId) {
      return;
    }
    const day = getClosest(event.target, ".schedule-planner-day[data-schedule-date]");
    if (!day) {
      return;
    }
    event.preventDefault?.();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = event.altKey ? "copy" : "move";
    }
    markPlannerDropTarget(day);
  }

  function handlePlannerDragLeave(event) {
    const day = getClosest(event.target, ".schedule-planner-day[data-schedule-date]");
    if (day && !day.contains?.(event.relatedTarget)) {
      day.classList.remove("is-drop-target", "is-drop-blocked");
    }
  }

  function handlePlannerDrop(event) {
    const day = getClosest(event.target, ".schedule-planner-day[data-schedule-date]");
    if (!day) {
      return;
    }
    event.preventDefault?.();
    const eventId = draggedPlannerEventId;
    const group = plannerPointerDrag?.group;
    const dateValue = day.dataset.scheduleDate;
    stopPlannerEventDragVisual();
    void dropPlannerEventOnDate(eventId, dateValue, event.altKey, group);
  }

  function handlePlannerDragEnd() {
    stopPlannerEventDragVisual();
  }

  function handlePlannerPointerDown(event) {
    if (isPlannerGroupDrag(event)) return;
    const chip = getClosest(event.target, "[data-planner-event-id]");
    if (!chip || !canEdit() || event.button !== 0 || getClosest(event.target, ".schedule-planner-edit, .schedule-planner-add")) {
      return;
    }
    plannerPointerDrag = {
      eventId: chip.dataset.plannerEventId || "",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      chip,
      dragging: false,
    };
    chip.setPointerCapture?.(event.pointerId);
  }

  function handlePlannerPointerMove(event) {
    if (!plannerPointerDrag?.eventId || plannerPointerDrag.cancelled || event.pointerId !== plannerPointerDrag.pointerId) {
      return;
    }
    const deltaX = Math.abs(event.clientX - plannerPointerDrag.startX);
    const deltaY = Math.abs(event.clientY - plannerPointerDrag.startY);
    if (!plannerPointerDrag.dragging && Math.hypot(deltaX, deltaY) < 6) {
      return;
    }
    if (!plannerPointerDrag.dragging) {
      plannerPointerDrag.dragging = true;
      startPlannerEventDragVisual(plannerPointerDrag);
      createPlannerDragGhost(plannerPointerDrag.chip);
    }
    event.preventDefault?.();
    setPlannerEventDragMode(event.altKey);
    if (plannerDragGhost) positionPlannerDragGhost(plannerDragGhost, event, doc);
    const target = getPlannerPointerDrop(event, plannerPointerDrag.chip);
    markPlannerDropTarget(target?.day);
    target?.chip?.setAttribute("data-planner-insert", target.after ? "after" : "before");
  }

  function handlePlannerPointerUp(event) {
    if (!plannerPointerDrag?.eventId || event.pointerId !== plannerPointerDrag.pointerId) {
      return;
    }
    const dragState = plannerPointerDrag;
    dragState.chip?.releasePointerCapture?.(dragState.pointerId);
    const target = dragState.dragging && !dragState.cancelled ? getPlannerPointerDrop(event, dragState.chip) : null;
    stopPlannerEventDragVisual();
    if (!dragState.dragging) {
      return;
    }
    event.preventDefault?.();
    suppressNextPlannerClick();
    if (target?.chip) {
      reorderPlannerEvent(dragState.eventId, target.chip.dataset.plannerEventId, target.after);
    } else if (target?.day) {
      void dropPlannerEventOnDate(dragState.eventId, target.day.dataset.scheduleDate, event.altKey, dragState.group);
    }
  }

  function handlePlannerPointerCancel() {
    stopPlannerEventDragVisual();
  }

  function handleScheduleResize() {
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner") {
      return;
    }
    if (plannerResizeTimer) {
      win.clearTimeout?.(plannerResizeTimer);
    }
    plannerResizeTimer = win.setTimeout?.(() => {
      plannerResizeTimer = 0;
      // Closing the overlay refreshes the layout without losing focus or a draft.
      if (!plannerNoteDate && !plannerMenu) {
        render();
      }
    }, 120) || 0;
    if (!plannerResizeTimer && !plannerNoteDate && !plannerMenu) {
      render();
    }
  }

  async function submitEventForm(event) {
    event.preventDefault?.();
    const state = getState();
    if (!state || !isDayEditing()) {
      return;
    }
    const form = event.currentTarget;
    const values = options.getFormValues?.(form) || {};
    if (!values.date || !values.title) {
      return;
    }
    const wasEditingEventId = editingEventId;
    const duplicateCheck = wasEditingEventId
      ? await confirmDuplicateUpsert(state, values, wasEditingEventId)
      : { confirmed: true, conflict: null };
    if (!duplicateCheck.confirmed) {
      return;
    }
    captureScheduleUndo(wasEditingEventId ? "Edit plan" : "Add plan");
    const result = upsertScheduleEventFromValues(state, values, editingEventId, {
      allowDuplicateRemoval: Boolean(duplicateCheck.conflict),
    });
    if (!result.changed) {
      undoSnapshot = null;
      return;
    }
    editingEventId = result.editingEventId;
    setScheduleNotice(`${wasEditingEventId ? "Updated" : "Added"} ${values.title}`, { canUndo: true });
    writeState();
    form?.reset?.();
    dayPanelMode = "view";
    render();
  }

  function handleDateGridClick(event) {
    const dateTrigger = getClosest(event.target, "[data-schedule-date]");
    if (!dateTrigger) {
      return;
    }
    const dateValue = dateTrigger.dataset.scheduleDate;
    if (consumeDateGridDoubleClick(dateValue)) {
      event.preventDefault?.();
      openDayEditorForDate(dateValue);
      return;
    }
    rememberDateGridClick(dateValue);
    selectDate(dateValue);
  }

  function handleDateGridDoubleClick(event) {
    const dateTrigger = getClosest(event.target, "[data-schedule-date]");
    if (!dateTrigger) {
      return;
    }
    event.preventDefault?.();
    clearPendingDateGridClick();
    openDayEditorForDate(dateTrigger.dataset.scheduleDate);
  }

  function handleDayCardClick(event) {
    const sessionTrigger = getClosest(event.target, "[data-schedule-open-session-date]");
    if (sessionTrigger) {
      const dateValue = sessionTrigger.dataset.scheduleOpenSessionDate;
      if (dateValue) {
        options.onOpenSessionDate?.(dateValue, {
          createSession: sessionTrigger.dataset.scheduleCreateSession === "true",
        });
      }
      return;
    }

    const periodizationTrigger = getClosest(event.target, "[data-schedule-open-periodization-date]");
    if (periodizationTrigger) {
      const dateValue = periodizationTrigger.dataset.scheduleOpenPeriodizationDate;
      if (dateValue) {
        options.onOpenPeriodizationDate?.(dateValue);
      }
      return;
    }

    const editDayTrigger = getClosest(event.target, "[data-schedule-edit-day]");
    if (!editDayTrigger) {
      return;
    }
    toggleDayEditMode();
  }

  function handleEventListClick(event) {
    const editTrigger = getClosest(event.target, "[data-edit-schedule-event]");
    if (editTrigger) {
      startEditingEvent(editTrigger.dataset.editScheduleEvent);
      return;
    }

    const removeTrigger = getClosest(event.target, "[data-remove-schedule-event]");
    if (!removeTrigger) {
      return;
    }
    void removeEvent(removeTrigger.dataset.removeScheduleEvent);
  }

  function handlePlannerClick(event) {
    if (suppressPlannerClick) {
      event.preventDefault?.();
      suppressPlannerClick = false;
      return;
    }

    const undoTrigger = getClosest(event.target, "[data-schedule-undo]");
    if (undoTrigger) {
      event.preventDefault?.();
      undoLastScheduleChange();
      return;
    }

    const dismissNoticeTrigger = getClosest(event.target, "[data-schedule-dismiss-notice]");
    if (dismissNoticeTrigger) {
      event.preventDefault?.();
      dismissScheduleNotice();
      return;
    }

    const closeMenuTrigger = getClosest(event.target, "[data-close-schedule-planner-menu]");
    if (closeMenuTrigger) {
      event.preventDefault?.();
      closePlannerMenu({ restoreFocus: Boolean(plannerMenu?.other) });
      return;
    }

    const quickAddTrigger = getClosest(event.target, "[data-schedule-quick-add]");
    if (quickAddTrigger) {
      event.preventDefault?.();
      const { scheduleQuickAddDate, scheduleQuickAdd } = quickAddTrigger.dataset;
      const action = getPlannerQuickAction(scheduleQuickAdd);
      if (!action || !canEdit() || plannerMenu?.dateValue !== scheduleQuickAddDate) return;
      if (action.key === "other") {
        plannerMenu.other = {};
        render();
        focusPlannerOtherEditor();
        return;
      }
      addPlannerEvent(scheduleQuickAddDate, action.title, { type: action.type, quick: true });
      focusPlannerDate(scheduleQuickAddDate);
      return;
    }

    const pasteHereTrigger = getClosest(event.target, "[data-schedule-paste-to-date]");
    if (pasteHereTrigger) {
      event.preventDefault?.();
      void pasteClipboardToDate(pasteHereTrigger.dataset.schedulePasteToDate);
      return;
    }

    if (getClosest(event.target, "[data-schedule-delete-selected-days]")) {
      event.preventDefault?.();
      if (plannerMenu && plannerDateSelection.size() > 1) void removeSelectedPlannerDays();
      return;
    }

    const closeNoteTrigger = getClosest(event.target, "[data-close-schedule-day-note]");
    if (closeNoteTrigger) {
      event.preventDefault?.();
      closePlannerNote();
      return;
    }

    const clearNoteTrigger = getClosest(event.target, "[data-clear-schedule-day-note]");
    if (clearNoteTrigger) {
      event.preventDefault?.();
      void clearPlannerNote(clearNoteTrigger.dataset.clearScheduleDayNote);
      return;
    }

    const openNoteTrigger = getClosest(event.target, "[data-open-schedule-day-note]");
    if (openNoteTrigger) {
      event.preventDefault?.();
      closePlannerMenu({ shouldRender: false });
      const rect = openNoteTrigger.getBoundingClientRect?.();
      openPlannerNote(
        openNoteTrigger.dataset.openScheduleDayNote,
        rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
      );
      return;
    }

    if (getClosest(event.target, ".schedule-planner-note-overlay, .schedule-planner-context-menu")) {
      return;
    }

    const removeTrigger = getClosest(event.target, "[data-planner-remove-schedule-event]");
    if (removeTrigger) {
      event.preventDefault?.();
      void removePlannerEvent(removeTrigger.dataset.plannerRemoveScheduleEvent);
      return;
    }

    const editTrigger = getClosest(event.target, "[data-planner-edit-schedule-event]");
    if (editTrigger) {
      event.preventDefault?.();
      startPlannerInlineEdit(editTrigger.dataset.plannerEditScheduleEvent);
      return;
    }

    if (getClosest(event.target, ".schedule-planner-add, .schedule-planner-edit")) {
      return;
    }

    const chip = getClosest(event.target, "[data-planner-event-id]");
    if (chip) {
      event.preventDefault?.();
      const eventId = chip.dataset.plannerEventId;
      const toggle = Boolean(event.metaKey || event.ctrlKey);
      if (toggle) {
        flushPlannerSingleClick();
        selectPlannerEvent(eventId, { toggle: true });
      } else {
        schedulePlannerSingleClick(() => selectPlannerEvent(eventId), `event:${eventId}`);
      }
      return;
    }

    const dateTrigger = getClosest(event.target, "[data-schedule-date]");
    if (dateTrigger) {
      const dateValue = dateTrigger.dataset.scheduleDate;
      if ((event.metaKey || event.ctrlKey) && canEdit()) {
        event.preventDefault?.();
        selectPlannerDay(dateValue, true);
      } else {
        schedulePlannerSingleClick(() => selectPlannerDay(dateValue, false), `date:${dateValue}`);
      }
    }
  }

  function handlePlannerDblClick(event) {
    clearPlannerClickTimer();
    if (
      event.metaKey || event.ctrlKey ||
      getClosest(
        event.target,
        ".schedule-planner-add, .schedule-planner-edit, .schedule-planner-note-overlay, .schedule-planner-note-backdrop, .schedule-planner-context-menu, .schedule-planner-menu-backdrop, [data-open-schedule-day-note]"
      )
    ) {
      return;
    }
    const chip = getClosest(event.target, "[data-planner-event-id]");
    if (chip) {
      event.preventDefault?.();
      startPlannerInlineEdit(chip.dataset.plannerEventId);
      return;
    }

    const day = getClosest(event.target, "[data-schedule-date]");
    if (!day) {
      return;
    }
    event.preventDefault?.();
    const dateValue = day.dataset.scheduleDate;
    const events = getEventsForDate(dateValue);
    if (events.length) {
      startPlannerInlineEdit(events[0].id);
      return;
    }
    startPlannerDateInlineAdd(dateValue);
  }

  function handlePlannerSubmit(event) {
    const otherForm = getClosest(event.target, "[data-schedule-planner-other]");
    if (otherForm) {
      event.preventDefault?.();
      if (!plannerMenu?.other) return;
      const { other, dateValue } = plannerMenu;
      const title = otherForm.querySelector?.("[name='plannerTitle']")?.value;
      const color = otherForm.querySelector?.("[name='plannerColor']:checked")?.value;
      if (other.id) {
        void savePlannerEvent(other.id, title, color).then((saved) => {
          if (saved) focusPlannerDate(dateValue);
        });
      } else if (addPlannerEvent(dateValue, title, { type: "other", color, quick: true })) {
        focusPlannerDate(dateValue);
      }
      return;
    }

    const noteForm = getClosest(event.target, "[data-schedule-day-note-form]");
    if (noteForm) {
      event.preventDefault?.();
      const input = noteForm.querySelector?.("[name='dayNote']");
      void savePlannerNote(noteForm.dataset.scheduleDayNoteForm, input?.value);
      return;
    }

    const editForm = getClosest(event.target, "[data-schedule-planner-edit-event]");
    if (editForm) {
      event.preventDefault?.();
      const input = editForm.querySelector?.("[name='plannerTitle']");
      void savePlannerEvent(editForm.dataset.schedulePlannerEditEvent, input?.value);
      return;
    }

    const form = getClosest(event.target, "[data-schedule-planner-add-date]");
    if (!form) {
      return;
    }
    event.preventDefault?.();
    const input = form.querySelector?.("[name='plannerTitle']");
    addPlannerEvent(form.dataset.schedulePlannerAddDate, input?.value);
  }

  function handlePlannerKeydown(event) {
    if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") && canEdit()) {
      const chip = getClosest(event.target, "[data-planner-event-id]");
      if (chip) {
        event.preventDefault?.();
        const after = event.key === "ArrowRight";
        const target = after ? chip.nextElementSibling : chip.previousElementSibling;
        if (target?.dataset?.plannerEventId) {
          reorderPlannerEvent(chip.dataset.plannerEventId, target.dataset.plannerEventId, after);
        }
        return;
      }
    }
    if (event.key === "F2" && canEdit()) {
      const chip = getClosest(event.target, "[data-planner-event-id]");
      if (chip) {
        event.preventDefault?.();
        startPlannerInlineEdit(chip.dataset.plannerEventId);
        return;
      }
    }
    if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && canEdit()) {
      const date = getClosest(event.target, ".schedule-planner-date");
      if (date) {
        event.preventDefault?.();
        const rect = date.getBoundingClientRect();
        openPlannerMenu(date.dataset.scheduleDate, { x: rect.right, y: rect.top });
        return;
      }
    }

    const otherEditor = getClosest(event.target, ".schedule-planner-other-editor");
    if (otherEditor && event.key === "Tab") {
      const first = otherEditor.querySelector("[name='plannerTitle']");
      const last = otherEditor.querySelector("[type='submit']");
      if (doc.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault?.();
        (event.shiftKey ? last : first)?.focus();
      }
      return;
    }

    const menu = getClosest(event.target, '.schedule-planner-context-menu[role="menu"]');
    if (menu && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const items = Array.from(menu.querySelectorAll('[role="menuitem"]:enabled'));
      if (!items.length) return;
      event.preventDefault?.();
      const index = items.indexOf(doc.activeElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
        (index + step + items.length) % items.length;
      items[next].focus();
      return;
    }
    if (menu && event.key === "Tab") {
      closePlannerMenu({ restoreFocus: true });
      return;
    }

    const noteInput = getClosest(event.target, "[data-schedule-day-note]");
    if (noteInput) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault?.();
        void savePlannerNote(noteInput.dataset.scheduleDayNote, noteInput.value);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault?.();
        closePlannerNote();
      }
      return;
    }

    if (event.key === "Escape" && plannerNoteDate) {
      event.preventDefault?.();
      closePlannerNote();
      return;
    }

    if (event.key === "Escape" && plannerMenu) {
      event.preventDefault?.();
      closePlannerMenu({ restoreFocus: true });
      return;
    }

    if (event.key !== "Escape") {
      return;
    }
    const editInput = getClosest(event.target, ".schedule-planner-edit input");
    if (editInput) {
      plannerEditingEventId = "";
      plannerEditingDate = "";
      render();
      return;
    }
    const input = getClosest(event.target, ".schedule-planner-add input");
    if (!input) {
      if (plannerDateSelection.size() > 1 && !clipboard?.cut) {
        event.preventDefault?.();
        const dateValue = getState()?.selectedDate;
        plannerDateSelection.replace(dateValue);
        render();
        focusPlannerDate(dateValue);
      }
      return;
    }
    input.value = "";
    plannerEditingDate = "";
    input.blur?.();
    render();
  }

  function handleDocumentClick(event) {
    if (!options.isActive?.() || !getClosest(event.target, ".schedule-planner-feedback[data-schedule-feedback-portal='true']")) {
      return;
    }

    const undoTrigger = getClosest(event.target, "[data-schedule-undo]");
    if (undoTrigger && !weekOpen) {
      event.preventDefault?.();
      undoLastScheduleChange();
      return;
    }

    const dismissNoticeTrigger = getClosest(event.target, "[data-schedule-dismiss-notice]");
    if (!dismissNoticeTrigger) {
      return;
    }
    event.preventDefault?.();
    dismissScheduleNotice();
  }

  function handleDocumentKeydown(event) {
    const key = String(event.key || "").toLowerCase();
    const isCopyShortcut = (event.metaKey || event.ctrlKey) && key === "c";
    const isCutShortcut = (event.metaKey || event.ctrlKey) && key === "x" && !event.altKey && !event.shiftKey;
    const isPasteShortcut = (event.metaKey || event.ctrlKey) && key === "v";
    const isUndoShortcut = (event.metaKey || event.ctrlKey) && key === "z" && !event.shiftKey;
    const isQuickCopy = key === "c" && !event.metaKey && !event.ctrlKey && !event.altKey;
    const isQuickPaste = key === "v" && !event.metaKey && !event.ctrlKey && !event.altKey;
    const isPlannerDelete = (key === "delete" || key === "backspace") && !event.metaKey && !event.ctrlKey && !event.altKey;

    if (
      !isPlannerActive() ||
      !canEdit() ||
      plannerMenu?.other ||
      getClosest(event.target, "[data-platform-confirm-layer]") ||
      isEditableKeyboardTarget(event.target)
    ) {
      return false;
    }
    if (clipboard?.cut && !event.defaultPrevented && (key === "escape" || isUndoShortcut)) {
      event.preventDefault?.();
      clipboard = null;
      setScheduleNotice("Cut cancelled", { tone: "neutral" });
      render();
      focusPlannerDate(getState()?.selectedDate);
      return true;
    }
    if (isUndoShortcut && undoSnapshot) {
      event.preventDefault?.();
      return undoLastScheduleChange();
    }
    if (isPlannerDelete) {
      flushPlannerSingleClick();
      const state = getState();
      if (state?.viewMode === "planner" && (plannerSelection.size() || plannerDateSelection.size())) {
        event.preventDefault?.();
        if (!event.repeat) {
          if (plannerDateSelection.size()) void removeSelectedPlannerDays();
          else void removeSelectedPlannerEvents();
        }
        return true;
      }
      return false;
    }
    if (!isCopyShortcut && !isCutShortcut && !isPasteShortcut && !isQuickCopy && !isQuickPaste) {
      return false;
    }

    event.preventDefault?.();
    flushPlannerSingleClick();
    if (isCopyShortcut || isQuickCopy || isCutShortcut) {
      captureSelection({ cut: isCutShortcut });
    } else {
      void pasteClipboardToSelectedDay();
    }
    return true;
  }

  function handleDocumentCopy(event) {
    if (!isPlannerActive() || !canEdit() || plannerMenu?.other || isEditableKeyboardTarget(event.target) ||
        getClosest(event.target, "[data-platform-confirm-layer]")) {
      return;
    }
    flushPlannerSingleClick();
    captureSelection({ cut: event.type === "cut" });
    if (!clipboard) return;
    event.preventDefault?.();
    event.clipboardData?.setData?.("text/plain", getScheduleClipboardText(clipboard));
  }

  function handleDocumentPaste(event) {
    if (!isPlannerActive() || !canEdit() || plannerMenu?.other || isEditableKeyboardTarget(event.target) || !clipboard ||
        getClosest(event.target, "[data-platform-confirm-layer]")) {
      return;
    }
    event.preventDefault?.();
    flushPlannerSingleClick();
    void pasteClipboardToSelectedDay();
  }

  function toggleWeek(next) {
    if (!ui.scheduleWeek || next === weekOpen) return;
    flushPlannerSingleClick();
    if (plannerNoteDate || plannerEditingDate || plannerEditingEventId || plannerMenu?.other) return;
    clearPlannerLayoutSync();
    plannerMenu = null;
    plannerSelection.clear();
    plannerDateSelection.clear();
    weekOpen = next;
    if (!weekOpen) {
      const state = getState();
      selectScheduleStateDate(state, state.selectedDate, { plannerWindowMonths: getExpectedPlannerVisibleMonthCount() });
    }
    render();
  }

  function handleWeekClick(event) {
    if (!weekOpen || !options.isActive?.()) return;
    const button = getClosest(event.target, "[data-schedule-week-date]");
    if (button) {
      selectDate(button.dataset.scheduleWeekDate, { plannerWindowMonths: getPlannerVisibleMonthCount() });
      ui.scheduleWeek.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    const session = getClosest(event.target, "[data-schedule-open-session-date]");
    if (session && session.dataset.scheduleOpenSessionDate === getState()?.selectedDate) {
      options.onOpenWeekSession?.(session.dataset.scheduleOpenSessionDate);
    }
  }

  function bind() {
    if (isBound) {
      return;
    }
    isBound = true;

    for (const button of ui.scheduleModes) {
      button.addEventListener("click", () => toggleWeek(button.dataset.scheduleMode === "week"));
    }
    ui.scheduleWeek?.addEventListener("click", handleWeekClick);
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
        if (weekOpen) ui.scheduleWeek.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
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
      active: () => plannerPointerDrag?.dragging && !plannerPointerDrag.cancelled,
      changeMode: setPlannerEventDragMode,
      cancel: () => stopPlannerEventDragVisual({ cancelled: true }),
    });
    win.addEventListener?.("blur", handlePlannerPointerCancel);
    bindSchedulePlannerDateDrag(ui.schedulePlannerGrid, {
      doc, win,
      canSelect: () => isPlannerActive() && canEdit() && !plannerMenu && !plannerNoteDate,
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
      if (!hasUnsavedLocalChanges) return;
      event.preventDefault?.();
      event.returnValue = "";
    });
  }

  return Object.freeze({
    bind,
    clearEventEditor,
    copyEvent,
    copySelectedDay,
    getUiState: () => ({
      syncStatus: scheduleSyncNotice ? { ...scheduleSyncNotice } : null,
      clipboard,
      editingEventId,
      plannerNoteDate,
      selectedPlannerEventId: plannerSelection.primary(),
      selectedPlannerEventIds: plannerSelection.values(),
      dayPanelMode,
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
