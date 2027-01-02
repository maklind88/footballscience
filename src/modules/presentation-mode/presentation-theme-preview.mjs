import { sampleClubCrest } from "./presentation-club-themes.mjs";
import { getMatchingPresentationTheme } from "./presentation-mode-themes.mjs";

// Only the visible set of choices needs slide instances. Share thumbnail
// styles and still frames, and release them on close or a change of tabs.
function bindSamples(menu, model, paint, signal) {
  const win = menu.ownerDocument.defaultView;
  const crest = menu.closest(".presentation-control-bar")?.querySelector(".presentation-control-brand img");
  const samples = menu.querySelectorAll(".presentation-theme-mini");
  const mounted = new Map();
  let custom, frame;

  function unmount(tile) {
    mounted.get(tile)?.();
    mounted.delete(tile);
  }

  function refresh(tile) {
    const width = menu.open && tile.getBoundingClientRect().width;
    if (!width) return unmount(tile);
    tile.style.setProperty("--mini-width", width);
    if (!mounted.has(tile)) {
      const preset = tile.closest("[data-presentation-theme-preset]")?.dataset.presentationThemePreset;
      mounted.set(tile, paint(tile, preset || custom));
    }
  }

  const observer = new win.ResizeObserver(entries => entries.forEach(({ target }) => refresh(target)));
  function clear() {
    observer.disconnect();
    win.cancelAnimationFrame(frame);
    mounted.forEach((_, tile) => unmount(tile));
  }
  function sync() {
    clear();
    if (!menu.open) return;
    sampleClubCrest(model.brand, crest);
    const style = model.slides[model.slideIndex].style || {};
    const match = getMatchingPresentationTheme(style, model.brand);
    menu.querySelector(".presentation-theme-current strong").textContent = match?.label || "Custom colors";
    menu.querySelectorAll("[data-presentation-theme-preset]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.presentationThemePreset === match?.value)));
    samples.forEach(tile => observer.observe(tile));
  }

  menu.addEventListener("presentation-color-preview", event => {
    custom = event.detail;
    const tile = event.target.querySelector(".presentation-theme-mini");
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(() => { unmount(tile); refresh(tile); });
  }, { signal });
  menu.addEventListener("toggle", sync, { signal });
  if (crest && !crest.complete) crest.addEventListener("load", sync, { once: true, signal });
  signal.addEventListener("abort", clear, { once: true });
  if (menu.open) sync();
}

// Reuse the inert thumbnail renderer so trying a theme never mutates an
// editable field, starts a video, writes to the deck or advances a build.
export function bindThemePreview(root, paint, model) {
  const menu = root.querySelector("[data-presentation-theme-menu]");
  const gallery = menu?.querySelector(".presentation-theme-gallery");
  const stage = root.querySelector("[data-presentation-stage]");
  if (!gallery || !stage) return;
  const win = root.ownerDocument.defaultView;
  const events = new AbortController();
  const { signal } = events;
  bindSamples(menu, model, paint, signal);
  let target, timer, tile, dispose;

  function space() {
    const bounds = stage.getBoundingClientRect();
    const available = Math.min(bounds.width, gallery.closest(".presentation-theme-library").getBoundingClientRect().left - bounds.left - 16);
    const width = Math.floor(Math.min(available, bounds.height * 16 / 9));
    return { width, available, total: bounds.width };
  }

  // Make room for the panel without changing slide coordinates or fitting
  // editable text a second time. Small screens use the previews in the menu.
  function fitStage() {
    stage.style.removeProperty("--theme-offset");
    stage.style.removeProperty("--theme-scale");
    if (!menu.open) return;
    const { width, available, total } = space();
    const actual = stage.querySelector(".presentation-slide")?.offsetWidth;
    if (width < 320 || !actual) return;
    stage.style.setProperty("--theme-offset", (available - total) / 2 + "px");
    stage.style.setProperty("--theme-scale", Math.min(1, width / actual));
  }
  const stageObserver = new win.ResizeObserver(fitStage);
  stageObserver.observe(stage);
  menu.addEventListener("toggle", fitStage, { signal });
  signal.addEventListener("abort", () => {
    stageObserver.disconnect();
    stage.style.removeProperty("--theme-offset");
    stage.style.removeProperty("--theme-scale");
  }, { once: true });

  function hide() {
    win.clearTimeout(timer);
    dispose?.();
    tile?.remove();
    target = timer = tile = dispose = null;
  }

  function show() {
    if (!menu.open || !target?.isConnected || target.hidden || !target.matches(":hover,:focus-visible")) return hide();
    const { width, available } = space();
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
