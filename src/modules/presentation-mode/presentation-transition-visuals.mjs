import { sharedSheet, stylesFor } from "./presentation-shadow-styles.mjs";
import { displayFragment } from "./presentation-display-fragment.mjs";
import { fitPresentationText, sizePresentationStage } from "./presentation-stage-layout.mjs";
import { fitAudienceTactics } from "./presentation-display-tactics.mjs";

const translate = x => ({ transform: `translateX(${x}%)` });
const frames = {
  dissolve: [{ opacity: 0 }, { opacity: 1 }],
  "push-left": [translate(100), translate(0)],
  "push-right": [translate(-100), translate(0)],
  wipe: [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }],
  zoom: [{ transform: "scale(.82)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }],
};

export function visualDuration(win, settings) {
  return frames[settings.effect] && !win.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? settings.duration : 0;
}

// The presenter desk, notes, hidden slides and editor controls are never
// part of this layer. Isolate even SVG IDs and data attributes from the stage.
function slideLayer(stage, slide, type) {
  const doc = stage.ownerDocument;
  const host = doc.createElement("div");
  host.className = "presentation-transition-layer";
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  const tree = host.attachShadow({ mode: "closed" });
  const links = stylesFor(doc, type);
  try {
    tree.adoptedStyleSheets = links.map(sharedSheet);
  } catch {
    for (const link of links) tree.append(link.cloneNode());
  }
  const shell = doc.createElement("div");
  shell.className = "presentation-mode-shell is-presenting";
  for (const flag of ["is-names-hidden", "is-paths-hidden"]) {
    if (stage.parentElement.classList.contains(flag)) shell.classList.add(flag);
  }
  const inner = doc.createElement("div");
  inner.className = "presentation-stage";
  inner.append(slide);
  shell.append(inner);
  tree.append(shell);
  return { host, inner };
}

export function snapshotSlide(stage, type) {
  const source = stage?.querySelector(":scope > .presentation-slide");
  if (!source) return null;
  const copy = source.cloneNode(true);
  // Freeze the visible frame instead of starting another media player.
  const originals = source.querySelectorAll("video,canvas");
  copy.querySelectorAll("video,canvas").forEach((node, i) => {
    const original = originals[i];
    const canvas = stage.ownerDocument.createElement("canvas");
    canvas.className = node.className;
    canvas.style.cssText = node.style.cssText;
    canvas.width = original.videoWidth || original.width || 320;
    canvas.height = original.videoHeight || original.height || 180;
    try { canvas.getContext("2d")?.drawImage(original, 0, 0); } catch { /* No decoded frame yet. */ }
    node.replaceWith(canvas);
  });
  const layer = slideLayer(stage, copy, type);
  layer.inner.style.cssText = stage.style.cssText;
  return layer.host;
}

function animate(incoming, outgoing, effect, duration, elapsed) {
  const options = { duration, delay: -elapsed, easing: "cubic-bezier(.33,0,.2,1)", fill: "both" };
  const animations = [incoming.animate(frames[effect], options)];
  if (effect === "push-left" || effect === "push-right") {
    animations.push(outgoing.animate([translate(0), translate(effect === "push-left" ? -100 : 100)], options));
  }
  return animations;
}

export function playTransition(stage, outgoing, transition, onFinish) {
  const win = stage.ownerDocument.defaultView;
  const incoming = stage.querySelector(":scope > .presentation-slide");
  if (!outgoing || !incoming?.animate || !transition) return;
  const duration = visualDuration(win, transition);
  const elapsed = Math.max(0, win.Date.now() - transition.startedAt);
  if (elapsed >= duration) return;
  sizePresentationStage(stage, true);
  stage.setAttribute("data-transition-running", transition.effect);
  stage.append(outgoing);
  const animations = animate(incoming, outgoing, transition.effect, duration, elapsed);
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    stage.removeAttribute("data-transition-running");
    outgoing.remove();
    animations.forEach(animation => animation.cancel());
  }
  // A cancelled animation can be replaced on the same stage before its
  // finished promise settles. Never dispose the replacement in that case.
  function finish() {
    if (stopped) return;
    stop();
    onFinish?.();
  }
  animations[0].finished.then(finish, finish);
  return stop;
}

// Preview uses two read-only renderings, leaving text drafts and navigation intact.
export function previewTransition(stage, model, renderSlide, settings) {
  const doc = stage.ownerDocument;
  const win = doc.defaultView;
  const overlay = doc.createElement("div");
  overlay.dataset.transitionPreviewStage = "";
  overlay.setAttribute("aria-hidden", "true");
  const layers = [model.slideIndex, model.slideIndex + 1].map(slideIndex => {
    const info = model.slides[slideIndex];
    const html = renderSlide({ ...model, slideIndex, presenting: true, presenter: false, dualDisplay: false,
      buildStep: slideIndex === model.slideIndex ? model.buildStep : 0, activeTextTarget: null, activeShapeTarget: null });
    const slide = displayFragment(doc, html).firstElementChild;
    const layer = slideLayer(stage, slide, info.systemKind || info.type);
    overlay.append(layer.host);
    return layer;
  });
  stage.append(overlay);
  stage.focus({ preventScroll: true });
  for (const { inner } of layers) {
    sizePresentationStage(inner, true);
    fitPresentationText(inner);
    fitAudienceTactics(inner);
  }
  const duration = visualDuration(win, settings);
  const animations = duration && overlay.animate
    ? animate(layers[1].host, layers[0].host, settings.effect, duration, 0) : [];
  const controller = new AbortController();
  const timer = win.setTimeout(stop, duration + 600);
  function stop() {
    win.clearTimeout(timer);
    controller.abort();
    overlay.remove();
    animations.forEach(animation => animation.cancel());
  }
  const options = { capture: true, signal: controller.signal };
  win.addEventListener("keydown", event => {
    if (overlay.isConnected && event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
    }
    stop();
  }, options);
  win.addEventListener("pointerdown", event => { if (!overlay.contains(event.target)) stop(); }, options);
  overlay.onclick = event => { event.stopPropagation(); stop(); };
}
