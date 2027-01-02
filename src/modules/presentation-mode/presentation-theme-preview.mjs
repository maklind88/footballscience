// Reuse the inert thumbnail renderer so trying a theme never mutates an
// editable field, starts a video, writes to the deck or advances a build.
export function bindThemePreview(root, paint) {
  const menu = root.querySelector("[data-presentation-theme-menu]");
  const gallery = menu?.querySelector(".presentation-theme-gallery");
  const stage = root.querySelector("[data-presentation-stage]");
  if (!gallery || !stage) return;
  const win = root.ownerDocument.defaultView;
  const events = new AbortController();
  const { signal } = events;
  let target, timer, tile, dispose;

  function hide() {
    win.clearTimeout(timer);
    dispose?.();
    tile?.remove();
    target = timer = tile = dispose = null;
  }

  function show() {
    if (!menu.open || !target?.isConnected || target.hidden || !target.matches(":hover,:focus-visible")) return hide();
    const bounds = stage.getBoundingClientRect();
    const available = Math.min(bounds.width, gallery.closest(".presentation-theme-library").getBoundingClientRect().left - bounds.left - 16);
    const width = Math.floor(Math.min(available, bounds.height * 16 / 9));
    if (width < 320) return hide();
    if (!tile) {
      tile = root.ownerDocument.createElement("div");
      tile.className = "presentation-theme-preview";
      tile.inert = true;
      tile.setAttribute("aria-hidden", "true");
      stage.append(tile);
    }
    tile.style.setProperty("--mini-width", width);
    tile.style.left = (available - width) / 2 + "px";
    dispose?.();
    tile.dataset.previewTheme = target.dataset.presentationThemePreset;
    dispose = paint(tile, tile.dataset.previewTheme);
  }

  function schedule(event) {
    if (event.type === "pointermove" && (event.pointerType !== "mouse" || event.buttons)) return;
    const next = event.target.closest("[data-presentation-theme-preset]");
    if (event.type === "focusin" && !next?.matches(":focus-visible")) return;
    if (!next || next === target) return;
    win.clearTimeout(timer);
    target = next;
    timer = win.setTimeout(show, tile ? 65 : 220);
  }

  gallery.addEventListener("pointermove", schedule, { signal });
  gallery.addEventListener("focusin", schedule, { signal });
  for (const type of ["pointerleave", "pointerdown", "pointercancel", "focusout"]) {
    gallery.addEventListener(type, hide, { signal });
  }
  menu.addEventListener("toggle", () => { if (!menu.open) hide(); }, { signal });
  win.addEventListener("resize", hide, { signal });
  win.addEventListener("blur", hide, { signal });
  return () => { events.abort(); hide(); };
}
