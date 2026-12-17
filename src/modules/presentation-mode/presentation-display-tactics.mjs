import { displayFragment } from "./presentation-display-fragment.mjs";

const setPiece = ".presentation-set-piece-board";
const exercise = ".session-readonly-viewport";
const sourceBoard = ".session-readonly-source > .session-visual-board";
const markers = ".session-tactical-marker[data-session-tactical-element-id]";
const routes = "[data-drawing-id]";
const players = "[data-element-id]";

// Phase changes replace the SVG. Between phases the player only mutates
// transforms and the active routes. Keep the audience SVG mounted for these.
function bindSetPiece(board, send) {
  function phase() {
    const pitch = board.querySelector("svg[data-set-piece-pitch]");
    if (pitch) send({ pitch: pitch.outerHTML });
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === "childList")) return phase();
    send({
      transforms: Array.from(board.querySelectorAll(players), node => node.getAttribute("transform")),
      playing: Array.from(board.querySelectorAll(routes), node => node.classList.contains("is-playing")),
    });
  });
  observer.observe(board, { subtree: true, childList: true, attributeFilter: ["transform", "class"] });
  phase();
  return () => observer.disconnect();
}

// Exercise playback uses paused Web Animations driven by the session playhead.
// Read their linear keyframes once per segment, without forcing a layout per tick.
function markerTrack(node, index) {
  const animation = node.getAnimations().find(item => item.effect?.getKeyframes()[0]?.left);
  if (!animation) return null;
  const [from, to] = animation.effect.getKeyframes();
  if (!to) return null;
  const x = parseFloat(from.left), y = parseFloat(from.top);
  const dx = parseFloat(to.left) - x, dy = parseFloat(to.top) - y;
  return { animation, point: progress => [index, x + dx * progress, y + dy * progress] };
}

function bindExercise(viewport, send) {
  const playback = viewport.closest(".session-readonly-playback");
  const play = playback?.querySelector('[data-session-tactical-playback="play"]');
  const win = viewport.ownerDocument.defaultView;
  let frame, previous, tracks = [];

  function tick() {
    win.cancelAnimationFrame(frame);
    if (!tracks.length) return;
    const progress = tracks[0].animation.effect.getComputedTiming().progress;
    if (Number.isFinite(progress) && progress !== previous) {
      previous = progress;
      send({ points: tracks.map(track => track.point(progress)) });
    }
    if (play?.getAttribute("aria-label") === "Pause") frame = win.requestAnimationFrame(tick);
  }

  function segment() {
    const surface = viewport.querySelector(".session-tactical-playback-surface > .session-visual-board");
    const board = surface || viewport.querySelector(sourceBoard);
    if (!board) return;
    previous = null;
    tracks = surface ? Array.from(surface.querySelectorAll(markers), markerTrack).filter(Boolean) : [];
    // Leave the static pitch and uploaded background in place.
    send({
      drawing: board.querySelector(".session-tactical-svg-layer")?.outerHTML,
      tokens: board.querySelector(".session-tactical-html-layer")?.outerHTML,
    });
    tick();
  }

  function schedule() {
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(tick);
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === "childList")) segment();
    else tick();
  });
  observer.observe(viewport, { subtree: true, childList: true });
  if (play) observer.observe(play, { attributeFilter: ["aria-label"] });
  playback?.addEventListener("input", schedule);
  playback?.addEventListener("click", schedule);
  segment();
  return () => {
    observer.disconnect();
    win.cancelAnimationFrame(frame);
    playback?.removeEventListener("input", schedule);
    playback?.removeEventListener("click", schedule);
  };
}

export function bindDisplayTactics(slideElement, send) {
  const board = slideElement.querySelector(setPiece);
  if (board) return bindSetPiece(board, send);
  const viewport = slideElement.querySelector(exercise);
  if (viewport) return bindExercise(viewport, send);
  return () => {};
}

export function fitAudienceTactics(slideElement) {
  const viewport = slideElement?.querySelector(exercise);
  const board = viewport?.querySelector(sourceBoard);
  if (!board?.clientWidth || !board.clientHeight) return;
  const scale = Math.min(viewport.clientWidth / board.clientWidth, viewport.clientHeight / board.clientHeight);
  viewport.style.setProperty("--readonly-board-scale", String(scale));
}

// Accept only sanitized visual layers matching the existing board. Never take
// selectors, attribute names, executable markup or presenter controls from a frame.
function replaceLayer(board, selector, html) {
  if (typeof html !== "string") return;
  const node = displayFragment(board.ownerDocument, html).firstElementChild;
  if (!node?.matches(selector)) return;
  node.querySelectorAll("button, input, select, textarea, form, video, foreignObject").forEach(child => child.remove());
  board.querySelector(selector)?.replaceWith(node);
}

function applySetPiece(board, payload) {
  if (payload.pitch) return replaceLayer(board, "svg[data-set-piece-pitch]", payload.pitch);
  if (!Array.isArray(payload.transforms) || !Array.isArray(payload.playing)) return;
  board.querySelectorAll(players).forEach((node, index) => {
    const value = payload.transforms[index];
    if (typeof value === "string" && /^translate\([-.\d]+ [-.\d]+\)( rotate\(90\))?$/.test(value)) {
      node.setAttribute("transform", value);
    }
  });
  board.querySelectorAll(routes).forEach((node, index) => {
    node.classList.toggle("is-playing", payload.playing[index] === true);
  });
}

export function applyAudienceTactics(slideElement, payload) {
  if (!slideElement || !payload) return;
  const pitch = slideElement.querySelector(setPiece);
  if (pitch) return applySetPiece(pitch, payload);
  const board = slideElement.querySelector(exercise)?.querySelector(sourceBoard);
  if (!board) return;
  if (!Array.isArray(payload.points)) {
    replaceLayer(board, "svg.session-tactical-svg-layer", payload.drawing);
    replaceLayer(board, "div.session-tactical-html-layer", payload.tokens);
    fitAudienceTactics(slideElement);
    return;
  }
  const nodes = board.querySelectorAll(markers);
  for (const point of payload.points) {
    if (!Array.isArray(point)) continue;
    const [index, x, y] = point;
    if (!Number.isInteger(index) || !nodes[index] || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    nodes[index].style.left = `${x}%`;
    nodes[index].style.top = `${y}%`;
  }
}
