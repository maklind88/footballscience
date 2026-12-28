import { tacticalEquipmentPreset } from "./session-planner-tactical-agility.mjs";
import { createSessionPlannerTacticalSelectionHelpers } from "./session-planner-tactical-selection-helpers.mjs";
import { createSessionPlannerTacticalTransformHelpers } from "./session-planner-tactical-transform-helpers.mjs";
import {
  createSessionPlannerTacticalArrangeClipboardController,
} from "./session-planner-tactical-arrange-clipboard-controller.mjs";
import {
  createSessionPlannerTacticalInteractionController,
} from "./session-planner-tactical-interaction-controller.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import {
  isSessionPlannerTacticalLineTool as isTacticalLineTool,
  isSessionPlannerTacticalPlacementTool as isTacticalPlacementTool,
  shouldPlaceSessionPlannerTacticalDoubleClick as evaluateTacticalDoubleClick,
  shouldSkipRepeatedSessionPlannerTacticalPlacement as evaluateRepeatedPlacement,
} from "./session-planner-tactical-placement-helpers.mjs";
import { advanceSessionPlannerTacticalLineClick } from "./session-planner-tactical-line-interaction-helpers.mjs";
import { createSessionPlannerTacticalSelection } from "./session-planner-tactical-selection.mjs";
import { focusTacticalDrawing } from "./session-planner-tactical-viewport.mjs";
import { createSessionPlannerTacticalEditing } from "./session-planner-tactical-editing.mjs";

