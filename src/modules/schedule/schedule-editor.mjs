import {
  startScheduleEventEdit,
  getScheduleEventUpsertConflict,
  upsertScheduleEventFromValues,
} from "./schedule-actions.mjs";

export function createScheduleEventEditor({
  canEdit, captureScheduleUndo, closePlannerMenu, confirmScheduleAction, focusPlannerDate,
  formatBatchDayCount, formatNoticeDate, getClosest, getPlannerGridElement, getPlannerTargetDates,
  getPlannerWindowSnapshot, getState, inferScheduleTypeFromPlannerTitle, isDayEditing, openPlannerMenu,
  options, plannerDateSelection, plannerSelection, removeEvent, render, restorePlannerWindow,
  setScheduleNotice, ui, viewState, win, writeState,
}) {
  function startEditingEvent(eventId) {
    const state = getState();
    if (!state || !canEdit()) {
      return;
    }
    const event = startScheduleEventEdit(state, eventId);
    if (!event) {
      return;
    }
    viewState.editingEventId = event.id;
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "edit";
    writeState({ syncCentral: false });
    render();
  }

  function clearEventEditor({ returnToView = false } = {}) {
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    if (returnToView) {
      viewState.dayPanelMode = "view";
    }
    ui.scheduleEventForm?.reset?.();
    render();
  }

  function toggleDayEditMode() {
    if (!canEdit()) {
      return;
    }
    viewState.dayPanelMode = viewState.dayPanelMode === "edit" ? "view" : "edit";
    if (viewState.dayPanelMode === "view") {
      viewState.editingEventId = "";
    }
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    render();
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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = event.id;
    viewState.plannerEditingDate = "";
    plannerDateSelection.clear();
    plannerSelection.replace(event.id);
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "view";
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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = dateValue;
    plannerDateSelection.clear();
    plannerSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "view";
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
      viewState.undoSnapshot = null;
      return false;
    }
    restorePlannerWindow(state, plannerWindow);
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    viewState.editingEventId = "";
    plannerSelection.replace(duplicateCheck.conflict?.duplicateEvent.id || event.id);
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "view";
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
        viewState.plannerEditingDate = "";
        render();
        focusPlannerDate(dateValue);
      }
      return false;
    }
    captureScheduleUndo("Add plan");
    state.events = draft.events;
    state.selectedDate = dateValue;
    viewState.dayPanelMode = "view";
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerDateSelection.clear();
    if (toggle) {
      plannerSelection.toggle(event.id);
    } else {
      plannerSelection.replace(event.id);
    }
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "view";
    state.selectedDate = event.date;
    writeState({ syncCentral: false });
    render();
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
    const wasEditingEventId = viewState.editingEventId;
    const duplicateCheck = wasEditingEventId
      ? await confirmDuplicateUpsert(state, values, wasEditingEventId)
      : { confirmed: true, conflict: null };
    if (!duplicateCheck.confirmed) {
      return;
    }
    captureScheduleUndo(wasEditingEventId ? "Edit plan" : "Add plan");
    const result = upsertScheduleEventFromValues(state, values, viewState.editingEventId, {
      allowDuplicateRemoval: Boolean(duplicateCheck.conflict),
    });
    if (!result.changed) {
      viewState.undoSnapshot = null;
      return;
    }
    viewState.editingEventId = result.editingEventId;
    setScheduleNotice(`${wasEditingEventId ? "Updated" : "Added"} ${values.title}`, { canUndo: true });
    writeState();
    form?.reset?.();
    viewState.dayPanelMode = "view";
    render();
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

  return {
    addPlannerEvent, clearEventEditor, handleDayCardClick, handleEventListClick, savePlannerEvent,
    selectPlannerEvent, startEditingEvent, startPlannerDateInlineAdd, startPlannerInlineEdit, submitEventForm,
  };
}
