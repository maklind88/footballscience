import { retainSlideNavigation, restoreSlideNavigation } from "./presentation-slide-navigator.mjs";
import { sizePresentationStage, fitPresentationText } from "./presentation-stage-layout.mjs";

export function createPresentationStageRendering(editor) {
  const { documentRef, win, renderer, state, view } = editor;

  let stageResizeObserver = null;
  let stageMetricsFrame = 0;
  let presentingTextFitFrame = 0;

  function ensureRoot() {
    if (view.root) return view.root;
    view.root = documentRef.createElement("div");
    view.root.id = "presentationModeRoot";
    view.root.className = "presentation-mode-root";
    view.root.hidden = true;
    view.root.setAttribute("role", "dialog");
    view.root.setAttribute("aria-modal", "true");
    documentRef.body.appendChild(view.root);
    return view.root;
  }

  function updateStageMetrics() {
    stageMetricsFrame = 0;
    if (!state.isOpen || !view.root || view.root.hidden) {
      return;
    }
    const stage = view.root.querySelector("[data-presentation-stage]");
    if (!stage) {
      return;
    }
    sizePresentationStage(stage, state.presenting);
    schedulePresentingTextFit();
  }

  function scheduleStageMetrics() {
    if (stageMetricsFrame || !state.isOpen) {
      return;
    }
    const requestFrame = win?.requestAnimationFrame?.bind(win) || ((callback) => win?.setTimeout?.(callback, 0));
    stageMetricsFrame = requestFrame(updateStageMetrics);
  }

  function fitPresentingText() {
    presentingTextFitFrame = 0;
    if (state.isOpen && state.presenting && view.root && !view.root.hidden) fitPresentationText(view.root);
  }

  function schedulePresentingTextFit() {
    if (presentingTextFitFrame || !state.isOpen || !state.presenting) {
      return;
    }
    const requestFrame = win?.requestAnimationFrame?.bind(win) || ((callback) => win?.setTimeout?.(callback, 0));
    presentingTextFitFrame = requestFrame(fitPresentingText);
  }

  function disconnectStageMetrics() {
    stageResizeObserver?.disconnect?.();
    stageResizeObserver = null;
    if (stageMetricsFrame && win?.cancelAnimationFrame) {
      win.cancelAnimationFrame(stageMetricsFrame);
    }
    stageMetricsFrame = 0;
    if (presentingTextFitFrame && win?.cancelAnimationFrame) {
      win.cancelAnimationFrame(presentingTextFitFrame);
    }
    presentingTextFitFrame = 0;
  }

  function observeStageMetrics() {
    const stage = view.root?.querySelector("[data-presentation-stage]");
    if (!stage) {
      return;
    }
    stageResizeObserver?.disconnect?.();
    if (typeof win?.ResizeObserver === "function") {
      stageResizeObserver = new win.ResizeObserver(scheduleStageMetrics);
      stageResizeObserver.observe(stage);
    }
    scheduleStageMetrics();
  }

  function render() {
    if (!state.isOpen || !renderer || (editor.access && !editor.access.canRender())) {
      return;
    }
    // Async media/leaderboard refreshes must not remove the native drag source.
    if (state.dragSlideIndex !== null) {
      view.pendingDragRender = true;
      return;
    }
    view.pendingDragRender = false;
    editor.selection.marquee.clear();
    const currentRoot = ensureRoot();
    const model = editor.model.buildModel();
    editor.weekSchedule.sync(model);
    const copyKey = editor.navigation.slideActionKey(model.slides[model.slideIndex]?.id);
    if (editor.navigation.slideCopyDates.has(copyKey)) model.sendDateValue = editor.navigation.slideCopyDates.get(copyKey);
    const retainedText = editor.text.textEditing.beforeRender();
    const mediaStatus = !state.presenting && currentRoot.querySelector("[data-presentation-media-status]");
    const retainedNavigation = retainSlideNavigation(currentRoot);
    editor.player.playbackSession.beforeRender(currentRoot, model);
    const slide = model.slides[model.slideIndex];
    const retainedExercise = editor.player.exercisePlayback.retain(
      slide?.type === "block" ? slide.block : null,
      `${model.dateValue}:${slide?.id}`,
    );
    const retainedFocus = retainedExercise?.contains(documentRef.activeElement) ? documentRef.activeElement : null;
    currentRoot.hidden = false;
    try {
      currentRoot.innerHTML = renderer.render(model);
      if (mediaStatus) currentRoot.append(mediaStatus);
      view.renderedModel = model;
    } finally {
      editor.text.textEditing.afterRender(retainedText);
    }
    if (retainedExercise) {
      currentRoot.querySelector("[data-session-readonly-playback]")?.replaceWith(retainedExercise);
      retainedFocus?.focus({ preventScroll: true });
    }
    editor.player.exercisePlayback.mount();
    documentRef.body.classList.add("is-presentation-mode-open");
    editor.selection.syncTextToolbar();
    observeStageMetrics();
    schedulePresentingTextFit();
    editor.leaderboard.scheduleLeaderboardRefresh(model);
    editor.tools.motionPlayback.mount(currentRoot, model, editor.player.playbackSession.readyAt());
    editor.player.playbackSession.mount(currentRoot, model);
    restoreSlideNavigation(currentRoot, retainedNavigation);
    editor.drag.refreshSelection();
    editor.player.thumbnails.mount(currentRoot, model);
    view.slideFinder?.refresh();
  }

  function clearPresentationPrintMode() {
    documentRef?.body?.classList?.remove("is-presentation-printing");
    view.root?.removeAttribute?.("data-presentation-print-slide-id");
  }

  function printActivePresentationSlide() {
    if (typeof win?.print !== "function") {
      return;
    }
    const activeSlide = editor.model.buildModel().slides[state.slideIndex] || null;
    if (!activeSlide) {
      return;
    }
    view.root?.setAttribute?.("data-presentation-print-slide-id", activeSlide.id || "");
    documentRef?.body?.classList?.add("is-presentation-printing");
    const handleAfterPrint = () => {
      clearPresentationPrintMode();
      win?.removeEventListener?.("afterprint", handleAfterPrint);
    };
    win?.addEventListener?.("afterprint", handleAfterPrint);
    try {
      win.print();
    } finally {
      if (typeof win?.setTimeout === "function") {
        win.setTimeout(handleAfterPrint, 1000);
      } else {
        handleAfterPrint();
      }
    }
  }

  return {
    ensureRoot, scheduleStageMetrics, disconnectStageMetrics, render, printActivePresentationSlide,
  };
}
