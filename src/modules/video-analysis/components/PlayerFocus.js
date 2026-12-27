import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { drawReplayCrop } from "../timeline/replaySourceVideo.js";

const control = (attributes, title, content) =>
  `<button type="button" ${attributes} title="${title}" aria-label="${title}">${content}</button>`;

export function renderPlayerFocus({ body = false, restart = false, field = false } = {}) {
  return `<aside class="fs-player-focus" aria-label="${field ? "Tracked players" : "Player close-up"}"
    ${field ? "data-track-pitch hidden" : body ? "data-fs-motion-detail hidden" : ""}>
    <div class="fs-player-focus__bar">
      <div role="group" aria-label="Player view">
        ${control('data-focus-view="2d" aria-pressed="true"', field ? "2D pitch" : "2D close-up", "2D")}
        ${control('data-focus-view="3d" aria-pressed="false"', "3D pitch position", "3D")}
      </div>
      ${body ? control('data-action="visibility" aria-pressed="true"', "Hide joints", icon("personStanding")) : ""}
      ${restart ? control('data-action="restart"', "Replay selection", icon("refreshCw")) : ""}
      ${!body && !field ? control("data-sample-calibrate hidden", "Calibrate pitch", icon("focus")) : ""}
      ${field ? control("data-pitch-reset", "Recalibrate pitch", icon("focus")) +
        control("data-pitch-close", "Close 2D", icon("x")) : ""}
    </div>
    <div class="fs-player-focus__image">
      ${field ? '<svg data-track-field aria-label="Player positions" role="img"></svg>' :
        '<canvas aria-label="Selected player"></canvas>'}
      <div data-focus-pitch hidden></div>
      <small ${field ? "data-pitch-message" : ""}></small>
    </div>
    <div role="group" aria-label="Close-up zoom">
      ${control('data-zoom="-1"', "Zoom out", icon("minus"))}
      ${control('data-zoom="0"', "Reset zoom", "1x")}
      ${control('data-zoom="1"', "Zoom in", icon("plus"))}
    </div>${field ? '<select data-pitch-pair aria-label="Distance between players" hidden></select>' : ""}
  </aside>`;
}

const scales = [.5, .75, 1, 1.25, 1.5, 2, 2.5];
const initial = scales.indexOf(1);

export function createPlayerFocus(host, redraw) {
  const view = host.querySelector(".fs-player-focus__image");
  const pitch = view.querySelector("[data-focus-pitch]");
  const field = view.querySelector("[data-track-field]");
  const crop = field || view.querySelector("canvas");
  const caption = view.querySelector("small");
  const modes = [...host.querySelectorAll("[data-focus-view]")];
  const [out, reset, plus] = host.querySelectorAll("[data-zoom]");
  let mode = "2d", level = initial, scene, dimensions, createScene, loading, failed, disposed;
  const history = [];
  const resize = new host.ownerDocument.defaultView.ResizeObserver(() => {
    if (!disposed && !host.hidden) redraw();
  });
  resize.observe(view);

  for (const button of modes) button.onclick = () => {
    mode = button.dataset.focusView;
    for (const item of modes) item.setAttribute("aria-pressed", String(item === button));
    history.length = 0;
    redraw();
  };
  for (const button of [out, reset, plus]) button.onclick = () => {
    level = button === reset ? initial : level + Number(button.dataset.zoom);
    out.disabled = level === 0;
    plus.disabled = level === scales.length - 1;
    reset.textContent = scales[level] + "x";
    redraw();
  };

  function release() {
    scene?.dispose();
    scene = null;
    history.length = 0;
  }

  function drawPitch(data, ms) {
    const { length, width, training, positions } = data;
    if (!createScene) {
      loading ??= import("../timeline/pitchScene.js")
        .then(mod => { createScene = mod.createPitchScene; })
        .catch(() => { failed = true; })
        .finally(() => { if (!disposed && !host.hidden) redraw(); });
      return false;
    }
    const key = [length, width, training].join(":");
    if (!scene || dimensions !== key) {
      release();
      scene = createScene(pitch, length, width, training);
      dimensions = key;
    }
    // Only show a trail for continuous observations of the marked player.
    if (history.length && (ms < history[0].ms || ms - history[0].ms > 180)) history.length = 0;
    if (data.trail && (!history.length || ms - history[0].ms >= 75)) {
      history.unshift({ ms, positions });
      if (history.length > 20) history.pop();
    }
    scene.draw(positions, history.map(item => item.positions), {
      angle: field ? 0 : .36, elevation: field ? .88 : .67, zoom: 1, focusScale: scales[level],
      distance: !!data.distance, pair:data.pair, ball:data.ball, identities:!!field,
      framing:data.framing,
    });
    return true;
  }

  function draw(video, data, ms) {
    if (disposed || host.hidden) return;
    const requested = mode === "3d";
    const valid = video && (field ? data.positions.some(Boolean) || data.ball : data?.point);
    const projected = valid && (field || data.positions?.[0]) && data.length > 0 && data.width > 0;
    let ready = false;
    if (requested && projected && !failed) {
      pitch.hidden = false;
      try { ready = drawPitch(data, ms); }
      catch { failed = true; release(); }
    } else history.length = 0;
    pitch.hidden = !ready;
    if (field) field.style.display = ready ? "none" : "";
    else crop.hidden = ready;
    view.classList.toggle("is-empty", !valid);
    if (field) {
      caption.textContent = data.message || (requested && failed ? "2D / 3D unavailable" : "Estimated");
      return;
    }
    if (ready) {
      caption.textContent = data.estimated ? "Estimated position" : "Calibrated position";
    } else {
      drawReplayCrop(view, video, data, scales[level]);
      if (requested && valid) caption.textContent = failed ? "2D / 3D unavailable"
        : projected ? "Loading 3D..." : "2D / No pitch position";
    }
  }

  return {
    draw, get zoom() { return scales[level]; }, get wantsPitch() { return mode === "3d" && !failed; },
    hide() { host.hidden = true; release(); },
    dispose() { disposed = true; resize.disconnect(); release(); },
  };
}
