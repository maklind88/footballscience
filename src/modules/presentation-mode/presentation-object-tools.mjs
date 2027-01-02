import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { renderMotionPanel } from "./presentation-motion-panel.mjs";
import { bindMotionControls } from "./presentation-motion-controls.mjs";
import { renderPlayerLibrary, filterPlayerLibrary } from "./presentation-player-library.mjs";
import { assetByType } from "./presentation-asset-catalog.mjs";
import { appendMotion, motionBuilds, motionLimit, stylesForBuilds } from "./presentation-motion-builds.mjs";
import { motionText, readMotionText } from "./presentation-motion-text.mjs";
import { linkedWeek, weekDayFields } from "./presentation-week.mjs";
import { weekMotionControls, weekMotionStyles } from "./presentation-week-motion.mjs";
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

function motionNames(model, slide, elements) {
  // The two automatic dates can be identical. Keep their distinct roles until edited.
  const defaults = {
    "cover.title": ["Cover title", model.sessionTitle],
    "cover.dateLabel": ["Cover date", model.dateLabel],
    "footer.teamName": ["Team name", model.teamName],
    "footer.dateLabel": ["Footer date", slide.dateLabel || model.dateLabel],
  };
  // Share the editor text between the picker and steps. The box's seed text can predate
  // both a saved override and the draft currently visible on the slide.
  const values = new Map();
  const textFor = field => {
    if (!values.has(field)) values.set(field, readMotionText(elements.get(field))?.text ?? slide.textOverrides?.[field]);
    return values.get(field);
  };
  const objectName = field => {
    const element = elements.get(field);
    const shape = slide.shapes?.find(shape => `shape.${shape.id}` === field);
    if (shape) return assetByType.get(shape.type)?.label || "Shape";
    if (field === "info.media") return element?.classList.contains("is-video") ? "Video" : "Image";
    const box = slide.textBoxes?.find(box => `textbox.${box.id}.text` === field);
    if (box && box.kind !== "text") return String(box.mediaName || box.text || element?.getAttribute("aria-label") || "Object").slice(0, 40);
    const value = textFor(field) ?? box?.text;
    const [role, automatic] = Object.hasOwn(defaults, field) ? defaults[field] : [];
    if (role && value === automatic && !Object.hasOwn(slide.textOverrides || {}, field)) return role;
    const label = value?.replace(/\s+/g, " ").trim();
    if (label) return label;
    if (box) return "Text box";
    if (field === "info.title") return "Title";
    if (field === "info.body") return "Body";
    return role || element?.getAttribute("aria-label") || "Object";
  };
  const stepName = step => {
    if (step.followers) {
      const names = [step, ...step.followers].map(item => objectName(item.field));
      return `${names.length} objects · ${names.join(", ")}`;
    }
    if (!step.range) return objectName(step.field);
    const excerpt = textFor(step.field)?.slice(step.range.start, step.range.end).trim();
    return excerpt ? `“${excerpt}”` : objectName(step.field);
  };
  return { objectName, stepName };
}

