export const buildUpLabels = Object.freeze(["Starting shape", "Rotate right", "Play forward"]);

const blue = [
  [1, 7, 50], [3, 24, 12], [4, 19, 37], [5, 19, 64], [2, 27, 86], [6, 37, 50],
  [10, 51, 29], [8, 49, 70], [11, 71, 12], [9, 75, 48], [7, 69, 80],
];
const red = [
  [1, 95, 50], [2, 81, 16], [5, 84, 37], [4, 84, 62], [3, 82, 83], [7, 58, 14],
  [8, 62, 38], [6, 60, 59], [11, 58, 87], [9, 34, 34], [10, 32, 68],
];

function squad(team, players) {
  return players.map(([number, x, y]) => ({
    id: team.toLowerCase() + "-" + number, label: team + " " + number, number, start: [x, y],
  }));
}

const tokens = [...squad("Blue", blue), ...squad("Red", red), { id: "ball", label: "Ball", start: [40, 52] }];
const rotations = { "blue-2": [42, 63], "blue-8": [72, 68], "blue-7": [74, 92] };
const defaults = buildUpLabels.map((_, step) => Object.fromEntries(tokens.map(({ id, start }) => {
  const end = step === 2 && id === "ball" ? [69, 67] : rotations[id];
  return [id, step && end ? end : start];
})));

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const getStep = value => [1, 2].includes(Number(value)) ? Number(value) : 0;
const point = (x, y) => [Math.round(clamp(x, 3, 97) * 10) / 10, Math.round(clamp(y, 5, 95) * 10) / 10];
const position = (data, step, id) => data[step]?.[id] || defaults[step][id];

// Persist only explicit changes. A position at one click never rewrites another click.
export function normalizeBuildUp(value) {
  const data = {};
  defaults.forEach((base, step) => {
    const frame = value?.[step];
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) return;
    for (const { id } of tokens) {
      const xy = frame[id];
      if (!Array.isArray(xy) || xy.length !== 2 || !Number.isFinite(xy[0]) || !Number.isFinite(xy[1])) continue;
      const [x, y] = point(...xy);
      if (x === base[id][0] && y === base[id][1]) continue;
      (data[step] ??= {})[id] = [x, y];
    }
  });
  return data;
}

const pitchLines = '<g fill="none" stroke="#caefdf" stroke-opacity=".5" stroke-width="1.8">' +
  '<rect x="25" y="23" width="950" height="472"/>' +
  '<path d="M500 23V495M25 118H173V400H25M975 118H827V400H975M25 190H79V328H25M975 190H921V328H975' +
  'M25 231H12V287H25M975 231H988V287H975M173 198Q225 259 173 320M827 198Q775 259 827 320"/>' +
  '<circle cx="500" cy="259" r="76"/><g fill="#caefdf" fill-opacity=".7"><circle cx="500" cy="259" r="3"/>' +
  '<circle cx="121" cy="259" r="3"/><circle cx="879" cy="259" r="3"/></g></g>';

function arrow([x, y], [tx, ty], ball, final) {
  // Project percent positions into the pitch SVG, leaving room around the receiving marker.
  const dx = (tx - x) * 10;
  const dy = (ty - y) * 5.18;
  const distance = Math.hypot(dx, dy);
  const gap = ball ? 14 : 29;
  if (distance <= gap + 14) return "";
  const end = distance - gap;
  const dash = final ? "" : ' stroke-dasharray="10 8"';
  return '<g transform="translate(' + x * 10 + ' ' + y * 5.18 + ') rotate(' + Math.atan2(dy, dx) * 180 / Math.PI + ')">' +
    '<path d="M0 0H' + end + '" stroke-width="3.8"' + dash + '/>' +
    '<path d="M-15 -8L0 0L-15 8" stroke-width="4.4" transform="translate(' + end + ' 0)"/></g>';
}

function paths(step, data) {
  const [tx, ty] = position(data, 2, "ball");
  const zone = '<rect x="' + clamp(tx * 10 - 29, 25, 860) + '" y="' + clamp(ty * 5.18 - 49, 23, 378) +
    '" width="115" height="117" rx="22" fill="#f4d36c" fill-opacity=".15" stroke="#ffdd80" stroke-width="2" stroke-dasharray="8 6"/>';
  const from = Math.min(step, 1);
  return zone + '<g fill="none" stroke="#ffe395" stroke-linejoin="round" stroke-linecap="round">' +
    tokens.map(({ id }) => arrow(position(data, from, id), position(data, from + 1, id), id === "ball", step === 2)).join("") + '</g>';
}

