import {
  getScheduleEventMoveConflict,
  moveScheduleEventToDate,
  getSchedulePasteTargets,
  createScheduleEventClipboard,
  getScheduleEventsReorderedWithinDay,
  createScheduleEventsClipboard,
} from "./schedule-actions.mjs";
import { positionPlannerDragGhost } from "./schedule-planner-date-drag.mjs";

export function createScheduleDragHandlers({
  canEdit, captureScheduleUndo, clearPlannerClickTimer, confirmScheduleAction, doc, focusPlannerChip,
  formatNoticeDate, getClosest, getSelectedPlannerEvents, getState, isPlannerActive, isPlannerGroupDrag,
  openPlannerMenu, pasteClipboardToDate, plannerDateSelection, plannerSelection, render, setScheduleNotice,
  suppressNextPlannerClick, ui, viewState, writeState,
}) {
  let plannerDragGhost = null;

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
    viewState.editingEventId = "";
    viewState.plannerEditingEventId = "";
    viewState.plannerEditingDate = "";
    viewState.plannerNoteDate = "";
    viewState.plannerMenu = null;
    plannerSelection.replace(result.eventId || eventId);
    viewState.dayPanelMode = "view";
    if (result.changed) {
      plannerDateSelection.clear();
      setScheduleNotice(`Moved to ${formatNoticeDate(dateValue)}`, { canUndo: true });
      writeState();
    } else {
      viewState.undoSnapshot = null;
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

  function startPlannerEventDragVisual(drag) {
    const { eventId, chip } = drag;
    clearPlannerClickTimer();
    viewState.plannerNoteDate = "";
    viewState.draggedPlannerEventId = eventId;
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
    if (!viewState.plannerPointerDrag || viewState.plannerPointerDrag.copy === copy) return;
    viewState.plannerPointerDrag.copy = copy;
    const { chip, chips, group } = viewState.plannerPointerDrag;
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
    viewState.draggedPlannerEventId = "";
    // After Escape, keep the captured pointer until release to suppress its click.
    if (cancelled && viewState.plannerPointerDrag) viewState.plannerPointerDrag.cancelled = true;
    else viewState.plannerPointerDrag = null;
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
    if (event.altKey || viewState.plannerPointerDrag?.group) return null;

    const chip = getClosest(element, "[data-planner-event-id]");
    if (!chip || chip === sourceChip) return null;
    const rect = chip.getBoundingClientRect();
    return { chip, after: event.clientX >= rect.left + rect.width / 2 };
  }

  function markPlannerDropTarget(day) {
    clearPlannerDropTargets();
    day?.classList?.add("is-drop-target");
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
    if (!viewState.draggedPlannerEventId) {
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
    const eventId = viewState.draggedPlannerEventId;
    const group = viewState.plannerPointerDrag?.group;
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
    viewState.plannerPointerDrag = {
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
    if (!viewState.plannerPointerDrag?.eventId || viewState.plannerPointerDrag.cancelled || event.pointerId !== viewState.plannerPointerDrag.pointerId) {
      return;
    }
    const deltaX = Math.abs(event.clientX - viewState.plannerPointerDrag.startX);
    const deltaY = Math.abs(event.clientY - viewState.plannerPointerDrag.startY);
    if (!viewState.plannerPointerDrag.dragging && Math.hypot(deltaX, deltaY) < 6) {
      return;
    }
    if (!viewState.plannerPointerDrag.dragging) {
      viewState.plannerPointerDrag.dragging = true;
      startPlannerEventDragVisual(viewState.plannerPointerDrag);
      createPlannerDragGhost(viewState.plannerPointerDrag.chip);
    }
    event.preventDefault?.();
    setPlannerEventDragMode(event.altKey);
    if (plannerDragGhost) positionPlannerDragGhost(plannerDragGhost, event, doc);
    const target = getPlannerPointerDrop(event, viewState.plannerPointerDrag.chip);
    markPlannerDropTarget(target?.day);
    target?.chip?.setAttribute("data-planner-insert", target.after ? "after" : "before");
  }

  function handlePlannerPointerUp(event) {
    if (!viewState.plannerPointerDrag?.eventId || event.pointerId !== viewState.plannerPointerDrag.pointerId) {
      return;
    }
    const dragState = viewState.plannerPointerDrag;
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

  return {
    handlePlannerContextMenu, handlePlannerDragEnd, handlePlannerDragLeave, handlePlannerDragOver,
    handlePlannerDragStart, handlePlannerDrop, handlePlannerPointerCancel, handlePlannerPointerDown,
    handlePlannerPointerMove, handlePlannerPointerUp, reorderPlannerEvent, setPlannerEventDragMode,
    stopPlannerEventDragVisual,
  };
}
