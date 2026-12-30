const bindings = new WeakMap();

// Keep the original order until release. On mobile the grip is at the top
// of the card, so entering the card at its grip must count in both directions.
function destination(rows, from, y) {
  for (let i = 0; i < rows.length; i++) {
    if (i === from) continue;
    const { top, height } = rows[i].getBoundingClientRect();
    const inset = Math.min(14, height / 4);
    const threshold = i < from ? top + height - inset : top + inset;
    if (y < threshold) return i < from ? i : i - 1;
  }
  return rows.length - 1;
}

function scrollBounds(menu, scroller) {
  const { top, bottom } = scroller.getBoundingClientRect();
  const footer = menu.querySelector(".presentation-motion-preview-controls");
  return { top, bottom: Math.min(bottom, footer?.getBoundingClientRect().top ?? bottom) };
}

function beginDrag(list, grip, start, onMove) {
  const menu = list.closest(".presentation-menu-panel");
  const rows = [...list.querySelectorAll("li[data-motion-step]")];
  const from = Number(grip.dataset.motionDrag);
  const source = rows[from];
  if (!menu || !source || rows.length < 2) return;
  const doc = list.ownerDocument;
  const win = doc.defaultView;
  const scroller = list.scrollHeight > list.clientHeight ? list : menu;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const current = () => grip.isConnected && !grip.disabled && list.getClientRects().length &&
    list.closest("details")?.open && !menu.classList.contains("is-motion-preview");
  let frame = 0, marker = null, moving = false, x = start.clientX, y = start.clientY;

  function clear() {
    if (controller.signal.aborted) return;
    controller.abort();
    win.cancelAnimationFrame(frame);
    source.classList.remove("is-motion-dragging");
    marker?.removeAttribute("data-motion-drop");
    if (grip.hasPointerCapture(start.pointerId)) grip.releasePointerCapture(start.pointerId);
  }

  function update() {
    frame = 0;
    if (!current()) return clear();
    const bounds = list.getBoundingClientRect();
    const { top, bottom } = scrollBounds(menu, scroller);
    const inside = x >= bounds.left - 10 && x <= bounds.right + 10 &&
      y >= Math.max(top, bounds.top - 10) && y <= Math.min(bottom, bounds.bottom + 10);
    const to = inside ? destination(rows, from, y) : from;
    const row = to === from ? null : rows[to];
    if (row !== marker) {
      marker?.removeAttribute("data-motion-drop");
      marker = row;
      if (marker) marker.dataset.motionDrop = to < from ? "before" : "after";
    }
    if (!inside) return;
    const edge = Math.min(36, (bottom - top) / 4);
    const speed = Math.max(0, y - bottom + edge) - Math.max(0, top + edge - y);
    if (!speed) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) / 3);
    if (scroller.scrollTop !== before) frame = win.requestAnimationFrame(update);
  }

  function move(event) {
    if (event.pointerId !== start.pointerId) return;
    x = event.clientX;
    y = event.clientY;
    if (!moving && Math.abs(y - start.clientY) < 4) return;
    moving = true;
    source.classList.add("is-motion-dragging");
    if (!frame) frame = win.requestAnimationFrame(update);
  }

  function finish(event) {
    if (event.pointerId !== start.pointerId) return;
    if (moving && event.type === "pointerup" && current()) {
      x = event.clientX;
      y = event.clientY;
      win.cancelAnimationFrame(frame);
      update();
      const to = rows.indexOf(marker);
      clear();
      if (to >= 0) onMove(from, to);
    } else clear();
  }

  start.preventDefault();
  grip.focus({ preventScroll: true });
  // Leaving a duration or delay field can commit it and replace the list.
  if (!current()) return;
  grip.setPointerCapture(start.pointerId);
  doc.addEventListener("pointermove", move, options);
  doc.addEventListener("pointerup", finish, options);
  doc.addEventListener("pointercancel", finish, options);
  doc.addEventListener("lostpointercapture", finish, options);
  doc.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    clear();
  }, options);
  win.addEventListener("blur", clear, { signal: controller.signal });
  return clear;
}

export function bindMotionSort(panel, onMove) {
  bindings.get(panel)?.();
  const list = panel.querySelector(".presentation-motion-sequence ol");
  if (!list) return;
  const controller = new AbortController();
  let cancel;
  bindings.set(panel, () => {
    cancel?.();
    controller.abort();
    bindings.delete(panel);
  });
  list.addEventListener("pointerdown", event => {
    const grip = event.target.closest("button[data-motion-drag]:enabled");
    if (!grip || !event.isPrimary || event.button !== 0) return;
    cancel?.();
    cancel = beginDrag(list, grip, event, onMove);
  }, { signal: controller.signal });
  list.addEventListener("keydown", event => {
    const grip = event.target.closest("button[data-motion-drag]:enabled");
    if (!grip || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    cancel?.();
    const from = Number(grip.dataset.motionDrag);
    const to = from + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < list.children.length) onMove(from, to);
  }, { signal: controller.signal });
}
