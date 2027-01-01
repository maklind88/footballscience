import { mountTextFragments, unmountTextFragments } from "./presentation-motion-text.mjs";
import { maxTextOverrideLength } from "./presentation-deck-defaults.mjs";
import { createMotionClock, normalizedTiming } from "./presentation-motion-timing.mjs";

const effects = new Set(['fade-in', 'slide-in', 'zoom-in', 'fade-out', 'move']);
function validStep(step) {
  if (!step || !effects.has(step.effect)) return false;
  // Never turn an invalid text selection into a whole-object animation.
  if (step.range === undefined) return true;
  const { start, end } = step.range || {};
  return (step.effect === "fade-in" || step.effect === "fade-out") &&
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= maxTextOverrideLength;
}
export function normalizeMotion(value) {
  return (Array.isArray(value) ? value : []).slice(0, 24).filter(validStep).map((s, i) => ({
    ...(!s.range && typeof s.groupId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(s.groupId) && { groupId: s.groupId }),
    ...(s.range && { range: { start: s.range.start, end: s.range.end } }),
    effect: s.effect, order: Math.max(1, Math.min(999, Number(s.order) || i + 1)),
    ...normalizedTiming(s),
    x: Math.max(-200, Math.min(200, Number(s.x) || 0)), y: Math.max(-200, Math.min(200, Number(s.y) || 0)),
  }));
}
export function motionTimeline(styles = {}) {
  return Object.entries(styles).flatMap(([field, style]) => normalizeMotion(style.motion).map((step, index) => ({ ...step, field, index })))
    .sort((a, b) => a.order - b.order || a.field.localeCompare(b.field) || a.index - b.index);
}
export function createMotionPlayback(win = {}, { follower = false, onTick = () => {} } = {}) {
  let key = '', root, timeline = [], preview = false, lastSlide = false, firstSlide = false;
  const touched = new Map();
  let targets = [];
  const clock = createMotionClock(win, paint, onTick);
  function cancel(target, channel) {
    target[channel]?.cancel();
    target[channel] = null;
  }
  function restore() {
    for (const target of targets) {
      cancel(target, "move");
      cancel(target, "fade");
    }
    touched.forEach((style, el) => Object.assign(el.style, style));
    touched.clear();
  }
  function clearTargets() {
    restore();
    unmountTextFragments(targets);
    targets = [];
  }
  function bindTargets(steps) {
    const fields = [...(root?.querySelectorAll?.('[data-presentation-motion-field]') || [])];
    for (const field of new Set(steps.map(s => s.field))) {
      const el = fields.find(e => e.dataset.presentationMotionField === field);
      if (!el) continue;
      const matching = steps.filter(s => s.field === field);
      const whole = matching.filter(s => !s.range);
      if (whole.length) {
        const visibleOpacity = Number(el.style.getPropertyValue?.("--presentation-shape-opacity") || 1);
        targets.push({ el, steps: whole, visibleOpacity });
      }
      targets.push(...mountTextFragments(el, matching.filter(s => s.range)));
    }
    // A removed field must not consume an invisible click.
    const live = new Set(targets.flatMap(t => t.steps));
    timeline = steps.filter(step => live.has(step));
    timeline.forEach((step, index) => { step.position = index; });
  }
  function stateAt(target, count) {
    const first = target.steps[0];
    const visible = target.visibleOpacity ?? 1;
    const state = { opacity: first?.effect.endsWith('-in') ? 0 : visible, x: 0, y: 0 };
    target.steps.forEach(s => {
      if (s.position >= count) return;
      if (s.effect.endsWith('-in')) state.opacity = visible;
      if (s.effect === 'fade-out') state.opacity = 0;
      if (s.effect === 'move') { state.x = s.x; state.y = s.y; }
    });
    return state;
  }
  function setPosition(el, state) {
    el.style.translate = `calc(var(--presentation-slide-width, 1px) * ${state.x / 100}) calc(var(--presentation-slide-height, 1px) * ${state.y / 100})`;
  }
  function setVisibility(el, opacity) {
    el.style.opacity = opacity;
    el.style.visibility = opacity ? '' : 'hidden';
    el.style.pointerEvents = opacity ? '' : 'none';
  }
  function animate(target, step, state, elapsed) {
    const { el } = target;
    const moving = step.effect === "move";
    const channel = moving ? "move" : "fade";
    cancel(target, channel);
    if (moving) setPosition(el, state);
    else setVisibility(el, state.opacity);
    if (elapsed >= step.duration || !el.animate || win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const before = stateAt(target, step.position);
    let from = { opacity: before.opacity }, to = { opacity: state.opacity };
    if (moving || step.effect === "slide-in") {
      const rect = root.querySelector('.presentation-slide').getBoundingClientRect();
      const translate = (point, offset = 0) => `${point.x * rect.width / 100 + offset}px ${point.y * rect.height / 100}px`;
      if (moving) {
        from = { translate: translate(before) };
        to = { translate: translate(state) };
      } else {
        from.translate = translate(state, -40);
        to.translate = translate(state);
      }
    }
    if (step.effect === 'zoom-in') { from.scale = '.8'; to.scale = '1'; }
    if (!moving) { el.style.visibility = ''; el.style.pointerEvents = 'none'; }
    const animation = el.animate([from, to], { duration: step.duration, delay: -elapsed, easing: 'ease-out' });
    target[channel] = animation;
    animation.finished.then(() => {
      if (target[channel] !== animation) return;
      target[channel] = null;
      if (!moving) setVisibility(el, state.opacity);
    }).catch(() => {});
  }
  function paint(previous, reset) {
    const { cursor, group } = clock.status();
    if (reset) restore();
    for (const target of targets) {
      const { el } = target;
      if (reset) {
        touched.set(el, Object.fromEntries(['opacity', 'translate', 'visibility', 'pointerEvents'].map(k => [k, el.style[k]])));
        const state = stateAt(target, cursor);
        setVisibility(el, state.opacity);
        if (!target.fragment) setPosition(el, state);
      }
      // A redraw may fall inside an earlier fade that a shorter exit already
      // superseded. Only resume the last movement and visibility per target.
      const channels = new Map();
      for (const step of target.steps) {
        if (step.position < cursor && (reset || step.position >= previous)) {
          channels.set(step.effect === "move" ? "move" : "fade", step);
        }
      }
      for (const step of channels.values()) {
        const elapsed = clock.elapsed(step.position);
        if (!reset || elapsed < step.duration) animate(target, step, stateAt(target, step.position + 1), elapsed);
      }
    }
    const next = root?.querySelector('[data-presentation-next]');
    if (next) next.disabled = lastSlide && cursor >= timeline.length;
    const prev = root?.querySelector("[data-presentation-prev]");
    if (prev) prev.disabled = firstSlide && !group;
  }
  return {
    status() { return { preview, ...clock.status() }; },
    seek: clock.seek,
    mount(nextRoot, model, readyAt = 0) {
      clearTargets();
      root = nextRoot;
      lastSlide = model.slideIndex >= model.slides.length - 1; firstSlide = model.slideIndex === 0;
      const slide = model.slides?.[model.slideIndex];
      const nextKey = `${model.dateValue}:${model.meetingType}:${slide?.id}:${model.presenting}`;
      const restart = nextKey !== key || (preview && !root?.querySelector('[data-presentation-motion-menu][open]'));
      if (restart) preview = false;
      key = nextKey;
      bindTargets(model.presenting || preview ? motionTimeline(slide?.textFieldStyles) : []);
      clock.mount(timeline, restart, model.presenting && !follower, readyAt);
    },
    step(direction = 1) { return clock.step(direction); },
    preview(nextRoot, model) {
      clock.stop();
      preview = true;
      key = `${model.dateValue}:${model.meetingType}:${model.slides[model.slideIndex]?.id}:${model.presenting}`;
      this.mount(nextRoot, model);
    },
    stop() {
      clock.stop();
      clearTargets(); timeline = []; key = '';
      if (preview) paint(0, true);
      preview = false;
    },
  };
}
