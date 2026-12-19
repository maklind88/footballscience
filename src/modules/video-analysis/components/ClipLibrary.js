import {
  buildClipLibraryGroups,
  clipLibraryBrowseFilters,
  clipLibraryGroupBy,
  clipLibraryGroupModes,
  clipStartMs,
  clipEndMs,
  playerEntries,
} from "../services/clipLibraryService.js";
import { isPlayerOnlyClip } from "../services/clipInstanceService.js";
import { clipSituations, situationStats } from "../services/clipSituations.js";
import { clipMiniGamePrincipleLabels } from "../services/miniGamePrincipleService.js";
import { clipMatchesActiveVideo } from "../services/clipAnalysisFactService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { renderClipPreviewOverlay } from "./ClipLibraryPreview.js";
import { renderClipLibrarySavedFilters } from "./ClipLibrarySavedFilters.js";
import { renderAdvancedAnalysisToggle, renderClipIntelligenceAdvanced } from "./ClipIntelligenceAdvanced.js";
import { renderClipLibraryFacets } from "./ClipLibraryFacets.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { playerClipRecipients, playerUnitClipRecipients } from "../services/playerClipDeliveryService.js";
import { escapeHtml, optionList } from "./renderHelpers.js";

function primaryPlayerLabel(clip = {}) {
  return playerEntries(clip)[0]?.label || "Unit";
}

function clipTitle(clip = {}) {
  if (isPlayerOnlyClip(clip)) return primaryPlayerLabel(clip);
  const phase = String(clip.phase || "Uncoded").trim();
  const subPhase = String(clip.subPhase || clip.sub_phase || "").trim();
  return [...new Set([subPhase, phase].filter(Boolean))].join(" / ") || "Uncoded clip";
}

function clipOutcome(clip = {}) {
  return String(clip.outcome || "Neutral").trim() || "Neutral";
}

function clipCountLabel(count) {
  return `${count} ${count === 1 ? "clip" : "clips"}`;
}

function clipNotes(clip = {}) {
  return Array.isArray(clip.notes) ? String(clip.notes.at(-1)?.note || "").trim() : "";
}

function clipDescriptorSummary(clip = {}) {
  return (Array.isArray(clip.descriptors) ? clip.descriptors : [])
    .map((entry) => entry.descriptor_label || entry.descriptor_value || entry.value)
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");
}

function renderClipSearch(state, clips, search) {
  const browse = state.clipLibrary?.browse || {};
  const loading = browse.status === "loading";
  const unavailable = browse.status === "error";
  const shown = clips.slice(0, 5);
  const summary = loading ? "Searching clips..." : unavailable ? "Clip search is unavailable."
    : clips.length === 0 ? (browse.hasMore ? "No matches in checked clips" : "No matching clips") : clipCountLabel(clips.length);
  return `
    <div class="video-analysis-clip-library__search" data-clip-library-search>
      ${playerHeaderIcon("search")}
      <input type="search" placeholder="Player, match, phase or note" aria-label="Search clips"
        ${search.trim() ? 'aria-controls="clip-library-search-results"' : ""} maxlength="120" data-video-analysis-filter="search" value="${escapeHtml(search)}">
      <button type="button" class="video-analysis-clip-library-search__clear" data-clip-library-search-clear
        aria-label="Clear search" title="Clear search" ${search ? "" : "hidden"}>${playerHeaderIcon("x")}</button>
      ${search.trim() ? `<section class="video-analysis-clip-library-search__results" id="clip-library-search-results" aria-label="Clip search results" hidden>
        <header><span role="status">${summary}</span>${!loading && !unavailable && clips.length > shown.length ? `<span>First ${shown.length}</span>` : ""}</header>
        ${!loading && !unavailable && shown.length ? `<ul>${shown.map(clip => `
          <li><button type="button" data-clip-library-search-result="${escapeHtml(clip.id)}" title="Go to clip">
            <span><strong>${escapeHtml(clipTitle(clip))}</strong><small>${escapeHtml(clipSourceTitle(clip, state))}</small></span>
            <span class="video-analysis-clip-library-search__time">${formatVideoTime(clipStartMs(clip))}</span>
            ${playerHeaderIcon("arrowUpRight")}
          </button></li>`).join("")}</ul>` : ""}
      </section>` : ""}
    </div>`;
}

