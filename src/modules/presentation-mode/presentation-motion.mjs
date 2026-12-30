import { mountTextFragments, unmountTextFragments } from "./presentation-motion-text.mjs";
import { maxTextOverrideLength } from "./presentation-deck-defaults.mjs";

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
    ...(s.range && { range: { start: s.range.start, end: s.range.end } }),
    effect: s.effect, order: Math.max(1, Math.min(999, Number(s.order) || i + 1)),
    duration: Math.max(100, Math.min(5000, Number(s.duration) || 500)),
    x: Math.max(-200, Math.min(200, Number(s.x) || 0)), y: Math.max(-200, Math.min(200, Number(s.y) || 0)),
  }));
}
export function motionTimeline(styles = {}) {
  return Object.entries(styles).flatMap(([field, style]) => normalizeMotion(style.motion).map((step, index) => ({ ...step, field, index })))
    .sort((a, b) => a.order - b.order || a.field.localeCompare(b.field) || a.index - b.index);
}
export function createMotionPlayback(win = {}) {
  let key = '', cursor = 0, root, timeline = [], active = [], preview = false, lastSlide = false, firstSlide = false;
  const touched = new Map();
  let targets = [];
  const cancel = () => { active.forEach(a => a.cancel()); active = []; };
  function restore() {
    cancel();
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
      if (whole.length) targets.push({ el, steps: whole });
      targets.push(...mountTextFragments(el, matching.filter(s => s.range)));
    }
    // A removed field must not consume an invisible click.
    const live = new Set(targets.flatMap(t => t.steps));
    timeline = steps.filter(step => live.has(step));
    timeline.forEach((step, index) => { step.position = index; });
  }
  function stateAt(target, count) {
    const first = target.steps[0];
    const state = { opacity: first?.effect.endsWith('-in') ? 0 : 1, x: 0, y: 0 };
    target.steps.forEach(s => {
      if (s.position >= count) return;
      if (s.effect.endsWith('-in')) state.opacity = 1;
      if (s.effect === 'fade-out') state.opacity = 0;
      if (s.effect === 'move') { state.x = s.x; state.y = s.y; }
    });
    return state;
  }
  function frame(state, fragment) {
    if (fragment) return { opacity: state.opacity };
    const rect = root.querySelector('.presentation-slide')?.getBoundingClientRect() || { width: 0, height: 0 };
    return { opacity: state.opacity, translate: `${state.x * rect.width / 100}px ${state.y * rect.height / 100}px` };
  }
  function apply() {
    restore();
    targets.forEach(target => {
      const { el } = target;
      touched.set(el, Object.fromEntries(['opacity', 'translate', 'visibility', 'pointerEvents'].map(name => [name, el.style[name]])));
      const state = stateAt(target, cursor);
      // Destination coordinates follow the slide through fullscreen and viewport resizing.
      el.style.opacity = state.opacity;
      if (!target.fragment) el.style.translate = `calc(var(--presentation-slide-width, 1px) * ${state.x / 100}) calc(var(--presentation-slide-height, 1px) * ${state.y / 100})`;
      el.style.visibility = state.opacity ? '' : 'hidden';
      el.style.pointerEvents = state.opacity ? '' : 'none';
    });
    const next = root?.querySelector('[data-presentation-next]');
    if (next) next.disabled = lastSlide && cursor >= timeline.length;
    const prev = root?.querySelector("[data-presentation-prev]");
    if (prev) prev.disabled = firstSlide && cursor === 0;
  }
  return {
    status() { return { preview, cursor, total: timeline.length }; },
    seek(index) {
      cursor = Math.min(timeline.length, Math.max(0, Math.trunc(index) || 0));
      apply();
    },
    mount(nextRoot, model) {
      clearTargets();
      root = nextRoot;
      lastSlide = model.slideIndex >= model.slides.length - 1; firstSlide = model.slideIndex === 0;
      const slide = model.slides?.[model.slideIndex];
      const nextKey = `${model.dateValue}:${model.meetingType}:${slide?.id}:${model.presenting}`;
      if (nextKey !== key || (preview && !root?.querySelector('[data-presentation-motion-menu][open]'))) {
        cursor = 0; preview = false; key = nextKey;
      }
      bindTargets(model.presenting || preview ? motionTimeline(slide?.textFieldStyles) : []);
      cursor = Math.min(cursor, timeline.length); apply();
    },
    step(direction = 1) {
      if (direction < 0) { if (!cursor) return false; cursor--; apply(); return true; }
      if (cursor >= timeline.length) return false;
      const step = timeline[cursor++];
      apply();
      if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
      for (const target of targets) {
        const { el } = target;
        if (!target.steps.includes(step) || !el.animate) continue;
        const before = frame(stateAt(target, cursor - 1), target.fragment);
        const after = frame(stateAt(target, cursor), target.fragment);
        el.style.visibility = ''; el.style.pointerEvents = 'none';
        const from = { ...before };
        if (step.effect === 'slide-in') {
          const [x, y] = after.translate.split(' ');
          from.translate = `${parseFloat(x) - 40}px ${y}`;
        }
        if (step.effect === 'zoom-in') from.scale = '.8';
        const animation = el.animate([from, target.fragment ? after : { ...after, scale: '1' }], { duration: step.duration, easing: 'ease-out' });
        if (animation) { active.push(animation); animation.finished.then(() => {
          if (!active.includes(animation)) return;
          el.style.visibility = Number(after.opacity) ? '' : 'hidden'; el.style.pointerEvents = Number(after.opacity) ? '' : 'none';
        }).catch(() => {}); }
      }
      return true;
    },
    preview(nextRoot, model) { preview = true; cursor = 0; key = `${model.dateValue}:${model.meetingType}:${model.slides[model.slideIndex]?.id}:${model.presenting}`; this.mount(nextRoot, model); },
    stop() {
      clearTargets(); timeline = []; key = ''; cursor = 0;
      if (preview) apply();
      preview = false;
    },
  };
}
