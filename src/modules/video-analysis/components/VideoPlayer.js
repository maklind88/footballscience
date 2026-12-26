import { formatVideoTime } from "../services/videoPlaybackService.js";
import { playerSessionHeading } from "../services/clipLibraryService.js";
import { isIdpSession } from "../services/videoLibraryService.js";
import { activeMediaAngle, activeMediaReference } from "../services/mediaProductionService.js";
import { getTimelineDurationMs, sessionTimelineEndMs } from "../timeline/timeline.service.js";
import { renderMediaSecondaryFeeds } from "./MediaProductionPanel.js";
import { escapeHtml } from "./renderHelpers.js";
import { renderPlayerHeaderActions } from "./PlayerHeaderActions.js";
import { activeTrainingExercise } from "./TrainingQuickPick.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

const PLAYBACK_RATES = [0.5, 1, 1.5, 2, 3];

function normalizePlaybackRate(value = 1) {
  const numeric = Number(value);
  return PLAYBACK_RATES.includes(numeric) ? numeric : 1;
}

function formatPlaybackRate(rate = 1) {
  const numeric = Number(rate);
  return `${Number.isInteger(numeric) ? numeric.toFixed(0) : numeric.toFixed(1)}x`;
}

export function renderVideoPlayer(state = {}) {
  const ref = activeMediaReference(state) || state.videoRef;
  const activeAngle = activeMediaAngle(state);
  const hasVideo = Boolean(ref?.objectUrl);
  const localStatus = String(state.localFileStatus || (hasVideo ? "restored" : "none"));
  const hasLinkedMetadata = Boolean(
    state.video?.id
    || state.source?.local_video_identifier
    || state.source?.localVideoIdentifier
    || ref?.localVideoIdentifier
  );
  const preparedPlayback = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/playback\//.test(String(ref?.objectUrl || ""));
  const compatibility = ref?.playbackCompatibility || {};
  const needsPrepare = Boolean(
    hasVideo
    && activeAngle?.primary
    && !preparedPlayback
    && (
      state.bridgeFallbackRecommended
      || localStatus === "browser-unplayable"
      || localStatus === "bridge-not-running"
      || state.status === "preparing-playback"
      || compatibility.warning
      || compatibility.status === "unsupported"
    )
  );
  const showPrepared = Boolean(hasVideo && preparedPlayback);
  const needsReconnect = hasLinkedMetadata && !hasVideo;
  const showPermissionReconnect = localStatus === "permission-needed" && hasLinkedMetadata;
  const loadLabel = hasVideo ? "Change" : needsReconnect ? "Reconnect local file" : "Link local file";
  const emptyActionAttribute = showPermissionReconnect
    ? "data-video-analysis-restore-local-file"
    : needsReconnect ? 'data-video-analysis-load="reconnect"' : "data-video-analysis-load";
  const emptyActionLabel = needsReconnect
    ? "Reconnect local file"
    : isIdpSession(state.match) ? "Add IDP video" : "Load local match video";
  const playbackStatus = state.localFileMessage || ({
    none: "No video linked",
    "linked-unavailable": "Reconnect local file on this device",
    "permission-needed": "Local file permission needed",
    restored: "Local file connected on this device",
    "session-only": "Local file linked for this session",
    "native-ready": "Native playback ready",
    "browser-unplayable": "Browser cannot play this file",
    preparing: "Preparing browser-safe copy",
    prepared: "Prepared copy ready",
    "bridge-not-running": "Bridge not running",
  }[localStatus] || (hasVideo ? "Local file connected on this device" : "No video linked"));
  const codecText = compatibility.codecLabel
    ? `${compatibility.codecLabel}${compatibility.container ? ` / ${compatibility.container.toUpperCase()}` : ""}`
    : compatibility.container
      ? compatibility.container.toUpperCase()
      : "";
  const matchTitle = state.match?.title || state.pendingScheduleLink?.title;
  const title = state.mediaProduction?.portable?.playback?.asset?.title
    || playerSessionHeading(state)
    || ((hasVideo || hasLinkedMetadata) && (activeAngle?.label || ref?.displayName))
    || matchTitle || "No video linked";
  const portablePlayback = Boolean(state.mediaProduction?.portable?.playback?.active);
  const canDisconnect = state.canEdit && state.match?.id && state.video?.id && activeAngle?.primary && !portablePlayback;
  const currentMs = Math.max(0, Math.round(Number(state.timeline?.playheadMs || 0)));
  const canSeek = hasVideo || sessionTimelineEndMs(state) > 0;
  const durationMs = Math.max(0, Math.round(Number(ref?.durationMs || 0)), Math.round(Number(getTimelineDurationMs(state) || 0)));
  const codeModeActive = state.fsPlayer?.mode === "code";
  const fullscreenActive = state.fsPlayer?.fullscreen === true;
  const fullscreenLabel = codeModeActive
    ? (fullscreenActive ? "Exit full screen code mode" : "Full screen code mode")
    : (fullscreenActive ? "Exit full screen video" : "Full screen video");
  const playbackRate = normalizePlaybackRate(state.fsPlayer?.playbackRate || 1);
  const feeds = hasVideo ? renderMediaSecondaryFeeds(state) : "";
  const feedLabel = portablePlayback ? "Shared review" : feeds ? "Main camera" : "";
  const exercise = activeTrainingExercise(state);
  const session = codeModeActive ? exercise : `
          <p class="video-analysis-kicker">FS Player</p>
          <h2 title="${escapeHtml(title)}">${escapeHtml(title)}</h2>`;
  const bar = `
      <div class="video-analysis-player__bar">
        ${session ? `<div class="fs-player-session">${session}</div>` : ""}
        ${codeModeActive ? "" : exercise}
        ${renderPlayerHeaderActions(state, { hasVideo, showPermissionReconnect, needsReconnect, loadLabel, needsPrepare, showPrepared, canDisconnect })}
      </div>`;
  return `
    <section class="video-analysis-player" data-video-analysis-player>
      ${codeModeActive ? "" : bar}
      <div class="video-analysis-video-frame${feeds ? " is-media-compare" : ""}" data-video-analysis-video-shuttle>
        ${
          hasVideo
            ? `<div class="video-analysis-media-primary-feed">
                <video class="video-analysis-video" data-video-analysis-video src="${escapeHtml(ref.objectUrl)}" playsinline preload="metadata" tabindex="-1"></video>
                ${feedLabel && feedLabel !== title ? `<span>${feedLabel}</span>` : ""}
              </div>${feeds}`
            : `<div class="video-analysis-empty-video">
                ${localStatus === "checking" ? '<span role="status">Finding video...</span>' : `
                ${state.folderPairing && needsReconnect ? `<small>Mac pairing: ${escapeHtml(state.folderPairing)}</small>` : ""}
                <button type="button" class="video-analysis-empty-video__button" ${emptyActionAttribute}>
                  ${playerHeaderIcon("camera")}
                  <span>${emptyActionLabel}</span>
                </button>`}
              </div>`
        }
      </div>
      <div class="video-analysis-player-transport" aria-label="FS Player playback controls">
        ${codeModeActive ? bar : ""}
        <div class="video-analysis-player-time">
          <strong data-video-analysis-player-current-time>${escapeHtml(formatVideoTime(currentMs))}</strong>
          <span data-video-analysis-player-duration-time>/ ${escapeHtml(formatVideoTime(durationMs))}</span>
        </div>
        <div class="video-analysis-player-controls">
          <label class="video-analysis-player-rate-group" title="Playback speed">
            <span class="video-analysis-sr-only">Playback speed</span>
            <select class="video-analysis-player-rate-select" data-video-analysis-playback-rate-select ${hasVideo ? "" : "disabled"} aria-label="Playback speed">
              ${PLAYBACK_RATES.map((rate) => `
                <option value="${escapeHtml(String(rate))}" ${rate === playbackRate ? "selected" : ""}>${escapeHtml(formatPlaybackRate(rate))}</option>
              `).join("")}
            </select>
          </label>
          <button type="button" class="video-analysis-player-nudge" data-video-analysis-player-nudge="-5000" ${canSeek ? "" : "disabled"} aria-label="Back five seconds" title="Back 5 seconds">
            <span class="video-analysis-player-nudge__glyph is-back" aria-hidden="true">
              <span class="video-analysis-player-nudge__arrow">&#8634;</span>
              <span class="video-analysis-player-nudge__amount">5</span>
            </span>
          </button>
          <button type="button" class="video-analysis-player-play" data-video-analysis-play ${hasVideo ? "" : "disabled"} aria-label="Play" title="Play">
            <span class="video-analysis-player-play__icon" data-video-analysis-play-icon aria-hidden="true">&#9654;</span>
            <span data-video-analysis-play-label>Play</span>
          </button>
          <button type="button" class="video-analysis-player-nudge" data-video-analysis-player-nudge="5000" ${canSeek ? "" : "disabled"} aria-label="Forward five seconds" title="Forward 5 seconds">
            <span class="video-analysis-player-nudge__glyph is-forward" aria-hidden="true">
              <span class="video-analysis-player-nudge__arrow">&#8635;</span>
              <span class="video-analysis-player-nudge__amount">5</span>
            </span>
          </button>
        </div>
        <div class="video-analysis-player-view-actions" aria-label="FS Player view options">
          ${codeModeActive ? `<button type="button" class="video-analysis-player-header-button fs-video-focus" data-fs-video-focus
            aria-label="Video focus" aria-pressed="${state.fsPlayer.videoFocus === true}"
            title="${state.fsPlayer.videoFocus ? "Back to tagging layout" : "Video focus"}">
            ${playerHeaderIcon("focus")}<span>Video focus</span>
          </button>` : ""}
          <button type="button" class="video-analysis-player-view-button${fullscreenActive ? " is-active" : ""}" data-video-analysis-video-fullscreen ${hasVideo || codeModeActive ? "" : "disabled"} aria-label="${fullscreenLabel}" aria-pressed="${fullscreenActive ? "true" : "false"}" title="${fullscreenLabel}">
            <span class="video-analysis-player-view-icon" aria-hidden="true"></span>
            <strong>${fullscreenActive ? "Exit full screen" : "Full screen"}</strong>
          </button>
          ${codeModeActive ? "" : `<button type="button" class="video-analysis-player-view-button" data-video-analysis-code-mode aria-pressed="false" title="Enter Code Mode">
            <span class="video-analysis-player-view-icon is-code" aria-hidden="true"></span>
            <strong>Code mode</strong>
          </button>`}
        </div>
      </div>
      <div class="video-analysis-player__meta">
        <span>${escapeHtml(playbackStatus)}</span>
        ${codecText ? `<span>${escapeHtml(codecText)}</span>` : ""}
        <span data-video-analysis-player-meta-duration>${formatVideoTime(durationMs)}</span>
      </div>
    </section>
  `;
}
