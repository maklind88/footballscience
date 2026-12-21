import { normalizeSetPieceElementPointForPitchView } from "./geometry.mjs";
import { translateSetPieceDrawing } from "./drawing-geometry.mjs";

export function createBoardKeyHandler(options, { getSelectedDrawingIds, clearDrawingSelection, resetSelectionActivation }) {
  const root = options.root;

  return function handleKeyDown(event) {
    if (!root?.closest?.(".workspace-view")?.classList.contains("is-active")) return;
    resetSelectionActivation();
    const editable = event.target?.matches?.("input, textarea, select, [contenteditable='true']");
    const key = String(event.key || "").toLowerCase();
    const focusedMarker = event.target?.closest?.("[data-element-id]");
    const focusedDrawing = event.target?.closest?.("[data-drawing-id]");
    if (options.ui.presentationMode) {
      if (editable) return;
      if (key === " ") {
        event.preventDefault();
        options.playback.toggle();
      }
      if (key === "arrowleft") {
        event.preventDefault();
        options.selectAdjacentPhase?.(-1);
      }
      if (key === "arrowright") {
        event.preventDefault();
        options.selectAdjacentPhase?.(1);
      }
      if (key === "arrowup") {
        event.preventDefault();
        options.selectAdjacentVariant?.(-1);
      }
      if (key === "arrowdown") {
        event.preventDefault();
        options.selectAdjacentVariant?.(1);
      }
      if (key === "home") {
        event.preventDefault();
        options.restartPlayback?.();
      }
      if (key === "f") {
        event.preventDefault();
        options.toggleFullscreen?.();
      }
      if (key === "escape") {
        if (options.isFullscreen?.()) return;
        event.preventDefault();
        options.playback.stop();
        options.setPresentationMode?.(false);
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && key === "z") {
      event.preventDefault();
      event.shiftKey ? options.redo() : options.undo();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && key === "y") {
      event.preventDefault();
      options.redo();
      return;
    }
    if (editable) return;
    if ((event.metaKey || event.ctrlKey) && key === "c") {
      if (options.copySelection?.()) event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && key === "v") {
      if (options.pasteSelection?.()) event.preventDefault();
      return;
    }
    const direction = {
      arrowleft: { x: -1, y: 0 },
      arrowright: { x: 1, y: 0 },
      arrowup: { x: 0, y: -1 },
      arrowdown: { x: 0, y: 1 },
    }[key];
    if (focusedMarker && !options.ui.presentationMode) {
      const elementId = focusedMarker.dataset.elementId;
      const { phase, play } = options.getContext();
      const element = phase?.elements?.find((candidate) => candidate.id === elementId);
      if (!element) return;
      if (key === "enter" || key === " ") {
        event.preventDefault();
        options.ui.selectedElementIds = new Set([elementId]);
        clearDrawingSelection();
        options.ui.assignmentPickerSlotId = key === "enter" && element.kind === "home-player" ? elementId : "";
        if (key === "enter") options.ui.inspectorCollapsed = false;
        options.render();
        root?.querySelector?.(`[data-element-id="${CSS.escape(elementId)}"]`)?.focus?.();
        return;
      }
      if (direction && options.canEdit()) {
        event.preventDefault();
        const distance = event.shiftKey ? 5 : 1;
        options.ui.selectedElementIds = new Set([elementId]);
        clearDrawingSelection();
        options.commit(() => {
          Object.assign(element, normalizeSetPieceElementPointForPitchView({
            x: element.x + direction.x * distance,
            y: element.y + direction.y * distance,
          }, play?.pitchView, element.kind));
        });
        root?.querySelector?.(`[data-element-id="${CSS.escape(elementId)}"]`)?.focus?.();
        return;
      }
    }
    if (focusedDrawing && !options.ui.presentationMode) {
      const drawingId = focusedDrawing.dataset.drawingId;
      const { phase, play } = options.getContext();
      const drawing = phase?.drawings?.find((candidate) => candidate.id === drawingId);
      if (!drawing) return;
      if (key === "enter" || key === " ") {
        event.preventDefault();
        options.ui.selectedElementIds.clear();
        getSelectedDrawingIds().clear();
        getSelectedDrawingIds().add(drawingId);
        options.ui.selectedDrawingId = drawingId;
        if (key === "enter") options.ui.inspectorCollapsed = false;
        options.render();
        root?.querySelector?.(`[data-drawing-id="${CSS.escape(drawingId)}"]`)?.focus?.();
        return;
      }
      if (direction && options.canEdit()) {
        event.preventDefault();
        const distance = event.shiftKey ? 5 : 1;
        options.ui.selectedElementIds.clear();
        getSelectedDrawingIds().clear();
        getSelectedDrawingIds().add(drawingId);
        options.ui.selectedDrawingId = drawingId;
        options.commit(() => {
          Object.assign(drawing, translateSetPieceDrawing(drawing, {
            x: direction.x * distance,
            y: direction.y * distance,
          }, play?.pitchView));
        });
        root?.querySelector?.(`[data-drawing-id="${CSS.escape(drawingId)}"]`)?.focus?.();
        return;
      }
    }
    if (key === "delete" || key === "backspace") {
      event.preventDefault();
      options.deleteSelection();
      return;
    }
    if (key === " ") {
      event.preventDefault();
      options.playback.toggle();
      return;
    }
    const tool = { v: "select", p: "home-player", o: "opponent", b: "ball", r: "run", a: "pass", d: "dribble", k: "block", e: "press", m: "mark", z: "zone", t: "text" }[key];
    if (tool) {
      if (tool === "home-player") {
        options.ui.activeTool = "select";
        options.render();
        const picker = root.querySelector?.("[data-set-piece-player-picker]");
        if (picker) {
          picker.open = true;
          picker.querySelector?.("summary")?.focus?.();
        }
        return;
      }
      options.ui.activeTool = tool;
      options.render();
    }
    if (key === "escape") {
      options.setPresentationMode(false);
    }
  };
}
