import { escapeHtml as esc, timelineActorLabel, isInactiveIdpProfile, optionList } from "./idp-view-helpers.mjs";
import { availableFocusLevels, focusLevels } from "./domain/idp-focus-selection.mjs";
import { renderArchiveDetails } from "./idp-archive-details.mjs";
import { historyDay } from "./idp-history-feedback.mjs";

const types = { focus: "Focus", goal: "Goal", exercise: "Exercise" };
const filters = { all: "All", focus: "Focuses", goal: "Goals", exercise: "Exercises",
  observation: "Observations", review: "Reviews", reflection: "Reflections" };
const icons = {
  focus: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  goal: '<path d="M5 21V4q4-2 7 0t7 0v10q-4 2-7 0t-7 0"/>',
  exercise: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 5v14M2 9h3v6H2m20-6h-3v6h3"/><circle cx="12" cy="12" r="3"/>',
};
const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/New_York" });
const day = at => Number.isFinite(Date.parse(at)) ? date.format(new Date(at)) : "";

export function archiveEvents(archive) {
  return (archive?.events || []).filter(item => Number.isFinite(Date.parse(item.at))).map(({ kind, event, at, by, title }) => {
    const occurredOn = historyDay(new Date(at));
    return { kind, sortDate: occurredOn + "T" + at, milestone: {
      title: types[kind] + " " + event, occurredOn, createdAt: at, createdBy: by,
      archiveDetail: { label: types[kind], value: title },
    } };
  });
}

export function renderHistoryControls(state) {
  if (!state) return "";
  const choices = Object.keys(filters).filter(key => state.view !== "archive" || key === "all" || Object.hasOwn(types, key));
  const tab = (key, label) => `<button type="button" data-idp-history="view" data-value="${key}"
    aria-pressed="${state.view === key}">${label}</button>`;
  const count = state.status === "ready" ? `<span>${state.items.length}</span>` : "";
  return `<div class="idp-history-tools">
    <div class="idp-history-switch" role="group" aria-label="History view">
      ${tab("timeline", "Timeline")}
      ${tab("archive", icon('<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8M10 12h4"/>') + "Archived" + count)}
    </div>
    <label class="idp-history-filters">
      ${icon('<path d="M3 6h18M6 12h12m-9 6h6"/>')}
      <select data-idp-history-filter aria-label="Filter history" ${state.busy ? "disabled" : ""}>
        ${optionList(choices, state.filter, key => filters[key])}
      </select>
      ${icon('<path d="m6 9 6 6 6-6"/>')}
    </label>
  </div>
  ${state.notice ? `<p class="idp-archive-notice" role="status">${esc(state.notice)}</p>` : ""}
  ${state.error ? `<p class="idp-archive-warning" role="alert">${esc(state.error)}</p>` : ""}
  ${state.status === "unavailable" ? '<p class="idp-archive-warning">Archived records could not load. <button type="button" data-idp-history="retry">Try again</button></p>' : ""}`;
}

function renderItem(item, detail, options) {
  const state = options.archive;
  const { kind, id, title, focusLevel } = item;
  const canEdit = options.canEdit && !isInactiveIdpProfile(detail.profile);
  const showDelete = canEdit && state.canDelete && Object.hasOwn(types, kind);
  const showRestore = canEdit && state.canReactivate;
  const occupied = showRestore && kind === "focus" && !availableFocusLevels(detail).includes(focusLevel);
  const key = `data-record="${esc(id)}" data-kind="${esc(kind)}"`;
  const label = kind === "focus" ? focusLevels[focusLevel] || "Focus" : types[kind];
  const period = [day(item.createdAt), day(item.archivedAt)].filter(Boolean).join(" – ");
  const coach = item.archivedBy ? timelineActorLabel({ createdBy: item.archivedBy }, options) : "";
  return `<article class="idp-archive-row" aria-label="${esc(title)}">
    <div class="idp-archive-identity">
      ${icon(icons[kind])}
      <div><span>${esc([label, item.category].filter(Boolean).join(" · "))}</span>
        <h3>${esc(title)}</h3></div>
    </div>
    <div class="idp-archive-period">${esc(period)}
      <small>${coach ? "Archived by " + esc(coach) : "Archived"}</small>
    </div>
    ${showRestore || showDelete ? `<div class="idp-archive-actions">
      ${showRestore ? `<button type="button" class="idp-archive-restore" data-idp-history="reactivate" ${key}
        ${state.busy || occupied ? "disabled" : ""}>${icon('<path d="M4 4v6h6M4 10a8.5 8.5 0 1 1 1.2 7"/>')}Reactivate</button>` : ""}
      ${showDelete ? `<button type="button" class="idp-archive-delete" data-idp-history="delete" ${key}
        aria-label="Delete ${kind}" title="Delete ${kind}" ${state.busy ? "disabled" : ""}>
        ${icon('<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>')}<span>Delete</span></button>` : ""}
    </div>` : ""}
    ${occupied ? `<small class="idp-archive-conflict">${esc(label)} is in use. Move or archive the current focus first.</small>` : ""}
    <details class="idp-archive-record">
      <summary>View details</summary>
      ${renderArchiveDetails(item, detail, state.items, options)}
    </details>
  </article>`;
}

export function renderArchivedItems(detail, options) {
  const state = options.archive;
  if (state.status === "loading") return '<p class="idp-history-empty" role="status">Loading archive…</p>';
  if (state.status !== "ready") return "";
  const items = state.items.filter(item => state.filter === "all" || item.kind === state.filter);
  if (!items.length) {
    const type = state.filter === "all" ? "items" : filters[state.filter].toLowerCase();
    return `<p class="idp-history-empty">No archived ${type}.</p>`;
  }
  return `<section class="idp-archive-list" aria-label="Archived items" aria-busy="${Boolean(state.busy)}">
    ${items.map(item => renderItem(item, detail, options)).join("")}
  </section>`;
}
