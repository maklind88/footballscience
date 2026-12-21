import { createSetPiecePlay, duplicateSetPieceVariant, duplicateSetPiecePhase } from "./state.mjs";
import { cloneSetPiecePlay } from "./play-helpers.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { SET_PIECES_MAX_VARIANTS, SET_PIECES_MAX_PHASES } from "./constants.mjs";
import { createSetPieceBoardClipboard, pasteSetPieceBoardClipboard } from "./board-clipboard.mjs";

export function createSetPiecePlayActions(options, {
  win, ui, getState, getContext, getActorId, canEdit, canDelete, setNotice, playback, render, commit,
}) {
  let boardClipboard = null;
  let boardPasteCount = 0;

  function clearPlaySelection() {
    ui.selectedElementIds.clear();
    ui.selectedDrawingIds.clear();
    ui.selectedDrawingId = "";
    ui.assignmentPickerSlotId = "";
  }

  function selectPlay(playId) {
    if (!getState().plays.some((play) => play.id === playId)) return;
    playback.stop();
    getState().activePlayId = playId;
    clearPlaySelection();
    ui.showAssignments = false;
    ui.libraryFiltersOpen = false;
    ui.libraryOpen = false;
    render();
  }

  function selectVariant(variantId) {
    const { play } = getContext();
    if (!play?.variants.some((variant) => variant.id === variantId)) return;
    playback.stop();
    play.activeVariantId = variantId;
    clearPlaySelection();
    render();
  }

  function selectAdjacentVariant(direction) {
    const { play, variant } = getContext();
    if (!play || !variant) return;
    const index = play.variants.findIndex((item) => item.id === variant.id);
    const next = play.variants[index + direction];
    if (next) selectVariant(next.id);
  }

  function selectPhase(phaseId) {
    const { variant } = getContext();
    if (!variant?.phases.some((phase) => phase.id === phaseId)) return;
    playback.stop();
    variant.activePhaseId = phaseId;
    clearPlaySelection();
    render();
  }

  function createNewPlay() {
    ui.libraryFiltersOpen = false;
    ui.libraryOpen = false;
    commit((nextState) => {
      const play = createSetPiecePlay({ updatedBy: getActorId() });
      nextState.plays.unshift(play);
      nextState.activePlayId = play.id;
    });
  }

  function duplicateCurrentPlay() {
    const { play } = getContext();
    if (!play) return;
    commit((nextState) => {
      const copy = cloneSetPiecePlay(play, getActorId());
      nextState.plays.unshift(copy);
      nextState.activePlayId = copy.id;
    });
  }

  function hasBlockingTeamMeetingReference(play, variant = null) {
    const usage = options.getTeamMeetingReferenceUsage?.({ playId: play.id, variantId: variant?.id }) || {};
    if (!usage.count) return false;
    const target = variant ? "this variant" : "this set piece";
    setNotice(`Used in ${usage.count} Team Meeting slide${usage.count === 1 ? "" : "s"}. Remove the slide${usage.count === 1 ? "" : "s"} there before deleting ${target}.`);
    return true;
  }

  async function confirmSetPieceDeletion(target, label) {
    const stateAtOpen = getState();
    const actor = getActorId();
    const scope = win.footballScienceCentralState?.getReadScope?.();
    const confirmed = await confirmPlatformAction({
      win,
      eyebrow: "Set Pieces",
      title: `Delete ${label}?`,
      message: `"${target.title}" will be removed.`,
      confirmLabel: `Delete ${label}`,
      tone: "danger",
    });
    return confirmed && getState() === stateAtOpen && actor === getActorId()
      && scope === win.footballScienceCentralState?.getReadScope?.() && canDelete() && canEdit();
  }

  async function deleteCurrentPlay() {
    const { play } = getContext();
    if (!canDelete()) return setNotice("Only coaches and admins can delete set pieces.");
    if (!play || hasBlockingTeamMeetingReference(play)) return;
    if (!(await confirmSetPieceDeletion(play, "set piece")) || getContext().play !== play || hasBlockingTeamMeetingReference(play)) return;
    commit((nextState) => {
      nextState.plays = nextState.plays.filter((item) => item.id !== play.id);
      nextState.activePlayId = nextState.plays[0]?.id || "";
    });
  }

  function addVariant() {
    const { play, variant } = getContext();
    if (!play || !variant || play.variants.length >= SET_PIECES_MAX_VARIANTS) return;
    commit(() => {
      const copy = duplicateSetPieceVariant(variant, `Variant ${play.variants.length + 1}`);
      play.variants.push(copy);
      play.activeVariantId = copy.id;
    });
  }

  async function deleteVariant() {
    const { play, variant } = getContext();
    if (!canDelete()) return setNotice("Only coaches and admins can delete variants.");
    if (!play || !variant || play.variants.length <= 1 || hasBlockingTeamMeetingReference(play, variant)) return;
    if (!(await confirmSetPieceDeletion(variant, "variant")) || getContext().variant !== variant || hasBlockingTeamMeetingReference(play, variant)) return;
    commit(() => {
      play.variants = play.variants.filter((item) => item.id !== variant.id);
      play.activeVariantId = play.variants[0].id;
    });
  }

  function addPhase() {
    const { variant, phase } = getContext();
    if (!variant || !phase || variant.phases.length >= SET_PIECES_MAX_PHASES) return;
    commit(() => {
      const index = variant.phases.findIndex((item) => item.id === phase.id);
      const copy = duplicateSetPiecePhase(phase, index + 1);
      variant.phases.splice(index + 1, 0, copy);
      variant.activePhaseId = copy.id;
    });
  }

  async function deletePhase() {
    const { variant, phase } = getContext();
    if (!canDelete()) return setNotice("Only coaches and admins can delete phases.");
    if (!variant || !phase || variant.phases.length <= 1) return;
    if (!(await confirmSetPieceDeletion(phase, "phase")) || getContext().phase !== phase) return;
    commit(() => {
      const index = variant.phases.findIndex((item) => item.id === phase.id);
      variant.phases.splice(index, 1);
      variant.activePhaseId = variant.phases[Math.max(0, index - 1)].id;
    });
  }

  function movePhase(direction) {
    const { variant, phase } = getContext();
    if (!variant || !phase) return;
    const index = variant.phases.findIndex((item) => item.id === phase.id);
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= variant.phases.length) return;
    commit(() => {
      const [moved] = variant.phases.splice(index, 1);
      variant.phases.splice(targetIndex, 0, moved);
    });
  }

  function selectAdjacentPhase(direction) {
    const { variant, phase } = getContext();
    if (!variant || !phase) return;
    const index = variant.phases.findIndex((item) => item.id === phase.id);
    const next = variant.phases[Math.min(variant.phases.length - 1, Math.max(0, index + direction))];
    if (next) selectPhase(next.id);
  }

  function restartPlayback() {
    const { variant } = getContext();
    const firstPhase = variant?.phases?.[0];
    if (firstPhase) selectPhase(firstPhase.id);
  }

  function deleteSelection() {
    const { variant, phase } = getContext();
    if (!variant || !phase) return;
    const elementIds = new Set(ui.selectedElementIds);
    const homeElementIds = new Set(phase.elements
      .filter((element) => element.kind === "home-player" && elementIds.has(element.id))
      .map((element) => element.id));
    const drawingIds = new Set(ui.selectedDrawingIds);
    if (ui.selectedDrawingId) drawingIds.add(ui.selectedDrawingId);
    if (!elementIds.size && !drawingIds.size) return;
    if (!canDelete()) return setNotice("Only coaches and admins can delete board content.");
    commit(() => {
      const startIndex = variant.phases.findIndex((item) => item.id === phase.id);
      variant.phases.forEach((item, index) => {
        item.elements = item.elements.filter((element) => (
          !homeElementIds.has(element.id) && (index < startIndex || !elementIds.has(element.id))
        ));
      });
      phase.drawings = phase.drawings.filter((drawing) => !drawingIds.has(drawing.id));
      ui.selectedElementIds.clear();
      ui.selectedDrawingIds.clear();
      ui.selectedDrawingId = "";
    });
  }

  function copySelection() {
    const { phase } = getContext();
    if (!phase) return false;
    const drawingIds = new Set(ui.selectedDrawingIds);
    if (ui.selectedDrawingId) drawingIds.add(ui.selectedDrawingId);
    const clipboard = createSetPieceBoardClipboard(phase, {
      elementIds: ui.selectedElementIds,
      drawingIds,
    });
    if (!clipboard) return false;
    boardClipboard = clipboard;
    boardPasteCount = 0;
    return true;
  }

  function pasteSelection() {
    const { play, phase } = getContext();
    if (!play || !phase || !boardClipboard || !canEdit()) return false;
    const pasteIndex = boardPasteCount + 1;
    const pasted = pasteSetPieceBoardClipboard(boardClipboard, {
      existingElementIds: phase.elements.map((element) => element.id),
      pasteIndex,
      pitchView: play.pitchView,
    });
    if (!pasted.elementIds.size && !pasted.drawingIds.size) return false;
    const committed = commit(() => {
      phase.elements.push(...pasted.elements);
      phase.drawings.push(...pasted.drawings);
      ui.selectedElementIds = pasted.elementIds;
      ui.selectedDrawingIds = pasted.drawingIds;
      ui.selectedDrawingId = [...pasted.drawingIds].at(-1) || "";
      ui.assignmentPickerSlotId = "";
      ui.showAssignments = false;
      ui.inspectorCollapsed = true;
      ui.activeTool = "select";
    });
    if (committed) boardPasteCount = pasteIndex;
    return committed;
  }

  return {
    selectPlay, selectVariant, selectAdjacentVariant, selectPhase, selectAdjacentPhase,
    createNewPlay, duplicateCurrentPlay, deleteCurrentPlay, addVariant, deleteVariant,
    addPhase, deletePhase, movePhase, restartPlayback, deleteSelection, copySelection, pasteSelection,
  };
}
