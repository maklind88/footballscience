import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { renderMotionPanel } from "./presentation-motion-panel.mjs";
import { bindMotionControls } from "./presentation-motion-controls.mjs";
import { renderPlayerLibrary, filterPlayerLibrary } from "./presentation-player-library.mjs";
import { assetByType } from "./presentation-asset-catalog.mjs";
import { normalizeMotion, motionTimeline } from './presentation-motion.mjs';
import { motionText } from "./presentation-motion-text.mjs";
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
export function createObjectTools({ getRoot, getModel, getTarget, selectTarget, saveStyles, insertPlayer, playback, render, transitionEditor }) {
  let pending = null, drag = null;
  let selectedDuration = 600, scope = "", chosen = null;
  function context() { const model = getModel(); const slide = model.slides[model.slideIndex]; return { model, slide, styles: slide?.textFieldStyles || {} }; }
  function add(field, effect, duration, point = {}, ranges = []) {
    const { styles } = context();
    const motion = normalizeMotion(styles[field]?.motion);
    if (motion.length + (ranges.length || 1) > 24) return;
    const order = Math.max(0, ...motionTimeline(styles).map(s => s.order)) + 1;
    if (ranges.length) ranges.forEach((range, i) => motion.push({ effect, duration, order: order + i, range }));
    else motion.push({ effect, duration, order, ...point });
    saveStyles({ ...styles, [field]: { ...styles[field], motion } }, scope === "selection" ? ranges[0] : null);
  }
  function sync() {
    const root = getRoot(), panel = root?.querySelector('[data-presentation-motion-panel]'); if (!panel) return;
    const { model, slide, styles } = context(); if (model.presenting) return;
    if (pending && (pending.slideId !== slide.id || pending.dateValue !== model.dateValue)) { pending = null; drag = null; }
    const tabs = transitionEditor.tabs(panel, slide, playback.status().preview || pending);
    panel.parentElement.classList.toggle("is-motion-preview", playback.status().preview);
    if (tabs && panel.dataset.tab === "transition") {
      transitionEditor.mount(panel, tabs, model);
      return;
    }
    const target = getTarget(); const steps = motionTimeline(styles);
    const elements = new Map();
    for (const el of root.querySelectorAll('[data-presentation-motion-field]')) {
      const key = el.dataset.presentationMotionField;
      if (!elements.has(key)) elements.set(key, el);
    }
    const el = elements.get(target?.field);
    const text = motionText(el);
    // Newly inserted boxes select their entire placeholder. Default those
    // to the existing object effects, including Move, Slide and Zoom.
    const partial = text?.range && (text.range.start > 0 || text.range.end < text.text.length);
    if (chosen?.el !== el || !scope) scope = partial || text?.invalid ? "selection" : "whole";
    const ranges = scope === "lines" ? text?.lines : scope === "selection" && text?.range ? [text.range] : [];
    chosen = { el, text, ranges };
    const atLimit = normalizeMotion(styles[target?.field]?.motion).length + (ranges?.length || 1) > 24;
    const objectName = field => {
      const shape = slide.shapes?.find(shape => `shape.${shape.id}` === field);
      if (shape) return assetByType.get(shape.type)?.label || "Shape";
      const box = slide.textBoxes?.find(box => `textbox.${box.id}.text` === field);
      return String(box?.mediaName || box?.text || ({ 'cover.title': 'Cover title', 'cover.dateLabel': 'Cover date', 'footer.teamName': 'Team name', 'footer.dateLabel': 'Footer date', 'info.title': 'Title', 'info.body': 'Body', 'info.media': 'Image' })[field] || [...root.querySelectorAll('[data-presentation-motion-field]')].find(el => el.dataset.presentationMotionField === field)?.getAttribute('aria-label') || 'Object').slice(0, 40);
    };
    const targets = [...elements.keys()].map(field => ({ field, name: objectName(field) }));
    const labels = new Map();
    const name = step => {
      if (!step.range) return objectName(step.field);
      if (!labels.has(step.field)) labels.set(step.field, motionText(elements.get(step.field))?.text || "");
      return "“" + labels.get(step.field).slice(step.range.start, step.range.end).trim() + "”";
    };
    const focusPreview = playback.status().preview && panel.contains(panel.ownerDocument.activeElement);
    panel.innerHTML = tabs + renderMotionPanel({ targets, selected: el ? target.field : '', steps, name, text, scope,
      duration: selectedDuration, pending, atLimit, playback: playback.status() });
    if (!playback.status().preview) {
      bindMotionControls(panel, { slide, model, steps, context, saveSteps, sync,
        setDuration(ms) { selectedDuration = ms; return true; } });
    } else if (focusPreview) {
      (panel.querySelector("[data-motion-next]:enabled") || panel.querySelector("[data-motion-stop]"))?.focus({ preventScroll: true });
    }
    let hint = root.querySelector('[data-motion-destination-hint]'); hint?.remove();
    if (pending) { hint = root.ownerDocument.createElement('div'); hint.dataset.motionDestinationHint = ''; hint.className = 'presentation-motion-destination-hint'; hint.textContent = 'Drag selected object to set destination · Esc to cancel'; root.appendChild(hint); }
  }
  function saveSteps(steps, styles, timingOnly = false) {
    const next = Object.fromEntries(Object.entries(styles).map(([field, style]) => [field, { ...style, motion: [] }]));
    steps.forEach((s, i) => next[s.field].motion.push({ ...s, order: i + 1 }));
    return saveStyles(next, null, timingOnly);
  }
  function previewNext(menu) {
    playback.step();
    sync();
    (menu.querySelector("[data-motion-next]:enabled") || menu.querySelector("[data-motion-stop]"))?.focus({ preventScroll: true });
  }
  return {
    sync,
    cancel() { pending = null; if (drag) drag.el.style.translate = drag.previous; drag = null; },
    input(event) {
      if (event.target.matches('[data-presentation-player-search]')) filterPlayerLibrary(event.target);
      if (event.target.matches('[data-motion-target]')) {
        this.cancel(); playback.stop(); scope = "whole"; chosen = null; selectTarget(event.target.value); sync();
      }
    },
    click(event) {
      if (event.target.closest('[data-presentation-motion-menu] > summary')) {
        scope = "";
        sync();
        const menu = event.target.closest("details");
        const box = chosen?.text && chosen.el.getBoundingClientRect();
        const positionRight = box && box.left + box.width / 2 <= menu.ownerDocument.documentElement.clientWidth / 2 + 1;
        menu.querySelector(".presentation-menu-panel").classList.toggle("is-motion-right", Boolean(positionRight));
        return false;
      }
      const button = event.target.closest('button'); if (!button) return false;
      if (button.hasAttribute("data-motion-tab")) {
        const panel = button.closest("[data-presentation-motion-panel]");
        panel.dataset.tab = button.dataset.motionTab;
        sync();
        panel.parentElement.scrollTop = 0;
        panel.querySelector('[data-motion-tab][aria-pressed="true"]')?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute('data-presentation-insert-player')) { this.cancel(); playback.stop(); insertPlayer(button.dataset.presentationInsertPlayer); return true; }
      const { model, styles } = context();
      if (model.presenting) return false;
      const target = getTarget();
      if (button.hasAttribute("data-motion-scope")) {
        scope = button.dataset.motionScope;
        sync();
        getRoot().querySelector(`[data-motion-scope="${scope}"]`)?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute('data-motion-add') && target?.field) {
        this.cancel(); playback.stop();
        const duration = selectedDuration;
        const effect = button.dataset.motionAdd;
        if (scope !== "whole") {
          if (chosen?.ranges?.length && chosen.el?.dataset.presentationMotionField === target.field &&
              chosen.text.text === motionText(chosen.el)?.text && ["fade-in", "fade-out"].includes(effect)) {
            add(target.field, effect, duration, {}, chosen.ranges);
          }
          return true;
        }
        if (effect === 'move') { pending = { ...target, duration, dateValue: model.dateValue }; getRoot().querySelector('[data-presentation-motion-menu]')?.removeAttribute('open'); sync(); }
        else add(target.field, effect, duration);
        return true;
      }
      if (button.hasAttribute('data-motion-cancel')) { this.cancel(); sync(); return true; }
      if (button.hasAttribute('data-motion-preview')) {
        const menu = button.closest("details");
        playback.preview(getRoot(), model);
        previewNext(menu);
        menu.ontoggle = () => {
          if (!menu.open && menu.isConnected && playback.status().preview) {
            playback.stop();
            sync();
          }
        };
        return true;
      }
      if (button.hasAttribute('data-motion-next')) { previewNext(button.closest("details")); return true; }
      if (button.hasAttribute('data-motion-stop')) { playback.stop(); render(); return true; }
      if (button.hasAttribute('data-motion-delete')) {
        const steps = motionTimeline(styles);
        steps.splice(Number(button.dataset.motionDelete), 1);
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