export function createSessionPlannerTacticalController(deps = {}) {
  const {
    canEditSessionPlanner,
    clamp,
    cloneSessionPlannerTacticalElement,
    createSessionPlannerLineElement,
    createSessionPlannerStableId,
    getDefaultTacticalColor,
    getDefaultTacticalLineStyle,
    getSessionPlannerSelectedBlock,
    getSessionPlannerTacticalEndpointCoordinates,
    isSessionPlannerTacticalGoalType,
    isSessionPlannerTacticalPlayerType,
    normalizeSessionPlannerTacticalPitchMode,
    normalizeSessionPlannerTacticalPlayerBadge,
    normalizeTacticalColor,
    normalizeTacticalLineStyle,
    normalizeTacticalLineWidth,
    normalizeTacticalRotation,
    persistSessionPlannerTacticalElements,
    renderSessionPlannerExerciseVisual,
    renderSessionPlannerWorkspace,
    sessionPlannerTacticalSnapStep,
    showSessionPlannerToast,
    ui,
    undoSessionPlannerBoardHistory,
    win,
    getLocalState,
    setLocalState,
  } = deps;
  const local = new Proxy({}, {
    get(_target, property) {
      return getLocalState?.()?.[property];
    },
    set(_target, property, value) {
      setLocalState?.({ [property]: value });
      return true;
    },
  });
  const selectionHelpers = createSessionPlannerTacticalSelectionHelpers({
    clamp,
    getEndpointCoordinates: getSessionPlannerTacticalEndpointCoordinates,
    isStrokeElement: isSessionPlannerTacticalStrokeElement,
  });
  const transformHelpers = createSessionPlannerTacticalTransformHelpers({
    clamp,
    cloneElement: cloneSessionPlannerTacticalElement,
  });
  const {
    getBoundsCollection: getSessionPlannerTacticalBoundsCollection,
    getElementBounds: getSessionPlannerTacticalElementBounds,
    getElementSelectionPoints: getSessionPlannerTacticalElementSelectionPoints,
    getSelectionRect: getSessionPlannerTacticalSelectionRectFromState,
    isElementInSelectionRect: isSessionPlannerTacticalElementInSelectionRect,
    isPointInRect: isSessionPlannerTacticalPointInRect,
    uniqueValues,
  } = selectionHelpers;
  const {
    clampMovedPoint: clampMovedTacticalPoint,
    getArrangeSpacing: getSessionPlannerTacticalArrangeSpacing,
    moveElementByDelta: moveSessionPlannerTacticalElementByDelta,
    moveElementCenterTo: moveSessionPlannerTacticalElementCenterTo,
    moveElementFromInitial: moveSessionPlannerTacticalElementFromInitial,
  } = transformHelpers;
  const {
    clearSessionPlannerTacticalSelection, getSelectedSessionPlannerTacticalElement,
    getSelectedSessionPlannerTacticalElements, getSessionPlannerTacticalCanvasPoint,
    getSessionPlannerTacticalDragElementIds, getSessionPlannerTacticalElementById,
    getSessionPlannerTacticalElementsInRect, getSessionPlannerTacticalPointFromRect,
    getSessionPlannerTacticalSelectedElementIds, getSessionPlannerTacticalSelectionRect,
    isSessionPlannerTacticalElementSelected, isSessionPlannerTacticalSelectionToggleModifier,
    openSessionPlannerTacticalNumberPicker, renderSessionPlannerTacticalSelectionBox,
    setSessionPlannerTacticalClickSuppression, setSessionPlannerTacticalPitchMode,
    setSessionPlannerTacticalSelectedElements, shouldDragSessionPlannerTacticalSelectionGroup,
    shouldSnapSessionPlannerTacticalEvent, snapSessionPlannerTacticalPoint, snapSessionPlannerTacticalValue,
    updateSelectedSessionPlannerTacticalPlayerBadges, updateSessionPlannerTacticalPlayerNumber,
  } = createSessionPlannerTacticalSelection({
    canEditSessionPlanner, clamp, getSessionPlannerSelectedBlock,
    getSessionPlannerTacticalSelectionRectFromState, isSessionPlannerTacticalPlayerType, local,
    normalizeSessionPlannerTacticalPitchMode, normalizeSessionPlannerTacticalPlayerBadge,
    persistSessionPlannerTacticalElements, refreshSessionPlannerTacticalboardCanvas, selectionHelpers,
    sessionPlannerTacticalSnapStep, uniqueValues,
  });
  const {
    addSessionPlannerTacticalElement, clearSelectedSessionPlannerTacticalBoard,
    getSessionPlannerTacticalRotationFromEvent, isSessionPlannerTacticalEndpointElement,
    moveSessionPlannerTacticalElements, removeSelectedSessionPlannerTacticalElement,
    removeSessionPlannerTacticalElement, setSessionPlannerTacticalTool,
    syncSessionPlannerTacticalboardInspector, undoSelectedSessionPlannerTacticalBoardAction,
    updateSelectedSessionPlannerTacticalElement, updateSessionPlannerTacticalElementHandle,
    updateSessionPlannerTacticalLineStyle,
  } = createSessionPlannerTacticalEditing({
    canEditSessionPlanner, clamp, clearSessionPlannerTacticalSelection, cloneSessionPlannerTacticalElement,
    confirmTacticalAction, deps, getDefaultTacticalColor, getDefaultTacticalLineStyle,
    getSelectedSessionPlannerTacticalElement, getSelectedSessionPlannerTacticalElements,
    getSessionPlannerSelectedBlock, getSessionPlannerTacticalElementById,
    getSessionPlannerTacticalSelectedElementIds, isSessionPlannerTacticalLineTool,
    isSessionPlannerTacticalStrokeElement, local, moveSessionPlannerTacticalElementFromInitial,
    normalizeTacticalColor, normalizeTacticalLineStyle, normalizeTacticalLineWidth, normalizeTacticalRotation,
    refreshSessionPlannerTacticalboardCanvas, renderSessionPlannerWorkspace,
    setSessionPlannerTacticalClickSuppression, setSessionPlannerTacticalSelectedElements, ui,
    undoSessionPlannerBoardHistory,
  });

  const arrangeClipboardController = createSessionPlannerTacticalArrangeClipboardController({
    canEdit: canEditSessionPlanner,
    clamp,
    clearSelection: clearSessionPlannerTacticalSelection,
    cloneElement: cloneSessionPlannerTacticalElement,
    createStableId: createSessionPlannerStableId,
    getArrangeSpacing: getSessionPlannerTacticalArrangeSpacing,
    getBoundsCollection: getSessionPlannerTacticalBoundsCollection,
    getSelectedBlock: getSessionPlannerSelectedBlock,
    getSelectedElements: getSelectedSessionPlannerTacticalElements,
    localState: local,
    moveElementCenterTo: moveSessionPlannerTacticalElementCenterTo,
    moveElementFromInitial: moveSessionPlannerTacticalElementFromInitial,
    refreshCanvas: refreshSessionPlannerTacticalboardCanvas,
    showToast: showSessionPlannerToast,
  });
  const {
    arrangeSelectedElements: arrangeSelectedSessionPlannerTacticalElements,
    copySelectedElements: copySelectedSessionPlannerTacticalElements,
    pasteClipboard: pasteSessionPlannerTacticalClipboard,
  } = arrangeClipboardController;
  const interactionController = createSessionPlannerTacticalInteractionController({
    addElement: addSessionPlannerTacticalElement,
    addPlacementElement: addSessionPlannerTacticalPlacementElement,
    canEdit: canEditSessionPlanner,
    clearSelection: clearSessionPlannerTacticalSelection,
    cloneElement: cloneSessionPlannerTacticalElement,
    createLineElement: createSessionPlannerLineElement,
    getCanvasPoint: getSessionPlannerTacticalCanvasPoint,
    getDragElementIds: getSessionPlannerTacticalDragElementIds,
    getElementById: getSessionPlannerTacticalElementById,
    getElementsInRect: getSessionPlannerTacticalElementsInRect,
    getEndpointCoordinates: getSessionPlannerTacticalEndpointCoordinates,
    getPointFromRect: getSessionPlannerTacticalPointFromRect,
    getCanvasRect: () => ui.sessionPlannerWorkspace
      ?.querySelector("[data-session-tactical-canvas]")?.getBoundingClientRect(),
    getRotationFromEvent: getSessionPlannerTacticalRotationFromEvent,
    getSelectedElementIds: getSessionPlannerTacticalSelectedElementIds,
    getSelectionRect: getSessionPlannerTacticalSelectionRect,
    isGoalType: isSessionPlannerTacticalGoalType,
    isPlayerType: isSessionPlannerTacticalPlayerType,
    openNumberPicker: openSessionPlannerTacticalNumberPicker,
    isLineTool: isSessionPlannerTacticalLineTool,
    isPlacementTool: isSessionPlannerTacticalPlacementTool,
    isSelectionToggleModifier: isSessionPlannerTacticalSelectionToggleModifier,
    localState: local,
    moveElementByDelta: moveSessionPlannerTacticalElementByDelta,
    moveElements: moveSessionPlannerTacticalElements,
    normalizeRotation: normalizeTacticalRotation,
    refreshCanvas: refreshSessionPlannerTacticalboardCanvas,
    setClickSuppression: setSessionPlannerTacticalClickSuppression,
    setSelectedElements: setSessionPlannerTacticalSelectedElements,
    shouldPlaceDoubleClick: shouldPlaceSessionPlannerTacticalDoubleClick,
    syncInspector: syncSessionPlannerTacticalboardInspector,
    toggleSelection: toggleSessionPlannerTacticalElementSelection,
    updateHandle: updateSessionPlannerTacticalElementHandle,
  });
  const {
    finishDrag: finishSessionPlannerTacticalDrag,
    handleKeyboardAction: handleSessionPlannerTacticalKeyboardAction,
    startDrag: startSessionPlannerTacticalDrag,
    updateDrag: updateSessionPlannerTacticalDrag,
  } = interactionController;

  function restoreSessionPlannerTacticalFocus(canvasWrap, focusTarget = null) {
    if (!focusTarget?.elementId) {
      return;
    }
    const candidates = canvasWrap?.querySelectorAll?.("[data-session-tactical-element-id]") || [];
    const target = Array.from(candidates).find((candidate) => {
      if (candidate.dataset?.sessionTacticalElementId !== focusTarget.elementId) {
        return false;
      }
      if (focusTarget.handle) {
        return candidate.dataset?.sessionTacticalHandle === focusTarget.handle;
      }
      if (focusTarget.rotate) {
        return candidate.hasAttribute?.("data-session-tactical-rotate-handle");
      }
      return !candidate.dataset?.sessionTacticalHandle
  && !candidate.hasAttribute?.("data-session-tactical-rotate-handle")
  && candidate.getAttribute?.("aria-hidden") !== "true";
    });
    target?.focus?.({ preventScroll: true });
  }

  function confirmTacticalAction(config = {}) {
    return confirmPlatformAction({
      eyebrow: "Tactical Board",
      win,
      ...config,
    });
  }

  function refreshSessionPlannerTacticalboardCanvas(options = {}) {
    const block = getSessionPlannerSelectedBlock();
    if (options.persist) {
      persistSessionPlannerTacticalElements(block);
    }
    const canvasWrap = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-canvas-wrap]");
    if (!local.sessionPlannerTacticalboardOpen || !canvasWrap || !block) {
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      return;
    }
    // Replacing the drawing must not move a scrolled portrait pitch under the pointer.
    const scrollContainers = [canvasWrap, canvasWrap.closest?.(".session-tacticalboard-layout")]
      .filter(Boolean).map((node) => ({ node, top: node.scrollTop, left: node.scrollLeft }));
    canvasWrap.innerHTML = renderSessionPlannerExerciseVisual(block, { large: true, editor: true });
    scrollContainers.forEach(({ node, top, left }) => {
      if (Number.isFinite(top)) node.scrollTop = top;
      if (Number.isFinite(left)) node.scrollLeft = left;
    });
    syncSessionPlannerTacticalboardInspector();
    if (options.fitDrawing) focusTacticalDrawing(ui.sessionPlannerWorkspace);
    restoreSessionPlannerTacticalFocus(canvasWrap, options.focusTarget);
  }
  function isSessionPlannerTacticalLineTool(tool = local.sessionPlannerTacticalTool) {
    return isTacticalLineTool(tool);
  }
  function isSessionPlannerTacticalStrokeElement(element = {}) {
    return Boolean(element) && (isSessionPlannerTacticalLineTool(element.type) || element.type === "freehand");
  }
  function isSessionPlannerTacticalPlacementTool(tool = local.sessionPlannerTacticalTool) {
    return isTacticalPlacementTool(tool);
  }
  function toggleSessionPlannerTacticalElementSelection(elementId, options = {}) {
    if (!elementId) {
      return;
    }
    const selectedIds = getSessionPlannerTacticalSelectedElementIds();
    const isSelected = selectedIds.includes(elementId);
    const nextIds = isSelected
      ? selectedIds.filter((selectedId) => selectedId !== elementId)
      : [...selectedIds, elementId];
    setSessionPlannerTacticalSelectedElements(nextIds, isSelected ? nextIds[0] ?? "" : elementId);
    local.sessionPlannerTacticalNumberPickerElementId = "";
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalSelectionState = null;
    syncSessionPlannerTacticalboardInspector();
    refreshSessionPlannerTacticalboardCanvas(options);
  }
  function shouldPlaceSessionPlannerTacticalDoubleClick(point) {
    const result = evaluateTacticalDoubleClick({
      point,
      previousClick: local.sessionPlannerTacticalLastPlacementClick,
      tool: local.sessionPlannerTacticalTool,
    });
    local.sessionPlannerTacticalLastPlacementClick = result.nextClick;
    return result.shouldPlace;
  }
  function shouldSkipRepeatedSessionPlannerTacticalPlacement(point) {
    const result = evaluateRepeatedPlacement({
      point,
      previousPlacement: local.sessionPlannerTacticalLastPlacement,
      tool: local.sessionPlannerTacticalTool,
    });
    local.sessionPlannerTacticalLastPlacement = result.nextPlacement;
    return result.shouldSkip;
  }
  function addSessionPlannerTacticalPlacementElement(point) {
    if (!point || !isSessionPlannerTacticalPlacementTool()) {
      return false;
    }
    if (shouldSkipRepeatedSessionPlannerTacticalPlacement(point)) {
      return false;
    }
    const { x, y } = point;
    if (local.sessionPlannerTacticalTool === "text") {
      const label = win.prompt("Text on board", "Coaching point");
      if (!label) {
        return false;
      }
      addSessionPlannerTacticalElement({
        type: "text",
        x,
        y,
        label,
        color: local.sessionPlannerTacticalColor,
      });
      return true;
    }
    addSessionPlannerTacticalElement({
      ...tacticalEquipmentPreset(local.sessionPlannerTacticalTool),
      x,
      y,
      color: local.sessionPlannerTacticalColor,
    });
    return true;
  }
  function handleSessionPlannerTacticalCanvasClick(event, canvas) {
    if (!canEditSessionPlanner() || !canvas || event.target.closest?.("[data-session-pitch-goal]")) {
      return;
    }
    const clickedElement = event.target.closest?.("[data-session-tactical-element-id]");
    if (local.sessionPlannerTacticalSuppressNextClick) {
      const shouldSuppressClick = Date.now() - local.sessionPlannerTacticalSuppressNextClickAt <= 240;
      setSessionPlannerTacticalClickSuppression(false);
      if (shouldSuppressClick) {
        return;
      }
    }
    if (local.sessionPlannerTacticalTool === "remove" && clickedElement) {
      local.sessionPlannerTacticalNumberPickerElementId = "";
      removeSessionPlannerTacticalElement(clickedElement.dataset.sessionTacticalElementId);
      return;
    }
    if (clickedElement) {
      const elementId = clickedElement.dataset.sessionTacticalElementId || "";
      if (isSessionPlannerTacticalSelectionToggleModifier(event)) {
        toggleSessionPlannerTacticalElementSelection(elementId);
        return;
      }
      local.sessionPlannerTacticalNumberPickerElementId =
  local.sessionPlannerTacticalNumberPickerElementId === elementId ? local.sessionPlannerTacticalNumberPickerElementId : "";
      setSessionPlannerTacticalSelectedElements([elementId], elementId);
      local.sessionPlannerTacticalPendingPoint = null;
      local.sessionPlannerTacticalDraftLineState = null;
      refreshSessionPlannerTacticalboardCanvas({
        focusTarget: { elementId },
      });
      return;
    }
    clearSessionPlannerTacticalSelection();
    local.sessionPlannerTacticalNumberPickerElementId = "";
    local.sessionPlannerTacticalDraftLineState = null;
    syncSessionPlannerTacticalboardInspector();
    if (local.sessionPlannerTacticalTool === "freehand") {
      return;
    }
    const point = getSessionPlannerTacticalCanvasPoint(event, canvas);
    if (isSessionPlannerTacticalLineTool()) {
      const lineAction = advanceSessionPlannerTacticalLineClick(
        local.sessionPlannerTacticalTool,
        local.sessionPlannerTacticalPendingPoint,
        point
      );
      if (lineAction.action === "pending") {
        local.sessionPlannerTacticalPendingPoint = lineAction.pendingPoint;
        refreshSessionPlannerTacticalboardCanvas();
        return;
      }
      addSessionPlannerTacticalElement(
        createSessionPlannerLineElement(
          lineAction.type,
          lineAction.from,
          lineAction.to,
          lineAction.options
        )
      );
      local.sessionPlannerTacticalPendingPoint = null;
      return;
    }
    const clickCount = Number(event.detail) || 1;
    if (isSessionPlannerTacticalPlacementTool() && clickCount >= 2) {
      addSessionPlannerTacticalPlacementElement(point);
    }
  }
  function handleSessionPlannerTacticalCanvasDoubleClick(event, canvas) {
    if (!canEditSessionPlanner() || !canvas || event.target.closest?.("[data-session-pitch-goal]")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setSessionPlannerTacticalClickSuppression(false);
    const clickedElement = event.target.closest?.("[data-session-tactical-element-id]");
    if (clickedElement) {
      const elementId = clickedElement.dataset.sessionTacticalElementId || "";
      const element = getSessionPlannerTacticalElementById(elementId);
      if (isSessionPlannerTacticalPlayerType(element?.type)) {
        openSessionPlannerTacticalNumberPicker(elementId);
      } else {
        local.sessionPlannerTacticalNumberPickerElementId = "";
        setSessionPlannerTacticalSelectedElements([elementId], elementId);
        refreshSessionPlannerTacticalboardCanvas();
      }
      return;
    }
    if (!isSessionPlannerTacticalPlacementTool()) {
      return;
    }
    const point = getSessionPlannerTacticalCanvasPoint(event, canvas);
    addSessionPlannerTacticalPlacementElement(point);
  }

  return {
    refreshSessionPlannerTacticalboardCanvas,
    isSessionPlannerTacticalLineTool,
    isSessionPlannerTacticalStrokeElement,
    isSessionPlannerTacticalPlacementTool,
    uniqueValues,
    getSessionPlannerTacticalSelectedElementIds,
    setSessionPlannerTacticalSelectedElements,
    isSessionPlannerTacticalSelectionToggleModifier,
    toggleSessionPlannerTacticalElementSelection,
    clearSessionPlannerTacticalSelection,
    setSessionPlannerTacticalClickSuppression,
    setSessionPlannerTacticalPitchMode,
    openSessionPlannerTacticalNumberPicker,
    updateSessionPlannerTacticalPlayerNumber,
    updateSelectedSessionPlannerTacticalPlayerBadges,
    isSessionPlannerTacticalElementSelected,
    shouldDragSessionPlannerTacticalSelectionGroup,
    getSessionPlannerTacticalDragElementIds,
    setSessionPlannerTacticalTool,
    clearSelectedSessionPlannerTacticalBoard,
    undoSelectedSessionPlannerTacticalBoardAction,
    removeSessionPlannerTacticalElement,
    removeSelectedSessionPlannerTacticalElement,
    addSessionPlannerTacticalElement,
    snapSessionPlannerTacticalValue,
    snapSessionPlannerTacticalPoint,
    shouldSnapSessionPlannerTacticalEvent,
    getSessionPlannerTacticalCanvasPoint,
    getSessionPlannerTacticalPointFromRect,
    getSessionPlannerTacticalElementById,
    getSessionPlannerTacticalSelectionRect,
    getSessionPlannerTacticalElementBounds,
    isSessionPlannerTacticalPointInRect,
    getSessionPlannerTacticalElementSelectionPoints,
    isSessionPlannerTacticalElementInSelectionRect,
    getSessionPlannerTacticalElementsInRect,
    renderSessionPlannerTacticalSelectionBox,
    getSelectedSessionPlannerTacticalElement,
    getSelectedSessionPlannerTacticalElements,
    syncSessionPlannerTacticalboardInspector,
    updateSelectedSessionPlannerTacticalElement,
    updateSessionPlannerTacticalLineStyle,
    clampMovedTacticalPoint,
    moveSessionPlannerTacticalElementFromInitial,
    moveSessionPlannerTacticalElements,
    moveSessionPlannerTacticalElementByDelta,
    getSessionPlannerTacticalBoundsCollection,
    getSessionPlannerTacticalArrangeSpacing,
    moveSessionPlannerTacticalElementCenterTo,
    arrangeSelectedSessionPlannerTacticalElements,
    copySelectedSessionPlannerTacticalElements,
    pasteSessionPlannerTacticalClipboard,
    isSessionPlannerTacticalEndpointElement,
    updateSessionPlannerTacticalElementHandle,
    getSessionPlannerTacticalRotationFromEvent,
    shouldPlaceSessionPlannerTacticalDoubleClick,
    shouldSkipRepeatedSessionPlannerTacticalPlacement,
    addSessionPlannerTacticalPlacementElement,
    handleSessionPlannerTacticalCanvasClick,
    handleSessionPlannerTacticalCanvasDoubleClick,
    handleSessionPlannerTacticalKeyboardAction,
    startSessionPlannerTacticalDrag,
    updateSessionPlannerTacticalDrag,
    finishSessionPlannerTacticalDrag,
  };
}