function renderFilters(state, clips) {
  const filters = clipLibraryBrowseFilters(state);
  const sources = Array.from(new Map((state.library?.matches || []).filter(match => match.id)
    .map(match => [`match:${match.id}`, `${match.title || "Untitled video"}${match.match_date ? ` · ${formatSourceDate(match.match_date)}` : ""}`])).entries());
  if (filters.scope.startsWith("match:") && !sources.some(([id]) => id === filters.scope)) sources.unshift([filters.scope, "Saved match"]);
  return `
    <section class="video-analysis-clip-library-toolbar" aria-label="Clip library filters">
      <div class="video-analysis-clip-library-toolbar__fields">
        ${renderClipSearch(state, clips, filters.search)}
        <select class="video-analysis-clip-library-toolbar__scope" aria-label="Search source" data-video-analysis-filter="scope">
          <option value="all">All videos</option>
          <option value="training" ${filters.scope === "training" ? "selected" : ""}>Training</option>
          <option value="match" ${filters.scope === "match" ? "selected" : ""}>Matches</option>
          ${state.video?.id ? `<option value="current" ${filters.scope === "current" ? "selected" : ""}>Current video</option>` : ""}
          ${sources.length ? `<optgroup label="Matches and training">${optionList(sources, filters.scope, item => item[0], item => item[1])}</optgroup>` : ""}
        </select>
        ${renderClipLibraryFacets(state, filters)}
      </div>
      <button type="button" class="video-analysis-clip-library-toolbar__clear" data-video-analysis-clear-filters aria-label="Clear filters" title="Clear filters">${playerHeaderIcon("undo2")}</button>
    </section>
  `;
}

function renderGroupModeButton(mode = {}, active = "subPhase") {
  return `
    <button type="button" class="${mode.id === active ? "is-active" : ""}" aria-pressed="${mode.id === active}" data-video-analysis-clip-library-group="${escapeHtml(mode.id)}">
      ${escapeHtml(mode.label)}
    </button>
  `;
}

function selectedClipIds(state = {}) {
  return new Set((Array.isArray(state.clipLibrary?.selectedClipIds) ? state.clipLibrary.selectedClipIds : [])
    .map((id) => String(id || ""))
    .filter(Boolean));
}

function situationLabel({ situationCount }) {
  return `${situationCount} ${situationCount === 1 ? "situation" : "situations"}`;
}

function tagSummary({ tagCount, durationMs }) {
  return `${tagCount} ${tagCount === 1 ? "tag" : "tags"} · ${formatVideoTime(durationMs)} video`;
}

function renderOrganizer(count, stats, browse = {}) {
  const loading = browse.status === "loading";
  return `
    <section class="video-analysis-clip-library-organizer" aria-label="Clip organizer">
      <div class="video-analysis-clip-library-organizer__summary">
        <strong role="status">${loading ? "Searching clips..." : `${situationLabel(stats)}${browse.hasMore || browse.truncated ? " loaded" : ""}`}</strong>
        ${loading ? "" : `<span>${tagSummary(stats)}</span>`}
        <span${count ? ' class="has-selection"' : ""}>${count} selected</span>
      </div>
      <div>
        <button type="button" data-video-analysis-clip-library-play-selected ${count ? "" : "disabled"}>${playerHeaderIcon("play")}Play selected</button>
        <button type="button" data-video-analysis-clip-library-compare title="Compare 2 to 4 clips" ${count > 1 && count <= 4 ? "" : "disabled"}>${count > 4 ? "Compare (2-4)" : "Compare"}</button>
        <button type="button" data-video-analysis-clip-library-create-playlist ${count ? "" : "disabled"}>Create playlist</button>
        <button type="button" data-video-analysis-clip-library-build-report ${count ? "" : "disabled"}>Build report</button>
        <button type="button" class="video-analysis-clip-library-icon-button" aria-label="Clear selection" title="Clear selection" data-video-analysis-clip-library-clear-selected ${count ? "" : "disabled"}>${playerHeaderIcon("x")}</button>
      </div>
    </section>
  `;
}

