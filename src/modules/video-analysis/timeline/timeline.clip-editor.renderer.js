import { escapeHtml, optionList } from "../components/renderHelpers.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { renderPlayerFocus } from "../components/PlayerFocus.js";
import { videoAnalysisOutcomes } from "../constants/outcomes.js";
import { videoAnalysisPhases } from "../constants/phases.js";
import { getClipPrimaryLabel, getClipStartMs, getClipEndMs } from "./timeline.selectors.js";
import { renderClipReview } from "./timeline.clip-review.js";
import { renderClipPrinciples, renderClipPrincipleTool } from "./timeline.clip-principles.js";
import { renderReviewPlaylist, renderReviewPlaylistIdentity, renderReviewPlaylistTools } from "./timeline.playlist.controller.js";
import { renderPlayerPairTool, renderPlayerPairOverlay } from "./timeline.player-pair.view.js";
import { renderClipDrawToggle, renderClipDrawingOverlay } from "./timeline.clip-drawing.view.js";
import { formatClipTiming } from "./timeline.clip-timing.js";
import { clipEditorClassification, clipEditorSubPhases } from "./timeline.clip-classification.js";

export function formatClipEditorTime(ms = 0) {
  const value = Math.max(0, Math.round(ms));
  const seconds = Math.floor(value / 1000);
  const fraction = value % 1000;
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}${fraction ? `.${String(fraction).padStart(3, "0")}` : ""}`;
}

function timeField(label, name, value) {
  return `<label><span>${label}</span>
    <span class="video-analysis-clip-editor__seconds">
      <input type="text" inputmode="numeric" pattern="[0-9]+" required autocomplete="off" aria-label="${label} (s)" data-video-analysis-timeline-edit-field="${name}" value="${value}">
      <span aria-hidden="true">s</span>
    </span>
  </label>`;
}

export function clipEditorSubPhaseOptions(phase, current, clip) {
  const placeholder = clipEditorClassification(clip).subPhase ? "Choose sub-phase" : "No sub-phase";
  return `<option value="">${placeholder}</option>${optionList(clipEditorSubPhases(phase, clip), current)}`;
}

export function renderClipEditor(clip = {}, { laneMode = "all", canEdit = false, canShare = false, canUpdateEvent = false, title = "", review = null, playlist = null, returnToLibrary = false, returnToClipLibrary = false, presenting = false } = {}) {
  const start = getClipStartMs(clip);
  const end = getClipEndMs(clip);
  const timing = formatClipTiming(clip);
  const { phase, subPhase } = clipEditorClassification(clip);
  const phases = [...new Set([phase, ...videoAnalysisPhases])].filter(Boolean);
  const returnLabel = returnToClipLibrary ? "Clip Library" : returnToLibrary ? "Playlists" : "timeline";
  return `
    <header${playlist ? ' class="video-analysis-clip-editor__playlist-header"' : ""}>
      <div class="video-analysis-clip-editor__heading"${playlist ? " data-playlist-identity" : ""}>${playlist
        ? renderReviewPlaylistIdentity(review, playlist, canEdit, presenting)
        : `<span>Clip</span><h2 id="video-analysis-clip-editor-title">${escapeHtml(title || getClipPrimaryLabel(clip, laneMode) || "Selected clip")}${review?.entries.length > 1 ? ` (${review.entries.length})` : ""}</h2>`}</div>
      <div class="video-analysis-clip-editor__commands">
      ${playlist && review?.entries.length > 1 ? `<button type="button" data-fs-side-list aria-pressed="false" title="Playlist sidebar" aria-label="Playlist sidebar">${playerHeaderIcon("listFilter")}</button>` : ""}
      ${playlist ? `<div class="video-analysis-review-playlist__tools" role="group" aria-label="Playlist controls">${renderReviewPlaylistTools(review, playlist, canEdit, presenting)}</div>` : ""}
      <div class="video-analysis-clip-editor__tools" role="group" aria-label="Clip tools">
        ${canEdit ? renderClipDrawToggle() : ""}
        ${renderPlayerPairTool()}
        ${renderClipPrincipleTool(clip)}
        ${canEdit && !presenting ? `<button type="button" data-match-bench aria-label="Match bench" title="Match bench" aria-haspopup="dialog">${playerHeaderIcon("messageSquare")}</button>` : ""}
        ${canShare && !presenting ? `<button type="button" data-player-clip-share aria-label="Share with player" title="Share with player" aria-haspopup="dialog">${playerHeaderIcon("share2")}</button>` : ""}
        <button type="button" ${canEdit ? "data-clip-edit-open" : "data-clip-details-open"} aria-label="${canEdit ? "Edit clip" : "Clip details"}" title="${canEdit ? "Edit clip" : "Clip details"}" aria-haspopup="dialog" aria-expanded="false" aria-controls="video-analysis-clip-edit-dialog">${playerHeaderIcon(canEdit ? "pencil" : "info")}</button>
      </div>
      </div>
      <button type="button" class="video-analysis-clip-editor__close" data-video-analysis-timeline-edit-cancel aria-label="Close" aria-description="Return to ${returnLabel === "timeline" ? "the timeline" : returnLabel}" title="Close and return to ${returnLabel}">${playerHeaderIcon("x")}</button>
      ${canShare || canUpdateEvent ? '<span class="video-analysis-clip-review__notice" data-clip-review-notice role="status"></span>' : ""}
    </header>
    <form data-video-analysis-timeline-editor novalidate>
      <div class="video-analysis-clip-editor__layout">
      <section class="video-analysis-clip-editor__media" tabindex="-1" aria-label="Clip preview">
        <div class="video-analysis-clip-editor__screen">
          <video data-video-analysis-clip-preview playsinline preload="metadata" tabindex="0" aria-label="Selected clip" aria-keyshortcuts="Space"></video>
          ${renderPlayerPairOverlay()}
          ${renderClipDrawingOverlay(canEdit)}
          <div class="video-analysis-clip-editor__media-state" data-clip-preview-empty>
            <span class="video-analysis-clip-editor__media-glyph" aria-hidden="true">${playerHeaderIcon("camera")}</span>
            <strong data-clip-preview-status role="status"></strong>
            ${clip.videoTitle ? `<span class="video-analysis-clip-editor__media-source">${escapeHtml(clip.videoTitle)}</span>` : ""}
            <button type="button" data-clip-preview-reconnect>${playerHeaderIcon("link")} Reconnect local file</button>
          </div>
          <input type="file" accept="video/*,.mkv,.mov,.m4v" data-clip-preview-file hidden>
        </div>
        ${renderPlayerFocus({ body:true })}
        ${canEdit ? renderPlayerFocus({ field:true }) : ""}
        <div class="video-analysis-clip-editor__transport" role="group" aria-label="Clip playback">
          <button type="button" data-clip-preview-play aria-label="Play clip" title="Play clip" disabled>${playerHeaderIcon("play")}</button>
          <div class="video-analysis-clip-drawing__track">
            <input type="range" data-clip-preview-seek aria-label="Clip position" min="0" max="${end - start}" step="1" value="0" disabled>
            <div class="video-analysis-clip-drawing__marks" data-clip-drawing-markers aria-hidden="true"></div>
          </div>
          <output data-clip-preview-time aria-live="off"></output>
        </div>
      </section>
      </div>
      ${playlist ? "" : renderClipReview(review, clip.id, clip)}
      <div class="video-analysis-clip-editor__confirm" data-clip-review-close-confirm hidden>
        <span>Unsaved playlist changes</span>
        <button type="button" data-clip-review-keep>Keep editing</button>
        <button type="button" data-clip-review-discard>Discard</button>
        ${canEdit ? '<button type="button" class="video-analysis-clip-editor__save" data-clip-review-save-close>Save and close</button>' : ""}
      </div>
      <dialog id="video-analysis-clip-edit-dialog" class="video-analysis-clip-editor__edit-dialog" aria-labelledby="video-analysis-clip-edit-title">
        <header>
          <h2 id="video-analysis-clip-edit-title">${canEdit ? "Edit clip" : "Clip details"}</h2>
          <button type="button" data-clip-edit-back aria-label="Back to video" title="Back to video">${playerHeaderIcon("x")}</button>
        </header>
        <div class="video-analysis-clip-editor__edit-fields">
      <fieldset class="video-analysis-clip-editor__timing-panel" aria-label="Clip timing" ${canEdit ? "" : "disabled"}>
        <legend>Timing</legend>
        <div class="video-analysis-clip-editor__timing">
          ${timeField("Start", "startMs", timing.startMs)}
          ${timeField("End", "endMs", timing.endMs)}
          ${timeField("Duration", "duration", timing.duration)}
        </div>
      </fieldset>
      <fieldset class="video-analysis-clip-editor__metadata" ${canEdit ? "" : "disabled"}>
        <legend>Clip details</legend>
        <div class="video-analysis-clip-editor__classification">
          <label><span>Phase</span><select data-video-analysis-timeline-edit-field="phase">${optionList(phases, phase)}</select></label>
          <label><span>Sub-phase</span><select data-video-analysis-timeline-edit-field="subPhase">${clipEditorSubPhaseOptions(phase, subPhase, clip)}</select></label>
          <label><span>Outcome</span><select data-video-analysis-timeline-edit-field="outcome">${optionList(videoAnalysisOutcomes, clip.outcome)}</select></label>
        </div>
        <label><span>Tags</span><input type="text" data-video-analysis-timeline-edit-field="tags" value="${escapeHtml((clip.tags || []).join(", "))}"></label>
        <label><span>Note</span><textarea rows="3" maxlength="4000" data-video-analysis-timeline-edit-field="note">${escapeHtml(clip.notes?.[0]?.note || "")}</textarea></label>
      </fieldset>
      </div>
      <p class="video-analysis-clip-editor__error" role="alert" hidden></p>
      <div class="video-analysis-clip-editor__confirm" data-video-analysis-clip-editor-confirm hidden>
        <span>Remove this clip from the playlist?</span>
        <button type="button" data-video-analysis-clip-editor-keep>Cancel</button>
        <button type="button" data-video-analysis-clip-editor-delete-confirm>Remove clip</button>
      </div>
      <footer>
        <button type="button" data-clip-edit-back>Back</button>
        ${canUpdateEvent ? '<button type="button" data-update-imported-event>Update timeline</button>'
          : canEdit ? '<button type="button" class="video-analysis-clip-editor__delete" data-video-analysis-clip-editor-delete>Remove</button>' : ""}
        ${canEdit ? '<button type="submit" class="video-analysis-clip-editor__save" data-video-analysis-timeline-edit-save>Done</button>' : ""}
      </footer>
      </dialog>
      ${renderClipPrinciples(clip, canEdit)}
    </form>
    ${playlist ? renderReviewPlaylist(review, playlist, clip.id) : ""}
  `;
}
