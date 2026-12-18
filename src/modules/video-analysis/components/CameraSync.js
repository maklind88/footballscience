import { sessionDialog } from "./TrainingPlan.js";
import { escapeHtml as html } from "./renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { angleCoversMatchTime, matchTimeToAngleTime } from "../services/multiAngleSyncService.js";
import { mediaAnglesForState, mediaReferenceForAngle } from "../services/mediaProductionService.js";

export function openCameraSync(doc, state, at, save, finish) {
  const angles = mediaAnglesForState(state).filter(a => mediaReferenceForAngle(state, a)?.objectUrl);
  const max = state.video?.duration_ms || state.videoRef?.durationMs || Math.max(at, ...angles.map(a => a.durationMs));
  const cards = angles.map((a, i) => `<article>
    <video src="${html(mediaReferenceForAngle(state,a).objectUrl)}" playsinline muted preload="auto"></video>
    <div><strong>${html(a.label)}</strong><output></output></div>
    ${a.primary ? '<b>Reference</b>' : `<div>
      <button type="button" data-nudge="-1" aria-label="Subtract one second from camera ${i+1}">&minus;</button>
      <label>Offset (s)<input aria-label="Offset for ${html(a.label)}" type="number" required step="0.001" min="-21600" max="21600" value="${a.syncOffsetMs/1000}"></label>
      <button type="button" data-nudge="1" aria-label="Add one second to camera ${i+1}">+</button></div>`}
  </article>`).join("");
  const dialog = sessionDialog(doc, "Camera sync", `<label>Session time <output></output>
    <input type="range" aria-label="Session time" min="0" max="${max}" step="10" value="${at}"></label>
    <div class="fs-sync-grid">${cards}</div><button type="button" data-reset>Reset offsets</button>`, "Apply sync", async () => {
    const changes = angles.filter(a => !a.primary && a.syncOffsetMs !== offsets.get(a.id)).map(a => [a, offsets.get(a.id)]);
    const time = clock.valueAsNumber;
    for (const [a, ms] of changes) {
      await save(a, ms);
      a.syncOffsetMs = ms;
    }
    finish(time);
  });
  const clock = dialog.querySelector("input[type=range]");
  const offsets = new Map(angles.map(a => [a.id, a.syncOffsetMs]));
  const rows = [...dialog.querySelectorAll("article")];
  function preview() {
    const ms = clock.valueAsNumber;
    dialog.querySelector("output").textContent = formatVideoTime(ms);
    rows.forEach((row,i) => {
      const a = angles[i];
      const field = row.querySelector("input");
      if (field?.validity.valid) offsets.set(a.id, Math.round(field.valueAsNumber * 1000));
      const angle = { ...a, syncOffsetMs: offsets.get(a.id) };
      const video = row.querySelector("video");
      const time = matchTimeToAngleTime(ms, angle);
      const valid = angleCoversMatchTime(ms, angle) && !(time > video.duration * 1000);
      video.style.visibility = valid ? "visible" : "hidden";
      row.querySelector("output").textContent = valid ? formatVideoTime(time) : "Outside recording";
      if (valid && video.readyState >= 1 && Math.abs(video.currentTime - time/1000) > .001) video.currentTime = time/1000;
    });
  }
  rows.forEach(row => {
    row.querySelector("video").onloadedmetadata = preview;
    for (const btn of row.querySelectorAll("[data-nudge]")) btn.onclick = () => {
      row.querySelector("input").stepUp(Number(btn.dataset.nudge) * 1000);
      preview();
    };
  });
  dialog.querySelector("[data-reset]").onclick = () => {
    for (const field of dialog.querySelectorAll("article input")) field.value = 0;
    preview();
  };
  dialog.oninput = preview;
  preview();
}
