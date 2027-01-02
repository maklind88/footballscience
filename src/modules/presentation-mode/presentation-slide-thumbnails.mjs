import { displayFragment } from "./presentation-display-fragment.mjs";
import { fitAudienceTactics } from "./presentation-display-tactics.mjs";
import { fitPresentationText, sizePresentationStage } from "./presentation-stage-layout.mjs";
import { textValue } from "./presentation-text-editing.mjs";
import { bindSlideHover } from "./presentation-slide-hover.mjs";
import { bindThemePreview } from "./presentation-theme-preview.mjs";
import { presentationThemeStyle, themeForSlide } from "./presentation-mode-themes.mjs";
import { linkedWeek } from "./presentation-week.mjs";
import { sharedSheet, stylesFor } from "./presentation-shadow-styles.mjs";

// Decode a single local frame, never attach a player, and release the decoder
// when the tile leaves the viewport. No network fetch or saved poster.
function stillFrame(video, doc, frames, cacheOnly) {
  const canvas = doc.createElement("canvas");
  canvas.className = video.className;
  canvas.width = 320;
  canvas.height = 180;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#14232f";
  ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = "#fff";
  ctx.font = "56px system-ui";
  ctx.fillText("▶", 134, 108);
  video.replaceWith(canvas);
  const src = video.getAttribute("src");
  if (!src?.startsWith("blob:")) return;
  const cached = frames.get(src);
  if (cached) {
    canvas.width = cached.width;
    canvas.height = cached.height;
    ctx.putImageData(cached, 0, 0);
    return;
  }
  // The navigator decodes the frame. Opening the theme picker must not
  // allocate another decoder per preset when that frame is still loading.
  if (cacheOnly) return;
  const source = doc.createElement("video");
  const release = () => {
    if (!source.hasAttribute("src")) return;
    source.onloadeddata = source.onseeked = source.onerror = null;
    doc.defaultView.clearTimeout(timeout);
    source.removeAttribute("src");
    source.load();
  };
  source.muted = true;
  source.playsInline = true;
  const timeout = doc.defaultView.setTimeout(release, 8000);
  // Some clips have no frame at time zero, even when loadeddata has fired.
  source.onloadeddata = () => {
    source.currentTime = source.duration > 0 ? Math.min(0.05, source.duration / 2) : 0.05;
  };
  source.onseeked = () => {
    try {
      if (!source.videoWidth || !source.videoHeight) return;
      const scale = Math.min(320 / source.videoWidth, 180 / source.videoHeight);
      canvas.width = Math.max(1, Math.round(source.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(source.videoHeight * scale));
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      if (frames.size >= 12) frames.delete(frames.keys().next().value);
      frames.set(src, ctx.getImageData(0, 0, canvas.width, canvas.height));
    } finally { release(); }
  };
  source.onerror = release;
  source.src = src;
  return release;
}

function createTile(tile, type, frames) {
  const doc = tile.ownerDocument;
  const host = doc.createElement("div");
  // Keep SVG references, form controls and selectors out of the editor.
  const tree = host.attachShadow({ mode: "closed" });
  const shell = doc.createElement("div");
  shell.className = "presentation-mode-shell is-presenting";
  shell.style.cssText = "width:1280px;height:720px;transform-origin:0 0;visibility:hidden;text-align:left;letter-spacing:normal;text-transform:none;font:normal 400 16px/normal " + doc.defaultView.getComputedStyle(doc.body).fontFamily;
  const stage = doc.createElement("div");
  stage.className = "presentation-stage";
  shell.append(stage);
  const reset = doc.createElement("style");
  reset.textContent = ".presentation-mode-shell.is-presenting .presentation-slide {max-height:none!important} * {animation:none!important;transition:none!important}";
  let pending = 0;
  let disposers = [];
  function fit() {
    if (pending || !host.isConnected) return;
    // Measure at presentation size before scaling the whole finished slide.
    shell.style.transform = "none";
    sizePresentationStage(stage, true);
    fitPresentationText(stage);
    fitAudienceTactics(stage);
    shell.style.transform = "scale(calc(var(--mini-width) / 1280))";
    shell.style.visibility = "visible";
    tile.dataset.ready = "true";
  }
  const styles = stylesFor(doc, type);
  try {
    const shared = styles.map(sharedSheet);
    if (shared.some(sheet => !sheet)) throw new Error("Stylesheets still loading");
    tree.adoptedStyleSheets = shared;
  } catch {
    // Older browsers and sheets still loading can use regular stylesheet links.
    for (const sheet of styles) {
      const link = doc.createElement("link");
      link.rel = "stylesheet";
      link.href = sheet.href;
      pending++;
      link.onload = link.onerror = () => { pending--; fit(); };
      tree.append(link);
    }
  }
  tree.append(reset, shell);
  tile.replaceChildren(host);
  function clearMedia() {
    disposers.forEach(dispose => dispose?.());
    disposers = [];
  }
  return {
    paint(html) {
      const fragment = displayFragment(doc, html);
      clearMedia();
      const cacheOnly = tile.classList.contains("presentation-theme-mini");
      disposers = [...fragment.querySelectorAll("video")].map(video => stillFrame(video, doc, frames, cacheOnly));
      stage.replaceChildren(fragment);
      fit();
    },
    remove() {
      clearMedia();
      host.remove();
      delete tile.dataset.ready;
    },
  };
}

// A title, a note or an object may be intentionally empty or still in progress.
// Read it into a preview-only copy, including drafts restored after a redraw.
function withDrafts(root, slide) {
  const copy = { ...slide, textOverrides: { ...slide.textOverrides }, infoSlide: { ...slide.infoSlide } };
  for (const field of root.querySelectorAll("[data-presentation-stage] [data-presentation-text-field]")) {
    if (field.dataset.presentationSlideId !== slide.id) continue;
    if (field.dataset.presentationInfoField) copy.infoSlide[field.dataset.presentationInfoField] = textValue(field);
    else copy.textOverrides[field.dataset.presentationTextField] = textValue(field);
  }
  return copy;
}

export function createSlideThumbnails({ win, renderSlide, refreshSlide }) {
  let root, model, strip, finder, themePreview, timer, editedDeck;
  const visible = new Set();
  const indices = new Map();
  const markup = new Map();
  const frames = new Map();

  function slideMarkup(index, theme) {
    const active = index === model.slideIndex;
    const source = active && editedDeck ? refreshSlide(model.slides[index], editedDeck) : model.slides[index];
    const slide = active ? withDrafts(root, source) : source;
    if (theme) {
      slide.style = themeForSlide(presentationThemeStyle(theme, source.style, model.brand), source);
      slide.accentColor = slide.style.accentColor;
    }
    return renderSlide({
      ...model, slides: [slide], slideIndex: 0, pageNumber: index + 1, buildStep: active ? model.buildStep : 0,
      presenting: true, presenter: false, dualDisplay: false, activeTextTarget: null, activeShapeTarget: null,
    });
  }

  function paint(index, view) {
    if (!markup.has(index)) markup.set(index, slideMarkup(index));
    view.paint(markup.get(index));
  }

  function previewTheme(tile, theme) {
    const slide = model.slides[model.slideIndex];
    const view = createTile(tile, slide.systemKind || slide.type, frames);
    view.paint(slideMarkup(model.slideIndex, theme));
    return view.remove;
  }

  function mountTile(tile, key) {
    const index = indices.get(key);
    const slide = model?.slides[index];
    if (!slide) return;
    const view = createTile(tile, slide.systemKind || slide.type, frames);
    const item = { index, view };
    visible.add(item);
    paint(index, view);
    return () => {
      view.remove();
      visible.delete(item);
    };
  }

  function observe(container) {
    if (!container || !win?.IntersectionObserver) return;
    const stopHover = bindSlideHover(container, root, mountTile);
    const mounted = new Map();
    function unmount(tile) {
      mounted.get(tile)?.();
      mounted.delete(tile);
    }
    const observer = new win.IntersectionObserver(entries => {
      if (!container.isConnected) return;
      for (const { target: tile, isIntersecting } of entries) {
        if (!container.contains(tile)) continue;
        if (!isIntersecting) { unmount(tile); continue; }
        if (mounted.has(tile)) continue;
        mounted.set(tile, mountTile(tile, tile.parentElement.dataset.slideKey));
      }
    }, { root: container, rootMargin: "60px" });
    container.querySelectorAll(".presentation-slide-mini").forEach(tile => observer.observe(tile));
    return () => {
      stopHover();
      observer.disconnect();
      mounted.forEach(dispose => dispose?.());
    };
  }

  function observeList(list) {
    finder?.();
    finder = observe(list);
  }

  function reset(next) {
    if (!next || next.dateValue !== model?.dateValue || next.meetingType !== model?.meetingType) frames.clear();
    strip?.();
    strip = null;
    themePreview?.();
    themePreview = null;
    observeList(null);
    if (timer) win.clearTimeout(timer);
    timer = null;
    root = model = editedDeck = null;
    markup.clear();
    indices.clear();
  }

  function mount(element, current) {
    reset(current);
    if (current.presenting || !win?.IntersectionObserver) return;
    root = element;
    model = current;
    model.slides.forEach((slide, i) => indices.set(slide.id, i));
    strip = observe(root.querySelector(".presentation-slide-tabs"));
    themePreview = bindThemePreview(root, previewTheme, model);
  }

  function changed(deck, step) {
    if (!model) return;
    const index = model.slideIndex;
    if (step != null) model = { ...model, buildStep: step };
    if (deck) editedDeck = deck;
    markup.delete(index);
    if (timer) win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      timer = null;
      for (const item of visible) {
        if (item.index === index) paint(index, item.view);
      }
    }, 140);
  }

  function refreshWeeks() {
    if (!model) return;
    model.slides.forEach((slide, index) => {
      if (linkedWeek(model, slide)) markup.delete(index);
    });
    for (const item of visible) {
      if (linkedWeek(model, model.slides[item.index])) paint(item.index, item.view);
    }
  }

  return { mount, observeList, changed, refreshWeeks, reset };
}
