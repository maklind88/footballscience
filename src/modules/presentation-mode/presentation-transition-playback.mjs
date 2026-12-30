import { playTransition, snapshotSlide, visualDuration } from "./presentation-transition-visuals.mjs";
import { normalizeTransition } from "./presentation-transition-settings.mjs";

// Only the presenting window owns the deadline. Renders of the same slide
// retain it, even when a media load or a view switch replaces the entire DOM.
export function createSlideTransitions(win, onAutomatic) {
  let prepared, active, stopVisual, timer, dwellStart, reviewing = false;
  let readyAt = 0;
  const now = () => (win.Date || Date).now();
  function cancelTimer() {
    if (timer != null) win.clearTimeout(timer);
    timer = null;
  }
  function reset() {
    cancelTimer();
    stopVisual?.();
    stopVisual = prepared = active = dwellStart = null;
    readyAt = 0;
    reviewing = false;
  }
  function prepare(root, slide, next, direction) {
    const settings = normalizeTransition(slide.transition);
    const duration = direction > 0 ? visualDuration(win, settings) : 0;
    const type = slide.systemKind || slide.type;
    const source = duration ? snapshotSlide(root.querySelector("[data-presentation-stage]"), type) : null;
    prepared = { id: next.id, reviewing: direction < 0, source, type, effect: settings.effect, duration };
  }
  function beforeRender(next, changed) {
    const pending = prepared;
    prepared = null;
    if (changed || !next.presenting) {
      reset();
      if (!next.presenting || !pending || pending.id !== next.slides[next.slideIndex]?.id) return;
      // Going back should leave time to review the previous slide.
      reviewing = pending.reviewing;
      if (!pending.source) return;
      const { source, type, effect, duration } = pending;
      const startedAt = now();
      readyAt = startedAt + duration;
      active = { source, record: { type, effect, duration, startedAt } };
    } else {
      cancelTimer();
      stopVisual?.();
      if (readyAt <= now()) active = null;
    }
  }
  function mount(root) {
    if (!active) return;
    const stage = root.querySelector("[data-presentation-stage]");
    const { source, record } = active;
    stopVisual = playTransition(stage, source, record, () => { active = stopVisual = null; });
    if (!stopVisual) active = null;
    return record;
  }
  function sync(slide, eligible, endsAt, pitch) {
    cancelTimer();
    if (reviewing || !eligible || slide?.transition?.trigger !== "auto") {
      dwellStart = null;
      return;
    }
    if (dwellStart == null) {
      const start = now();
      dwellStart = Math.max(start, readyAt, endsAt || 0);
      // A build-up also moves players via CSS on its final tactical step.
      for (const animation of pitch?.getAnimations?.({ subtree: true }) || []) {
        if (!["left", "top"].includes(animation.transitionProperty)) continue;
        const remaining = animation.effect.getComputedTiming().endTime - (animation.currentTime || 0);
        if (Number.isFinite(remaining)) dwellStart = Math.max(dwellStart, start + remaining);
      }
    }
    timer = win.setTimeout(() => {
      timer = null;
      onAutomatic();
    }, Math.max(0, dwellStart + slide.transition.delay - now()));
  }
  return { prepare, beforeRender, mount, sync, reset, readyAt: () => readyAt };
}
