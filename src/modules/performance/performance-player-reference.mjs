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
      const value = history.metrics[metric.key];
      if (!cell || !Number.isSafeInteger(value?.count) || value.count < history.minimumSessions
        || !Number.isFinite(value.average) || value.average < 0) continue;
      const source = cell.ownerDocument.createElement("small");
      source.textContent = `GPS history · ${value.count} sessions`;
      cell.textContent = `${formatLoad(value.average, metric)} ${metric.unit} `;
      cell.append(source);
    }
    note.textContent = `Per session · ${dateLabel(history.from)} – ${dateLabel(history.through)}. Saved player values take priority, then GPS history (${history.minimumSessions}+ sessions), position and team.`;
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
