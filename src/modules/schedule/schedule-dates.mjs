import {
  shiftScheduleStateWindow,
  selectScheduleStateDate,
  createScheduleDaysClipboard,
} from "./schedule-actions.mjs";
import { shiftScheduleWeek } from "./schedule-week.mjs";
import { formatScheduleDateValue } from "./schedule-state.mjs";

export function createScheduleDateNavigation({
  canEdit, clearPlannerClickTimer, ensureState, flushPlannerSingleClick, focusPlannerDate, getClosest,
  getEventsForDate, getPlannerVisibleMonthCount, getState, pasteClipboardToDate, plannerDateSelection,
  plannerSelection, render, suppressNextPlannerClick, ui, viewState, win, writeState,
}) {
  function scrollDateIntoView(dateValue) {
    const root = ui.schedulePlannerGrid;
    if (viewState.weekOpen || !root || !dateValue) {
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
    if (viewState.weekOpen) {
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
    viewState.dayPanelMode = "view";
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    clearPlannerClickTimer();
    if (selectOptions.selectPlannerDay && canEdit()) {
      plannerDateSelection.replace(dateValue);
    } else if (!selectOptions.preservePlannerDates) {
      plannerDateSelection.clear();
    }
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.draggedPlannerEventId = "";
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

  function jumpToToday() {
    selectDate(formatScheduleDateValue(new Date()), {
      keepPlannerWindow: false,
      scrollIntoView: true,
    });
  }

  return {
    finishPlannerDateDrag, isPlannerGroupDrag, jumpToToday, selectDate, selectPlannerDay, shiftWindow,
    startPlannerGroupDrag,
  };
}
