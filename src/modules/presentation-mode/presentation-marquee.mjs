import { commitCanvasEdit } from "./presentation-canvas-edit.mjs";
import { createGroupMove } from "./presentation-group-move.mjs";

const objects = "[data-presentation-text-box-shell], [data-presentation-shape], [data-presentation-info-media-panel]";
const interactive = objects + ", [data-presentation-text-field], [contenteditable=true], button, input, textarea, select, label, a, video, summary, [draggable=true], [data-presentation-object-actions]";

function objectTarget(el, slide) {
  const { presentationShapeId, presentationTextBoxId } = el.dataset;
  const kind = presentationShapeId ? "shape" : presentationTextBoxId ? "textBox" : "media";
  const id = presentationShapeId || presentationTextBoxId || slide.infoSlide?.mediaId;
  if (!id || (kind === "media" && slide.infoSlide.systemGenerated)) return null;
  return { kind, id, slideId: slide.id };
}

function candidates(canvas, slide) {
  const bounds = canvas.getBoundingClientRect();
  const items = [];
  for (const el of canvas.querySelectorAll(objects)) {
    const target = objectTarget(el, slide);
    if (!target) continue;
    const rect = el.getBoundingClientRect();
    // Some images extend beyond the slide. Hit-test the part the editor can see.
    const left = Math.max(rect.left, bounds.left), right = Math.min(rect.right, bounds.right);
    const top = Math.max(rect.top, bounds.top), bottom = Math.min(rect.bottom, bounds.bottom);
    if (right <= left || bottom <= top || el.ownerDocument.defaultView.getComputedStyle(el).visibility !== "visible") continue;
    items.push({ el, left, right, top, bottom, target });
  }
  return items;
}

