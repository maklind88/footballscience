import {
  buildSituationBreakdown,
  clipAnalysisAxes,
  clipIntelligenceResultsInBrowseOrder,
  defaultBreakdownAxis,
  maxClipIntelligenceHandoff,
} from "../services/clipAnalyticsService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { escapeHtml } from "./renderHelpers.js";
import { renderCustomTable } from "./ClipAnalysisMatrix.js";
import { renderClipSavedSearches } from "./ClipSavedSearches.js";
import { renderClipIntelligenceSearch, renderClipIntelligenceSearchContext } from "./ClipIntelligenceSearch.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

const matrixModes = Object.freeze([
  { id: "phase-outcome", label: "Phase x Outcome" },
  { id: "mg-principle-player", label: "Principle x Player" },
  { id: "mini-game-unit", label: "Principle x Unit" },
]);

const views = [["overview", "Overview"], ["clips", "Clips"], ["table", "Custom table"]];
const breakdownAxes = ["phase", "subPhase", "player", "miniGamePrinciple", "outcome"]
  .map(id => [id, clipAnalysisAxes.find(axis => axis.id === id).label]);

function choices(label, action, entries, selected) {
  return `<div class="fs-analysis-options" role="group" aria-label="${label}">
    ${entries.map(([id, text]) => `<button type="button" data-video-analysis-intelligence-action="${action}"
      value="${id}" aria-pressed="${id === selected}">${text}</button>`).join("")}
  </div>`;
}

export function renderAnalysisViews(view, loading) {
  return `<div class="video-analysis-intelligence-advanced__tools">
    ${choices("Analysis view", "view", views, view)}
    <button type="button" class="video-analysis-clip-library-icon-button" data-video-analysis-intelligence-action="load"
      title="Refresh clips" aria-label="Refresh clips" ${loading ? "disabled" : ""}>${playerHeaderIcon("refreshCw")}</button>
  </div>`;
}

function renderOverview(results, axis) {
  if (!results.length) return '<p class="video-analysis-intelligence-results__empty">No matching clips</p>';
  const { situationCount, tagCount, durationMs, rows } = buildSituationBreakdown(results, axis);
  const viewLabel = results.length > maxClipIntelligenceHandoff ? `View first ${maxClipIntelligenceHandoff} clips` : "View all clips";
  return `
    <div class="fs-analysis-totals">
      <div role="status">
        <strong>${situationCount} ${situationCount === 1 ? "situation" : "situations"}</strong>
        <span>${tagCount} ${tagCount === 1 ? "tag" : "tags"}</span>
        <span>${formatVideoTime(durationMs)} video</span>
      </div>
      <button type="button" data-video-analysis-intelligence-action="open-results">${viewLabel}${playerHeaderIcon("chevronRight")}</button>
    </div>
    <div class="fs-analysis-by">
      <strong>Situations by</strong>
      ${choices("Situations by", "axis", breakdownAxes, axis)}
    </div>
    <div class="fs-analysis-rows">
      ${rows.map(({ label, rate, count }) => {
        const title = label === "Uncoded" ? (axis === "subPhase" ? "No sub-phase" : "No phase") : label;
        return `<button type="button" data-video-analysis-intelligence-action="breakdown" value="${escapeHtml(label)}"
            aria-label="${escapeHtml(title)}, ${count} ${count === 1 ? "situation" : "situations"}, view clips">
          <span>${escapeHtml(title)}</span>
          <i aria-hidden="true"><b style="width:${rate * 100}%"></b></i>
          <strong>${count}</strong>${playerHeaderIcon("chevronRight")}
        </button>`;
      }).join("")}
    </div>`;
}

export function renderClipIntelligenceAdvanced(state) {
  const intelligence = state.intelligence || {};
  const loading = intelligence.status === "loading";
  const view = intelligence.analysisView || "overview";
  if (loading && view === "overview") {
    return `${renderClipIntelligenceSearch(intelligence, true, { advanced: true })}
      <p class="video-analysis-intelligence-status" role="status">Loading analysis...</p>`;
  }
  const results = clipIntelligenceResultsInBrowseOrder(state);
  const canSave = !loading && intelligence.active && intelligence.queryText?.trim() === intelligence.interpretation?.text;
  const searches = renderClipSavedSearches(state.savedSearches || [], { analysis: true, canSave });
  return `
      ${renderClipIntelligenceSearch(intelligence, loading, { advanced: true })}
      ${renderClipIntelligenceSearchContext(intelligence, loading, { quick: false })}
      ${loading ? '<p class="video-analysis-intelligence-status" role="status">Loading analysis...</p>' : ""}
      ${intelligence.corpusTruncated ? '<p class="video-analysis-intelligence-status" role="status">Partial results: loaded tags only.</p>' : ""}
      <div class="video-analysis-intelligence-advanced">
        ${view === "table" ? renderCustomTable(results, state.matrix || {}, loading, matrixModes)
          : renderOverview(results, intelligence.breakdownAxis || defaultBreakdownAxis)}
        ${searches ? `<div class="video-analysis-intelligence-actions">${searches}</div>` : ""}
      </div>
  `;
}
