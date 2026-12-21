import { clipEndMs, clipStartMs, primaryPlayerLabel, clipOutcome, clipSourceLine } from "../services/clipLibraryService.js";
import { isPlayerOnlyClip } from "../services/clipInstanceService.js";
import { clipMiniGamePrincipleLabels } from "../services/miniGamePrincipleService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { escapeHtml } from "./renderHelpers.js";

function previewTitle(clip = {}) {
  if (isPlayerOnlyClip(clip)) return primaryPlayerLabel(clip);
  const phase = String(clip.phase || "Uncoded").trim();
  const subPhase = String(clip.subPhase || clip.sub_phase || "").trim();
  return [subPhase, phase].filter(Boolean).join(" / ") || "Uncoded clip";
}

function renderPrinciples(clip = {}) {
  const principles = clipMiniGamePrincipleLabels(clip);
  if (!principles.length) return `<span class="video-analysis-clip-library-muted">No MG principle</span>`;
  return `
    <span class="video-analysis-clip-library-principles">
      ${principles.map((principle) => `<em>${escapeHtml(principle)}</em>`).join("")}
    </span>
  `;
}

function renderPrincipleCaption(clip = {}) {
  const principles = clipMiniGamePrincipleLabels(clip);
  if (!principles.length) return "";
  return `
    <span class="video-analysis-clip-library-preview__principles">
      ${escapeHtml(principles.slice(0, 3).join(" · "))}
    </span>
  `;
}

export function renderClipPreviewOverlay(state = {}, clips = []) {
  const previewClipId = String(state.clipLibrary?.previewClipId || "");
  if (!previewClipId) return "";
  const clip = clips.find((item) => item.id === previewClipId) || {};
  const queueIds = (Array.isArray(state.clipLibrary?.previewQueueIds) ? state.clipLibrary.previewQueueIds : [])
    .map((id) => String(id || ""))
    .filter(Boolean);
  const activeIndex = Math.max(0, Number(state.clipLibrary?.previewActiveIndex || 0));
  const queueLabel = queueIds.length > 1 ? `${activeIndex + 1} of ${queueIds.length}` : "";
  const startMs = clipStartMs(clip);
  const endMs = clipEndMs(clip);
  const hasPlayableVideo = Boolean(state.videoRef?.objectUrl);
  return `
    <div class="video-analysis-clip-library-preview" data-video-analysis-clip-library-preview role="dialog" aria-modal="true" aria-label="Clip preview">
      <section class="video-analysis-clip-library-preview__panel">
        <header class="video-analysis-clip-library-preview__header">
          <div>
            <p class="video-analysis-kicker">${queueLabel ? `Organizer · ${escapeHtml(queueLabel)}` : "Clip Preview"}</p>
            <h3>${escapeHtml(previewTitle(clip))}</h3>
            <span>${escapeHtml(clipSourceLine(clip, state))}</span>
          </div>
          <button type="button" data-video-analysis-clip-library-preview-close aria-label="Close clip preview">Close</button>
        </header>
        <div class="video-analysis-clip-library-preview__meta">
          <strong>${escapeHtml(`${formatVideoTime(startMs)} - ${formatVideoTime(endMs)}`)}</strong>
          <span>${escapeHtml(primaryPlayerLabel(clip))} · ${escapeHtml(clipOutcome(clip))}</span>
          ${renderPrinciples(clip)}
        </div>
        ${
          hasPlayableVideo
            ? `<div class="video-analysis-clip-library-preview__video-shell">
                <video
                  class="video-analysis-clip-library-preview__video"
                  data-video-analysis-clip-library-video
                  data-start-ms="${escapeHtml(String(startMs))}"
                  data-end-ms="${escapeHtml(String(endMs))}"
                  src="${escapeHtml(state.videoRef.objectUrl)}"
                  playsinline
                  preload="metadata"
                  controls
                ></video>
                ${renderPrincipleCaption(clip)}
              </div>`
            : `<div class="video-analysis-clip-library-preview__empty">
                <strong>Local file is not connected on this device.</strong>
                <button type="button" data-video-analysis-restore-local-file>Reconnect local file</button>
              </div>`
        }
      </section>
    </div>
  `;
}
