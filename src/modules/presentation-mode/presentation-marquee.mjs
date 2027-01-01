const objects = "[data-presentation-text-box-shell], [data-presentation-shape], [data-presentation-info-media-panel]";
const interactive = objects + ", [data-presentation-text-field], [contenteditable=true], button, input, textarea, select, label, a, video, summary, [draggable=true], [data-presentation-object-actions]";

function candidates(canvas, slide) {
  const bounds = canvas.getBoundingClientRect();
  const items = [];
  for (const el of canvas.querySelectorAll(objects)) {
    const { presentationShapeId, presentationTextBoxId } = el.dataset;
    const kind = presentationShapeId ? "shape" : presentationTextBoxId ? "textBox" : "media";
    const id = presentationShapeId || presentationTextBoxId || slide.infoSlide?.mediaId;
    if (!id || (kind === "media" && slide.infoSlide.systemGenerated)) continue;
    const rect = el.getBoundingClientRect();
    // Some images extend beyond the slide. Hit-test the part the editor can see.
    const left = Math.max(rect.left, bounds.left), right = Math.min(rect.right, bounds.right);
    const top = Math.max(rect.top, bounds.top), bottom = Math.min(rect.bottom, bounds.bottom);
    if (right <= left || bottom <= top || el.ownerDocument.defaultView.getComputedStyle(el).visibility !== "visible") continue;
    items.push({ el, left, right, top, bottom, target: { kind, id, slideId: slide.id } });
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
    const { abort, frame, stage, pointerId } = drag;
    drag = null;
    abort.abort();
    frame?.remove();
    if (stage.hasPointerCapture?.(pointerId)) stage.releasePointerCapture(pointerId);
  }

  function clear() {
    if (!drag && !selection) return false;
    finishDrag();
    selection = null;
    view.root?.querySelectorAll(".is-marquee-selected").forEach(el => el.classList.remove("is-marquee-selected"));
    view.root?.querySelector("[data-presentation-object-actions]")?.remove();
    return true;
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { startX, startY, stage, canvas, slide } = drag;
    if (!canvas.isConnected || state.presenting || !state.isOpen) return clear();
    if (!drag.frame) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < 4) return;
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

  function up(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move(event);
    if (!drag) return;
    const targets = drag.items?.filter(item => item.el.classList.contains("is-marquee-selected")).map(item => item.target);
    if (targets?.length) {
      selection = { targets, canvas: drag.canvas, deck: drag.deck };
    }
    finishDrag();
    if (selection) editor.selection.syncTextToolbar();
  }

  function begin(event) {
    const stage = event.target.closest("[data-presentation-stage]");
    const model = view.renderedModel;
    const slide = model?.slides[state.slideIndex];
    if (!stage || !slide || slide.readOnly || model.viewOnly || state.presenting || state.shapeDrawTool ||
        event.button !== 0 || event.isPrimary === false || event.target.closest(interactive) ||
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
    drag = { stage, canvas, slide, abort, pointerId, startX, startY, deck: editor.decks.getDeckForDate() };
    const cancel = e => { if (e.pointerId === pointerId) clear(); };
    documentRef.addEventListener("pointermove", move, opts);
    documentRef.addEventListener("pointerup", up, opts);
    documentRef.addEventListener("pointercancel", cancel, opts);
    stage.addEventListener("lostpointercapture", cancel, opts);
    win.addEventListener("blur", clear, opts);
    win.addEventListener("resize", clear, opts);
    if (event.isTrusted) stage.setPointerCapture?.(pointerId);
  }

  return { begin, clear, get current() { return selection; }, get dragging() { return Boolean(drag); } };
}
