import {
  buildClipMatrix,
  buildMatrixDrilldown,
  buildSituationBreakdown,
  clipAnalysisAxes,
  clipAnalysisMetrics,
  clipIntelligenceResultsInBrowseOrder,
  defaultBreakdownAxis,
  maxClipIntelligenceHandoff,
} from "../services/clipAnalyticsService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { escapeHtml, optionList } from "./renderHelpers.js";
import { renderClipSavedSearches } from "./ClipSavedSearches.js";
import { renderClipIntelligenceSearch, renderClipIntelligenceSearchContext } from "./ClipIntelligenceSearch.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

const matrixModes = Object.freeze([
  { id: "phase-outcome", label: "Phase x Outcome" },
  { id: "mg-principle-player", label: "Principle x Player" },
  { id: "mini-game-unit", label: "Principle x Unit" },
]);

function formatMetric(cell = null, metric = "count") {
  if (!cell?.count) return "";
  if (metric === "duration") return formatVideoTime(cell.durationMs);
  if (metric === "positiveRate") return `${Math.round(cell.value * 100)}%`;
  if (metric === "averageDuration") return formatVideoTime(cell.value);
  return String(cell.count);
}

function renderMatrixCell(rowLabel = "", column = "", cell = null, metric = "count", selected = false) {
  const intensity = Math.max(0, Math.min(1, Number(cell?.intensity || 0))).toFixed(3);
  return `
    <button type="button" class="video-analysis-matrix-cell${selected ? " is-active" : ""}${cell?.count ? " has-value" : ""}"
      style="--matrix-intensity:${intensity}"
      aria-label="${escapeHtml(`${rowLabel}, ${column}, ${formatMetric(cell, metric) || "no clips"}`)}"
      data-video-analysis-matrix-cell="${escapeHtml(rowLabel)}|${escapeHtml(column)}">
      ${escapeHtml(formatMetric(cell, metric))}
    </button>
  `;
}

function renderMatrixControls(matrix = {}) {
  return `
    <div class="video-analysis-intelligence-matrix-controls">
      <label><span>Rows</span><select data-video-analysis-matrix-config="rowAxis">${optionList(clipAnalysisAxes, matrix.rowAxis || "phase", (axis) => axis.id, (axis) => axis.label)}</select></label>
      <label><span>Columns</span><select data-video-analysis-matrix-config="columnAxis">${optionList(clipAnalysisAxes, matrix.columnAxis || "outcome", (axis) => axis.id, (axis) => axis.label)}</select></label>
      <label><span>Metric</span><select data-video-analysis-matrix-config="metric">${optionList(clipAnalysisMetrics, matrix.metric || "count", (metric) => metric.id, (metric) => metric.label)}</select></label>
    </div>
  `;
}

function renderMatrix(model = {}, matrix = {}) {
  if (!model.rows.length || !model.columns.length) {
    return `<div class="video-analysis-intelligence-empty"><strong>No matrix values</strong></div>`;
  }
  return `
    <div class="video-analysis-intelligence-matrix-viewport" role="region" aria-label="Clip matrix" tabindex="0">
    <div class="video-analysis-matrix" style="--matrix-columns:${Math.max(1, model.columns.length)}">
      <div class="video-analysis-matrix__corner">${escapeHtml(`${model.rowAxis} / ${model.columnAxis}`)}</div>
      ${model.columns.map((column) => `<div class="video-analysis-matrix__column" title="${escapeHtml(column)}">${escapeHtml(column)}</div>`).join("")}
      ${model.rows.map((row) => `
        <div class="video-analysis-matrix__row" title="${escapeHtml(row.label)}">${escapeHtml(row.label)}</div>
        ${model.columns.map((column) => renderMatrixCell(
          row.label,
          column,
          row.cells.get(column),
          model.metric,
          matrix.selectedRow === row.label && matrix.selectedColumn === column,
        )).join("")}
      `).join("")}
    </div>
    </div>
  `;
}

function renderOutcomeBars(metrics = {}) {
  const outcomes = [
    { label: "Positive", count: metrics.outcomes?.Positive || 0, className: "is-positive" },
    { label: "Development", count: metrics.outcomes?.Development || 0, className: "is-development" },
    { label: "Neutral", count: metrics.outcomes?.Neutral || 0, className: "is-neutral" },
    ...(metrics.outcomes?.Mixed ? [{ label: "Mixed", count: metrics.outcomes.Mixed, className: "is-neutral" }] : []),
  ];
  const maximum = Math.max(1, ...outcomes.map((entry) => entry.count));
  return outcomes.map((entry) => `
    <div class="video-analysis-intelligence-bar ${entry.className}">
      <span>${escapeHtml(entry.label)}</span>
      <i><b style="--bar-size:${Math.round((entry.count / maximum) * 100)}%"></b></i>
      <strong>${entry.count}</strong>
    </div>
  `).join("");
}

function renderDrilldown(drilldown = {}) {
  return `
    <section class="video-analysis-intelligence-drilldown" aria-label="Matrix drilldown">
      <header>
        <div><p class="video-analysis-kicker">${drilldown.matchCount} ${drilldown.matchCount === 1 ? "source" : "sources"}</p><strong>${escapeHtml(drilldown.title)}</strong></div>
        <div>
          <span><strong>${drilldown.situationCount}</strong><small>Situations</small></span>
          <span><strong>${drilldown.tagCount}</strong><small>Tags</small></span>
          <span><strong>${escapeHtml(formatVideoTime(drilldown.durationMs))}</strong><small>Video time</small></span>
          <span><strong>${Math.round(drilldown.positiveRate * 100)}%</strong><small>Positive</small></span>
        </div>
      </header>
      <div class="video-analysis-intelligence-bars">${renderOutcomeBars(drilldown)}</div>
    </section>
  `;
}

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

function renderCustomTable(results, matrix, loading) {
  const drilldown = buildMatrixDrilldown(results, matrix);
  return `
    <div class="video-analysis-intelligence-modebar">
      <div class="video-analysis-mode-toggle" role="group" aria-label="Matrix presets">
        ${matrixModes.map((mode) => `<button type="button" class="${matrix.mode === mode.id ? "is-active" : ""}" data-video-analysis-matrix="${mode.id}">${escapeHtml(mode.label)}</button>`).join("")}
      </div>
      ${renderMatrixControls(matrix)}
    </div>
    ${renderMatrix(buildClipMatrix(results, matrix), matrix)}
    ${renderDrilldown(drilldown)}
    <div class="video-analysis-intelligence-advanced__commands">
      <button type="button" data-video-analysis-intelligence-action="select-results" ${drilldown.clipCount && !loading ? "" : "disabled"}>
        ${matrix.selectedRow ? "View selected clips" : "View all clips"}
      </button>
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
        ${view === "table" ? renderCustomTable(results, state.matrix || {}, loading)
          : renderOverview(results, intelligence.breakdownAxis || defaultBreakdownAxis)}
        ${searches ? `<div class="video-analysis-intelligence-actions">${searches}</div>` : ""}
      </div>
  `;
}
