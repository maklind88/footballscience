import { escapeHtml } from "../components/renderHelpers.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { getClipPrimaryLabel, getClipStartMs, getClipEndMs } from "./timeline.selectors.js";

const byClipTime = (a, b) => getClipStartMs(a) - getClipStartMs(b) || getClipEndMs(a) - getClipEndMs(b);

export function reviewClipLabel(clip) {
  const primary = getClipPrimaryLabel(clip, "subPhase");
  return (primary === "Neutral" ? clip.subPhase || clip.sub_phase : primary) || "Clip";
}

export function formatClipSourceRange(start, end) {
  return Number.isFinite(start) && Number.isFinite(end)
    ? `${formatVideoTime(start)} \u2013 ${formatVideoTime(end)}`
    : "\u2014";
}

export function createClipReview(clips = [], title = "Clips", { preserveOrder = false } = {}) {
  const unique = [...new Map(clips.filter(clip => clip?.id).map(clip => [clip.id, clip])).values()];
  const entries = (preserveOrder ? unique : unique.sort(byClipTime))
    .map(clip => ({ clip: structuredClone(clip), draft: null }));
  return {
    title, entries,
    remember(id, draft, baseline) {
      const entry = entries.find(item => item.clip.id === id);
      if (entry) entry.draft = JSON.stringify(draft) === JSON.stringify(baseline) ? null : structuredClone(draft);
    },
    saved(clip) {
      const entry = entries.find(item => item.clip.id === clip?.id);
      if (entry) { entry.clip = structuredClone(clip); entry.draft = null; }
    },
    move(id, targetId, after = false) {
      const from = entries.findIndex(entry => entry.clip.id === id);
      if (from < 0 || id === targetId || !entries.some(entry => entry.clip.id === targetId)) return false;
      const [entry] = entries.splice(from, 1);
      const target = entries.findIndex(item => item.clip.id === targetId);
      entries.splice(target + (after ? 1 : 0), 0, entry);
      return true;
    },
    remove(id) {
      const index = entries.findIndex(item => item.clip.id === id);
      if (index < 0) return null;
      entries.splice(index, 1);
      return entries[Math.min(index, entries.length - 1)]?.clip || null;
    },
    hasDrafts: () => entries.some(entry => entry.draft),
  };
}

export function renderClipReview(review, activeId, singleClip = null) {
  if (!review) {
    if (!singleClip?.id) return "";
    review = { title: "Selected", entries: [{ clip: singleClip, draft: null }] };
  }
  const index = review.entries.findIndex(entry => entry.clip.id === activeId);
  const current = review.entries[index]?.clip;
  if (review.entries.length === 1 && current) {
    return `<div class="video-analysis-clip-review video-analysis-clip-review--single" data-clip-review-nav data-clip-review-current="${escapeHtml(current.id)}">
      <div class="video-analysis-clip-review__source-range">
        ${playerHeaderIcon("clock")} <span>Source range</span>
        <strong data-clip-review-range>${formatClipSourceRange(getClipStartMs(current), getClipEndMs(current))}</strong>
      </div>
      <div class="video-analysis-clip-review__now-playing">
        <span>Clip 1 of 1</span>
        <strong>${escapeHtml(reviewClipLabel(current))}</strong>
      </div>
    </div>`;
  }
  return `<nav class="video-analysis-clip-review" data-clip-review-nav aria-label="${escapeHtml(review.title)} clips">
    <div class="video-analysis-clip-review__position">
      <button type="button" data-clip-review-step="-1" aria-label="Previous clip" title="Previous clip" ${index <= 0 ? "disabled" : ""}>${playerHeaderIcon("chevronLeft")}</button>
      <span>${index + 1} / ${review.entries.length}</span>
      <button type="button" data-clip-review-step="1" aria-label="Next clip" title="Next clip" ${index >= review.entries.length - 1 ? "disabled" : ""}>${playerHeaderIcon("chevronRight")}</button>
    </div>
    ${current ? `<div class="video-analysis-clip-review__now-playing">
      <span>Clip ${index + 1} of ${review.entries.length}</span>
      <strong>${escapeHtml(reviewClipLabel(current))}</strong>
    </div>` : ""}
    <ol>${review.entries.map(({ clip, draft }, itemIndex) => {
      const label = escapeHtml(reviewClipLabel(clip));
      const start = formatVideoTime(getClipStartMs(clip));
      const end = formatVideoTime(getClipEndMs(clip));
      return `<li>
      <button type="button" data-clip-review-select="${escapeHtml(clip.id)}" draggable="true" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="${label}" aria-pressed="${clip.id === activeId}" aria-description="${draft ? "Unsaved changes" : ""}" aria-label="Clip ${itemIndex + 1}, ${label}, ${start} to ${end}">
        <strong>${itemIndex + 1}</strong>
        <span class="video-analysis-clip-review__clip-name">${label}</span>
        <span class="video-analysis-clip-review__clip-time">${start} &ndash; ${end}</span>
        <small data-clip-review-dirty ${draft ? "" : "hidden"} title="Unsaved changes" aria-hidden="true"><span class="video-analysis-clip-review__sr-only">Unsaved</span></small>
      </button>
    </li>`;
    }).join("")}</ol>
  </nav>`;
}

export function readClipEditorDraft(dialog) {
  return {
    fields: Object.fromEntries([...dialog.querySelectorAll("[data-video-analysis-timeline-edit-field]")]
      .map(input => [input.dataset.videoAnalysisTimelineEditField, input.value])),
    principles: [...dialog.querySelectorAll("[data-video-analysis-timeline-edit-principle]:checked")].map(input => input.value),
  };
}
