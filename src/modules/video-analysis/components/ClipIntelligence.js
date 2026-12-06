import { clipIntelligenceResultsInBrowseOrder, maxClipIntelligenceHandoff } from "../services/clipAnalyticsService.js";
import { isPlayerOnlyClip } from "../services/clipInstanceService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { renderClipIntelligenceAdvanced } from "./ClipIntelligenceAdvanced.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

const quickSearches = ["High Press", "Build Up", "Positive"];
const previewLimit = 8;

function clipCountLabel(count) {
  return `${count} ${count === 1 ? "clip" : "clips"}`;
}

function renderSearch(intelligence, loading) {
  const hasText = Boolean(intelligence.queryText?.trim());
  return `
    <form class="video-analysis-intelligence-query" role="search" aria-label="Clip Intelligence search" data-video-analysis-intelligence-search>
      <label class="video-analysis-intelligence-query__field">
        ${playerHeaderIcon("search")}
        <input type="search" aria-label="Search clips" placeholder="Player, match or action" data-video-analysis-intelligence-query value="${escapeHtml(intelligence.queryText || "")}">
      </label>
      <button type="submit" class="is-primary" ${hasText && !loading ? "" : "disabled"}>Search</button>
      <button type="button" class="video-analysis-intelligence-query__clear" data-video-analysis-intelligence-action="clear"
        aria-label="Clear search" title="Clear search" ${hasText || intelligence.active ? "" : "disabled"}>${playerHeaderIcon("x")}</button>
    </form>
  `;
}

function renderSearchContext(intelligence, loading) {
  if (!intelligence.active && !intelligence.queryText?.trim() && !loading) {
    return `<div class="video-analysis-intelligence-quick" role="group" aria-label="Quick searches">
      <span aria-hidden="true">Quick searches</span>
      ${quickSearches.map((label) => `<button type="button" data-video-analysis-intelligence-quick-search="${escapeHtml(label)}">${escapeHtml(label)}</button>`).join("")}
    </div>`;
  }
  const request = intelligence.interpretation || {};
  const chips = request.mode === "comparison"
    ? [...(request.cohortA?.chips || []), ...(request.cohortB?.chips || [])]
    : request.chips || [];
  if (!chips.length || loading) return "";
  return `<div class="video-analysis-intelligence-chips" aria-label="Applied search">
    ${[...new Set(chips.map(({ label }) => label))].slice(0, 12).map((label) => `<span>${escapeHtml(label)}</span>`).join("")}
  </div>`;
}

function renderResult(clip) {
  const players = clip.players.map(({ player_label }) => player_label).filter(Boolean);
  const title = (isPlayerOnlyClip(clip) && players[0]) || (clip.subPhase === "Uncoded" ? clip.phase : clip.subPhase);
  const start = formatVideoTime(clip.startMs);
  const tone = clip.outcome === "Positive" ? "positive" : clip.outcome === "Development" ? "development" : "neutral";
  return `
    <li class="video-analysis-intelligence-result">
      <div>
        <strong>${escapeHtml(title)}</strong>
        <span class="video-analysis-intelligence-result__source">${escapeHtml([clip.matchTitle, clip.matchDate].filter(Boolean).join(" · "))}</span>
      </div>
      <div class="video-analysis-intelligence-result__labels">
        <span class="video-analysis-intelligence-result__outcome is-${tone}">${escapeHtml(clip.outcome)}</span>
        ${players.length && title !== players[0] ? `<span title="${escapeHtml(players.join(", "))}">${escapeHtml(players[0])}${players.length > 1 ? ` +${players.length - 1}` : ""}</span>` : ""}
      </div>
      <span class="video-analysis-intelligence-result__start" title="Start time">${start}</span>
      <button type="button" class="video-analysis-intelligence-result__open" data-video-analysis-intelligence-open-clip="${escapeHtml(clip.id)}"
        aria-label="${escapeHtml(`Open ${title} at ${start} · ${clip.matchTitle}`)}" title="Open clip">${playerHeaderIcon("arrowUpRight")}</button>
    </li>`;
}

function renderResults(intelligence, results, loading) {
  const resultCount = results.length;
  const overflow = resultCount > maxClipIntelligenceHandoff;
  const openLabel = overflow ? `Open first ${maxClipIntelligenceHandoff} in Clip Library` : "Open in Clip Library";
  return `
    <section class="video-analysis-intelligence-results" aria-label="Clip results" aria-busy="${loading}">
      <header>
        <div>
          <h3>${intelligence.active ? "Results" : "Recent clips"}</h3>
          <p class="video-analysis-intelligence-status" role="status">${loading ? "Searching clips..." : clipCountLabel(resultCount)}${!loading && intelligence.corpusTruncated ? " · search limited to the first 20,000 clips" : ""}</p>
        </div>
        ${!loading && resultCount ? `<button type="button" data-video-analysis-intelligence-action="open-results">${openLabel}${playerHeaderIcon("arrowUpRight")}</button>` : ""}
      </header>
      ${!loading && resultCount ? `
        <ol>${results.slice(0, previewLimit).map(renderResult).join("")}</ol>
        ${resultCount > previewLimit ? `<p class="video-analysis-intelligence-results__limit">Showing ${previewLimit} of ${resultCount}</p>` : ""}
      ` : loading ? "" : `<p class="video-analysis-intelligence-results__empty">${intelligence.active ? "No matching clips" : "No clips to show yet"}</p>`}
    </section>`;
}

export function renderClipIntelligence(state = {}) {
  const intelligence = state.intelligence || {};
  const loading = intelligence.status === "loading";
  const results = clipIntelligenceResultsInBrowseOrder(state);
  const advanced = intelligence.advancedOpen === true;
  return `
    <section class="video-analysis-intelligence" data-video-analysis-intelligence aria-labelledby="clip-intelligence-heading">
      <header class="video-analysis-intelligence-header">
        <h2 id="clip-intelligence-heading">Clip Intelligence</h2>
        <button type="button" class="video-analysis-intelligence-advanced-toggle" data-video-analysis-intelligence-action="toggle-advanced"
          aria-expanded="${advanced}" ${advanced ? 'aria-controls="clip-intelligence-advanced"' : ""}>${playerHeaderIcon("settings")}Advanced analysis</button>
      </header>
      ${renderSearch(intelligence, loading)}
      ${renderSearchContext(intelligence, loading)}
      ${intelligence.error ? `<p class="video-analysis-intelligence-error" role="status">${escapeHtml(intelligence.error)}</p>` : ""}
      ${advanced ? renderClipIntelligenceAdvanced(state, results, loading) : ""}
      ${renderResults(intelligence, results, loading)}
    </section>
  `;
}