export function createObjectTools({ getRoot, getModel, getTarget, selectTarget, saveStyles, insertPlayer, playback, render, transitionEditor }) {
  let pending = null, drag = null;
  let selectedDuration = 600, scope = "", chosen = null;
  // A redraw keeps the same target list. A new selection gets the default again.
  let sequenceTargets = null;
  const deliveryFor = target => target?.batch?.targets === sequenceTargets ? "sequence" : "together";
  function context() { const model = getModel(); const slide = model.slides[model.slideIndex]; return { model, slide, styles: slide?.textFieldStyles || {} }; }
  function add(target, effect, duration, point = {}, ranges = []) {
    const { styles } = context();
    if (target.batch && target.batch !== getTarget()?.batch) return;
    const next = appendMotion(styles, target.fields || [target.field], effect, duration, point,
      { ranges, delivery: deliveryFor(target) });
    if (next) saveStyles(next, scope === "selection" ? ranges[0] : null);
  }
  function cancel() {
    pending = null;
    if (drag) {
      for (const { el, previous } of drag.items) el.style.translate = previous;
      drag.abort.abort();
      drag = null;
    }
    getRoot()?.querySelector("[data-motion-destination-hint]")?.remove();
  }
  function sync() {
    const root = getRoot(), panel = root?.querySelector('[data-presentation-motion-panel]'); if (!panel) return;
    const { model, slide, styles } = context(); if (model.presenting) return;
    const target = getTarget();
    if (pending && (pending.slideId !== slide.id || pending.dateValue !== model.dateValue || pending.batch !== target?.batch)) cancel();
    const tabs = transitionEditor.tabs(panel, slide, playback.status().preview || pending);
    panel.parentElement.classList.toggle("is-motion-preview", playback.status().preview);
    if (tabs && panel.dataset.tab === "transition") {
      transitionEditor.mount(panel, tabs, model);
      return;
    }
    const steps = motionBuilds(styles);
    const fields = target?.fields || (target?.field ? [target.field] : []);
    const group = fields.length > 1;
    const elements = new Map();
    for (const el of root.querySelectorAll('[data-presentation-stage] > .presentation-slide [data-presentation-motion-field]')) {
      const key = el.dataset.presentationMotionField;
      if (!elements.has(key)) elements.set(key, el);
    }
    const el = elements.get(target?.field);
    const text = target?.batch ? null : motionText(el);
    // Newly inserted boxes select their entire placeholder. Default those
    // to the existing object effects, including Move, Slide and Zoom.
    const partial = text?.range && (text.range.start > 0 || text.range.end < text.text.length);
    if (target?.batch || chosen?.el !== el || !scope) scope = partial || text?.invalid ? "selection" : "whole";
    const ranges = scope === "lines" ? text?.lines : scope === "selection" && text?.range ? [text.range] : [];
    chosen = { el, text, ranges, batch: target?.batch };
    const atLimit = fields.some(key => !elements.has(key)) ? "Select the objects again."
      : motionLimit(styles, fields, ranges?.length);
    const { objectName, stepName } = motionNames(model, slide, elements);
    const delivery = group ? deliveryFor(target) : null;
    // A day is an auto-laid-out group, not a draggable canvas object.
    const targets = [...elements.keys()].filter(key => !weekDayFields.includes(key))
      .map(field => ({ field, name: objectName(field) }));
    if (group) {
      targets.unshift({ field: "@selection", name: `${fields.length} objects selected` });
      fields.forEach((field, i) => elements.get(field)?.setAttribute("data-motion-pick-order", String(i + 1)));
    }
    const focusPreview = playback.status().preview && panel.contains(panel.ownerDocument.activeElement);
    const weekControls = !pending && !group && !playback.status().preview ? weekMotionControls(model, slide, steps) : "";
    panel.innerHTML = tabs + weekControls + renderMotionPanel({ targets, selected: group ? "@selection" : el ? target.field : '', steps, name: stepName, text, scope,
      duration: selectedDuration, delivery, pending, atLimit, playback: playback.status() });
    if (!playback.status().preview) {
      bindMotionControls(panel, { slide, model, steps, context, saveSteps, sync,
        setDuration(ms) { selectedDuration = ms; return true; } });
    } else if (focusPreview) {
      (panel.querySelector("[data-motion-next]:enabled") || panel.querySelector("[data-motion-stop]"))?.focus({ preventScroll: true });
    }
    let hint = root.querySelector('[data-motion-destination-hint]'); hint?.remove();
    if (pending) {
      hint = root.ownerDocument.createElement('div');
      hint.dataset.motionDestinationHint = '';
      hint.className = 'presentation-motion-destination-hint';
      hint.textContent = group ? 'Drag any selected object to move the group · Esc to cancel' : 'Drag selected object to set destination · Esc to cancel';
      root.appendChild(hint);
    }
  }
  function saveSteps(steps, styles, timingOnly = false) {
    return saveStyles(stylesForBuilds(steps, styles), null, timingOnly);
  }
  function previewNext(menu) {
    playback.step();
    sync();
    (menu.querySelector("[data-motion-next]:enabled") || menu.querySelector("[data-motion-stop]"))?.focus({ preventScroll: true });
  }
  return {
    sync, cancel,
    get moving() { return Boolean(drag); },
    input(event) {
      if (event.target.closest("[data-presentation-text-field]") &&
          getRoot()?.querySelector("[data-presentation-motion-menu][open] [data-motion-target]")) sync();
      if (event.target.matches('[data-presentation-player-search]')) filterPlayerLibrary(event.target);
      if (event.target.matches('[data-motion-target]')) {
        if (event.target.value === "@selection") return;
        this.cancel(); playback.stop(); scope = "whole"; chosen = null; selectTarget(event.target.value); sync();
      }
    },
    click(event) {
      if (event.target.closest('[data-presentation-motion-menu] > summary')) {
        scope = "";
        const menu = event.target.closest("details");
        if (!menu.open && getTarget()?.batch) menu.querySelector("[data-presentation-motion-panel]").dataset.tab = "effects";
        sync();
        const selected = chosen?.batch?.canvas.querySelectorAll(".is-marquee-selected") || (chosen?.text ? [chosen.el] : []);
        const centers = [...selected].map(el => { const box = el.getBoundingClientRect(); return box.left + box.width / 2; });
        const positionRight = centers.length && centers.reduce((a, b) => a + b, 0) / centers.length <= menu.ownerDocument.documentElement.clientWidth / 2 + 1;
        menu.querySelector(".presentation-menu-panel").classList.toggle("is-motion-right", Boolean(positionRight));
        return false;
      }
      const button = event.target.closest('button'); if (!button) return false;
      if (button.hasAttribute("data-motion-tab")) {
        const panel = button.closest("[data-presentation-motion-panel]");
        if (button.dataset.motionTab === "transition" && getTarget()?.batch) selectTarget("");
        panel.dataset.tab = button.dataset.motionTab;
        sync();
        panel.parentElement.scrollTop = 0;
        panel.querySelector('[data-motion-tab][aria-pressed="true"]')?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute('data-presentation-insert-player')) { this.cancel(); playback.stop(); insertPlayer(button.dataset.presentationInsertPlayer); return true; }
      const { model, slide, styles } = context();
      if (model.presenting) return false;
      const target = getTarget();
      if (button.hasAttribute("data-motion-week")) {
        if (pending || playback.status().preview || target?.batch || button.disabled ||
            button.getAttribute("aria-pressed") === "true" || !linkedWeek(model, slide)) return true;
        const next = weekMotionStyles(styles, button.dataset.motionWeek);
        if (next) saveStyles(next);
        return true;
      }
      if (button.hasAttribute("data-motion-delivery")) {
        if (pending || !target?.batch || target.batch !== chosen?.batch || playback.status().preview) return true;
        sequenceTargets = button.dataset.motionDelivery === "sequence" ? target.batch.targets : null;
        sync();
        getRoot().querySelector('[data-motion-delivery][aria-pressed="true"]')?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute("data-motion-scope")) {
        scope = button.dataset.motionScope;
        sync();
        getRoot().querySelector(`[data-motion-scope="${scope}"]`)?.focus({ preventScroll: true });
        return true;
      }
      if (button.hasAttribute('data-motion-add') && target?.field) {
        if (button.disabled || target.batch !== chosen?.batch) return true;
        this.cancel(); playback.stop();
        const duration = selectedDuration;
        const effect = button.dataset.motionAdd;
        if (scope !== "whole") {
          if (chosen?.ranges?.length && chosen.el?.dataset.presentationMotionField === target.field &&
              chosen.text.text === motionText(chosen.el)?.text && ["fade-in", "fade-out"].includes(effect)) {
            add(target, effect, duration, {}, chosen.ranges);
          }
          return true;
        }
        if (effect === 'move') { pending = { ...target, duration, dateValue: model.dateValue }; getRoot().querySelector('[data-presentation-motion-menu]')?.removeAttribute('open'); sync(); }
        else add(target, effect, duration);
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
      if (button.hasAttribute('data-motion-stop')) { playback.stop(); if (target?.batch) sync(); else render(); return true; }
      if (button.hasAttribute('data-motion-delete')) {
        const steps = motionBuilds(styles);
        steps.splice(Number(button.dataset.motionDelete), 1);
        saveSteps(steps, styles); return true;
      }
      return false;
    },
    down(event) {
      if (!pending || drag || event.button > 0 || event.isPrimary === false) return false;
      const canvas = getRoot().querySelector("[data-presentation-stage] > .presentation-slide");
      const fields = pending.fields || [pending.field];
      const nodes = [...canvas.querySelectorAll("[data-presentation-motion-field]")];
      const members = fields.map(field => nodes.find(el => el.dataset.presentationMotionField === field));
      if (!members.every(Boolean) || !members.some(el => el.contains(event.target))) {
        if (pending.batch) { cancel(); sync(); }
        return false;
      }
      const items = members.map(el => ({ el, previous: el.style.translate }));
      const stage = canvas.parentElement;
      const abort = new AbortController();
      const { pointerId, clientX: x, clientY: y } = event;
      drag = { items, abort, pointerId, x, y, dx: 0, dy: 0, rect: canvas.getBoundingClientRect() };
      event.preventDefault();
      event.stopImmediatePropagation();
      const interrupted = () => { cancel(); sync(); };
      stage.addEventListener("lostpointercapture", e => {
        if (e.pointerId === pointerId && e.target === stage) interrupted();
      }, { signal: abort.signal });
      canvas.ownerDocument.defaultView.addEventListener("blur", interrupted, { signal: abort.signal });
      if (event.isTrusted) stage.setPointerCapture?.(pointerId);
      return true;
    },
    move(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      drag.dx = event.clientX - drag.x;
      drag.dy = event.clientY - drag.y;
      for (const { el } of drag.items) el.style.translate = `${drag.dx}px ${drag.dy}px`;
    },
    up(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const target = pending;
      const { dx, dy, rect } = drag;
      cancel();
      if (event.type === "pointercancel" || Math.hypot(dx, dy) < 3) return sync();
      add(target, "move", target.duration, { x: dx / rect.width * 100, y: dy / rect.height * 100 });
    },
    escape() { if (!pending) return false; cancel(); sync(); return true; },
  };
}