function renderComparison(state = {}, clips = []) {
  if (state.clipLibrary?.outputMode !== "comparison") return "";
  const selected = selectedClipIds(state);
  const comparisonClips = clips.filter((clip) => selected.has(String(clip.id || "")));
  if (comparisonClips.length < 2 || comparisonClips.length > 4) return "";
  return `
    <section class="video-analysis-clip-comparison" aria-label="Selected clip comparison">
      <header>
        <div>
          <p class="video-analysis-kicker">Comparison</p>
          <strong>${comparisonClips.length} clips</strong>
        </div>
        <button type="button" data-video-analysis-clip-library-close-output title="Close comparison" aria-label="Close comparison">${playerHeaderIcon("x")}</button>
      </header>
      <div class="video-analysis-clip-comparison__grid">
        ${comparisonClips.map((clip, i) => `
          <article data-compare-clip="${escapeHtml(clip.id)}">
            <div class="fs-compare-frame">
              <video preload="metadata" muted playsinline aria-label="Clip ${"ABCD"[i]}" hidden></video>
              <span>${"ABCD"[i]} · ${formatVideoTime(clipStartMs(clip))} - ${formatVideoTime(clipEndMs(clip))}</span>
              <div><p role="status">Connecting video...</p>
                <input type="file" accept="video/*" hidden>
                <button type="button" data-compare-connect hidden>Reconnect local file</button>
              </div>
            </div>
            <strong>${escapeHtml(clipTitle(clip))}</strong>
            <small>${escapeHtml(clip.matchTitle || clip.videoTitle || "")}</small>
            <small>${escapeHtml(`${primaryPlayerLabel(clip)} · ${clipOutcome(clip)}`)}</small>
            ${renderPrinciples(clip)}
            <label>Start +<input type="number" min="0" step="0.001" value="0" aria-label="Start offset ${"ABCD"[i]} in seconds">s</label>
            ${renderClipSourceAction(clip, state)}
          </article>
        `).join("")}
      </div>
      <div class="fs-compare-controls">
        <button type="button" data-compare-play disabled title="Play together" aria-label="Play together">${playerHeaderIcon("play")}</button>
        <button type="button" data-compare-replay disabled title="Replay together" aria-label="Replay together">${playerHeaderIcon("refreshCw")}</button>
        <input type="range" data-compare-clock disabled aria-label="Comparison time" min="0" value="0">
        <output></output>
        <select aria-label="Comparison speed">${[0.25,0.5,1,1.5,2].map(n=>`<option value="${n}" ${n === 1 ? "selected" : ""}>${n}x</option>`).join("")}</select>
        <button type="button" data-compare-reset title="Reset offsets" aria-label="Reset offsets">${playerHeaderIcon("undo2")}</button>
      </div>
      <small role="alert"></small>
    </section>
  `;
}

function renderPrinciples(clip = {}, showEmpty = true) {
  const principles = clipMiniGamePrincipleLabels(clip);
  if (!principles.length) return showEmpty ? `<span class="video-analysis-clip-library-muted">No MG principle</span>` : "";
  return `
    <span class="video-analysis-clip-library-principles">
      ${principles.map((principle) => `<em>${escapeHtml(principle)}</em>`).join("")}
    </span>
  `;
}

function renderClipSourceAction(clip = {}, state = {}) {
  const canPlay = clipMatchesActiveVideo(clip, state);
  const matchId = String(clip.matchId || clip.match_id || "").trim();
  const command = canPlay ? `data-video-analysis-clip-library-play="${escapeHtml(clip.id)}"`
    : `data-video-analysis-clip-library-open-source="${escapeHtml(matchId)}" ${matchId ? "" : "disabled"}`;
  return `<button type="button" ${command}>${canPlay ? "Play" : "Source"}</button>`;
}