// This selection belongs only to the current editing canvas, never to the deck,
// the slide navigator, a thumbnail or an audience window.
export function createPresentationMarquee(editor) {
  const { state, view, documentRef, win } = editor;
  let drag = null, selection = null;

  function finishDrag() {
    if (!drag) return;
    const { abort, frame, stage, pointerId, group } = drag;
    drag = null;
    abort.abort();
    group?.restore();
    frame?.remove();
    if (stage.hasPointerCapture?.(pointerId)) stage.releasePointerCapture(pointerId);
  }

  function clear() {
    if (!drag && !selection) return false;
    finishDrag();
    selection?.canvas.classList.remove("has-object-group");
    selection = null;
    view.root?.querySelectorAll(".is-marquee-selected").forEach(el => el.classList.remove("is-marquee-selected"));
    view.root?.querySelector("[data-presentation-object-actions]")?.remove();
    return true;
  }

  function select(canvas, targets, deck) {
    selection = { targets, canvas, deck };
    canvas.classList.toggle("has-object-group", targets.length > 1);
    editor.selection.syncTextToolbar();
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { startX, startY, stage, canvas, slide } = drag;
    if (!canvas.isConnected || state.presenting || !state.isOpen) return clear();
    const dx = event.clientX - startX, dy = event.clientY - startY;
    if (!drag.frame && !drag.group?.started && Math.hypot(dx, dy) < 4) return;
    if (drag.group) {
      if (!drag.group.started && event.isTrusted && event.type === "pointermove") stage.setPointerCapture?.(drag.pointerId);
      drag.group.preview(dx, dy);
      return;
    }
    if (!drag.frame) {
      drag.origin = stage.getBoundingClientRect();
      drag.items = candidates(canvas, slide);
      drag.frame = documentRef.createElement("div");
      drag.frame.className = "presentation-marquee";
      drag.frame.setAttribute("aria-hidden", "true");
      stage.appendChild(drag.frame);
    }
    const x = Math.min(startX, event.clientX), y = Math.min(startY, event.clientY);
    const w = Math.abs(event.clientX - startX), h = Math.abs(event.clientY - startY);
    Object.assign(drag.frame.style, {
      left: (x - drag.origin.left) + "px", top: (y - drag.origin.top) + "px",
      width: w + "px", height: h + "px",
    });
    for (const item of drag.items) {
      // Allow a single CSS pixel for the fractional edges of scaled objects.
      const inside = item.left >= x - 1 && item.top >= y - 1 && item.right <= x + w + 1 && item.bottom <= y + h + 1;
      item.el.classList.toggle("is-marquee-selected", inside);
    }
  }

  function dropGroup() {
    const { group, target, slide } = drag;
    const { targets } = selection;
    finishDrag();
    if (!group.started) {
      // A click without a drag still enters normal text editing.
      clear();
      target.closest("[contenteditable=true], [data-presentation-shape], [data-presentation-text-box-shell]")?.focus({ preventScroll: true });
      return;
    }
    if (!group.changed) return;
    const deck = commitCanvasEdit(editor, editor.model.buildModel(), targets, group.apply);
    if (!deck) return;
    editor.stage.render();
    const canvas = view.root.querySelector("[data-presentation-stage] > .presentation-slide");
    if (!canvas || canvas.dataset.presentationSlideId !== slide.id || state.presenting) return;
    // Keep this exact group for further adjustments, even if it now overlaps other objects.
    // Images can have zero height until they load. Match by ID, not by fresh geometry.
    const members = [...canvas.querySelectorAll(objects)].filter(el => {
      const target = objectTarget(el, slide);
      return target && targets.some(item => item.kind === target.kind && item.id === target.id);
    });
    if (members.length !== targets.length) return;
    for (const el of members) el.classList.add("is-marquee-selected");
    select(canvas, targets, deck);
  }

  function up(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move(event);
    if (!drag) return;
    if (drag.group) return dropGroup();
    const targets = drag.items?.filter(item => item.el.classList.contains("is-marquee-selected")).map(item => item.target);
    const { canvas, deck } = drag;
    finishDrag();
    if (targets?.length) select(canvas, targets, deck);
  }

  function beginMove(event) {
    if (!selection || selection.targets.length < 2 || !event.target.closest(".is-marquee-selected") ||
        !selection.canvas.contains(event.target) || event.target.closest("input, select, textarea, a, [data-presentation-info-media-pick]")) return false;
    const group = createGroupMove(selection);
    return group ? begin(event, group) : false;
  }

  function begin(event, group = null) {
    const stage = event.target.closest("[data-presentation-stage]");
    const model = view.renderedModel;
    const slide = model?.slides[state.slideIndex];
    if (!stage || !slide || slide.readOnly || model.viewOnly || state.presenting || state.shapeDrawTool ||
        event.button !== 0 || event.isPrimary === false || (!group && event.target.closest(interactive)) ||
        editor.tools.motionPlayback.status().preview || view.root.querySelector("[data-motion-destination-hint]")) return;
    const canvas = stage.querySelector(":scope > .presentation-slide");
    if (!canvas || canvas.dataset.presentationSlideId !== slide.id || !canvas.querySelector(objects)) return;
    event.preventDefault();
    if (view.root.contains(documentRef.activeElement)) documentRef.activeElement.blur?.();
    if (!canvas.isConnected) return;
    const abort = new AbortController();
    const opts = { capture: true, signal: abort.signal };
    const { pointerId, clientX: startX, clientY: startY } = event;
    // Snapshot after blur commits current text, before any remote update during a drag.
    drag = { stage, canvas, slide, abort, pointerId, startX, startY, group, target: event.target,
      deck: group ? selection.deck : editor.decks.getDeckForDate() };
    const cancel = e => { if (e.pointerId === pointerId) clear(); };
    documentRef.addEventListener("pointermove", move, opts);
    documentRef.addEventListener("pointerup", up, opts);
    documentRef.addEventListener("pointercancel", cancel, opts);
    stage.addEventListener("lostpointercapture", e => { if (e.target === stage) cancel(e); }, opts);
    win.addEventListener("blur", clear, opts);
    win.addEventListener("resize", clear, opts);
    if (!group && event.isTrusted) stage.setPointerCapture?.(pointerId);
    return true;
  }

  return { begin, beginMove, clear, get current() { return selection; }, get dragging() { return Boolean(drag); } };
}
