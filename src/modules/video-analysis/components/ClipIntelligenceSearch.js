import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { escapeHtml } from "./renderHelpers.js";

const quickSearches = ["High Press", "Build Up", "Positive"];

export function renderClipIntelligenceSearch(intelligence, loading, { advanced = false } = {}) {
  const hasText = Boolean(intelligence.queryText?.trim());
  return `
    <form class="video-analysis-intelligence-query" role="search" aria-label="${advanced ? "Advanced analysis search" : "Clip Intelligence search"}" data-video-analysis-intelligence-search>
      <label class="video-analysis-intelligence-query__field">
        ${playerHeaderIcon("search")}
        <input type="search" aria-label="${advanced ? "Search analysis clips" : "Search clips"}" placeholder="Player, match or action" data-video-analysis-intelligence-query value="${escapeHtml(intelligence.queryText || "")}">
      </label>
      <button type="submit" class="is-primary" ${hasText && !loading ? "" : "disabled"}>Search</button>
      <button type="button" class="video-analysis-intelligence-query__clear" data-video-analysis-intelligence-action="clear"
        aria-label="Clear search" title="Clear search" ${hasText || intelligence.active ? "" : "disabled"}>${playerHeaderIcon("x")}</button>
    </form>
  `;
}

export function renderClipIntelligenceSearchContext(intelligence, loading, { quick = true } = {}) {
  if (quick && !intelligence.active && !intelligence.queryText?.trim() && !loading) {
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