function renderShareClipAction(clip, state) {
  if (!state.canEdit) return "";
  const canShare = playerClipRecipients(clip, state.players).length || playerUnitClipRecipients(clip, state.players).length;
  return `<button type="button" class="video-analysis-clip-library-icon-button" aria-label="Share with player"
    title="${canShare ? "Share with player" : "No eligible players for this clip"}" aria-haspopup="dialog"
    data-clip-library-share="${escapeHtml(clip.id)}" ${canShare ? "" : "disabled"}>${playerHeaderIcon("share2")}</button>`;
}

function formatSourceDate(value = "") {
  const text = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-");
  return `${day}/${month}/${year}`;
}

function sourceTypeLabel(value = "") {
  return String(value || "").toLowerCase() === "training" ? "Training" : "Match";
}

function clipSourceTitle(clip = {}, state = {}) {
  return String(
    clip.matchTitle
    || clip.match_title
    || clip.match?.title
    || clip.videoTitle
    || clip.video_title
    || state.match?.title
    || state.videoRef?.displayName
    || "Source not linked"
  ).trim();
}

function clipSourceLine(clip = {}, state = {}) {
  const type = sourceTypeLabel(clip.eventType || clip.event_type || state.match?.eventType || state.match?.event_type);
  const title = clipSourceTitle(clip, state);
  const date = formatSourceDate(clip.matchDate || clip.match_date || state.match?.matchDate || state.match?.match_date);
  return [type, title, date].filter(Boolean).join(" · ");
}

function renderClip(clip, state, selected) {
  const note = clipNotes(clip);
  const descriptors = clipDescriptorSummary(clip);
  const clipId = String(clip.id || "");
  const title = clipTitle(clip);
  const players = isPlayerOnlyClip(clip) ? [] : playerEntries(clip).map(({ label }) => label).filter(Boolean);
  const outcome = clipOutcome(clip);
  const tone = outcome === "Positive" ? "positive" : outcome === "Development" ? "development" : "neutral";
  const start = clipStartMs(clip);
  return `
    <article class="video-analysis-clip-library-card${selected.has(clipId) ? " is-selected" : ""}" data-video-analysis-clip="${escapeHtml(clipId)}">
      <label class="video-analysis-clip-library-card__select">
        <input
          type="checkbox"
          aria-label="Select ${escapeHtml(title)} at ${formatVideoTime(start)}"
          data-video-analysis-clip-library-select="${escapeHtml(clipId)}"
          ${selected.has(clipId) ? "checked" : ""}
        >
      </label>
      <div class="video-analysis-clip-library-card__body">
        <button type="button" class="video-analysis-clip-library-card__open" data-clip-library-open-clip="${escapeHtml(clipId)}"
          aria-label="Open ${escapeHtml(title)} at ${formatVideoTime(start)}" aria-haspopup="dialog"><strong>${escapeHtml(title)}</strong></button>
        <p class="video-analysis-clip-library-card__source">${escapeHtml(clipSourceLine(clip, state))}
          <span class="video-analysis-clip-library-card__start" title="Start time">${formatVideoTime(start)}</span>
        </p>
      </div>
      <div class="video-analysis-clip-library-card__meta">
        <span class="video-analysis-clip-library-card__outcome is-${tone}">${escapeHtml(outcome)}</span>
        ${players.length ? `<span title="${escapeHtml(players.join(", "))}">${escapeHtml(players[0])}${players.length > 1 ? ` +${players.length - 1}` : ""}</span>` : ""}
        ${renderPrinciples(clip, false)}
        ${descriptors ? `<span>${escapeHtml(descriptors)}</span>` : ""}
        ${note ? `<p>${escapeHtml(note)}</p>` : ""}
      </div>
      <div class="video-analysis-clip-library-card__actions">
        ${renderShareClipAction(clip, state)}
        <button type="button" class="video-analysis-clip-library-icon-button" aria-label="Add to playlist" title="Add to playlist" data-video-analysis-review="${escapeHtml(clipId)}">${playerHeaderIcon("plus")}</button>
      </div>
    </article>
  `;
}