const icons = {
  back: "m14 6-6 6 6 6",
  next: "M7 4v16l12-8Z",
  replay: "M3 5v6h6M3 11a9 9 0 1 1 2 7",
  direction: "M3 12h18m-6-6 6 6-6 6",
};

function icon(name) {
  return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[name] + '"/></svg>';
}

function forward(step) {
  return step === 2 ? { action: "replay", text: "Replay" } : { action: "next", text: "Next click" };
}

function rail(step) {
  const { action, text } = forward(step);
  return '<div class="presentation-build-rail" role="group" aria-label="Build-up steps">' +
    buildUpLabels.map((label, i) =>
      '<button type="button" data-build-step="' + i + '" aria-label="' + label + '" aria-pressed="' + (step === i) + '">' +
      '<b aria-hidden="true">' + (i + 1) + '</b><span>' + label + '</span></button>').join("") +
    '<button type="button" data-build-step="back" aria-label="Previous step"' + (step === 0 ? " disabled" : "") + '>' + icon("back") + '</button>' +
    '<button type="button" data-build-step="' + action + '" aria-label="' + text + '">' + icon(action) + text + '</button></div>';
}

const describe = (label, [x, y]) => label + ", " + x + "% across, " + y + "% down";

function tokenHtml({ id, label, number }, step, data, presenting) {
  const xy = position(data, step, id);
  const tag = presenting ? "span" : "button";
  const control = presenting ? 'role="img"' : 'type="button" aria-pressed="false" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"';
  return '<' + tag + ' ' + control + ' data-build-token="' + id + '" aria-label="' + describe(label, xy) +
    '" style="left:' + xy[0] + '%;top:' + xy[1] + '%">' + (number || "") + '</' + tag + '>';
}

export function renderBuildUp({ step = 0, data, presenting = false, title = "" } = {}) {
  step = getStep(step);
  data = normalizeBuildUp(data);
  const heading = (String(title || "").trim() || "Play through the press")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const caption = '<div class="presentation-build-heading"><h2>' + heading + '</h2><span>' +
    icon("direction") + 'Blue attacks right</span></div>';
  return '<section class="presentation-build-up' + (presenting ? ' is-audience' : '') + '" data-build-up="' + step + '" aria-label="Build-up">' +
    (presenting ? "" : caption) +
    '<div data-build-pitch role="group" aria-label="Blue attacks to the right">' +
    '<svg aria-hidden="true" viewBox="0 0 1000 518" preserveAspectRatio="none">' + pitchLines +
    '<g data-build-paths>' + paths(step, data) + '</g></svg>' +
    tokens.map(token => tokenHtml(token, step, data, presenting)).join("") + '</div>' +
    (presenting ? "" : rail(step)) +
    '<span class="presentation-build-announcement" aria-live="polite">' + buildUpLabels[step] + '</span></section>';
}

const bindings = new WeakMap();
const sceneFor = root => root?.matches?.("[data-build-up]") ? root : root?.querySelector?.("[data-build-up]");

function place(node, [x, y]) {
  node.style.left = x + "%";
  node.style.top = y + "%";
}

function showPositions(scene, step, data) {
  for (const node of scene.querySelectorAll("[data-build-token]")) {
    const id = node.dataset.buildToken;
    const xy = position(data, step, id);
    place(node, xy);
    node.setAttribute("aria-label", describe(tokens.find(token => token.id === id).label, xy));
  }
  scene.querySelector("[data-build-paths]").innerHTML = paths(step, data);
}

