import { createSetPiecesPersistence } from "./persistence.mjs";
import { createSetPiecesHistory } from "./history.mjs";
import { SET_PIECES_ONBOARDING_KEY } from "./constants.mjs";
import { createSetPieceLibraryFilters } from "./library-filters.mjs";
import { getSetPieceRosterPlayers } from "./player-labels.mjs";
import {
  getActiveSetPiece, getActiveSetPieceVariant, getActiveSetPiecePhase, normalizeSetPiecesState,
} from "./state.mjs";
import { renderSetPiecesSaveReviews } from "./save-review-view.mjs";
import { renderSetPiecesWorkspace } from "./workspace-renderer.mjs";
import {
  revealActiveSetPiecePhase, renderSetPiecePlaybackFrame, updateSetPiecePlaybackView,
} from "./playback-view.mjs";
import { syncSetPiecesWideEditorBoard } from "./wide-editor-board.mjs";
import { resolveSetPiecePhaseAssignments } from "./assignments.mjs";
import { renderSetPieceBoard } from "./board-renderer.mjs";
import { createSetPiecesPlaybackController } from "./playback-controller.mjs";
import { createSetPiecePlayActions } from "./play-actions.mjs";
import { createSetPiecesPresentationController } from "./presentation-controller.mjs";
import { createSetPiecesBoardInteractionController } from "./board-interaction-controller.mjs";
import { createWorkspaceEventBinder } from "./workspace-events.mjs";

