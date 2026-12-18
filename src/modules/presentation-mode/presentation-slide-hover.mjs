// The strip and the modal search results have different clipping and stacking
// contexts. Keep the preview outside the scrolling list but in the same layer.
function positionPreview(preview, button, dialog, win) {
  const margin = 16;
  const rect = button.getBoundingClientRect();
  const width = win.innerWidth;
  const height = win.innerHeight;
  const bounds = dialog?.getBoundingClientRect();
  const sideSpace = bounds ? Math.max(bounds.left, width - bounds.right) - 2 * margin : 0;
  const beside = sideSpace >= 320;
  const above = rect.top >= height - rect.bottom;
  const verticalSpace = Math.max(rect.top, height - rect.bottom) - 2 * margin;
  const w = Math.floor(Math.min(480, beside ? sideSpace : width - 2 * margin,
    (beside ? height - 2 * margin : verticalSpace) * 16 / 9));
  if (w < 140) return false;
  const h = w * 9 / 16;
  const x = beside
    ? (bounds.left >= width - bounds.right ? bounds.left - margin - w : bounds.right + margin)
    : rect.left + (rect.width - w) / 2;
  const y = beside ? rect.top + (rect.height - h) / 2
    : above ? rect.top - margin - h : rect.bottom + margin;
  preview.style.setProperty("--mini-width", w);
  preview.style.left = Math.max(margin, Math.min(x, width - margin - w)) + "px";
  preview.style.top = Math.max(margin, Math.min(y, height - margin - h)) + "px";
  return true;
}

export function bindSlideHover(container, root, show) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const dialog = container.closest("dialog");
  const events = new AbortController();
  const { signal } = events;
  let target, timer, preview, dispose;
  let lastShown = 0;

  function hide() {
    win.clearTimeout(timer);
    if (preview) lastShown = Date.now();
    dispose?.();
    preview?.remove();
    target = preview = dispose = null;
  }

  function open() {
    if (!target?.isConnected || !target.matches(":hover") || container.classList.contains("is-reordering")) return hide();
    const tile = doc.createElement("div");
    tile.className = "presentation-slide-hover";
    tile.inert = true;
    tile.setAttribute("aria-hidden", "true");
    if (!positionPreview(tile, target, dialog, win)) return;
    (dialog || root).append(tile);
    preview = tile;
    dispose = show(tile, target.dataset.slideKey);
  }

  // Require actual mouse movement so a click, tap or redraw underneath a
  // stationary cursor never opens a new preview.
  container.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse" || event.buttons || container.classList.contains("is-reordering")) return hide();
    const next = event.target.closest("button[data-slide-key]");
    if (next === target) return;
    hide();
    if (!next) return;
    target = next;
    timer = win.setTimeout(open, Date.now() - lastShown < 400 ? 80 : 250);
  }, { signal });
  container.addEventListener("pointerout", event => {
    if (target && !target.contains(event.relatedTarget)) hide();
  }, { signal });
  for (const type of ["pointerdown", "pointercancel", "dragstart", "scroll"]) {
    container.addEventListener(type, hide, { signal });
  }
  dialog?.addEventListener("input", hide, { signal });
  win.addEventListener("blur", hide, { signal });
  win.addEventListener("resize", hide, { signal });
  win.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !target) return;
    if (preview && !container.classList.contains("is-selecting")) {
      event.preventDefault();
      event.stopPropagation();
    }
    hide();
  }, { signal, capture: true });
  return () => { events.abort(); hide(); };
}
