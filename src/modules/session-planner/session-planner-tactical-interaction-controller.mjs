import { dragPitchGoal, pitchGoalElement } from "./session-planner-tactical-pitch-goals.mjs";
import { canRotateEquipment } from "./session-planner-tactical-agility.mjs";
import { finishSessionPlannerTacticalDraftLine } from "./session-planner-tactical-line-interaction-helpers.mjs";
import {
  getSessionPlannerTacticalKeyboardStep,
  isSessionPlannerTacticalCoarsePointer,
} from "./session-planner-tactical-placement-helpers.mjs";

export function createSessionPlannerTacticalInteractionController(deps = {}) {
  const {
    addElement,
    addPlacementElement,
    canEdit,
    clearSelection,
    cloneElement,
    createLineElement,
    getCanvasPoint,
    getCanvasRect = () => null,
    getDragElementIds,
    getElementById,
    getElementsInRect,
    getEndpointCoordinates,
    getPointFromRect,
    getRotationFromEvent,
    getSelectedElementIds,
    getSelectionRect,
    isGoalType,
    isPlayerType,
    openNumberPicker,
    isLineTool,
    isPlacementTool,
    isSelectionToggleModifier,
    localState,
    moveElementByDelta,
    moveElements,
    normalizeRotation,
    refreshCanvas,
    setClickSuppression,
    setSelectedElements,
    shouldPlaceDoubleClick,
    syncInspector,
    toggleSelection,
    updateHandle,
  } = deps;

  function handleKeyboardAction(event) {
    if (!canEdit() || !localState.sessionPlannerTacticalboardOpen) {
      return false;
    }
    const goal = event.target?.closest?.("[data-session-pitch-goal]");
    if (goal && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
      const element = pitchGoalElement(goal);
      const wrap = goal.closest("[data-session-tactical-canvas-wrap]");
      addElement(element);
      wrap?.querySelector(`[data-session-tactical-element-id="${element.id}"]`)?.focus({ preventScroll: true });
      return true;
    }
    const elementTrigger = event.target?.closest?.("[data-session-tactical-element-id]");
    const elementId = elementTrigger?.dataset?.sessionTacticalElementId || "";
    const element = getElementById(elementId);
    if (!element) {
      return false;
    }
    const handleTrigger = event.target?.closest?.("[data-session-tactical-handle]");
    const rotateTrigger = event.target?.closest?.("[data-session-tactical-rotate-handle]");
    const key = String(event.key || "");
    if ((key === "Enter" || key === " ") && !handleTrigger && !rotateTrigger) {
      event.preventDefault();
      event.stopPropagation();
      if (isSelectionToggleModifier(event)) {
        toggleSelection(element.id, {
          focusTarget: { elementId: element.id },
        });
      } else {
        setSelectedElements([element.id], element.id);
        localState.sessionPlannerTacticalNumberPickerElementId = "";
        localState.sessionPlannerTacticalPendingPoint = null;
        localState.sessionPlannerTacticalDraftLineState = null;
        refreshCanvas({
          focusTarget: { elementId: element.id },
        });
      }
      return true;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = getSessionPlannerTacticalKeyboardStep(event);
    const deltaX = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
    const deltaY = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
    if (handleTrigger) {
      const handle = handleTrigger.dataset.sessionTacticalHandle;
      const coordinates = getEndpointCoordinates(element);
      const currentPoint = handle === "start"
        ? { x: coordinates?.x, y: coordinates?.y }
        : handle === "control"
          ? { x: coordinates?.controlX, y: coordinates?.controlY }
          : { x: coordinates?.x2, y: coordinates?.y2 };
      if (!Number.isFinite(Number(currentPoint.x)) || !Number.isFinite(Number(currentPoint.y))) {
        return false;
      }
      setSelectedElements([element.id], element.id);
      updateHandle(element.id, handle, {
        x: Number(currentPoint.x) + deltaX,
        y: Number(currentPoint.y) + deltaY,
      });
      refreshCanvas({
        persist: true,
        focusTarget: { elementId: element.id, handle },
      });
      return true;
    }
    if (rotateTrigger) {
      if (!canRotateEquipment(element, isGoalType)) {
        return false;
      }
      const rotationStep = event.shiftKey ? 15 : 5;
      const direction = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
      setSelectedElements([element.id], element.id);
      element.rotation = normalizeRotation(Number(element.rotation) + rotationStep * direction);
      refreshCanvas({
        persist: true,
        focusTarget: { elementId: element.id, rotate: true },
      });
      return true;
    }
    const selectedIds = getSelectedElementIds();
    const moveIds = selectedIds.includes(element.id) && selectedIds.length > 1
      ? selectedIds
      : [element.id];
    setSelectedElements(moveIds, element.id);
    moveIds.forEach((id) => {
      moveElementByDelta(getElementById(id), deltaX, deltaY);
    });
    refreshCanvas({
      persist: true,
      focusTarget: { elementId: element.id },
    });
    return true;
  }

  // Redrawing replaces the marker after pointerup, before a native dblclick
  // can reach it. Track the two completed taps on the same player instead.
  let previousPlayerTap = null;
  function startDrag(event) {
    if (!canEdit() || !localState.sessionPlannerTacticalboardOpen) {
      return;
    }
    if (event.target.closest?.(".session-tactical-number-picker")) {
      return;
    }
    const canvas = event.target.closest?.("[data-session-tactical-canvas]");
    if (!canvas) {
      return;
    }
    // Drawing and dragging prevent native pointer focus. Return keyboard
    // control to the board without moving a scrolled pitch.
    canvas.focus?.({ preventScroll: true });
    const lastTap = previousPlayerTap;
    previousPlayerTap = null;
    const goal = event.target.closest?.("[data-session-pitch-goal]");
    if (goal) {
      event.preventDefault();
      if (!event.isPrimary || event.button !== 0 || localState.sessionPlannerTacticalTool === "remove") return;
      dragPitchGoal(event, goal, canvas, (center, rect) => {
        if (!canEdit() || !localState.sessionPlannerTacticalboardOpen) return;
        setClickSuppression(true);
        localState.sessionPlannerTacticalNumberPickerElementId = "";
        addElement(pitchGoalElement(goal, getPointFromRect(center, rect)));
      });
      return;
    }
    const toggleTrigger = event.target.closest?.("[data-session-tactical-element-id]");
    if (
      toggleTrigger
      && isSelectionToggleModifier(event)
      && localState.sessionPlannerTacticalTool !== "remove"
    ) {
      event.preventDefault();
      event.stopPropagation();
      toggleSelection(toggleTrigger.dataset.sessionTacticalElementId || "");
      setClickSuppression(true);
      return;
    }
    const handleTrigger = event.target.closest?.("[data-session-tactical-handle]");
    if (handleTrigger && localState.sessionPlannerTacticalTool !== "remove") {
      const element = getElementById(handleTrigger.dataset.sessionTacticalElementId);
      if (!element) {
        return;
      }
      event.preventDefault();
      setSelectedElements([element.id], element.id);
      localState.sessionPlannerTacticalNumberPickerElementId = "";
      localState.sessionPlannerTacticalPendingPoint = null;
      localState.sessionPlannerTacticalDraftLineState = null;
      const handle = handleTrigger.dataset.sessionTacticalHandle;
      const coordinates = getEndpointCoordinates(element);
      localState.sessionPlannerTacticalDragState = {
        elementId: element.id,
        handle,
        startPoint: getCanvasPoint(event, canvas, { snap: false }),
        initialPoint: handle === "start" ? { x: coordinates.x, y: coordinates.y }
          : handle === "control" ? { x: coordinates.controlX, y: coordinates.controlY }
            : { x: coordinates.x2, y: coordinates.y2 },
        canvasRect: canvas.getBoundingClientRect(),
        moved: false,
      };
      refreshCanvas();
      return;
    }
    const rotateTrigger = event.target.closest?.("[data-session-tactical-rotate-handle]");
    if (rotateTrigger && localState.sessionPlannerTacticalTool !== "remove") {
      const element = getElementById(rotateTrigger.dataset.sessionTacticalElementId);
      if (!canRotateEquipment(element, isGoalType)) {
        return;
      }
      event.preventDefault();
      setSelectedElements([element.id], element.id);
      localState.sessionPlannerTacticalNumberPickerElementId = "";
      localState.sessionPlannerTacticalPendingPoint = null;
      localState.sessionPlannerTacticalDraftLineState = null;
      localState.sessionPlannerTacticalDragState = {
        elementId: element.id,
        rotate: true,
        initialRotation: normalizeRotation(element.rotation),
        startAngle: getRotationFromEvent(event, element, canvas.getBoundingClientRect()),
        canvasRect: canvas.getBoundingClientRect(),
        moved: false,
      };
      return;
    }
    // Once a stroke is started, the next point can land on a player or
    // cross an existing line without changing the selection mid-drawing.
    const continuingStroke = localState.sessionPlannerTacticalPendingPoint && isLineTool();
    if (toggleTrigger && !continuingStroke && localState.sessionPlannerTacticalTool !== "remove") {
      const element = getElementById(toggleTrigger.dataset.sessionTacticalElementId);
      if (!element) {
        return;
      }
      event.preventDefault();
      const repeatPlayer = lastTap?.id === element.id && lastTap.tool === localState.sessionPlannerTacticalTool
        && Date.now() - lastTap.time < 500 && getSelectedElementIds().includes(element.id);
      const dragIds = getDragElementIds(event, element.id);
      const initialElements = dragIds
        .map((elementId) => getElementById(elementId))
        .filter(Boolean)
        .map(cloneElement);
      setSelectedElements(dragIds, element.id);
      localState.sessionPlannerTacticalNumberPickerElementId = "";
      localState.sessionPlannerTacticalPendingPoint = null;
      localState.sessionPlannerTacticalDraftLineState = null;
      syncInspector();
      localState.sessionPlannerTacticalDragState = {
        elementId: element.id,
        elementIds: dragIds,
        repeatPlayer,
        coarsePointer: isSessionPlannerTacticalCoarsePointer(event),
        canvasRect: canvas.getBoundingClientRect(),
        startPoint: getCanvasPoint(event, canvas),
        initialElement: cloneElement(element),
        initialElements,
        moved: false,
      };
      return;
    }
    if (isPlacementTool()) {
      event.preventDefault();
      localState.sessionPlannerTacticalNumberPickerElementId = "";
      const canvasRect = canvas.getBoundingClientRect();
      const point = getCanvasPoint(event, canvas, { snap: false });
      localState.sessionPlannerTacticalPendingPoint = null;
      localState.sessionPlannerTacticalDraftLineState = null;
      localState.sessionPlannerTacticalSelectionState = {
        canvasRect,
        startPoint: point,
        placementPoint: getCanvasPoint(event, canvas),
        currentPoint: point,
        coarsePointer: isSessionPlannerTacticalCoarsePointer(event),
        moved: false,
      };
      return;
    }
    if (localState.sessionPlannerTacticalTool === "freehand") {
      event.preventDefault();
      const canvasRect = canvas.getBoundingClientRect();
      const point = getCanvasPoint(event, canvas, { snap: false });
      localState.sessionPlannerTacticalFreehandState = {
        canvasRect,
        points: [point],
        color: localState.sessionPlannerTacticalColor,
        lineWidth: localState.sessionPlannerTacticalLineWidth,
        lineStyle: localState.sessionPlannerTacticalLineStyle,
      };
      refreshCanvas();
      return;
    }
    if (isLineTool()) {
      event.preventDefault();
      const canvasRect = canvas.getBoundingClientRect();
      const point = getCanvasPoint(event, canvas);
      const pendingPointAtStart = localState.sessionPlannerTacticalPendingPoint
        ? { ...localState.sessionPlannerTacticalPendingPoint }
        : null;
      clearSelection();
      localState.sessionPlannerTacticalPendingPoint = null;
      localState.sessionPlannerTacticalDraftLineState = {
        type: localState.sessionPlannerTacticalTool,
        canvasRect,
        startPoint: point,
        currentPoint: point,
        pendingPointAtStart,
        moved: false,
      };
      refreshCanvas();
    }
  }

  function updateDrag(event) {
    if (localState.sessionPlannerTacticalDraftLineState) {
      const draftLine = localState.sessionPlannerTacticalDraftLineState;
      const point = getPointFromRect(event, draftLine.canvasRect);
      const distance = Math.hypot(
        point.x - draftLine.startPoint.x,
        point.y - draftLine.startPoint.y
      );
      draftLine.currentPoint = point;
      draftLine.moved = distance > 0.35;
      refreshCanvas();
      return;
    }
    if (localState.sessionPlannerTacticalSelectionState) {
      const selection = localState.sessionPlannerTacticalSelectionState;
      const point = getPointFromRect(event, selection.canvasRect, { snap: false });
      const distance = Math.hypot(
        point.x - selection.startPoint.x,
        point.y - selection.startPoint.y
      );
      selection.currentPoint = point;
      selection.moved = distance > 0.35;
      refreshCanvas();
      return;
    }
    if (localState.sessionPlannerTacticalDragState) {
      const dragState = localState.sessionPlannerTacticalDragState;
      const rect = getCanvasRect() || dragState.canvasRect;
      const point = getPointFromRect(event, rect, dragState.handle ? { snap: false } : {});
      if (dragState.handle) {
        const dx = point.x - dragState.startPoint.x;
        const dy = point.y - dragState.startPoint.y;
        if (!dragState.moved && Math.hypot(dx * rect.width / 100, dy * rect.height / 100) < 2) return;
        // Keep the original grab offset, including when the handle is clicked off-centre.
        updateHandle(dragState.elementId, dragState.handle, {
          x: dragState.initialPoint.x + dx,
          y: dragState.initialPoint.y + dy,
        });
        dragState.moved = true;
        refreshCanvas();
        return;
      }
      if (dragState.rotate) {
        const element = getElementById(dragState.elementId);
        if (canRotateEquipment(element, isGoalType)) {
          const rotation = normalizeRotation(dragState.initialRotation
            + getRotationFromEvent(event, element, rect) - dragState.startAngle);
          if (rotation === normalizeRotation(element.rotation)) return;
          element.rotation = rotation;
          dragState.moved = true;
          refreshCanvas();
        }
        return;
      }
      const deltaX = point.x - dragState.startPoint.x;
      const deltaY = point.y - dragState.startPoint.y;
      if (Math.abs(deltaX) > 0.1 || Math.abs(deltaY) > 0.1) {
        dragState.moved = true;
        moveElements(
          dragState.elementIds ?? [dragState.elementId],
          deltaX,
          deltaY
        );
        refreshCanvas();
      }
      return;
    }
    if (localState.sessionPlannerTacticalFreehandState) {
      const freehand = localState.sessionPlannerTacticalFreehandState;
      const point = getPointFromRect(event, freehand.canvasRect, { snap: false });
      const lastPoint = freehand.points.at(-1);
      if (Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y) > 0.55) {
        freehand.points.push(point);
        refreshCanvas();
      }
    }
  }

  function finishDrag() {
    if (localState.sessionPlannerTacticalDraftLineState) {
      const draftLine = localState.sessionPlannerTacticalDraftLineState;
      localState.sessionPlannerTacticalDraftLineState = null;
      setClickSuppression(true);
      const lineAction = finishSessionPlannerTacticalDraftLine(draftLine);
      if (lineAction.action === "pending") {
        localState.sessionPlannerTacticalPendingPoint = lineAction.pendingPoint;
        refreshCanvas();
        return;
      }
      addElement(
        createLineElement(
          lineAction.type,
          lineAction.from,
          lineAction.to,
          lineAction.options
        )
      );
      return;
    }
    if (localState.sessionPlannerTacticalSelectionState) {
      const selection = localState.sessionPlannerTacticalSelectionState;
      const rect = getSelectionRect(selection);
      localState.sessionPlannerTacticalSelectionState = null;
      setClickSuppression(selection.moved);
      if (!selection.moved && isPlacementTool()) {
        const shouldPlace = selection.coarsePointer
          || shouldPlaceDoubleClick(selection.startPoint);
        if (shouldPlace) {
          setClickSuppression(true);
          if (!addPlacementElement(selection.placementPoint)) {
            refreshCanvas();
          }
          return;
        }
        clearSelection();
      }
      if (selection.moved && rect) {
        setSelectedElements(getElementsInRect(rect).map((element) => element.id));
      }
      refreshCanvas();
      return;
    }
    if (localState.sessionPlannerTacticalDragState) {
      const dragState = localState.sessionPlannerTacticalDragState;
      setClickSuppression(dragState.moved);
      localState.sessionPlannerTacticalDragState = null;
      if (!dragState.moved && !dragState.handle && !dragState.rotate && dragState.elementIds?.length === 1) {
        const item = getElementById(dragState.elementId);
        if (isPlayerType?.(item?.type)) {
          if (dragState.repeatPlayer) {
            setClickSuppression(true);
            openNumberPicker(item.id);
            return;
          }
          previousPlayerTap = { id: item.id, time: Date.now(), tool: localState.sessionPlannerTacticalTool };
        }
        if (["zone", "dashed-zone", "ellipse"].includes(item?.type) && isPlacementTool()
            && (dragState.coarsePointer || shouldPlaceDoubleClick(dragState.startPoint))) {
          setClickSuppression(true);
          if (!addPlacementElement(dragState.startPoint)) refreshCanvas();
          return;
        }
      }
      refreshCanvas({ persist: dragState.moved });
    }
    if (localState.sessionPlannerTacticalFreehandState) {
      const freehand = localState.sessionPlannerTacticalFreehandState;
      localState.sessionPlannerTacticalFreehandState = null;
      if (freehand.points.length > 1) {
        addElement({
          type: "freehand",
          x: freehand.points[0].x,
          y: freehand.points[0].y,
          points: freehand.points,
          color: freehand.color,
          lineWidth: freehand.lineWidth,
          lineStyle: freehand.lineStyle,
        });
        return;
      }
      clearSelection();
      refreshCanvas();
    }
  }

  return {
    finishDrag,
    handleKeyboardAction,
    startDrag,
    updateDrag,
  };
}
