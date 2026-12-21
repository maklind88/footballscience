import { createSetPieceId } from "./state.mjs";
import {
  DEFAULT_ACTION_DURATION_MS, DEFAULT_SET_PIECE_OPPONENT_COLOR, DEFAULT_SET_PIECE_TEXT_FONT_SIZE,
  DEFAULT_SET_PIECE_TEXT_COLOR, DEFAULT_SET_PIECE_TEXT_BACKGROUND,
} from "./constants.mjs";
import { getSetPieceAssignedSlot, getSetPieceAssignment } from "./assignments.mjs";
import { createSetPiecePlayerLabelMap } from "./player-labels.mjs";
import { normalizeSetPieceElementPointForPitchView, getNextSetPiecePlayerPlacement } from "./geometry.mjs";

function createBoardElement(kind, point, overrides = {}) {
  return {
    id: createSetPieceId(kind),
    kind,
    ...point,
    profileId: "",
    label: "",
    role: "",
    instruction: "",
    rotation: 0,
    delayMs: 0,
    durationMs: DEFAULT_ACTION_DURATION_MS,
    ...overrides,
  };
}

export function createBoardPlacement(options, { getSelectedDrawingIds, clearDrawingSelection }) {
  function placeHomePlayer(point, rosterId = options.ui.selectedRosterId) {
    const { play, variant, phase } = options.getContext();
    const ui = options.ui;
    if (!phase) return;
    const roster = options.getRoster();
    const player = roster.find((entry) => entry.id === rosterId);
    if (!player) return;
    ui.selectedRosterId = player.id;
    const assignedSlot = getSetPieceAssignedSlot(play, variant, player.id);
    const existing = phase.elements.find((element) => (
      element.kind === "home-player" &&
      (element.profileId === player.id || element.id === assignedSlot?.slotId)
    ));
    if (existing && variant.phases.every((candidatePhase) => candidatePhase.elements.some((element) => element.id === existing.id))) {
      ui.selectedElementIds = new Set([existing.id]);
      clearDrawingSelection();
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      ui.activeTool = "select";
      options.render();
      return;
    }
    const label = createSetPiecePlayerLabelMap(roster.map((entry) => entry.player)).get(player.id) || "P";
    const placedPoint = normalizeSetPieceElementPointForPitchView(point, play?.pitchView, "home-player");
    options.commit(() => {
      const phaseTemplates = variant.phases
        .map((candidatePhase, index) => ({
          index,
          element: candidatePhase.elements.find((element) => (
            element.kind === "home-player" &&
            (element.profileId === player.id || element.id === assignedSlot?.slotId)
          )),
        }))
        .filter((entry) => entry.element);
      const template = phaseTemplates[0]?.element;
      const element = createBoardElement("home-player", placedPoint, {
        ...(template || {}),
        ...(assignedSlot ? { id: assignedSlot.slotId, role: assignedSlot.role } : {}),
        profileId: player.id,
        label,
        ...placedPoint,
      });
      variant.phases.forEach((candidatePhase, index) => {
        if (candidatePhase.elements.some((candidate) => candidate.id === element.id)) return;
        const nearestTemplate = phaseTemplates.reduce((nearest, entry) => (
          !nearest || Math.abs(entry.index - index) < Math.abs(nearest.index - index) ? entry : nearest
        ), null)?.element;
        const candidatePoint = normalizeSetPieceElementPointForPitchView({
          x: Number(nearestTemplate?.x ?? placedPoint.x),
          y: Number(nearestTemplate?.y ?? placedPoint.y),
        }, play?.pitchView, "home-player");
        candidatePhase.elements.push({
          ...structuredClone(element),
          ...candidatePoint,
        });
      });
      ui.selectedElementIds = new Set([element.id]);
      clearDrawingSelection();
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      ui.activeTool = "select";
    });
  }

  function placeElement(point) {
    const { phase, play } = options.getContext();
    const ui = options.ui;
    if (!phase) return;
    if (ui.activeTool === "home-player") {
      placeHomePlayer(point);
      return;
    }
    if (ui.activeTool === "opponent") {
      const placedPoint = normalizeSetPieceElementPointForPitchView(point, play?.pitchView, "opponent");
      const used = new Set(phase.elements.filter((element) => element.kind === "opponent").map((element) => Number(element.label)));
      let opponentNumber = 1;
      while (used.has(opponentNumber)) opponentNumber += 1;
      options.commit(() => {
        const element = createBoardElement("opponent", placedPoint, {
          label: String(opponentNumber),
          showNumber: true,
          opponentColor: DEFAULT_SET_PIECE_OPPONENT_COLOR,
        });
        phase.elements.push(element);
        ui.selectedElementIds = new Set([element.id]);
        clearDrawingSelection();
        ui.assignmentPickerSlotId = "";
        ui.showAssignments = false;
        ui.activeTool = "select";
      });
      return;
    }
    if (ui.activeTool === "ball") {
      const placedPoint = normalizeSetPieceElementPointForPitchView(point, play?.pitchView, "ball");
      const existingBall = phase.elements.find((element) => element.kind === "ball");
      options.commit(() => {
        if (existingBall) Object.assign(existingBall, placedPoint);
        else phase.elements.push(createBoardElement("ball", placedPoint));
        ui.assignmentPickerSlotId = "";
        ui.showAssignments = false;
        ui.activeTool = "select";
      });
    }
  }

  function placeTextAnnotation(point) {
    const { phase } = options.getContext();
    const ui = options.ui;
    if (!phase || !options.canEdit()) return;
    const drawing = {
      id: createSetPieceId("drawing"),
      type: "text",
      startX: point.x,
      startY: point.y,
      endX: point.x,
      endY: point.y,
      actorId: "",
      label: "Text",
      curve: 0,
      fontSize: DEFAULT_SET_PIECE_TEXT_FONT_SIZE,
      textColor: DEFAULT_SET_PIECE_TEXT_COLOR,
      textBackground: DEFAULT_SET_PIECE_TEXT_BACKGROUND,
    };
    options.commit(() => {
      phase.drawings.push(drawing);
      getSelectedDrawingIds().clear();
      getSelectedDrawingIds().add(drawing.id);
      ui.selectedDrawingId = drawing.id;
      ui.selectedElementIds.clear();
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      ui.inspectorCollapsed = false;
      ui.activeTool = "select";
    });
    options.focusDrawingLabel?.();
  }

  function toggleRosterPlayer(playerId) {
    const { phase, play, variant } = options.getContext();
    if (!phase || !play || !variant) return;
    const placedSlotIds = new Set((variant.phases || []).flatMap((candidatePhase) => (
      candidatePhase.elements || []
    )).filter((element) => (
      element.kind === "home-player" && getSetPieceAssignment(play, variant, element.id).profileId === playerId
    )).map((element) => element.id));
    if (placedSlotIds.size) {
      if (!options.canDelete()) {
        options.setNotice?.("Only coaches and admins can remove players from the board.");
        return;
      }
      options.commit(() => {
        variant.phases.forEach((candidatePhase) => {
          candidatePhase.elements = candidatePhase.elements.filter((element) => !placedSlotIds.has(element.id));
        });
        variant.assignmentOverrides = (variant.assignmentOverrides || [])
          .filter((assignment) => !placedSlotIds.has(assignment.slotId));
        options.ui.selectedElementIds = new Set([...options.ui.selectedElementIds]
          .filter((elementId) => !placedSlotIds.has(elementId)));
        options.ui.assignmentPickerSlotId = "";
        options.ui.showAssignments = false;
      });
      return;
    }
    if (!options.canEdit()) return;
    const point = getNextSetPiecePlayerPlacement(phase.elements, play?.pitchView);
    placeHomePlayer(point, playerId);
  }

  return { placeElement, placeTextAnnotation, toggleRosterPlayer };
}