export function createSetPiecesRoomController(options = {}) {
  const root = options.root;
  const win = options.win || globalThis;
  const documentRef = options.documentRef || win.document;
  const persistence = createSetPiecesPersistence({ storage: options.storage, storageKey: options.storageKey });
  const preferenceStorage = options.storage || win.localStorage;
  const history = createSetPiecesHistory();
  let state = persistence.read();
  let initialViewLoaded = false;
  let saveReviews = [];
  let resolvingSaveReview = false;

  function hasDismissedOnboarding() {
    try {
      return preferenceStorage?.getItem?.(SET_PIECES_ONBOARDING_KEY) === "dismissed";
    } catch {
      return false;
    }
  }

  const ui = {
    activeTool: "select",
    searchQuery: "",
    libraryFilters: createSetPieceLibraryFilters(),
    libraryFiltersOpen: false,
    libraryOpen: false,
    selectedRosterId: "",
    selectedElementIds: new Set(),
    selectedDrawingIds: new Set(),
    selectedDrawingId: "",
    assignmentScope: "play",
    assignmentPickerSlotId: "",
    showAssignments: false,
    layers: new Set(["home", "opponent", "ball", "drawings", "labels"]),
    showGhost: true,
    editShowGhost: true,
    showPitchGuides: false,
    previewDrawing: null,
    selectionRect: null,
    playbackSpeed: 1,
    playbackProgress: 0,
    isPlaying: false,
    isPaused: false,
    loopPlayback: false,
    presentationMode: false,
    inspectorCollapsed: true,
    saveState: "saved",
    saveMessage: "Saved to team",
    notice: null,
    onboardingOpen: !hasDismissedOnboarding(),
    playerMarkerMenu: null,
  };

  function getRoster() {
    const roster = getSetPieceRosterPlayers(options.getPlayerProfilesState?.() || {});
    if (!roster.some((player) => player.id === ui.selectedRosterId)) ui.selectedRosterId = roster[0]?.id || "";
    return roster;
  }

  function getContext() {
    const play = getActiveSetPiece(state);
    const variant = getActiveSetPieceVariant(play || {});
    const phase = getActiveSetPiecePhase(variant || {});
    return { play, variant, phase };
  }

  function canEdit() {
    return !resolvingSaveReview && options.canEdit?.() !== false;
  }

  function canDelete() {
    return options.canDelete?.() !== false;
  }

  function setNotice(message = "", tone = "warning") {
    ui.notice = message ? { message, tone } : null;
    render();
  }

  function getActorId() {
    const user = options.getCurrentUser?.() || {};
    return String(user.id || user.userId || user.email || "").trim();
  }

  function touch(play = getActiveSetPiece(state)) {
    const now = new Date().toISOString();
    state.updatedAt = now;
    if (play) {
      play.updatedAt = now;
      play.updatedBy = getActorId();
    }
  }

  function save() {
    ui.saveState = "saving";
    ui.saveMessage = "Saving to team";
    const result = persistence.write(state);
    state = result.state;
    if (!result.ok) {
      ui.saveState = "error";
      ui.saveMessage = "Save failed";
    }
    return result.ok;
  }

  function setSyncStatus(status = "", message = "") {
    const normalized = status === "issue" || status === "conflict" ? "error" : status;
    ui.saveState = ["saving", "saved", "error"].includes(normalized) ? normalized : "error";
    if (normalized === "saved") {
      const time = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(new Date());
      ui.saveMessage = `Saved to team ${time}`;
    } else if (normalized === "saving") {
      ui.saveMessage = "Saving to team";
    } else {
      ui.saveMessage = message || "Sync needs attention";
    }
    const statusNode = root?.querySelector?.(".spr-save-state");
    if (statusNode) {
      statusNode.className = `spr-save-state is-${ui.saveState}${ui.saveState !== "error" ? " sr-only" : ""}`;
      statusNode.textContent = ui.saveMessage;
    }
    if (ui.saveState === "error" || normalized === "saved") refreshSaveReviews();
  }

  function renderSaveReviews() {
    root?.querySelector?.(".spr-save-reviews")?.remove();
    root?.querySelector?.(".spr-header")?.insertAdjacentHTML?.("afterend", renderSetPiecesSaveReviews(saveReviews));
  }

  async function refreshSaveReviews() {
    const bridge = win.footballScienceCentralState;
    const actor = getActorId();
    const scope = bridge?.getReadScope?.();
    if (!bridge?.getSetPiecesSaveReviews) return;
    const rows = await bridge.getSetPiecesSaveReviews().catch(() => []);
    if (actor !== getActorId() || scope !== bridge.getReadScope?.()) return;
    saveReviews = rows;
    renderSaveReviews();
  }

  async function resolveSaveReview(button) {
    if (!canEdit()) return;
    const playId = button.dataset.reviewPlay;
    const row = saveReviews.find((item) => item.payload.change.playId === playId);
    if (!row) return;
    const bridge = win.footballScienceCentralState;
    const actor = getActorId();
    const scope = bridge?.getReadScope?.();
    const isCurrent = () => bridge === win.footballScienceCentralState &&
      actor === getActorId() && scope === bridge?.getReadScope?.();
    resolvingSaveReview = true;
    const wasInert = root.inert;
    root.inert = true;
    setSyncStatus("saving");
    try {
      const result = await bridge?.resolveSetPiecesSaveReview?.(playId, row.central, button.dataset.setPieceReview);
      if (!isCurrent()) return;
      if (!result?.ok) throw new Error(result?.reason || "The local review could not be saved.");
      // Hydration can retain a recovery draft; project the acknowledged journal before reading it.
      const refreshed = await bridge?.refreshSetPiecesLocalView?.();
      if (!isCurrent()) return;
      if (!refreshed) throw new Error("The saved version could not be displayed. Reload Set Pieces to refresh it.");
      resolvingSaveReview = false;
      reloadFromStorage();
      setSyncStatus("saved");
    } catch (error) {
      if (isCurrent()) setSyncStatus("issue", error.message || "The local review could not be saved.");
    } finally {
      resolvingSaveReview = false;
      root.inert = wasInert;
      if (isCurrent()) {
        render();
        await refreshSaveReviews();
      }
    }
  }

  function commit(mutator, { recordHistory = true } = {}) {
    if (!canEdit()) return false;
    playback.stop();
    if (recordHistory) history.record(state);
    mutator(state);
    touch();
    state = normalizeSetPiecesState(state);
    save();
    render();
    return true;
  }

  function rendererUi() {
    return {
      ...ui,
      canAddToTeamMeeting: typeof options.onAddToTeamMeeting === "function",
      canDelete: canDelete(),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      fullscreenAvailable: documentRef?.fullscreenEnabled === true && typeof root?.requestFullscreen === "function" && typeof documentRef?.exitFullscreen === "function",
      nativeFullscreen: documentRef?.fullscreenElement === root,
    };
  }

  function render() {
    if (!root) return;
    const roster = getRoster();
    const team = options.getTeamIdentity?.() || {};
    root.innerHTML = renderSetPiecesWorkspace({ state, roster, team, ui: rendererUi(), canEdit: canEdit(), canDelete: canDelete() });
    renderSaveReviews();
    revealActiveSetPiecePhase(root);
    syncSetPiecesWideEditorBoard(root, win);
  }

  function renderBoardOnly() {
    const stage = root?.querySelector?.("[data-set-piece-board-stage]");
    const { play, variant, phase } = getContext();
    if (!stage || !play || !variant || !phase) return;
    const phaseIndex = variant.phases.findIndex((item) => item.id === phase.id);
    const roster = getRoster();
    const resolvedPhase = resolveSetPiecePhaseAssignments(phase, play, variant, roster);
    const resolvedPreviousPhase = ui.showGhost && phaseIndex > 0
      ? resolveSetPiecePhaseAssignments(variant.phases[phaseIndex - 1], play, variant, roster)
      : null;
    stage.innerHTML = renderSetPieceBoard({
      phase: resolvedPhase,
      previousPhase: resolvedPreviousPhase,
      pitchView: play.pitchView,
      playerMarkerMode: play.playerMarkerMode,
      layers: ui.layers,
      showPitchGuides: ui.showPitchGuides,
      selectedElementIds: ui.selectedElementIds,
      selectedDrawingIds: ui.selectedDrawingIds,
      selectedDrawingId: ui.selectedDrawingId,
      previewDrawing: ui.previewDrawing,
      selectionRect: ui.selectionRect,
      interactive: canEdit() && !ui.presentationMode,
      wideEditor: !ui.presentationMode,
    });
    syncSetPiecesWideEditorBoard(root, win);
  }

  let activePlaybackRouteIds = new Set();

  const playback = createSetPiecesPlaybackController({
    win,
    getContext,
    onFrame(positions, progress) {
      ui.playbackProgress = Number(progress || 0);
      activePlaybackRouteIds = renderSetPiecePlaybackFrame(root, activePlaybackRouteIds, positions);
      updateSetPiecePlaybackView(root, ui, getContext());
    },
    onPhaseChange(phaseId) {
      const { variant } = getContext();
      if (!variant) return;
      variant.activePhaseId = phaseId;
      ui.playbackProgress = 0;
      ui.selectedDrawingIds.clear();
      ui.selectedDrawingId = "";
      activePlaybackRouteIds.clear();
      render();
    },
    onResetFrame() {
      activePlaybackRouteIds.clear();
      renderBoardOnly();
    },
    onStatus(status) {
      ui.isPlaying = status.isPlaying;
      ui.isPaused = status.isPaused;
      ui.playbackSpeed = status.speed;
      ui.loopPlayback = status.loop;
      if (!status.isPlaying && !status.isPaused) ui.playbackProgress = 0;
      updateSetPiecePlaybackView(root, ui, getContext());
    },
  });

  function undo() {
    const previous = history.undo(state);
    if (!previous) return;
    playback.stop();
    state = normalizeSetPiecesState(previous);
    save();
    render();
  }

  function redo() {
    const next = history.redo(state);
    if (!next) return;
    playback.stop();
    state = normalizeSetPiecesState(next);
    save();
    render();
  }

  function finalizeDirectMutation(beforeState) {
    history.record(beforeState);
    touch();
    save();
    render();
  }

  function focusDrawingLabel() {
    const focus = () => {
      const field = root?.querySelector?.('[data-set-piece-drawing-field="label"]');
      field?.focus?.();
      field?.select?.();
    };
    if (typeof win.requestAnimationFrame === "function") win.requestAnimationFrame(focus);
    else focus();
  }

  const playActions = createSetPiecePlayActions(options, {
    win, ui, getState: () => state, getContext, getActorId, canEdit, canDelete, setNotice, playback, render, commit,
  });
  const presentation = createSetPiecesPresentationController(options, {
    root, documentRef, ui, getContext, playback, setNotice, render,
  });
  const boardInteractions = createSetPiecesBoardInteractionController({
    root,
    ui,
    getState: () => state,
    getContext,
    getRoster,
    canEdit,
    canDelete,
    commit,
    finalizeDirectMutation,
    focusDrawingLabel,
    render,
    renderBoardOnly,
    playback,
    isFullscreen: () => documentRef?.fullscreenElement === root,
    restartPlayback: playActions.restartPlayback,
    selectAdjacentPhase: playActions.selectAdjacentPhase,
    selectAdjacentVariant: playActions.selectAdjacentVariant,
    setNotice,
    setPresentationMode: presentation.setWorkspaceMode,
    toggleFullscreen: presentation.toggleFullscreen,
    deleteSelection: playActions.deleteSelection,
    copySelection: playActions.copySelection,
    pasteSelection: playActions.pasteSelection,
    undo,
    redo,
  });
  const bind = createWorkspaceEventBinder({
    root, win, documentRef, preferenceStorage, ui, getContext, getRoster,
    canEdit, commit, undo, redo, render, renderBoardOnly, resolveSaveReview, setNotice,
    playback, playActions, presentation, boardInteractions,
  });

  function mount() {
    // The shell can mount while auth is still loading the first authoritative view.
    if (!initialViewLoaded) {
      state = persistence.read();
      initialViewLoaded = win.footballScienceCentralState?.isHydrated?.() !== false;
    }
    bind();
    render();
    if (ui.onboardingOpen) {
      win.requestAnimationFrame?.(() => root?.querySelector?.(".spr-onboarding-primary")?.focus?.());
    }
  }

  function reloadFromStorage() {
    playback.stop();
    const previousPlay = getActiveSetPiece(state);
    const previousVariant = getActiveSetPieceVariant(previousPlay || {});
    const previousPhase = getActiveSetPiecePhase(previousVariant || {});
    const nextState = persistence.read();
    const nextPlay = nextState.plays.find((play) => play.id === previousPlay?.id);
    if (nextPlay) {
      nextState.activePlayId = nextPlay.id;
      const nextVariant = nextPlay.variants.find((variant) => variant.id === previousVariant?.id);
      if (nextVariant) {
        nextPlay.activeVariantId = nextVariant.id;
        if (nextVariant.phases.some((phase) => phase.id === previousPhase?.id)) {
          nextVariant.activePhaseId = previousPhase.id;
        }
      }
    }
    state = normalizeSetPiecesState(nextState);
    history.clear();
    render();
  }

  return Object.freeze({ mount, reloadFromStorage, render, setSyncStatus });
}
