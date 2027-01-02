import { resolveMatrixConfig } from "../services/clipAnalyticsService.js";

function matrixUpdate(current, target) {
  const { videoAnalysisMatrix: preset, videoAnalysisMatrixConfig: field, matrixAction } = target.dataset;
  const config = resolveMatrixConfig(current);
  const reset = { selectedRow: "", selectedColumn: "" };
  if (target.hasAttribute("data-video-analysis-matrix-cell")) {
    const { matrixRow: selectedRow, matrixColumn: selectedColumn } = target.dataset;
    const same = current.selectedRow === selectedRow && current.selectedColumn === selectedColumn;
    return { ...current, ...(same ? reset : { selectedRow, selectedColumn }) };
  }
  if (matrixAction === "clear") return { ...current, ...reset };
  if (matrixAction === "swap") {
    return {
      ...current, mode: "custom", rowAxis: config.columnAxis, columnAxis: config.rowAxis,
      selectedRow: current.selectedColumn, selectedColumn: current.selectedRow,
    };
  }
  if (field === "metric") return { ...current, metric: target.value };
  if (field === "includeMissing") return { ...current, includeMissing: target.checked, ...reset };
  if (preset) {
    const { rowAxis, columnAxis } = resolveMatrixConfig(preset);
    return { mode: preset, rowAxis, columnAxis, metric: config.metric, ...reset };
  }
  if (field !== "rowAxis" && field !== "columnAxis") return current;
  const next = { rowAxis: config.rowAxis, columnAxis: config.columnAxis, [field]: target.value };
  if (next.rowAxis === next.columnAxis) {
    const other = field === "rowAxis" ? "columnAxis" : "rowAxis";
    next[other] = config[field];
  }
  return { mode: "custom", ...next, metric: config.metric, ...reset };
}

export function updateClipMatrix(run, target) {
  if (!run) return;
  const doc = target.ownerDocument;
  const viewport = ".video-analysis-intelligence-matrix-viewport";
  const previous = doc.querySelector(viewport);
  const scroll = { left: previous?.scrollLeft || 0, top: previous?.scrollTop || 0 };
  const { videoAnalysisMatrixConfig: field, matrixAction, videoAnalysisMatrix: preset } = target.dataset;
  run.store.update(state => ({ ...state, matrix: matrixUpdate(state.matrix || {}, target) }));

  // The workspace repaints synchronously. Keep a wide table in place while drilling down.
  const next = doc.querySelector(viewport);
  if (!preset && matrixAction !== "swap" && (!field || field === "metric")) next?.scrollTo(scroll);
  const control = field ? `[data-video-analysis-matrix-config="${field}"]`
    : preset ? `[data-video-analysis-matrix="${preset}"]`
      : matrixAction === "swap" ? '[data-matrix-action="swap"]' : "";
  const cell = target.dataset.videoAnalysisMatrixCell;
  const focus = control ? doc.querySelector(control) : cell ? next?.querySelector(`[data-video-analysis-matrix-cell="${cell}"]`) : next;
  focus?.focus({ preventScroll: true });
}
