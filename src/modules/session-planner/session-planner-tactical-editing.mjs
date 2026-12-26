import { createBallPile, SESSION_PLANNER_TACTICAL_TOOLS } from "./session-planner-tactical-placement-helpers.mjs";

export function createSessionPlannerTacticalEditing({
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
}) {
  function setSessionPlannerTacticalTool(tool) {
    if (!SESSION_PLANNER_TACTICAL_TOOLS.has(tool)) {
      return;
    }
    local.sessionPlannerTacticalTool = tool;
    if (tool !== "remove") {
      local.sessionPlannerTacticalColor = getDefaultTacticalColor(tool === "ball-pile" ? "ball" : tool);
      local.sessionPlannerTacticalLineStyle = getDefaultTacticalLineStyle(tool);
    }
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalFreehandState = null;
    local.sessionPlannerTacticalSelectionState = null;
    local.sessionPlannerTacticalLastPlacementClick = null;
    local.sessionPlannerTacticalLastPlacement = null;
    setSessionPlannerTacticalClickSuppression(false);
    clearSessionPlannerTacticalSelection();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  async function clearSelectedSessionPlannerTacticalBoard() {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const hasDrawings = Array.isArray(block.tacticalElements) && block.tacticalElements.length > 0;
    if (!hasDrawings) {
      return;
    }
    const shouldDeleteAll = await confirmTacticalAction({
      title: "Delete all drawings?",
      message: "Delete all drawings from this exercise board?",
      confirmLabel: "Delete drawings",
      tone: "danger",
    });
    if (!shouldDeleteAll || !canEditSessionPlanner() || block !== getSessionPlannerSelectedBlock()) {
      return;
    }
    block.tacticalElements = [];
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalFreehandState = null;
    local.sessionPlannerTacticalSelectionState = null;
    clearSessionPlannerTacticalSelection();
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
  }
  function undoSelectedSessionPlannerTacticalBoardAction() {
    if (!canEditSessionPlanner()) {
      return;
    }
    undoSessionPlannerBoardHistory("tactical");
  }
  function removeSessionPlannerTacticalElement(elementId) {
    if (!canEditSessionPlanner() || !elementId) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block || !Array.isArray(block.tacticalElements)) {
      return;
    }
    block.tacticalElements = block.tacticalElements.filter((element) => element.id !== elementId);
    setSessionPlannerTacticalSelectedElements(
      getSessionPlannerTacticalSelectedElementIds().filter((selectedId) => selectedId !== elementId)
    );
    local.sessionPlannerTacticalDraftLineState = null;
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
  }
  function removeSelectedSessionPlannerTacticalElement() {
    if (!canEditSessionPlanner()) return;
    const selectedIds = getSessionPlannerTacticalSelectedElementIds();
    if (!selectedIds.length) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block || !Array.isArray(block.tacticalElements)) {
      return;
    }
    const selectedIdSet = new Set(selectedIds);
    block.tacticalElements = block.tacticalElements.filter((element) => !selectedIdSet.has(element.id));
    clearSessionPlannerTacticalSelection();
    local.sessionPlannerTacticalDraftLineState = null;
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
    // A delete from the inspector should leave Undo on the drawing.
    ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-canvas]")?.focus?.({ preventScroll: true });
  }
  function addSessionPlannerTacticalElement(element) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    if (!Array.isArray(block.tacticalElements)) {
      block.tacticalElements = [];
    }
    const additions = element.type === "ball-pile"
      ? createBallPile(element, ui.sessionPlannerWorkspace.querySelector("[data-session-tactical-canvas]"))
      : [element];
    if (!additions.length) return;
    const markers = additions.map(item => cloneSessionPlannerTacticalElement(item));
    block.tacticalElements.push(...markers);
    setSessionPlannerTacticalSelectedElements(markers.map(item => item.id), markers[0].id);
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
  }

  function syncSessionPlannerTacticalboardStatus(selectedElementIds = getSessionPlannerTacticalSelectedElementIds()) {
    const selectedCount = selectedElementIds.length;
    const selectedLabel = `${selectedCount} selected`;
    const modal = ui.sessionPlannerWorkspace?.querySelector(".session-tacticalboard-modal");
    const selectedLabelNode = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-selected-label]");
    const hintState = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-hint-state]");
    if (modal) {
      modal.classList.toggle("has-selection", selectedCount > 0);
      modal.classList.toggle("has-no-selection", selectedCount === 0);
    }
    if (selectedLabelNode) {
      selectedLabelNode.textContent = selectedLabel;
    }
    if (hintState) {
      const frameStatus = hintState.dataset.sessionTacticalFrameStatus || "";
      hintState.textContent = frameStatus ? `${selectedLabel} / Frame ${frameStatus}` : selectedLabel;
    }
  }
  function syncSessionPlannerTacticalboardInspector() {
    deps.onSelectionChange?.();
    const colorInput = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-color]");
    const widthInput = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-width]");
    const styleInput = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-style]");
    const selectedElementIds = getSessionPlannerTacticalSelectedElementIds();
    syncSessionPlannerTacticalboardStatus(selectedElementIds);
    const arrangeCountLabel = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-arrange-count]");
    if (arrangeCountLabel) {
      arrangeCountLabel.textContent = `${selectedElementIds.length} selected`;
    }
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("[data-session-arrange-tactical]")
      ?.forEach((button) => {
        button.disabled = selectedElementIds.length < 2;
      });
    if (!colorInput || !widthInput) {
      return;
    }
    const selectedElement = getSelectedSessionPlannerTacticalElement();
    // Selecting a red player, for example, must not turn the Blue tool red.
    const stroke = isSessionPlannerTacticalStrokeElement(selectedElement);
    const normalizedColor = selectedElement
      ? normalizeTacticalColor(selectedElement.color, getDefaultTacticalColor(selectedElement.type))
      : normalizeTacticalColor(local.sessionPlannerTacticalColor);
    colorInput.value = normalizedColor;
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("[data-session-tactical-color-choice]")
      ?.forEach((button) => {
        const active = normalizeTacticalColor(button.dataset.sessionTacticalColorChoice).toLowerCase() === normalizedColor.toLowerCase();
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    widthInput.value = String(stroke ? normalizeTacticalLineWidth(selectedElement.lineWidth) : local.sessionPlannerTacticalLineWidth);
    if (styleInput) {
      styleInput.value = stroke ? normalizeTacticalLineStyle(selectedElement.lineStyle) : local.sessionPlannerTacticalLineStyle;
    }
  }
  function updateSelectedSessionPlannerTacticalElement(updates = {}) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const selectedElements = getSelectedSessionPlannerTacticalElements();
    if (!selectedElements.length) {
      return;
    }
    selectedElements.forEach((element) => {
      if (Object.prototype.hasOwnProperty.call(updates, "color")) {
        element.color = normalizeTacticalColor(updates.color, getDefaultTacticalColor(element.type));
      }
      if (
        Object.prototype.hasOwnProperty.call(updates, "lineWidth") &&
  isSessionPlannerTacticalStrokeElement(element)
      ) {
        element.lineWidth = normalizeTacticalLineWidth(updates.lineWidth);
      }
      if (
        Object.prototype.hasOwnProperty.call(updates, "lineStyle") &&
  isSessionPlannerTacticalStrokeElement(element)
      ) {
        element.lineStyle = normalizeTacticalLineStyle(updates.lineStyle);
      }
    });
    const primaryElement = getSelectedSessionPlannerTacticalElement();
    if (primaryElement && Object.prototype.hasOwnProperty.call(updates, "rotation")) {
      primaryElement.rotation = normalizeTacticalRotation(updates.rotation);
    }
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
  }
  function updateSessionPlannerTacticalLineStyle(lineStyleValue) {
    local.sessionPlannerTacticalLineStyle = normalizeTacticalLineStyle(lineStyleValue);
    const styleInput = ui.sessionPlannerWorkspace?.querySelector("[data-session-tactical-style]");
    if (styleInput) {
      styleInput.value = local.sessionPlannerTacticalLineStyle;
    }
    if (getSelectedSessionPlannerTacticalElements().some(isSessionPlannerTacticalStrokeElement)) {
      updateSelectedSessionPlannerTacticalElement({ lineStyle: local.sessionPlannerTacticalLineStyle });
    }
  }
  function moveSessionPlannerTacticalElements(elementIds = [], deltaX, deltaY) {
    const initialElements = Array.isArray(local.sessionPlannerTacticalDragState?.initialElements)
      ? local.sessionPlannerTacticalDragState.initialElements
      : [];
    const initialById = new Map(initialElements.map((element) => [element.id, element]));
    elementIds.forEach((elementId) => {
      const element = getSessionPlannerTacticalElementById(elementId);
      const initial = initialById.get(elementId);
      if (element && initial) {
        moveSessionPlannerTacticalElementFromInitial(element, initial, deltaX, deltaY);
      }
    });
  }
  function isSessionPlannerTacticalEndpointElement(element = {}) {
    return isSessionPlannerTacticalLineTool(element.type);
  }
  function updateSessionPlannerTacticalElementHandle(elementId, handle, point) {
    const element = getSessionPlannerTacticalElementById(elementId);
    if (!element || !isSessionPlannerTacticalEndpointElement(element)) {
      return;
    }
    const nextPoint = {
      x: clamp(Number(point.x), 0, 100),
      y: clamp(Number(point.y), 0, 100),
    };
    if (handle === "start") {
      element.x = nextPoint.x;
      element.y = nextPoint.y;
      return;
    }
    if (handle === "control" && element.type === "curve") {
      element.controlX = nextPoint.x;
      element.controlY = nextPoint.y;
      return;
    }
    if (handle === "end") {
      element.x2 = nextPoint.x;
      element.y2 = nextPoint.y;
    }
  }
  function getSessionPlannerTacticalRotationFromEvent(event, element, rect) {
    const centerX = (clamp(Number(element.x), 0, 100) / 100) * rect.width;
    const centerY = (clamp(Number(element.y), 0, 100) / 100) * rect.height;
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const angle = Math.atan2(pointerY - centerY, pointerX - centerX) * (180 / Math.PI) + 90;
    return normalizeTacticalRotation(angle);
  }

  return {
    addSessionPlannerTacticalElement, clearSelectedSessionPlannerTacticalBoard,
    getSessionPlannerTacticalRotationFromEvent, isSessionPlannerTacticalEndpointElement,
    moveSessionPlannerTacticalElements, removeSelectedSessionPlannerTacticalElement,
    removeSessionPlannerTacticalElement, setSessionPlannerTacticalTool,
    syncSessionPlannerTacticalboardInspector, undoSelectedSessionPlannerTacticalBoardAction,
    updateSelectedSessionPlannerTacticalElement, updateSessionPlannerTacticalElementHandle,
    updateSessionPlannerTacticalLineStyle,
  };
}
