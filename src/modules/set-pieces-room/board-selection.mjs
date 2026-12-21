const DOUBLE_SELECTION_DELAY_MS = 450;

export function createBoardSelection(options) {
  let lastSelectionActivation = { key: "", at: 0 };
  let lastDirectSelectionTarget = { elementId: "", drawingId: "" };

  function resetSelectionActivation() {
    lastSelectionActivation = { key: "", at: 0 };
  }

  function getSelectedDrawingIds() {
    if (!(options.ui.selectedDrawingIds instanceof Set)) {
      options.ui.selectedDrawingIds = new Set(options.ui.selectedDrawingId ? [options.ui.selectedDrawingId] : []);
    }
    return options.ui.selectedDrawingIds;
  }

  function clearDrawingSelection() {
    getSelectedDrawingIds().clear();
    options.ui.selectedDrawingId = "";
  }

  function setPrimaryDrawingId(drawingId = "") {
    options.ui.selectedDrawingId = drawingId || [...getSelectedDrawingIds()].at(-1) || "";
  }

  function getSelectionCount() {
    return options.ui.selectedElementIds.size + getSelectedDrawingIds().size;
  }

  function registerSelectionActivation(key, event, elementId = "") {
    const at = Number.isFinite(Number(event?.timeStamp)) ? Number(event.timeStamp) : Date.now();
    const isRepeated = lastSelectionActivation.key === key
      && at - lastSelectionActivation.at >= 0
      && at - lastSelectionActivation.at <= DOUBLE_SELECTION_DELAY_MS;
    lastSelectionActivation = isRepeated ? { key: "", at: 0 } : { key, at };
    if (!isRepeated) return false;
    const { phase } = options.getContext();
    const element = elementId ? phase?.elements?.find((candidate) => candidate.id === elementId) : null;
    options.ui.assignmentPickerSlotId = element?.kind === "home-player" ? elementId : "";
    options.ui.showAssignments = false;
    options.ui.inspectorCollapsed = false;
    return true;
  }

  function rememberTarget(elementId, drawingId) {
    lastDirectSelectionTarget = {
      elementId,
      drawingId: drawingId && drawingId !== "preview" ? drawingId : "",
    };
  }

  function handleDoubleClick(event) {
    if (options.ui.presentationMode) return;
    const svg = event.target?.closest?.("[data-set-piece-pitch]")
      || event.target?.closest?.("[data-set-piece-board-stage]")?.querySelector?.("[data-set-piece-pitch]");
    if (!svg) return;
    const elementId = event.target.closest?.("[data-element-id]")?.dataset.elementId
      || lastDirectSelectionTarget.elementId;
    const drawingId = event.target.closest?.("[data-drawing-id]")?.dataset.drawingId
      || lastDirectSelectionTarget.drawingId;
    const { phase } = options.getContext();
    const element = elementId ? phase?.elements?.find((candidate) => candidate.id === elementId) : null;
    const drawing = drawingId && drawingId !== "preview"
      ? phase?.drawings?.find((candidate) => candidate.id === drawingId)
      : null;
    if (!element && !drawing) return;
    if (element) {
      options.ui.selectedElementIds = new Set([element.id]);
      clearDrawingSelection();
      options.ui.assignmentPickerSlotId = element.kind === "home-player" ? element.id : "";
    } else {
      options.ui.selectedElementIds.clear();
      getSelectedDrawingIds().clear();
      getSelectedDrawingIds().add(drawing.id);
      options.ui.selectedDrawingId = drawing.id;
      options.ui.assignmentPickerSlotId = "";
    }
    options.ui.showAssignments = false;
    options.ui.inspectorCollapsed = false;
    lastDirectSelectionTarget = { elementId: "", drawingId: "" };
    resetSelectionActivation();
    options.render();
    event.preventDefault();
  }

  return {
    resetSelectionActivation, registerSelectionActivation, rememberTarget, handleDoubleClick,
    getSelectedDrawingIds, clearDrawingSelection, setPrimaryDrawingId, getSelectionCount,
  };
}
