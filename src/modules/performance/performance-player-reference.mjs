import { formatLoad, loadMetrics } from "./performance-load-plan.mjs";
import { dateLabel } from "./performance-overview.mjs";

// Keep history out of the plan and patch only read-only cells. A slow response
// must never replace the form or interfere with unsaved player edits.
export function createPlayerReference(read) {
  let entry;
  let host;

  function reset() {
    entry?.request.abort();
    entry = null;
    host = null;
  }

  function show() {
    if (!host?.isConnected) return;
    const { history, error } = entry;
    const note = host.querySelector("[data-pr-reference-note]");
    if (!history || history.status !== "ready") {
      note.textContent = error ? "GPS baseline unavailable. Showing saved references."
        : history ? "GPS history not connected. Showing saved references." : "Checking GPS history…";
      return;
    }
    for (const metric of loadMetrics) {
      const cell = host.querySelector(`[data-pr-reference-key="${metric.key}"]`);
      if (cell) for (const type of ["training","recovery","match"]) {
        const stat = history.byType?.[type]?.[metric.key];
        if (stat?.count >= history.minimumSessions && Number.isFinite(stat.average) && stat.average >= 0) {
          cell.dataset[type] = String(stat.average);
          cell.dataset[type+"Count"] = String(stat.count);
        }
      }
      const value = history.metrics[metric.key];
      if (!cell || !Number.isSafeInteger(value?.count) || value.count < history.minimumSessions
        || !Number.isFinite(value.average) || value.average < 0) continue;
      const source = cell.ownerDocument.createElement("small");
      source.textContent = `GPS history · ${value.count} sessions`;
      cell.textContent = `${formatLoad(value.average, metric)} ${metric.unit} `;
      cell.append(source);
      cell.dataset.prValue = String(value.average);
    }
    host.dispatchEvent(new Event("pr-reference-ready"));
    if (history.byType && !host.querySelector("[data-pr-split]")) {
      const detail = host.ownerDocument.createElement("details");
      detail.dataset.prSplit = "";
      const title = host.ownerDocument.createElement("summary");
      title.textContent = "Training, recovery and match references";
      detail.append(title);
      for (const [type,label] of [["training","Training"],["recovery","Recovery"],["match","Match"]]) {
        const line = host.ownerDocument.createElement("p");
        line.textContent = label+" · "+loadMetrics.map(metric => {
          const stat = history.byType[type]?.[metric.key];
          const result = stat?.count >= history.minimumSessions && Number.isFinite(stat.average)
            ? formatLoad(stat.average,metric)+" "+metric.unit : "—";
          return metric.short+" "+result+" ("+(stat?.count || 0)+")";
        }).join(" · ");
        detail.append(line);
      }
      const hint = host.ownerDocument.createElement("small");
      hint.textContent = "Session averages · counts in brackets. Includes partial appearances. Compare similar participation minutes.";
      detail.append(hint);
      host.append(detail);
    }
    note.textContent = `Per session · ${dateLabel(history.from)} – ${dateLabel(history.through)}. Overview uses player values, then all GPS sessions (${history.minimumSessions}+), position and team. Session targets use separate references by activity type.`;
  }

  function mount(container, week) {
    const id = container?.dataset.prReferencePlayer;
    if (!id || !week) return reset();
    if (entry?.week === week && entry.id === id) {
      host = container;
      show();
      return;
    }
    reset();
    host = container;
    const request = new AbortController();
    entry = { id, week, request };
    show();
    const finish = history => {
      if (request.signal.aborted) return;
      entry.history = history;
      entry.error = !history;
      show();
    };
    read(week, id, request.signal).then(finish, () => finish(null));
  }
  return { mount, reset };
}
