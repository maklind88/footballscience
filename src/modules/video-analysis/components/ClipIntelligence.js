import { clipIntelligenceResultsInBrowseOrder, maxClipIntelligenceHandoff } from "../services/clipAnalyticsService.js";
import { isPlayerOnlyClip } from "../services/clipInstanceService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { renderClipIntelligenceSearch, renderClipIntelligenceSearchContext } from "./ClipIntelligenceSearch.js";
import { renderAnalysisViews, renderClipIntelligenceAdvanced } from "./ClipIntelligenceAdvanced.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { clipCountLabel, escapeHtml } from "./renderHelpers.js";

const previewLimit = 8;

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
        ${tone === "neutral" ? "" : `<span class="video-analysis-intelligence-result__outcome is-${tone}">${escapeHtml(clip.outcome)}</span>`}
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
  const openLabel = overflow ? `Select first ${maxClipIntelligenceHandoff} clips` : "Select results";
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
  const view = intelligence.analysisView || "overview";
  return `
    <section class="video-analysis-intelligence" data-video-analysis-intelligence aria-labelledby="clip-intelligence-heading">
      <header class="video-analysis-intelligence-header">
        <button type="button" class="video-analysis-clip-library-icon-button" data-video-analysis-intelligence-action="close-analysis"
          title="Back to clips" aria-label="Back to clips">${playerHeaderIcon("chevronLeft")}</button>
        <h2 id="clip-intelligence-heading">Team analysis</h2>
      </header>
      <section id="clip-intelligence-advanced" aria-label="Analysis views" aria-busy="${loading}">
        ${renderAnalysisViews(view, loading)}
        ${intelligence.error ? `<p class="video-analysis-intelligence-error" role="status">${escapeHtml(intelligence.error)}</p>` : ""}
        ${view === "clips" ? `
          ${renderClipIntelligenceSearch(intelligence, loading)}
          ${renderClipIntelligenceSearchContext(intelligence, loading)}
          ${renderResults(intelligence, clipIntelligenceResultsInBrowseOrder(state), loading)}
        ` : renderClipIntelligenceAdvanced(state)}
      </section>
    </section>
  `;
}
