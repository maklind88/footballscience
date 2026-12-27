import { setScheduleDayNote } from "./schedule-actions.mjs";

export function createScheduleNoteActions({
  canEdit, captureScheduleUndo, clearPlannerClickTimer, confirmScheduleAction, doc, formatNoticeDate,
  getClosest, getState, plannerDateSelection, plannerSelection, render, setScheduleNotice, ui, viewState, win,
  writeState,
}) {
  function focusPlannerNoteEditor(dateValue) {
    const run = () => {
      const root = viewState.weekOpen ? ui.scheduleWeek : ui.schedulePlannerGrid;
      const input = root?.querySelector?.(`[data-schedule-day-note="${dateValue}"]`);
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
    const frame = viewState.weekOpen ? null : getPlannerGridElement()?.closest?.(".schedule-board-card")?.getBoundingClientRect?.();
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
    if (!viewState.plannerMenu) {
      return;
    }
    const { dateValue } = viewState.plannerMenu;
    viewState.plannerMenu = null;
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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    if (other || !plannerDateSelection.has(dateValue)) plannerDateSelection.clear();
    viewState.plannerNoteDate = "";
    viewState.plannerNoteAnchor = null;
    viewState.plannerMenu = {
      dateValue,
      anchor: getPlannerMenuAnchor(anchor),
      other,
    };
    viewState.dayPanelMode = "view";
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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    plannerSelection.clear();
    plannerDateSelection.clear();
    viewState.plannerNoteDate = dateValue;
    viewState.plannerNoteAnchor = getPlannerNoteAnchor(anchor);
    viewState.plannerMenu = null;
    viewState.dayPanelMode = "view";
    if (!viewState.weekOpen) {
      state.selectedDate = dateValue;
      writeState({ syncCentral: false });
    }
    render();
    focusPlannerNoteEditor(dateValue);
  }

  function closePlannerNote() {
    if (!viewState.plannerNoteDate) {
      return;
    }
    const date = viewState.plannerNoteDate;
    viewState.plannerNoteDate = "";
    viewState.plannerNoteAnchor = null;
    render();
    if (viewState.weekOpen) {
      const target = ui.scheduleWeek.querySelector(`[data-open-schedule-day-note="${date}"]`)
        || ui.scheduleWeek.querySelector(`[data-schedule-week-date="${date}"]`);
      target?.focus({ preventScroll: true });
    } else {
      focusPlannerDate(date);
    }
  }

  async function savePlannerNote(dateValue, note) {
    const state = getState();
    if (!state || !canEdit() || !dateValue || dateValue !== viewState.plannerNoteDate) {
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
    if (removesExistingNote && (!canEdit() || getState() !== state || viewState.plannerNoteDate !== dateValue)) return false;
    captureScheduleUndo("Edit note");
    const changed = setScheduleDayNote(state, dateValue, normalizedNote, {
      allowRemoval: removesExistingNote,
    });
    viewState.plannerMenu = null;
    if (changed) {
      setScheduleNotice(
        normalizedNote ? `Saved note for ${formatNoticeDate(dateValue)}` : `Cleared note for ${formatNoticeDate(dateValue)}`,
        { canUndo: true }
      );
      writeState();
    } else {
      viewState.undoSnapshot = null;
    }
    closePlannerNote();
    return changed;
  }

  function clearPlannerNote(dateValue) {
    return savePlannerNote(dateValue, "");
  }

  function focusPlannerChip(eventId) {
    Array.from(getPlannerGridElement()?.querySelectorAll?.("[data-planner-event-id]") || [])
      .find((chip) => chip.dataset.plannerEventId === eventId)?.focus?.({ preventScroll: true });
  }

  function handleNoteClick(event) {
    const closeNoteTrigger = getClosest(event.target, "[data-close-schedule-day-note]");
    if (closeNoteTrigger) {
      event.preventDefault?.();
      closePlannerNote();
      return true;
    }

    const clearNoteTrigger = getClosest(event.target, "[data-clear-schedule-day-note]");
    if (clearNoteTrigger) {
      event.preventDefault?.();
      void clearPlannerNote(clearNoteTrigger.dataset.clearScheduleDayNote);
      return true;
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
      return true;
    }
    return false;
  }

  function handleNoteSubmit(event) {
    const noteForm = getClosest(event.target, "[data-schedule-day-note-form]");
    if (noteForm) {
      event.preventDefault?.();
      const input = noteForm.querySelector?.("[name='dayNote']");
      void savePlannerNote(noteForm.dataset.scheduleDayNoteForm, input?.value);
      return true;
    }
    return false;
  }

  function handleNoteKeydown(event) {
    const noteInput = getClosest(event.target, "[data-schedule-day-note]");
    if (noteInput) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault?.();
        void savePlannerNote(noteInput.dataset.scheduleDayNote, noteInput.value);
        return true;
      }
      if (event.key === "Escape") {
        event.preventDefault?.();
        closePlannerNote();
      }
      return true;
    }

    if (event.key === "Escape" && viewState.plannerNoteDate) {
      event.preventDefault?.();
      closePlannerNote();
      return true;
    }
    return false;
  }

  return {
    closePlannerMenu, focusPlannerChip, focusPlannerDate, focusPlannerOtherEditor, getPlannerGridElement,
    handleNoteClick, handleNoteKeydown, handleNoteSubmit, openPlannerMenu, openPlannerNote,
  };
}
