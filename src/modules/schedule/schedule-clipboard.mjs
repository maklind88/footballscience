import {
  createScheduleEventClipboard,
  createScheduleEventsClipboard,
  createScheduleDaysClipboard,
  getSchedulePasteTargets,
  getScheduleClipboardReplacementCount,
  pasteScheduleClipboard,
  removeScheduleEventsById,
} from "./schedule-actions.mjs";
import { asScheduleCut, prepareScheduleMove } from "./schedule-cut.mjs";

export function createScheduleClipboard({
  canEdit, captureScheduleUndo, closePlannerMenu, confirmScheduleAction, focusPlannerChip, focusPlannerDate,
  formatBatchDayCount, formatNoticeDate, formatPlanCount, getEventsForDate, getPlannerTargetDates,
  getSelectedPlannerEvents, getState, isDayEditing, plannerDateSelection, plannerSelection, render,
  renderScheduleNoticePortal, setScheduleNotice, viewState, writeState,
}) {
  function copyEvent(eventId) {
    const state = getState();
    if (!state || !canEdit()) {
      return;
    }
    const event = state.events.find((item) => item.id === eventId);
    if (!event) {
      return;
    }
    viewState.clipboard = createScheduleEventClipboard(event);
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
      viewState.clipboard = events.length === 1 ? createScheduleEventClipboard(events[0]) : createScheduleEventsClipboard(events);
      label = events.length === 1 ? events[0].title || "plan" : formatPlanCount(events.length);
    } else {
      viewState.clipboard = createScheduleDaysClipboard(dates, getEventsForDate, state.dayNotes);
      label = dates.length > 1 ? `${dates.length} days` : "day";
      if (!cut && viewState.clipboard?.kind === "day") {
        label = viewState.clipboard.note ? "day with note" : formatPlanCount(viewState.clipboard.events.length);
      }
    }
    if (cut) viewState.clipboard = asScheduleCut(viewState.clipboard, state.selectedDate);
    const message = !viewState.clipboard ? (cut ? "Nothing to cut" : "Nothing to copy")
      : cut ? `Cut ${label}` : `Copied ${label}`;
    setScheduleNotice(message, { tone: "neutral" });
    render();
  }

  function pasteClipboardToSelectedDay() {
    return pasteClipboardToDate(getState()?.selectedDate);
  }

  function commitPlannerPaste(state, draft, dateValue, changedDays, total, move, dragTargets) {
    const fromMenu = Boolean(viewState.plannerMenu);
    const content = dragTargets?.[0]?.content;
    const activityDrag = content?.kind === "event" || content?.kind === "events";
    // A move keeps the original IDs; a copy appends only newly created activities.
    const dropped = activityDrag ? (move ? content.events : draft.events.slice(state.events.length)) : null;
    const batch = !move && !dragTargets && total > 1 && viewState.clipboard?.kind === "events";
    const added = batch ? draft.events.length - state.events.length : 0;
    const skipped = batch ? viewState.clipboard.events.length * total - added : 0;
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
    if (move && (!dragTargets || viewState.clipboard?.cut)) viewState.clipboard = null;
    viewState.plannerMenu = null;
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
    const copied = drag ? (drag.copy ? drag.source : asScheduleCut(drag.source)) : viewState.clipboard;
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
      if (!drag && (result.stale || !result.error)) viewState.clipboard = null;
      setScheduleNotice(result.error || "Nothing moved", { tone: "neutral" });
      viewState.plannerMenu = null;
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
        const canUndo = batch && viewState.scheduleNotice?.canUndo && viewState.undoSnapshot?.label === "Paste plans";
        setScheduleNotice(`Already planned ${where}`, { tone: "neutral", canUndo });
        renderScheduleNoticePortal(state);
      }
      closePlannerMenu({ restoreFocus: true });
      return false;
    }
    return commitPlannerPaste(state, draft, dateValue, changedDays, targets.length, false, drag?.targets);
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
      viewState.undoSnapshot = null;
      return false;
    }
    if (ids.has(viewState.editingEventId)) {
      viewState.editingEventId = "";
      viewState.dayPanelMode = "view";
    }
    if (ids.has(viewState.plannerEditingEventId)) {
      viewState.plannerEditingEventId = "";
    }
    plannerSelection.remove(ids);
    viewState.plannerEditingDate = "";
    viewState.plannerMenu = null;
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

  return {
    captureSelection, copyEvent, copySelectedDay, pasteClipboardToDate, pasteClipboardToSelectedDay,
    removeEvent, removePlannerEvent, removeSelectedPlannerDays, removeSelectedPlannerEvents,
  };
}
