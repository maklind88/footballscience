import { getScheduleClipboardText } from "./schedule-actions.mjs";

export function createSchedulePlannerEvents({
  addPlannerEvent, canEdit, canUndoFromNotice, captureSelection, clearPlannerClickTimer, closePlannerMenu,
  dismissScheduleNotice, doc, flushPlannerSingleClick, focusPlannerDate, focusPlannerOtherEditor, getClosest,
  getEventsForDate, getPlannerQuickAction, getState, handleNoteClick, handleNoteKeydown, handleNoteSubmit,
  isEditableKeyboardTarget, isPlannerActive, openPlannerMenu, options, pasteClipboardToDate,
  pasteClipboardToSelectedDay, plannerDateSelection, plannerSelection, removePlannerEvent,
  removeSelectedPlannerDays, removeSelectedPlannerEvents, render, reorderPlannerEvent, savePlannerEvent,
  schedulePlannerSingleClick, selectPlannerDay, selectPlannerEvent, setScheduleNotice,
  startPlannerDateInlineAdd, startPlannerInlineEdit, undoLastScheduleChange, viewState,
}) {
  function handlePlannerClick(event) {
    if (viewState.suppressPlannerClick) {
      event.preventDefault?.();
      viewState.suppressPlannerClick = false;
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
      closePlannerMenu({ restoreFocus: Boolean(viewState.plannerMenu?.other) });
      return;
    }

    const quickAddTrigger = getClosest(event.target, "[data-schedule-quick-add]");
    if (quickAddTrigger) {
      event.preventDefault?.();
      const { scheduleQuickAddDate, scheduleQuickAdd } = quickAddTrigger.dataset;
      const action = getPlannerQuickAction(scheduleQuickAdd);
      if (!action || !canEdit() || viewState.plannerMenu?.dateValue !== scheduleQuickAddDate) return;
      if (action.key === "other") {
        viewState.plannerMenu.other = {};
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
      if (viewState.plannerMenu && plannerDateSelection.size() > 1) void removeSelectedPlannerDays();
      return;
    }

    if (handleNoteClick(event)) return;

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
      if (!viewState.plannerMenu?.other) return;
      const { other, dateValue } = viewState.plannerMenu;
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

    if (handleNoteSubmit(event)) return;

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

    if (handleNoteKeydown(event)) return;

    if (event.key === "Escape" && viewState.plannerMenu) {
      event.preventDefault?.();
      closePlannerMenu({ restoreFocus: true });
      return;
    }

    if (event.key !== "Escape") {
      return;
    }
    const editInput = getClosest(event.target, ".schedule-planner-edit input");
    if (editInput) {
      viewState.plannerEditingEventId = "";
      viewState.plannerEditingDate = "";
      render();
      return;
    }
    const input = getClosest(event.target, ".schedule-planner-add input");
    if (!input) {
      if (plannerDateSelection.size() > 1 && !viewState.clipboard?.cut) {
        event.preventDefault?.();
        const dateValue = getState()?.selectedDate;
        plannerDateSelection.replace(dateValue);
        render();
        focusPlannerDate(dateValue);
      }
      return;
    }
    input.value = "";
    viewState.plannerEditingDate = "";
    input.blur?.();
    render();
  }

  function handleDocumentClick(event) {
    if (!options.isActive?.() || !getClosest(event.target, ".schedule-planner-feedback[data-schedule-feedback-portal='true']")) {
      return;
    }

    const undoTrigger = getClosest(event.target, "[data-schedule-undo]");
    if (undoTrigger && canUndoFromNotice()) {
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
      viewState.plannerMenu?.other ||
      getClosest(event.target, "[data-platform-confirm-layer]") ||
      isEditableKeyboardTarget(event.target)
    ) {
      return false;
    }
    if (viewState.clipboard?.cut && !event.defaultPrevented && (key === "escape" || isUndoShortcut)) {
      event.preventDefault?.();
      viewState.clipboard = null;
      setScheduleNotice("Cut cancelled", { tone: "neutral" });
      render();
      focusPlannerDate(getState()?.selectedDate);
      return true;
    }
    if (isUndoShortcut && viewState.undoSnapshot) {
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
    if (!isPlannerActive() || !canEdit() || viewState.plannerMenu?.other || isEditableKeyboardTarget(event.target) ||
        getClosest(event.target, "[data-platform-confirm-layer]")) {
      return;
    }
    flushPlannerSingleClick();
    captureSelection({ cut: event.type === "cut" });
    if (!viewState.clipboard) return;
    event.preventDefault?.();
    event.clipboardData?.setData?.("text/plain", getScheduleClipboardText(viewState.clipboard));
  }

  function handleDocumentPaste(event) {
    if (!isPlannerActive() || !canEdit() || viewState.plannerMenu?.other || isEditableKeyboardTarget(event.target) || !viewState.clipboard ||
        getClosest(event.target, "[data-platform-confirm-layer]")) {
      return;
    }
    event.preventDefault?.();
    flushPlannerSingleClick();
    void pasteClipboardToSelectedDay();
  }

  return {
    handleDocumentClick, handleDocumentCopy, handleDocumentKeydown, handleDocumentPaste, handlePlannerClick,
    handlePlannerDblClick, handlePlannerKeydown, handlePlannerSubmit,
  };
}
