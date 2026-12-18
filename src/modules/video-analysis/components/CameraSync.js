import { sessionDialog } from "./TrainingPlan.js";
import { escapeHtml as html } from "./renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { angleCoversMatchTime, matchTimeToAngleTime, syncFromMarks } from "../services/multiAngleSyncService.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { mediaAnglesForState, mediaReferenceForAngle } from "../services/mediaProductionService.js";

function clockLabel(ms) {
  return formatVideoTime(ms - ms % 1000) + "." + String(ms % 1000).padStart(3, "0");
}

function adjustButtons() {
  return `<div class="fs-sync-adjust">
    <button type="button" data-fine="-40">&minus;40 ms</button>
    <button type="button" data-fine="40">+40 ms</button>
    <button type="button" data-mark>Mark first point</button>
    <button type="button" data-discard title="Undo point" aria-label="Undo point" hidden>${icon("undo2")}</button>
  </div><small role="status"></small>`;
}

export function openCameraSync(doc, state, at, save, finish) {
  const angles = mediaAnglesForState(state).filter(a => mediaReferenceForAngle(state, a)?.objectUrl);
  const max = state.video?.duration_ms || state.videoRef?.durationMs || Math.max(at, ...angles.map(a => a.durationMs));
  const cards = angles.map((a, i) => `<article>
    <video src="${html(mediaReferenceForAngle(state,a).objectUrl)}" playsinline muted preload="auto"></video>
    <div><strong>${html(a.label)}</strong><output></output></div>
    ${a.primary ? '<b>Reference</b>' : `<div>
      <button type="button" data-nudge="-1" aria-label="Subtract one second from camera ${i+1}">&minus;</button>
      <label>Offset (s)<input aria-label="Offset for ${html(a.label)}" type="number" required step="0.001" min="-21600" max="21600" value="${a.syncOffsetMs/1000}"></label>
      <button type="button" data-nudge="1" aria-label="Add one second to camera ${i+1}">+</button></div>${adjustButtons()}`}
  </article>`).join("");
  const dialog = sessionDialog(doc, "Camera sync", `<label>Session time <output></output>
    <input type="range" aria-label="Session time" min="0" max="${max}" step="1" value="${at}"></label>
    <div class="fs-sync-adjust">
      <button type="button" data-clock="-1000">&minus;1 s</button>
      <button type="button" data-clock="-40">&minus;40 ms</button>
      <button type="button" data-clock="40">+40 ms</button>
      <button type="button" data-clock="1000">+1 s</button>
    </div>
    <div class="fs-sync-grid">${cards}</div><button type="button" data-reset>Reset offsets</button>`, "Apply sync", async () => {
    if (marks.size) throw new Error("Match the second point or undo the first point before applying.");
    const changes = angles.filter(a => !a.primary && (a.syncOffsetMs !== offsets.get(a.id) || a.driftPpm !== rates.get(a.id)));
    const time = clock.valueAsNumber;
    for (const a of changes) {
      const ms = offsets.get(a.id);
      const ppm = rates.get(a.id);
      const saved = await save(a, ms, ppm);
      Object.assign(a, { syncOffsetMs: ms, driftPpm: ppm, revision: saved?.revision ?? a.revision });
    }
    finish(time);
  });
  const clock = dialog.querySelector("input[type=range]");
  const offsets = new Map(angles.map(a => [a.id, a.syncOffsetMs]));
  const rates = new Map(angles.map(a => [a.id, a.driftPpm]));
  const marks = new Map();
  const alert = dialog.querySelector("[role=alert]");
  const rows = [...dialog.querySelectorAll("article")];
  function preview() {
    const ms = clock.valueAsNumber;
    dialog.querySelector("output").textContent = clockLabel(ms);
    rows.forEach((row,i) => {
      const a = angles[i];
      const field = row.querySelector("input");
      if (field?.validity.valid) offsets.set(a.id, Math.round(field.valueAsNumber * 1000));
      const angle = { ...a, syncOffsetMs: offsets.get(a.id), driftPpm: rates.get(a.id) };
      const video = row.querySelector("video");
      const time = matchTimeToAngleTime(ms, angle);
      const valid = angleCoversMatchTime(ms, angle) && !(time >= video.duration * 1000);
      video.style.visibility = valid ? "visible" : "hidden";
      row.querySelector("output").textContent = valid ? clockLabel(time) : "Outside recording";
      if (valid && video.readyState >= 1 && Math.abs(video.currentTime - time/1000) > .001) video.currentTime = time/1000;
      if (field) {
        const first = marks.get(a.id);
        const mark = row.querySelector("[data-mark]");
        mark.textContent = first ? "Match second point" : "Mark first point";
        mark.disabled = !valid || !field.validity.valid || !referenceReady() || video.seeking || video.readyState < 2;
        row.querySelector("[data-discard]").hidden = !first;
        const gain = angle.driftPpm * .0036;
        row.querySelector("[role=status]").textContent = first ? "First point · " + clockLabel(first.sessionMs)
          : !reference ? "Reference disconnected" : gain ? "Drift · " + (gain > 0 ? "+" : "") + gain.toFixed(2) + " s/h" : "";
      }
    });
  }
  const reference = rows[angles.findIndex(a => a.primary)]?.querySelector("video");
  function referenceReady() {
    return reference && reference.readyState >= 2 && !reference.seeking && reference.style.visibility !== "hidden";
  }
  rows.forEach((row,i) => {
    const a = angles[i];
    const video = row.querySelector("video");
    video.onloadedmetadata = video.onloadeddata = video.onseeked = preview;
    if (a.primary) return;
    const field = row.querySelector("input");
    for (const btn of row.querySelectorAll("[data-nudge], [data-fine]")) btn.onclick = () => {
      field.stepUp(Number(btn.dataset.fine ?? Number(btn.dataset.nudge) * 1000));
      preview();
    };
    row.querySelector("[data-mark]").onclick = () => {
      alert.textContent = "";
      const point = { sessionMs: clock.valueAsNumber, cameraMs: Math.round(video.currentTime * 1000) };
      const first = marks.get(a.id);
      if (first) {
        try {
          const correction = syncFromMarks(first, point);
          field.value = correction.syncOffsetMs / 1000;
          rates.set(a.id, correction.driftPpm);
          marks.delete(a.id);
        } catch (error) { alert.textContent = error.message; }
      } else marks.set(a.id, { ...point, offset: offsets.get(a.id) });
      preview();
    };
    row.querySelector("[data-discard]").onclick = () => {
      alert.textContent = "";
      field.value = marks.get(a.id).offset / 1000;
      marks.delete(a.id);
      preview();
    };
  });
  for (const btn of dialog.querySelectorAll("[data-clock]")) btn.onclick = () => {
    clock.stepUp(Number(btn.dataset.clock));
    preview();
  };
  dialog.querySelector("[data-reset]").onclick = () => {
    marks.clear();
    alert.textContent = "";
    for (const a of angles) if (!a.primary) rates.set(a.id, 0);
    for (const field of dialog.querySelectorAll("article input")) field.value = 0;
    preview();
  };
  dialog.addEventListener("close", () => {
    for (const video of dialog.querySelectorAll("video")) {
      video.onloadedmetadata = video.onloadeddata = video.onseeked = null;
      video.removeAttribute("src");
      video.load();
    }
  }, { once: true });
  dialog.oninput = preview;
  preview();
}