export function updateBuildUp(root, { step, data, from, presenting = false } = {}) {
  const scene = sceneFor(root);
  if (!scene) return false;
  step = getStep(step);
  data = normalizeBuildUp(data);
  bindings.get(scene)?.sync(step, data);
  const animate = from != null && getStep(from) !== step;
  // A newly mounted presenter may start with the destination already in the markup.
  if (animate && Number(scene.dataset.buildUp) !== getStep(from)) {
    scene.classList.remove("is-moving");
    showPositions(scene, getStep(from), data);
    scene.getBoundingClientRect();
  }
  scene.dataset.buildUp = String(step);
  scene.classList.toggle("is-moving", animate);
  showPositions(scene, step, data);
  scene.querySelector(".presentation-build-announcement").textContent = buildUpLabels[step];
  if (presenting || scene.classList.contains("is-audience")) return true;
  for (const button of scene.querySelectorAll("[data-build-step][aria-pressed]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.buildStep) === step));
  }
  scene.querySelector('[data-build-step="back"]').disabled = step === 0;
  const next = scene.querySelector('[data-build-step="next"], [data-build-step="replay"]');
  const { action, text } = forward(step);
  if (next.dataset.buildStep !== action) {
    next.dataset.buildStep = action;
    next.setAttribute("aria-label", text);
    next.innerHTML = icon(action) + text;
  }
  return true;
}

const nudges = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

export function bindBuildUpDrag({ root, step, data, onChange } = {}) {
  const scene = sceneFor(root);
  if (!scene || scene.classList.contains("is-audience") || typeof onChange !== "function") return () => {};
  bindings.get(scene)?.cleanup();
  const pitch = scene.querySelector("[data-build-pitch]");
  const abort = new AbortController();
  const listen = (name, handler) => scene.addEventListener(name, handler, { signal: abort.signal });
  let selected = null;
  let drag = null;
  let ignoreClick = false;
  step = getStep(step);
  data = normalizeBuildUp(data);

  function select(token) {
    selected?.setAttribute("aria-pressed", "false");
    selected = token;
    selected?.setAttribute("aria-pressed", "true");
  }

  function commit(token, xy) {
    const id = token.dataset.buildToken;
    const [x, y] = position(data, step, id);
    if (x === xy[0] && y === xy[1]) return;
    const next = normalizeBuildUp({ ...data, [step]: { ...data[step], [id]: xy } });
    scene.classList.remove("is-moving");
    if (onChange(next) !== false) data = next;
    showPositions(scene, step, data);
    scene.querySelector(".presentation-build-announcement").textContent = token.getAttribute("aria-label");
  }

  function cancel() {
    if (drag) {
      const { token, pointerId } = drag;
      drag = null;
      token.classList.remove("is-dragging");
      if (token.hasPointerCapture(pointerId)) token.releasePointerCapture(pointerId);
      showPositions(scene, step, data);
    }
    select(null);
  }

  listen("pointerdown", event => {
    if (event.defaultPrevented || event.button !== 0 || drag || !event.isPrimary) return;
    ignoreClick = false;
    const token = event.target.closest("[data-build-token]");
    if (!token) return;
    const bounds = pitch.getBoundingClientRect();
    const [x, y] = position(data, step, token.dataset.buildToken);
    drag = { token, pointerId: event.pointerId, left: event.clientX, top: event.clientY, bounds, x, y };
    token.setPointerCapture(event.pointerId);
  });

  function move(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { left, top, token, bounds, x, y } = drag;
    const dx = event.clientX - left;
    const dy = event.clientY - top;
    if (!drag.xy && Math.hypot(dx, dy) < 3) return;
    scene.classList.remove("is-moving");
    token.classList.add("is-dragging");
    drag.xy = point(x + dx / bounds.width * 100, y + dy / bounds.height * 100);
    place(token, drag.xy);
  }

  listen("pointermove", move);
  listen("pointerup", event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    move(event);
    const { token, xy } = drag;
    drag = null;
    if (!xy) return;
    ignoreClick = true;
    token.classList.remove("is-dragging");
    select(null);
    commit(token, xy);
  });
  for (const name of ["pointercancel", "lostpointercapture"]) {
    listen(name, event => { if (event.pointerId === drag?.pointerId) cancel(); });
  }

  listen("click", event => {
    if (ignoreClick && event.detail) return;
    const token = event.target.closest("[data-build-token]");
    if (token) select(token === selected ? null : token);
    else if (selected && pitch.contains(event.target)) {
      const { left, top, width, height } = pitch.getBoundingClientRect();
      const target = selected;
      select(null);
      commit(target, point(100 * (event.clientX - left) / width, 100 * (event.clientY - top) / height));
    }
  });

  listen("keydown", event => {
    if (event.key === " " && event.target.closest("button")) event.stopPropagation();
    if (event.key === "Escape" && (drag || selected)) {
      event.stopPropagation();
      cancel();
      return;
    }
    const token = event.target.closest("[data-build-token]");
    if (!token || !Object.hasOwn(nudges, event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag) return;
    const [dx, dy] = nudges[event.key];
    const [x, y] = position(data, step, token.dataset.buildToken);
    const delta = event.shiftKey ? 5 : 1;
    commit(token, point(x + dx * delta, y + dy * delta));
  });

  function cleanup() {
    abort.abort();
    cancel();
    bindings.delete(scene);
  }
  bindings.set(scene, { cleanup, sync(nextStep, nextData) { cancel(); step = nextStep; data = nextData; } });
  return cleanup;
}
