import { createSetPiecesPlaybackController } from "../set-pieces-room/playback-controller.mjs";
import {
  renderSetPiecePlaybackFrame, updateSetPiecePlaybackView,
} from "../set-pieces-room/playback-view.mjs";
import { renderPresentationSetPieceBoard } from "./presentation-mode-set-pieces.mjs";

export function createPresentationSetPiecePlayback(editor) {
  const { win, state, view } = editor;

  let activeSetPieceRouteIds = new Set();

  function getActiveSetPieceContext() {
    const slide = editor.model.buildModel().slides[state.slideIndex];
    const setPiece = slide?.type === "set-piece" ? slide.setPiece : null;
    const phase = setPiece?.phases?.find((item) => item.id === setPiece.activePhaseId) || setPiece?.phases?.[0] || null;
    if (!slide || !setPiece?.available || !phase) return null;
    return {
      play: setPiece.play,
      variant: setPiece.variant,
      phase,
      setPiece,
      slideId: slide.id,
    };
  }

  function updateActiveSetPiecePlaybackView(context = getActiveSetPieceContext() || {}) {
    updateSetPiecePlaybackView(view.root, {
      isPlaying: state.setPiecePlayback.isPlaying,
      loopPlayback: state.setPiecePlayback.loop,
      playbackProgress: state.setPiecePlayback.progress,
      playbackSpeed: state.setPiecePlayback.speed,
    }, context);
  }

  function renderActiveSetPiecePhase() {
    const context = getActiveSetPieceContext();
    const board = view.root?.querySelector(".presentation-set-piece-board");
    const phaseStrip = view.root?.querySelector(".presentation-set-piece-phases");
    if (!context || !board || !phaseStrip) {
      editor.stage.render();
      return;
    }
    board.innerHTML = renderPresentationSetPieceBoard(context.setPiece, context.slideId);
    phaseStrip.querySelectorAll("[data-presentation-set-piece-phase]").forEach((button) => {
      const active = button.dataset.presentationSetPiecePhase === context.phase.id;
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    updateActiveSetPiecePlaybackView(context);
  }

  const setPiecePlayback = createSetPiecesPlaybackController({
    win,
    getContext: () => getActiveSetPieceContext() || {},
    onFrame(positions, progress) {
      state.setPiecePlayback.progress = Number(progress || 0);
      activeSetPieceRouteIds = renderSetPiecePlaybackFrame(view.root, activeSetPieceRouteIds, positions);
      updateActiveSetPiecePlaybackView();
    },
    onPhaseChange(phaseId) {
      const context = getActiveSetPieceContext();
      if (!context) return;
      state.setPiecePhaseBySlide[context.slideId] = phaseId;
      state.setPiecePlayback.progress = 0;
      activeSetPieceRouteIds.clear();
      renderActiveSetPiecePhase();
    },
    onResetFrame() {
      activeSetPieceRouteIds.clear();
      if (state.isOpen) renderActiveSetPiecePhase();
    },
    onStatus(status) {
      Object.assign(state.setPiecePlayback, {
        isPlaying: status.isPlaying,
        isPaused: status.isPaused,
        loop: status.loop,
        speed: status.speed,
      });
      if (!status.isPlaying && !status.isPaused) state.setPiecePlayback.progress = 0;
      updateActiveSetPiecePlaybackView();
    },
  });

  function selectSetPiecePhase(phaseId = "") {
    const context = getActiveSetPieceContext();
    if (!context?.variant?.phases?.some((phase) => phase.id === phaseId)) return;
    setPiecePlayback.stop({ resetFrame: false });
    state.setPiecePhaseBySlide[context.slideId] = phaseId;
    state.setPiecePlayback.progress = 0;
    renderActiveSetPiecePhase();
  }

  function selectAdjacentSetPiecePhase(direction = 0) {
    const context = getActiveSetPieceContext();
    if (!context) return;
    const index = context.variant.phases.findIndex((phase) => phase.id === context.phase.id);
    const target = context.variant.phases[Math.min(context.variant.phases.length - 1, Math.max(0, index + direction))];
    if (target) selectSetPiecePhase(target.id);
  }

  function handleSetPiecePlaybackAction(action = "") {
    const context = getActiveSetPieceContext();
    if (!context) return false;
    if (action === "toggle") setPiecePlayback.toggle();
    else if (action === "stop") setPiecePlayback.stop();
    else if (action === "restart") selectSetPiecePhase(context.variant.phases[0]?.id);
    else if (action === "previous") selectAdjacentSetPiecePhase(-1);
    else if (action === "next") selectAdjacentSetPiecePhase(1);
    else if (action === "loop") setPiecePlayback.setLoop(!state.setPiecePlayback.loop);
    else return false;
    return true;
  }

  return {
    getActiveSetPieceContext, setPiecePlayback, selectSetPiecePhase, handleSetPiecePlaybackAction,
  };
}
