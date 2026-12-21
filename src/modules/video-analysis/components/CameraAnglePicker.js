import {
  activeMediaAngle,
  mediaAnglesForState,
  mediaReferenceForAngle,
} from "../services/mediaProductionService.js";
import { angleCoversMatchTime, matchTimeToAngleTime } from "../services/multiAngleSyncService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

const roles = { primary: "Primary", tactical: "Tactical", broadcast: "Broadcast", "end-zone": "End zone", bench: "Bench", custom: "Custom" };

export function renderCameraLayoutButtons(state, count) {
  const current = state.mediaProduction?.viewMode || "single";
  const modes = [["single", "Single"], ["split", "Split"]];
  if (count > 2) modes.push(["compare", "Multi"]);
  return modes.map(([mode, title]) =>
    `<button type="button" data-video-analysis-media-action="view-${mode}"
      aria-pressed="${current === mode || (count === 2 && current === "compare" && mode === "split")}">${title}</button>`).join("");
}

function renderCameraRow(angle, reference, { selected, unlocked, primaryLinked, at }) {
  const connected = Boolean(reference?.objectUrl);
  const label = escapeHtml(angle.label || "Camera angle");
  const id = escapeHtml(angle.id);
  const action = angle.primary ? "load-primary" : "reconnect";
  const actionLabel = angle.primary && !primaryLinked ? "Link video" : "Reconnect";
  const defaultName = angle.primary && angle.label === "Primary angle";
  const title = angle.primary && (!primaryLinked || defaultName || /\.[a-z0-9]{2,5}$/i.test(angle.label))
    ? "Main camera" : label;
  const file = escapeHtml(reference?.displayName || (defaultName ? "" : angle.label));
  const role = angle.primary ? "Main camera" : angle.role === "custom" ? "" : roles[angle.role];
  const details = [role !== title ? role : "", file !== title ? file : ""];
  if (angle.primary && !primaryLinked) details[1] = "No file linked";
  else if (defaultName && !file && !connected) details[1] = "Local file needed";
  if (angle.syncOffsetMs) details.push(`Offset ${angle.syncOffsetMs > 0 ? "+" : ""}${angle.syncOffsetMs / 1000} s`);
  const outside = connected && at != null && !angleCoversMatchTime(at, {
    ...angle, durationMs: angle.durationMs || reference.durationMs,
  });
  const status = selected ? `${playerHeaderIcon("check")} Active` : !unlocked ? "Connected"
    : outside ? "Outside recording" : `Switch ${playerHeaderIcon("chevronRight")}`;
  const preview = !outside && at != null && reference?.objectUrl?.startsWith("blob:") && !reference.playbackWindow;
  return `
    <li class="video-analysis-media-angle${selected ? " is-active" : ""}">
      <button type="button" data-video-analysis-media-action="select-angle" data-video-analysis-media-angle="${id}"
        aria-pressed="${selected}" ${connected && unlocked && !outside ? "" : "disabled"}>
        <span class="video-analysis-camera-frame" aria-hidden="true">
          ${playerHeaderIcon("camera")}
          ${preview ? `<img alt="" data-camera-frame="${matchTimeToAngleTime(at, angle)}" hidden>` : ""}
        </span>
        <span class="video-analysis-camera-source">
          <strong>${title}</strong>
          ${details.some(Boolean) ? `<small>${details.filter(Boolean).join(" &middot; ")}</small>` : ""}
        </span>
        ${connected ? `<span class="video-analysis-camera-status">${status}</span>` : ""}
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
  const canCompare = unlocked && connected.length >= 2;
  const at = sharedReview ? null : media.anglePreviewMs ?? state.timeline?.playheadMs ?? 0;
  const status = sharedReview ? "Shared review playing" : media.angleFileBusy ? "Connecting file..."
    : !connected.length ? "No video connected" : `${connected.length} of ${angles.length} connected`;
  return `
    <section class="video-analysis-media-angles-panel${connected.length ? "" : " is-offline"}" aria-label="Camera angles">
      <div class="video-analysis-camera-list-header">
        <div><strong role="status">${status}</strong>
          ${unlocked && connected.length ? `<button type="button" data-video-analysis-media-action="refresh-frames"
            title="Refresh frames at current time">Frames at ${formatVideoTime(at)} ${playerHeaderIcon("refreshCw")}</button>` : ""}
        </div>
        ${canAdd ? `<button type="button" class="video-analysis-camera-add" data-video-analysis-media-action="add-angle" ${unlocked ? "" : "disabled"}>${playerHeaderIcon("plus")} Add camera</button>` : ""}
      </div>
      <ul class="video-analysis-media-angle-strip">
        ${angles.map(({ angle, reference }) => renderCameraRow(angle, reference, {
          selected: !sharedReview && angle.id === active?.id && Boolean(reference?.objectUrl), unlocked, primaryLinked, at,
        })).join("")}
      </ul>
      ${connected.length && !sharedReview ? `<div class="video-analysis-camera-footer">
        ${canCompare ? `<div class="video-analysis-media-view-toggle" role="group" aria-label="Camera layout">
          ${renderCameraLayoutButtons(state, connected.length)}
        </div>
        ${state.canEdit ? `<button type="button" class="video-analysis-camera-sync" data-video-analysis-media-action="sync">
          ${playerHeaderIcon("clock")} Sync cameras</button>` : ""}` : ""}
        ${renderAngleSettings(connected.some(({ angle }) => angle.id === active?.id) ? active : null, Boolean(media.angleSettingsOpen))}
      </div>` : ""}
    </section>
  `;
}
