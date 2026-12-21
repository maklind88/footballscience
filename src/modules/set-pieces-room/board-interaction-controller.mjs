import { createBoardSelection } from "./board-selection.mjs";
import { createBoardPlacement } from "./board-placement.mjs";
import { createBoardKeyHandler } from "./board-keyboard.mjs";
import {
  getSetPieceElementTransform, getSetPieceSvgPoint, getNearestSetPieceElement, getSetPieceDistance,
  isSetPiecePointInsideRect,
} from "./geometry.mjs";
import { setPieceDrawingTypes } from "./constants.mjs";
import { chooseSetPieceDrawingActor } from "./drawing-actors.mjs";
import { constrainSetPieceSelectionDelta, isSetPieceDrawingInsideRect } from "./selection-geometry.mjs";
import { translateSetPieceDrawing, updateSetPieceDrawingHandle } from "./drawing-geometry.mjs";
import { createSetPieceId } from "./state.mjs";

export function createSetPiecesBoardInteractionController(options = {}) {
  const root = options.root;
  let interaction = null;
  const selection = createBoardSelection(options);
  const {
    resetSelectionActivation, registerSelectionActivation, rememberTarget, handleDoubleClick,
    getSelectedDrawingIds, clearDrawingSelection, setPrimaryDrawingId, getSelectionCount,
  } = selection;
  const { placeElement, placeTextAnnotation, toggleRosterPlayer } = createBoardPlacement(options, selection);
  const handleKeyDown = createBoardKeyHandler(options, selection);

  function getVisibleElements(phase, ui) {
    return (phase?.elements || []).filter((element) => {
      if (element.kind === "home-player") return ui.layers.has("home");
      if (element.kind === "opponent") return ui.layers.has("opponent");
      return ui.layers.has("ball");
    });
  }

  function getSvgHitRadius(svg, pixels = 22) {
    const matrix = svg?.getScreenCTM?.();
    if (!matrix) return 3.5;
    const scaleX = Math.hypot(matrix.a, matrix.b);
    const scaleY = Math.hypot(matrix.c, matrix.d);
    const scale = Math.max(0.01, Math.min(scaleX || scaleY, scaleY || scaleX));
    return Math.min(5, Math.max(1.6, pixels / scale));
  }

  function refreshInteractionBoard() {
    options.renderBoardOnly();
    const activeSvg = root?.querySelector?.("[data-set-piece-pitch]");
    if (interaction && activeSvg) interaction.svg = activeSvg;
  }

  function capturePointer(stage, pointerId) {
    try {
      stage?.setPointerCapture?.(pointerId);
    } catch {
      // Pointer capture is an enhancement; document listeners remain the fallback.
    }
  }

  function releasePointer(stage, pointerId) {
    try {
      if (stage?.hasPointerCapture?.(pointerId)) stage.releasePointerCapture(pointerId);
    } catch {
      // The pointer may already have been released by the browser.
    }
  }

  function updateMovedElementDom(element) {
    const marker = root?.querySelector?.(`.spr-element-layer [data-element-id="${CSS.escape(element.id)}"]`);
    const pitchView = marker?.closest?.("[data-set-piece-pitch]")?.dataset?.pitchView || "full";
    if (marker) marker.setAttribute("transform", getSetPieceElementTransform(element, pitchView));
  }

  function handlePointerDown(event) {
    if (interaction || event.button !== 0 || event.isPrimary === false) return;
    const svg = event.target.closest?.("[data-set-piece-pitch]");
    if (!svg) return;
    const point = getSetPieceSvgPoint(svg, event.clientX, event.clientY);
    const { phase } = options.getContext();
    if (!point || !phase) return;
    const ui = options.ui;
    if (ui.presentationMode) return;
    const directElementId = event.target.closest?.("[data-element-id]")?.dataset.elementId;
    const drawingId = event.target.closest?.("[data-drawing-id]")?.dataset.drawingId;
    const drawingHandle = event.target.closest?.("[data-drawing-handle]")?.dataset.drawingHandle;
    const nearbyElement = ui.activeTool === "select" && !directElementId && !drawingId
      ? getNearestSetPieceElement(getVisibleElements(phase, ui), point, getSvgHitRadius(svg))
      : null;
    const elementId = directElementId || nearbyElement?.id || "";
    rememberTarget(elementId, drawingId);
    const stage = svg.closest?.("[data-set-piece-board-stage]");
    if (ui.activeTool === "select" && elementId) {
      const selectionSurfaceWasOpen = Boolean(ui.assignmentPickerSlotId || ui.showAssignments);
      let selectionChanged = false;
      if (event.shiftKey) {
        if (ui.selectedElementIds.has(elementId)) ui.selectedElementIds.delete(elementId);
        else ui.selectedElementIds.add(elementId);
        selectionChanged = true;
      } else if (!ui.selectedElementIds.has(elementId)) {
        ui.selectedElementIds = new Set([elementId]);
        clearDrawingSelection();
        selectionChanged = true;
      }
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      if (!ui.selectedElementIds.has(elementId)) {
        resetSelectionActivation();
        options.render();
        return;
      }
      interaction = {
        type: "move-selection",
        svg,
        stage,
        pointerId: event.pointerId,
        start: point,
        startClient: { x: event.clientX, y: event.clientY },
        elements: new Map(phase.elements
          .filter((element) => ui.selectedElementIds.has(element.id))
          .map((element) => [element.id, structuredClone(element)])),
        drawings: new Map(phase.drawings
          .filter((drawing) => getSelectedDrawingIds().has(drawing.id))
          .map((drawing) => [drawing.id, structuredClone(drawing)])),
        beforeState: structuredClone(options.getState()),
        moved: false,
        selectionKey: `element:${elementId}`,
        allowInspectorActivation: !event.shiftKey && getSelectionCount() === 1,
        selectionChanged,
        selectionSurfaceWasOpen,
      };
      capturePointer(stage, event.pointerId);
      if (selectionChanged) {
        refreshInteractionBoard();
        event.preventDefault();
      }
      return;
    }
    if (ui.activeTool === "select" && drawingId && drawingId !== "preview") {
      const drawing = phase.drawings.find((candidate) => candidate.id === drawingId);
      if (!drawing) return;
      const selectedDrawingIds = getSelectedDrawingIds();
      const selectionSurfaceWasOpen = Boolean(ui.assignmentPickerSlotId || ui.showAssignments);
      let selectionChanged = false;
      if (event.shiftKey) {
        if (selectedDrawingIds.has(drawingId)) selectedDrawingIds.delete(drawingId);
        else selectedDrawingIds.add(drawingId);
        selectionChanged = true;
      } else if (!selectedDrawingIds.has(drawingId)) {
        ui.selectedElementIds.clear();
        selectedDrawingIds.clear();
        selectedDrawingIds.add(drawingId);
        selectionChanged = true;
      }
      setPrimaryDrawingId(selectedDrawingIds.has(drawingId) ? drawingId : "");
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      if (!selectedDrawingIds.has(drawingId)) {
        resetSelectionActivation();
        options.render();
        return;
      }
      if (drawingHandle && options.canEdit()) {
        resetSelectionActivation();
        interaction = {
          type: "transform-drawing",
          svg,
          stage,
          pointerId: event.pointerId,
          start: point,
          startClient: { x: event.clientX, y: event.clientY },
          drawingId,
          drawingHandle,
          original: structuredClone(drawing),
          beforeState: structuredClone(options.getState()),
          moved: false,
        };
        capturePointer(stage, event.pointerId);
        refreshInteractionBoard();
        event.preventDefault();
        return;
      }
      if (options.canEdit()) {
        interaction = {
          type: "move-selection",
          svg,
          stage,
          pointerId: event.pointerId,
          start: point,
          startClient: { x: event.clientX, y: event.clientY },
          elements: new Map(phase.elements
            .filter((element) => ui.selectedElementIds.has(element.id))
            .map((element) => [element.id, structuredClone(element)])),
          drawings: new Map(phase.drawings
            .filter((candidate) => selectedDrawingIds.has(candidate.id))
            .map((candidate) => [candidate.id, structuredClone(candidate)])),
          beforeState: structuredClone(options.getState()),
          moved: false,
          selectionKey: `drawing:${drawingId}`,
          allowInspectorActivation: !event.shiftKey && getSelectionCount() === 1,
          selectionChanged,
          selectionSurfaceWasOpen,
        };
        capturePointer(stage, event.pointerId);
        if (selectionChanged) {
          refreshInteractionBoard();
          event.preventDefault();
        }
        return;
      }
      if (!event.shiftKey) registerSelectionActivation(`drawing:${drawingId}`, event);
      else resetSelectionActivation();
      options.render();
      return;
    }
    if (["home-player", "opponent", "ball"].includes(ui.activeTool) && options.canEdit()) {
      placeElement(point);
      return;
    }
    if (ui.activeTool === "text" && options.canEdit()) {
      placeTextAnnotation(point);
      event.preventDefault();
      return;
    }
    if (setPieceDrawingTypes.has(ui.activeTool) && options.canEdit()) {
      const actor = chooseSetPieceDrawingActor(phase, ui.activeTool, point, ui.selectedElementIds, {
        maxDistance: getSvgHitRadius(svg, 30),
      });
      const start = actor ? { x: Number(actor.x || 0), y: Number(actor.y || 0) } : point;
      interaction = { type: "draw", svg, stage, pointerId: event.pointerId, start, pointerStart: point, drawingType: ui.activeTool, actorId: actor?.id || "" };
      capturePointer(stage, event.pointerId);
      ui.previewDrawing = { id: "preview", type: ui.activeTool, startX: start.x, startY: start.y, endX: point.x, endY: point.y, curve: 0 };
      refreshInteractionBoard();
      event.preventDefault();
      return;
    }
    if (ui.activeTool === "select") {
      resetSelectionActivation();
      const additive = event.shiftKey;
      const initialElementIds = new Set(ui.selectedElementIds);
      const initialDrawingIds = new Set(getSelectedDrawingIds());
      if (!additive) {
        ui.selectedElementIds.clear();
        clearDrawingSelection();
      }
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      interaction = { type: "select", svg, stage, pointerId: event.pointerId, start: point, additive, initialElementIds, initialDrawingIds };
      capturePointer(stage, event.pointerId);
      ui.selectionRect = { startX: point.x, startY: point.y, endX: point.x, endY: point.y };
      refreshInteractionBoard();
      event.preventDefault();
    }
  }

  function handlePointerMove(event) {
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    const point = getSetPieceSvgPoint(interaction.svg, event.clientX, event.clientY);
    const { phase, play } = options.getContext();
    if (!point || !phase) return;
    const ui = options.ui;
    if (interaction.type === "move-selection" && options.canEdit()) {
      const screenDistance = Math.hypot(event.clientX - interaction.startClient.x, event.clientY - interaction.startClient.y);
      if (!interaction.moved && screenDistance < 3) return;
      if (!interaction.moved) resetSelectionActivation();
      const delta = constrainSetPieceSelectionDelta(
        [...interaction.elements.values()],
        [...interaction.drawings.values()],
        { x: point.x - interaction.start.x, y: point.y - interaction.start.y },
        play?.pitchView
      );
      interaction.moved = true;
      phase.elements.forEach((element) => {
        const origin = interaction.elements.get(element.id);
        if (!origin) return;
        Object.assign(element, { x: origin.x + delta.x, y: origin.y + delta.y });
        updateMovedElementDom(element);
      });
      phase.drawings.forEach((drawing) => {
        const origin = interaction.drawings.get(drawing.id);
        if (origin) Object.assign(drawing, translateSetPieceDrawing(origin, delta, play?.pitchView));
      });
      if (interaction.drawings.size) refreshInteractionBoard();
      event.preventDefault();
    }
    if (interaction.type === "transform-drawing" && options.canEdit()) {
      const screenDistance = Math.hypot(event.clientX - interaction.startClient.x, event.clientY - interaction.startClient.y);
      if (!interaction.moved && screenDistance < 3) return;
      if (!interaction.moved) resetSelectionActivation();
      const drawing = phase.drawings.find((candidate) => candidate.id === interaction.drawingId);
      if (!drawing) return;
      interaction.moved = true;
      Object.assign(drawing, updateSetPieceDrawingHandle(
        interaction.original,
        interaction.drawingHandle,
        point,
        play?.pitchView
      ));
      refreshInteractionBoard();
      event.preventDefault();
    }
    if (interaction.type === "draw") {
      Object.assign(ui.previewDrawing, { endX: point.x, endY: point.y });
      refreshInteractionBoard();
      event.preventDefault();
    }
    if (interaction.type === "select") {
      Object.assign(ui.selectionRect, { endX: point.x, endY: point.y });
      refreshInteractionBoard();
      event.preventDefault();
    }
  }

  function handlePointerUp(event) {
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    const completed = interaction;
    interaction = null;
    releasePointer(completed.stage, completed.pointerId);
    const point = getSetPieceSvgPoint(completed.svg, event.clientX, event.clientY) || completed.start;
    const { phase } = options.getContext();
    const ui = options.ui;
    if (!phase) return;
    if (completed.type === "move-selection" && completed.moved && options.canEdit()) {
      options.finalizeDirectMutation(completed.beforeState);
      return;
    }
    if (completed.type === "transform-drawing" && completed.moved && options.canEdit()) {
      options.finalizeDirectMutation(completed.beforeState);
      return;
    }
    let selectionActivated = false;
    if (completed.type === "move-selection" && completed.allowInspectorActivation) {
      const elementId = completed.selectionKey.startsWith("element:")
        ? completed.selectionKey.replace("element:", "")
        : "";
      selectionActivated = registerSelectionActivation(completed.selectionKey, event, elementId);
    }
    if (completed.type === "draw" && getSetPieceDistance(completed.pointerStart || completed.start, point) > 1.5) {
      const drawing = {
        id: createSetPieceId("drawing"),
        type: completed.drawingType,
        startX: completed.start.x,
        startY: completed.start.y,
        endX: point.x,
        endY: point.y,
        actorId: completed.actorId,
        label: "",
        curve: 0,
      };
      ui.previewDrawing = null;
      options.commit(() => {
        phase.drawings.push(drawing);
        getSelectedDrawingIds().clear();
        getSelectedDrawingIds().add(drawing.id);
        ui.selectedDrawingId = drawing.id;
        ui.selectedElementIds.clear();
        ui.activeTool = "select";
      });
      return;
    }
    if (completed.type === "select" && ui.selectionRect) {
      const elementIds = new Set(getVisibleElements(phase, ui)
        .filter((element) => isSetPiecePointInsideRect(element, ui.selectionRect))
        .map((element) => element.id));
      const drawingIds = new Set((ui.layers.has("drawings") ? phase.drawings : [])
        .filter((drawing) => isSetPieceDrawingInsideRect(drawing, ui.selectionRect))
        .map((drawing) => drawing.id));
      ui.selectedElementIds = completed.additive
        ? new Set([...completed.initialElementIds, ...elementIds])
        : elementIds;
      ui.selectedDrawingIds = completed.additive
        ? new Set([...completed.initialDrawingIds, ...drawingIds])
        : drawingIds;
      setPrimaryDrawingId();
    }
    ui.previewDrawing = null;
    ui.selectionRect = null;
    if (
      completed.type === "move-selection"
      && !completed.selectionChanged
      && !completed.selectionSurfaceWasOpen
      && !selectionActivated
    ) return;
    options.render();
  }

  function handlePointerCancel(event) {
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    const cancelled = interaction;
    interaction = null;
    releasePointer(cancelled.stage, cancelled.pointerId);
    if (cancelled.type === "move-selection") {
      resetSelectionActivation();
      const { phase } = options.getContext();
      phase?.elements?.forEach((element) => {
        const origin = cancelled.elements.get(element.id);
        if (origin) Object.assign(element, origin);
      });
      phase?.drawings?.forEach((drawing) => {
        const origin = cancelled.drawings.get(drawing.id);
        if (origin) Object.assign(drawing, origin);
      });
    }
    if (cancelled.type === "transform-drawing") {
      resetSelectionActivation();
      const { phase } = options.getContext();
      const drawing = phase?.drawings?.find((candidate) => candidate.id === cancelled.drawingId);
      if (drawing) Object.assign(drawing, cancelled.original);
    }
    options.ui.previewDrawing = null;
    options.ui.selectionRect = null;
    options.render();
  }

  return Object.freeze({
    handleDoubleClick,
    handleKeyDown,
    handlePointerCancel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    resetSelectionActivation,
    toggleRosterPlayer,
  });
}
