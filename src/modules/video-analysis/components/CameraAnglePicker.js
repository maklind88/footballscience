import {
  activeMediaAngle,
  mediaAnglesForState,
  mediaReferenceForAngle,
} from "../services/mediaProductionService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

const roles = { primary: "Primary", tactical: "Tactical", broadcast: "Broadcast", "end-zone": "End zone", bench: "Bench", custom: "Custom" };

function renderCameraRow(angle, reference, { selected, unlocked, primaryLinked }) {
  const connected = Boolean(reference?.objectUrl);
  const label = escapeHtml(angle.label || "Camera angle");
  const id = escapeHtml(angle.id);
  const action = angle.primary ? "load-primary" : "reconnect";
  const actionLabel = angle.primary && !primaryLinked ? "Link video" : "Reconnect";
  return `
    <li class="video-analysis-media-angle${selected ? " is-active" : ""}">
      <button type="button" data-video-analysis-media-action="select-angle" data-video-analysis-media-angle="${id}"
        aria-pressed="${selected}" ${connected && unlocked ? "" : "disabled"}>
        <span class="video-analysis-camera-glyph">${playerHeaderIcon("camera")}</span>
        <span class="video-analysis-camera-source">
          <strong>${label}</strong>
          <small>${roles[angle.role]}${reference?.displayName && reference.displayName !== angle.label ? ` <span aria-hidden="true">&middot;</span> ${escapeHtml(reference.displayName)}` : ""}</small>
        </span>
        <span class="video-analysis-camera-status">${selected ? `${playerHeaderIcon("check")} Active` : connected ? "Connected" : "File needed"}</span>
      </button>
      ${!connected ? `<button type="button" class="video-analysis-media-angle__reconnect"
        data-video-analysis-media-action="${action}" data-video-analysis-media-angle="${id}"
        aria-label="${actionLabel} ${label}" ${unlocked ? "" : "disabled"}>${playerHeaderIcon("link")} ${actionLabel}</button>` : ""}
    </li>
  `;
}

function renderAngleSettings(angle, open) {
  if (!angle) return "";
  const id = escapeHtml(angle.id);
  const field = name => `data-video-analysis-media-angle="${id}" data-video-analysis-media-angle-field="${name}"`;
  const options = Object.entries(roles)
    .map(([value, label]) => `<option value="${value}" ${angle.role === value ? "selected" : ""}>${label}</option>`).join("");
  return `
      <button type="button" class="video-analysis-camera-settings" data-video-analysis-media-action="angle-settings" aria-expanded="${open}" aria-controls="video-analysis-angle-settings">
        ${playerHeaderIcon("settings")} Angle settings ${playerHeaderIcon("chevronDown")}
      </button>
      <div class="video-analysis-media-angle-editor" id="video-analysis-angle-settings" ${open ? "" : "hidden"}>
        <label>Name<input type="text" maxlength="180" value="${escapeHtml(angle.label)}" ${field("label")}></label>
        <label>Role<select ${field("role")}>${options}</select></label>
        <label>Offset (s)<input type="number" step="0.01" min="-21600" max="21600" value="${(angle.syncOffsetMs / 1000).toFixed(2)}" ${field("syncOffsetSeconds")}></label>
        <label>Drift (ppm)<input type="number" step="0.1" min="-10000" max="10000" value="${angle.driftPpm}" ${field("driftPpm")}></label>
      </div>
  `;
}

export function renderCameraAnglePicker(state = {}) {
  const media = state.mediaProduction || {};
  const sharedReview = Boolean(media.portable?.playback?.active);
  const unlocked = !sharedReview && !media.angleFileBusy;
  const localState = sharedReview ? { ...state, mediaProduction: { ...media, portable: null } } : state;
  const angles = mediaAnglesForState(localState).map(angle => ({ angle, reference: mediaReferenceForAngle(localState, angle) }));
  const active = activeMediaAngle(localState);
  const connected = angles.filter(({ reference }) => reference?.objectUrl);
  const primaryLinked = Boolean(angles.find(({ angle }) => angle.primary)?.angle.localVideoIdentifier || state.source?.id);
  const canAdd = Boolean(state.match?.id && state.video?.id && primaryLinked);
  const canCompare = !sharedReview && connected.length >= 2;
  const comparing = canCompare && ["compare", "split"].includes(media.viewMode);
  const status = sharedReview ? "Shared review playing" : media.angleFileBusy ? "Connecting file..." : `${connected.length} of ${angles.length} connected`;
  return `
    <section class="video-analysis-media-angles-panel" aria-labelledby="video-analysis-angle-list-title">
      <div class="video-analysis-camera-list-header">
        <div><h3 id="video-analysis-angle-list-title">Camera angles</h3><p role="status">${status}</p></div>
        ${canAdd ? `<button type="button" class="video-analysis-camera-add" data-video-analysis-media-action="add-angle" ${unlocked ? "" : "disabled"}>${playerHeaderIcon("plus")} Add camera</button>` : ""}
      </div>
      <ul class="video-analysis-media-angle-strip">
        ${angles.map(({ angle, reference }) => renderCameraRow(angle, reference, {
          selected: !sharedReview && angle.id === active?.id && Boolean(reference?.objectUrl), unlocked, primaryLinked,
        })).join("")}
      </ul>
      ${connected.length && !sharedReview ? `<div class="video-analysis-camera-footer">
        <div class="video-analysis-media-view-toggle" role="group" aria-label="Camera layout">
          <button type="button" class="${comparing ? "" : "is-active"}" data-video-analysis-media-action="view-single" aria-pressed="${!comparing}">Single</button>
          <button type="button" class="${comparing ? "is-active" : ""}" data-video-analysis-media-action="view-compare" aria-pressed="${comparing}" ${canCompare ? "" : 'disabled title="Connect two camera angles to compare"'}>Compare</button>
        </div>
        ${renderAngleSettings(connected.some(({ angle }) => angle.id === active?.id) ? active : null, Boolean(media.angleSettingsOpen))}
      </div>` : ""}
    </section>
  `;
}
