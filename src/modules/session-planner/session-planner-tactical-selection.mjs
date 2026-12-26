import { updateTacticalPlayerIdentity } from "./session-planner-tactical-player-identity.mjs";

export function createSessionPlannerTacticalSelection({
  canEditSessionPlanner, clamp, getSessionPlannerSelectedBlock,
  getSessionPlannerTacticalSelectionRectFromState, isSessionPlannerTacticalPlayerType, local,
  normalizeSessionPlannerTacticalPitchMode, normalizeSessionPlannerTacticalPlayerBadge,
  persistSessionPlannerTacticalElements, refreshSessionPlannerTacticalboardCanvas, selectionHelpers,
  sessionPlannerTacticalSnapStep, uniqueValues,
}) {
  function getSessionPlannerTacticalSelectedElementIds() {
    const block = getSessionPlannerSelectedBlock();
    if (!block || !Array.isArray(block.tacticalElements)) {
      local.sessionPlannerTacticalSelectedElementIds = [];
      local.sessionPlannerTacticalSelectedElementId = "";
      return [];
    }
    const validIds = new Set(block.tacticalElements.map((element) => element.id));
    const nextIds = uniqueValues([
      ...local.sessionPlannerTacticalSelectedElementIds,
      local.sessionPlannerTacticalSelectedElementId,
    ]).filter((id) => id && validIds.has(id));
    local.sessionPlannerTacticalSelectedElementIds = nextIds;
    local.sessionPlannerTacticalSelectedElementId =
  nextIds.includes(local.sessionPlannerTacticalSelectedElementId)
    ? local.sessionPlannerTacticalSelectedElementId
    : nextIds[0] ?? "";
    return nextIds;
  }
  function setSessionPlannerTacticalSelectedElements(elementIds = [], primaryId = "") {
    const block = getSessionPlannerSelectedBlock();
    const validIds = new Set(
      block && Array.isArray(block.tacticalElements)
        ? block.tacticalElements.map((element) => element.id)
        : []
    );
    const nextIds = uniqueValues(elementIds).filter((id) => id && validIds.has(id));
    local.sessionPlannerTacticalSelectedElementIds = nextIds;
    local.sessionPlannerTacticalSelectedElementId =
  primaryId && nextIds.includes(primaryId)
    ? primaryId
    : nextIds[0] ?? "";
  }
  function isSessionPlannerTacticalSelectionToggleModifier(event) {
    return Boolean(event?.metaKey || event?.ctrlKey);
  }

  function clearSessionPlannerTacticalSelection() {
    setSessionPlannerTacticalSelectedElements([]);
    local.sessionPlannerTacticalNumberPickerElementId = "";
  }
  function setSessionPlannerTacticalClickSuppression(isSuppressed) {
    local.sessionPlannerTacticalSuppressNextClick = Boolean(isSuppressed);
    local.sessionPlannerTacticalSuppressNextClickAt = local.sessionPlannerTacticalSuppressNextClick ? Date.now() : 0;
  }
  function setSessionPlannerTacticalPitchMode(mode) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const nextMode = normalizeSessionPlannerTacticalPitchMode(mode);
    if (block.tacticalPitchMode === nextMode) {
      return;
    }
    block.tacticalPitchMode = nextMode;
    persistSessionPlannerTacticalElements(block);
    refreshSessionPlannerTacticalboardCanvas({ fitDrawing: true });
  }
  function openSessionPlannerTacticalNumberPicker(elementId) {
    const element = getSessionPlannerTacticalElementById(elementId);
    if (!isSessionPlannerTacticalPlayerType(element?.type)) {
      return;
    }
    local.sessionPlannerTacticalNumberPickerElementId = element.id;
    setSessionPlannerTacticalSelectedElements([element.id], element.id);
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalSelectionState = null;
    refreshSessionPlannerTacticalboardCanvas();
  }
  function updateSessionPlannerTacticalPlayerNumber(elementId, rawNumber) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const element = getSessionPlannerTacticalElementById(elementId);
    if (!isSessionPlannerTacticalPlayerType(element?.type)) {
      return;
    }
    const playerBadge = normalizeSessionPlannerTacticalPlayerBadge(rawNumber);
    updateTacticalPlayerIdentity(getSessionPlannerSelectedBlock(), [element.id], {
      playerNumber: playerBadge || null, playerDisplay: "number",
    });
    local.sessionPlannerTacticalNumberPickerElementId = "";
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
  }
  function updateSelectedSessionPlannerTacticalPlayerBadges(rawBadge) {
    if (!canEditSessionPlanner()) {
      return false;
    }
    const playerBadge = normalizeSessionPlannerTacticalPlayerBadge(rawBadge);
    if (!playerBadge) {
      return false;
    }
    const selectedPlayers = getSelectedSessionPlannerTacticalElements()
      .filter((element) => isSessionPlannerTacticalPlayerType(element?.type));
    if (!selectedPlayers.length) {
      return false;
    }
    selectedPlayers.forEach((element) => {
      updateTacticalPlayerIdentity(getSessionPlannerSelectedBlock(), [element.id], {
        playerNumber: playerBadge, playerDisplay: "number",
      });
    });
    local.sessionPlannerTacticalNumberPickerElementId = "";
    refreshSessionPlannerTacticalboardCanvas({ persist: true });
    return true;
  }
  function isSessionPlannerTacticalElementSelected(elementId) {
    return getSessionPlannerTacticalSelectedElementIds().includes(elementId);
  }
  function shouldDragSessionPlannerTacticalSelectionGroup(event, elementId) {
    const selectedIds = getSessionPlannerTacticalSelectedElementIds();
    return selectedIds.length > 1 &&
  selectedIds.includes(elementId);
  }
  function getSessionPlannerTacticalDragElementIds(event, elementId) {
    if (!elementId) {
      return [];
    }
    return shouldDragSessionPlannerTacticalSelectionGroup(event, elementId)
      ? getSessionPlannerTacticalSelectedElementIds()
      : [elementId];
  }

  function snapSessionPlannerTacticalValue(value) {
    return clamp(Math.round(Number(value) / sessionPlannerTacticalSnapStep) * sessionPlannerTacticalSnapStep, 0, 100);
  }
  function snapSessionPlannerTacticalPoint(point = {}) {
    return {
      x: snapSessionPlannerTacticalValue(point.x),
      y: snapSessionPlannerTacticalValue(point.y),
    };
  }
  function shouldSnapSessionPlannerTacticalEvent(event, options = {}) {
    if (options.snap === false) {
      return false;
    }
    if (options.snap === true) {
      return true;
    }
    return Boolean(local.sessionPlannerTacticalSnapEnabled && !event?.altKey);
  }
  function getSessionPlannerTacticalCanvasPoint(event, canvas, options = {}) {
    const rect = canvas.getBoundingClientRect();
    return getSessionPlannerTacticalPointFromRect(event, rect, options);
  }
  function getSessionPlannerTacticalPointFromRect(event, rect, options = {}) {
    const width = rect.width || 1;
    const height = rect.height || 1;
    const point = {
      x: clamp(((event.clientX - rect.left) / width) * 100, 0, 100),
      y: clamp(((event.clientY - rect.top) / height) * 100, 0, 100),
    };
    return shouldSnapSessionPlannerTacticalEvent(event, options)
      ? snapSessionPlannerTacticalPoint(point)
      : point;
  }
  function getSessionPlannerTacticalElementById(elementId) {
    const block = getSessionPlannerSelectedBlock();
    if (!block || !Array.isArray(block.tacticalElements)) {
      return null;
    }
    return block.tacticalElements.find((element) => element.id === elementId) ?? null;
  }
  function getSessionPlannerTacticalSelectionRect(selection = local.sessionPlannerTacticalSelectionState) {
    return getSessionPlannerTacticalSelectionRectFromState(selection);
  }
  function getSessionPlannerTacticalElementsInRect(rect) {
    const block = getSessionPlannerSelectedBlock();
    if (!rect || !block || !Array.isArray(block.tacticalElements)) {
      return [];
    }
    return selectionHelpers.getElementsInRect(block.tacticalElements, rect);
  }
  function renderSessionPlannerTacticalSelectionBox() {
    const rect = getSessionPlannerTacticalSelectionRect();
    if (!rect || rect.width < 0.2 || rect.height < 0.2) {
      return "";
    }
    return `
      <rect
        class="session-tactical-selection-box"
        x="${rect.left}"
        y="${rect.top}"
        width="${rect.width}"
        height="${rect.height}"
        rx="1.4"
      ></rect>
    `;
  }
  function getSelectedSessionPlannerTacticalElement() {
    if (!local.sessionPlannerTacticalSelectedElementId) {
      return null;
    }
    return getSessionPlannerTacticalElementById(local.sessionPlannerTacticalSelectedElementId);
  }
  function getSelectedSessionPlannerTacticalElements() {
    return getSessionPlannerTacticalSelectedElementIds()
      .map((elementId) => getSessionPlannerTacticalElementById(elementId))
      .filter(Boolean);
  }

  return {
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
  };
}
