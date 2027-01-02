import {
  buildClipMatrix,
  clipAnalysisAxes,
  clipAnalysisMetrics,
  maxClipIntelligenceHandoff,
  resolveMatrixConfig,
} from "../services/clipAnalyticsService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { escapeHtml, optionList } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

function field(label, name, options, selected) {
  return `<label>${label}
    <select data-video-analysis-matrix-config="${name}">${optionList(options, selected, item => item.id, item => item.label)}</select>
    ${playerHeaderIcon("chevronDown")}
  </label>`;
}

function controls(model, presets) {
  return `<div class="fs-matrix-toolbar">
    <div class="fs-analysis-options fs-matrix-presets" role="group" aria-label="Matrix presets">
      ${presets.map(({ id, label }) => {
        const { rowAxis, columnAxis } = resolveMatrixConfig(id);
        const active = rowAxis === model.rowAxisId && columnAxis === model.columnAxisId;
        return `<button type="button" data-video-analysis-matrix="${id}" aria-pressed="${active}">${label}</button>`;
      }).join("")}
    </div>
    <div class="fs-matrix-fields">
      ${field("Rows", "rowAxis", clipAnalysisAxes, model.rowAxisId)}
      <button type="button" data-matrix-action="swap" title="Swap rows and columns" aria-label="Swap rows and columns">
        ${playerHeaderIcon("arrowLeftRight")}
      </button>
      ${field("Columns", "columnAxis", clipAnalysisAxes, model.columnAxisId)}
      ${field("Metric", "metric", clipAnalysisMetrics, model.metric)}
    </div>
  </div>`;
}

function summary(model, matrix) {
  const { selection: stats, situationCount, total, hasMissing, includeMissing } = model;
  const selected = [matrix.selectedRow, matrix.selectedColumn].filter(Boolean).join(" / ");
  const count = stats.situationCount;
  const scope = count === situationCount ? `${count} ${count === 1 ? "situation" : "situations"}`
    : `${count} of ${situationCount} situations`;
  const action = stats.tagCount > maxClipIntelligenceHandoff ? `View first ${maxClipIntelligenceHandoff} clips`
    : selected ? "View selected clips" : total.count < situationCount ? "View clips" : "View all clips";
  return `<section class="video-analysis-intelligence-drilldown fs-analysis-totals" aria-label="Matrix drilldown">
    <div role="status">
      ${selected ? `<button type="button" data-matrix-action="clear" title="Clear selection" aria-label="Clear selection">
        ${escapeHtml(selected)} ${playerHeaderIcon("x")}
      </button>` : ""}
      <strong>${scope}</strong>
      ${count ? `<span>${stats.tagCount} ${stats.tagCount === 1 ? "tag" : "tags"}</span>
        <span>${formatVideoTime(stats.durationMs)} video</span>
        <span>${stats.matchCount} ${stats.matchCount === 1 ? "source" : "sources"}</span>` : ""}
      ${count > stats.outcomes.Neutral ? `<span>${Math.round(stats.positiveRate * 100)}% positive</span>` : ""}
    </div>
    <div>
      ${hasMissing ? `<label class="fs-matrix-missing"><input type="checkbox" data-video-analysis-matrix-config="includeMissing"
        ${includeMissing ? "checked" : ""}>Include missing tags</label>` : ""}
      ${count ? `<button type="button" data-video-analysis-intelligence-action="select-results">
        ${action} ${playerHeaderIcon("chevronRight")}
      </button>` : ""}
    </div>
  </section>`;
}

function formatMetric(cell, metric) {
  if (metric === "positiveRate") return `${Math.round(cell.value * 100)}%`;
  return metric === "count" ? String(cell.count) : formatVideoTime(cell.value);
}

function renderCell(cell, row, column, key, model, matrix) {
  if (!cell) return '<td class="fs-matrix-blank">&middot;</td>';
  const text = formatMetric(cell, model.metric);
  const selected = (matrix.selectedRow || "") === row && (matrix.selectedColumn || "") === column;
  const total = !row || !column;
  const label = total ? `${row || column}, total, ${text}` : `${row}, ${column}, ${text}`;
  return `<td><button type="button" class="video-analysis-matrix-cell ${total ? "is-total" : "has-value"}"
      data-video-analysis-matrix-cell="${key}" data-matrix-row="${escapeHtml(row)}" data-matrix-column="${escapeHtml(column)}"
      aria-label="${escapeHtml(label)}" aria-pressed="${selected}"
      style="--matrix-fill:${Math.round((cell.intensity || 0) * 100)}%">
    ${text}
  </button></td>`;
}

function table(model, matrix) {
  const { rows, columns, columnTotals, rowAxis, columnAxis, metric } = model;
  if (!rows.length) return `<p role="status" class="fs-matrix-empty">No clips tagged with both ${rowAxis} and ${columnAxis}.</p>`;
  const multi = columns.length > 1;
  const value = (cell, row, column, key) => renderCell(cell, row, column, key, model, matrix);
  return `<div class="video-analysis-intelligence-matrix-viewport" role="region" aria-label="Clip matrix" tabindex="0">
    <table class="video-analysis-matrix ${multi ? "" : "is-single"}" style="--matrix-columns:${columns.length}">
      <thead><tr>
        <th scope="col">${rowAxis} / ${columnAxis}</th>
        ${columns.map(column => `<th scope="col" class="${column === matrix.selectedColumn ? "is-selected" : ""}">${escapeHtml(column)}</th>`).join("")}
        ${multi ? '<th scope="col" class="fs-matrix-total">Total</th>' : ""}
      </tr></thead>
      <tbody>${rows.map(({ label, cells, total }, i) => `<tr>
        <th scope="row" class="video-analysis-matrix__row ${label === matrix.selectedRow ? "is-selected" : ""}">${escapeHtml(label)}</th>
        ${columns.map((column, j) => value(cells.get(column), label, column, `${i}-${j}`)).join("")}
        ${multi ? value(total, label, "", `${i}-total`) : ""}
      </tr>`).join("")}</tbody>
      ${rows.length > 1 ? `<tfoot><tr>
        <th scope="row">Total</th>
        ${multi ? columns.map((column, j) => value(columnTotals.get(column), "", column, `total-${j}`)).join("") : ""}
        <td>${formatMetric(model.total, metric)}</td>
      </tr></tfoot>` : ""}
    </table>
  </div>`;
}

export function renderCustomTable(results, matrix, loading, presets) {
  if (loading) return "";
  if (!results.length) return '<p class="video-analysis-intelligence-results__empty">No matching clips</p>';
  const model = buildClipMatrix(results, matrix);
  return `${controls(model, presets)}${summary(model, matrix)}${table(model, matrix)}`;
}