function renderGroup(group, groupBy, state, selected) {
  return `
    <section class="video-analysis-clip-library-group">
      ${groupBy === "none" ? "" : `<header>
        <div>
          <h3>${escapeHtml(group.label)}</h3>
          <span>${situationLabel(group)} · ${tagSummary(group)}</span>
        </div>
        <button
          type="button"
          data-video-analysis-clip-library-add-group="${escapeHtml(groupBy)}"
          data-video-analysis-clip-library-group-value="${escapeHtml(group.label)}"
        >
          ${playerHeaderIcon("plus")}Add group
        </button>
      </header>`}
      <div class="video-analysis-clip-library-grid">
        ${group.clips.map((clip) => renderClip(clip, state, selected)).join("")}
      </div>
    </section>
  `;
}

export function renderClipLibrary(state = {}) {
  const clips = Array.isArray(state.clips) ? state.clips : [];
  const previewClips = Array.isArray(state.allClips) ? state.allClips : clips;
  const groupBy = clipLibraryGroupBy(state);
  const groups = buildClipLibraryGroups(clips, groupBy);
  const selected = selectedClipIds(state);
  const analysisResults = Array.isArray(state.clipLibrary?.analysisResults);
  const browse = analysisResults ? {} : state.clipLibrary?.browse || {};
  const loading = browse.status === "loading";
  const failed = browse.status === "error";
  const visibleSelected = clips.filter(clip => selected.has(clip.id)).length;
  return `
    <section class="video-analysis-clip-library" aria-label="Clip library" data-video-analysis-clip-library>
      ${analysisResults ? `<section class="video-analysis-clip-library-controls" aria-label="Analysis results">
        <strong>Clip Intelligence results</strong>
        <div class="video-analysis-clip-library-saved"><button type="button" data-video-analysis-clip-library-clear-analysis>Back to search</button></div>
      </section>` : renderFilters(state, clips)}
      <section class="video-analysis-clip-library-controls">
        <div class="video-analysis-mode-toggle" role="group" aria-label="Group clips by">
          <span class="video-analysis-clip-library-controls__label" aria-hidden="true">Group by</span>
          ${clipLibraryGroupModes.map((mode) => renderGroupModeButton(mode, groupBy)).join("")}
        </div>
        <div class="video-analysis-clip-library-controls__tools">
          ${analysisResults ? "" : renderClipLibrarySavedFilters(state)}
          ${renderAdvancedAnalysisToggle(state.intelligence?.advancedOpen === true)}
        </div>
      </section>
      ${state.intelligence?.advancedOpen === true ? renderClipIntelligenceAdvanced(state) : ""}
      ${renderOrganizer(visibleSelected, groupBy === "none" && groups.length ? groups[0] : situationStats(clipSituations(clips)), browse)}
      ${renderComparison(state, previewClips)}
      <section class="video-analysis-clip-library-groups">
        ${groups.length ? groups.map((group) => renderGroup(group, groupBy, state, selected)).join("") : `
          <section class="video-analysis-clip-library-empty">
            <h3>${loading ? "Searching clips..." : failed ? "Could not load clips" : browse.hasMore ? "No matches in checked clips" : "No clips found"}</h3>
            ${failed ? '<button type="button" data-clip-library-retry>Retry</button>' : ""}
          </section>
        `}
      </section>
      ${browse.hasMore ? `<div class="video-analysis-clip-library-more">
        <button type="button" data-clip-library-more ${browse.status === "loading-more" ? "disabled" : ""}>${browse.status === "loading-more" ? "Loading..." : browse.status === "more-error" ? "Retry loading more" : clips.length ? "Load more clips" : "Search more clips"}</button>
      </div>` : ""}
      ${browse.truncated ? '<p class="video-analysis-clip-library-limit">Refine your search to see clips beyond the search limit.</p>' : ""}
      ${renderClipPreviewOverlay(state, previewClips)}
    </section>
  `;
}
