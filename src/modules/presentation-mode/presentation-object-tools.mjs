import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { renderMotionPanel } from "./presentation-motion-panel.mjs";
import { renderPlayerLibrary, filterPlayerLibrary } from "./presentation-player-library.mjs";
import { assetByType } from "./presentation-asset-catalog.mjs";
import { normalizeMotion, motionTimeline } from './presentation-motion.mjs';
export function presentationPlayers(state = {}) {
  return (Array.isArray(state.players) ? state.players : []).filter(p => p?.id && !p.archivedAt && p.countsInSquad !== false && (!p.rosterType || p.rosterType === 'squad'))
    .map(p => {
      const photoUrl = playerPortraitUrl(p, p.photoUrl);
      return {
        id: String(p.id),
        name: String(p.name || 'Player'),
        photoUrl: /^(https?:\/\/|\/[^/]|assets\/|data:image\/(?:png|jpeg|webp|gif|avif);base64,)/i.test(photoUrl) ? photoUrl : '',
      };
    });
}
export function renderObjectTools(model, popover) {
  const players = model.presentationPlayers || [];
  return popover('Players', renderPlayerLibrary(players), 'data-presentation-players-menu', { icon: 'players' })
    + popover('Animate', '<div data-presentation-motion-panel class="presentation-motion-panel"></div>', 'data-presentation-motion-menu', { icon: 'animate' });
}
export function createObjectTools({ getRoot, getModel, getTarget, selectTarget, saveStyles, insertPlayer, playback, render }) {
  let pending = null, drag = null;
  let selectedDuration = 600;
  function context() { const model = getModel(); const slide = model.slides[model.slideIndex]; return { model, slide, styles: slide?.textFieldStyles || {} }; }
  function add(field, effect, duration, point = {}) {
    const { styles } = context();
    if (normalizeMotion(styles[field]?.motion).length >= 24) return;
    const order = Math.max(0, ...motionTimeline(styles).map(s => s.order)) + 1;
    saveStyles({ ...styles, [field]: { ...styles[field], motion: [...normalizeMotion(styles[field]?.motion), { effect, duration, order, ...point }] } });
  }
  function sync() {
    const root = getRoot(), panel = root?.querySelector('[data-presentation-motion-panel]'); if (!panel) return;
    const { model, slide, styles } = context(); if (model.presenting) return;
    if (pending && (pending.slideId !== slide.id || pending.dateValue !== model.dateValue)) { pending = null; drag = null; }
    const target = getTarget(); const steps = motionTimeline(styles);
    const atLimit = normalizeMotion(styles[target?.field]?.motion).length >= 24;
    const objectName = field => {
      const shape = slide.shapes?.find(shape => `shape.${shape.id}` === field);
      if (shape) return assetByType.get(shape.type)?.label || "Shape";
      const box = slide.textBoxes?.find(box => `textbox.${box.id}.text` === field);
      return String(box?.mediaName || box?.text || ({ 'cover.title': 'Cover title', 'cover.dateLabel': 'Cover date', 'footer.teamName': 'Team name', 'footer.dateLabel': 'Footer date', 'info.title': 'Title', 'info.body': 'Body', 'info.media': 'Image' })[field] || [...root.querySelectorAll('[data-presentation-motion-field]')].find(el => el.dataset.presentationMotionField === field)?.getAttribute('aria-label') || 'Object').slice(0, 40);
    };
    const targets = [...root.querySelectorAll('[data-presentation-motion-field]')].map(el => ({ field: el.dataset.presentationMotionField, name: objectName(el.dataset.presentationMotionField) }));
    panel.innerHTML = renderMotionPanel({ targets, selected: targets.some(t => t.field === target?.field) ? target.field : '', steps, name: objectName, duration: selectedDuration, pending, atLimit, playback: playback.status() });
    let hint = root.querySelector('[data-motion-destination-hint]'); hint?.remove();
    if (pending) { hint = root.ownerDocument.createElement('div'); hint.dataset.motionDestinationHint = ''; hint.className = 'presentation-motion-destination-hint'; hint.textContent = 'Drag selected object to set destination · Esc to cancel'; root.appendChild(hint); }
  }
  function saveSteps(steps, styles) {
    const next = Object.fromEntries(Object.entries(styles).map(([field, style]) => [field, { ...style, motion: [] }]));
    steps.forEach((s, i) => next[s.field].motion.push({ ...s, order: i + 1 }));
    saveStyles(next);
  }
  return {
    sync,
    cancel() { pending = null; if (drag) drag.el.style.translate = drag.previous; drag = null; },
    input(event) {
      if (event.target.matches('[data-motion-duration]')) selectedDuration = Number(event.target.value) || 600;
      if (event.target.matches('[data-presentation-player-search]')) filterPlayerLibrary(event.target);
      if (event.target.matches('[data-motion-target]')) {
        this.cancel(); playback.stop(); selectTarget(event.target.value); sync();
      }
      if (event.target.matches('[data-motion-step-duration]')) {
        const { styles } = context(); const steps = motionTimeline(styles);
        const step = steps[Number(event.target.dataset.motionStepDuration)];
        if (step) { step.duration = Number(event.target.value) || 600; saveSteps(steps, styles); }
      }
    },
    click(event) {
      const button = event.target.closest('button'); if (!button) return false;
      if (button.hasAttribute('data-presentation-insert-player')) { this.cancel(); playback.stop(); insertPlayer(button.dataset.presentationInsertPlayer); return true; }
      const { model, styles } = context();
      if (model.presenting) return false;
      const target = getTarget();
      if (button.hasAttribute('data-motion-add') && target?.field) {
        this.cancel(); playback.stop();
        const duration = Number(getRoot().querySelector('[data-motion-duration]')?.value) || 600;
        const effect = button.dataset.motionAdd;
        if (effect === 'move') { pending = { ...target, duration, dateValue: model.dateValue }; getRoot().querySelector('[data-presentation-motion-menu]')?.removeAttribute('open'); sync(); }
        else add(target.field, effect, duration);
        return true;
      }
      if (button.hasAttribute('data-motion-cancel')) { this.cancel(); sync(); return true; }
      if (button.hasAttribute('data-motion-preview')) { playback.preview(getRoot(), model); playback.step(); sync(); return true; }
      if (button.hasAttribute('data-motion-next')) { playback.step(); sync(); return true; }
      if (button.hasAttribute('data-motion-stop')) { playback.stop(); render(); return true; }
      const steps = motionTimeline(styles);
      if (button.hasAttribute('data-motion-delete') || button.hasAttribute('data-motion-up') || button.hasAttribute('data-motion-down')) {
        const i = Number(button.dataset.motionDelete ?? button.dataset.motionUp ?? button.dataset.motionDown);
        if (button.hasAttribute('data-motion-delete')) steps.splice(i, 1);
        else if (button.hasAttribute('data-motion-down') && i < steps.length-1) [steps[i],steps[i+1]] = [steps[i+1],steps[i]];
        else if (button.hasAttribute('data-motion-up') && i > 0) [steps[i-1],steps[i]] = [steps[i],steps[i-1]];
        saveSteps(steps, styles); return true;
      }
      return false;
    },
    down(event) {
      if (!pending || event.button > 0) return false;
      const el = [...getRoot().querySelectorAll('[data-presentation-motion-field]')].find(e => e.dataset.presentationMotionField === pending.field);
      if (!el?.contains(event.target)) return false;
      const rect = el.closest('.presentation-slide').getBoundingClientRect();
      drag = { el, rect, x: event.clientX, y: event.clientY, dx: 0, dy: 0, previous: el.style.translate };
      event.preventDefault(); event.stopImmediatePropagation(); el.setPointerCapture?.(event.pointerId); return true;
    },
    move(event) { if (!drag) return; event.preventDefault(); drag.dx = (event.clientX-drag.x)/drag.rect.width*100; drag.dy = (event.clientY-drag.y)/drag.rect.height*100; drag.el.style.translate = `${event.clientX-drag.x}px ${event.clientY-drag.y}px`; },
    up(event) { if (!drag) return; const point = { x: drag.dx, y: drag.dy }; const target = pending; this.cancel(); if (event.type !== 'pointercancel') add(target.field, 'move', target.duration, point); else render(); },
    escape() { if (!pending) return false; this.cancel(); render(); return true; },
  };
}
