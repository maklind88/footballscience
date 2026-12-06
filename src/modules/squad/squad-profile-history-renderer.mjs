const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;
const sources = [
  ["all", "All activity"],
  ["squad", "Squad Room"],
  ["medical", "Medical"],
  ["idp", "IDP"],
  ["player-app", "Player App"],
];
const sourceByModule = new Map([
  ["Medical", "medical"], ["IDP", "idp"], ["Player App", "player-app"],
]);

function groupByDay(entries) {
  const days = new Map();
  for (const entry of entries) {
    const dateOnly = dateOnlyPattern.test(entry.createdAt);
    const date = new Date(dateOnly ? `${entry.createdAt}T00:00:00` : entry.createdAt);
    const hasDate = Number.isFinite(date.getTime());
    const key = hasDate
      ? [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-")
      : "";
    if (!days.has(key)) days.set(key, { key, label: hasDate ? dayFormat.format(date) : "Unknown date", events: [] });
    days.get(key).events.push({ entry, time: hasDate && !dateOnly ? timeFormat.format(date) : "" });
  }
  return [...days.values()].sort((first, second) => second.key.localeCompare(first.key));
}

const getSource = (entry) => sourceByModule.get(entry.module) || "squad";

function renderDetails(details, escapeHtml) {
  return `<dl class="squad-history-details">
    ${details.map(({ label, value }) => `<div${label === "Coach note" ? ' class="squad-history-detail-note"' : ""}>
      <dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>
    </div>`).join("")}
  </dl>`;
}

function renderEvent({ entry, time, hidden }, escapeHtml) {
  const details = entry.details.slice(0, 8);
  const source = getSource(entry);
  const summary = entry.summary || details.map(({ label }) => label).join(" · ");
  const archived = entry.typeLabel.startsWith("archived ");
  const heading = `
    <span class="squad-history-event-copy">
      <strong>${escapeHtml(entry.title)}</strong>
      ${summary ? `<span class="squad-history-summary-text">${escapeHtml(summary)}</span>` : ""}
      <span class="squad-history-event-meta">
        <span class="squad-history-source">${escapeHtml(entry.module)}</span>
        ${archived ? '<span class="squad-history-archived">Archived</span>' : ""}
        <span>${escapeHtml(entry.actor)}</span>
      </span>
    </span>`;
  return `<li class="squad-history-event" data-squad-history-source="${source}" data-squad-history-event="${escapeHtml(`${source}:${entry.id}`)}"${hidden ? " hidden" : ""}>
    ${time ? `<time class="squad-history-event-time" datetime="${escapeHtml(entry.createdAt)}">${escapeHtml(time)}</time>` : ""}
    ${details.length ? `<details class="squad-history-disclosure">
      <summary class="squad-history-event-summary">${heading}<span class="squad-history-chevron" aria-hidden="true"></span></summary>
      ${renderDetails(details, escapeHtml)}
    </details>` : `<div class="squad-history-event-summary">${heading}</div>`}
  </li>`;
}

function limitDaysBySource(entries, limit) {
  let count = 0;
  const sourceCounts = new Map();
  return groupByDay(entries).map((day) => {
    const events = [];
    for (const event of day.events) {
      const source = getSource(event.entry);
      const sourceCount = (sourceCounts.get(source) || 0) + 1;
      sourceCounts.set(source, sourceCount);
      if (sourceCount <= limit) events.push({ ...event, hidden: count >= limit });
      count += 1;
    }
    return { ...day, events };
  }).filter(({ events }) => events.length);
}

export function renderSquadPlayerHistory({ name, entries, limit = 80, loading, failedSources = [], limitedFeedback, feedbackUnavailable, hasOlderActivity, escapeHtml }) {
  const availableSources = new Set(entries.map(getSource));
  const hasMultipleSources = availableSources.size > 1;
  const days = limitDaysBySource(entries, limit);
  return `<article class="squad-profile-section squad-profile-information squad-profile-history" data-squad-history-limit="${limit}"${loading ? ' aria-busy="true"' : ""}>
    <header class="squad-history-head">
      <h2 class="squad-profile-information-title">Player Work History</h2>
      ${hasMultipleSources ? `<div class="squad-history-filters" role="group" aria-label="Filter history by source">
        ${sources.filter(([key]) => key === "all" || availableSources.has(key)).map(([key, label]) => `<button type="button" data-squad-history-filter="${key}" aria-pressed="${key === "all"}">${label}</button>`).join("")}
      </div>` : ""}
    </header>
    ${entries.length ? `<ol class="squad-history-timeline" role="list" aria-label="History for ${escapeHtml(name)}">
      ${days.map(({ key, label, events }) => `<li class="squad-history-day" data-squad-history-day${events.every((event) => event.hidden) ? " hidden" : ""}>
        <h3>${key ? `<time datetime="${key}">${escapeHtml(label)}</time>` : label}</h3>
        <ul class="squad-history-events" role="list">
          ${events.map((event) => renderEvent(event, escapeHtml)).join("")}
        </ul>
      </li>`).join("")}
    </ol>` : loading ? "" : '<p class="squad-change-empty">No player work has been recorded yet.</p>'}
    ${loading || failedSources.length || hasOlderActivity || limitedFeedback || feedbackUnavailable ? `<footer class="squad-history-footer">
      ${loading ? '<span role="status">Loading activity…</span>' : ""}
      ${failedSources.length && !loading ? `<span role="status">Some history is unavailable (${escapeHtml(failedSources.join(", "))}).</span>
        <button type="button" data-squad-history-retry>Retry</button>` : ""}
      ${hasOlderActivity ? `<button type="button" data-squad-history-more${loading ? " disabled" : ""}>Load older activity</button>` : ""}
      ${limitedFeedback ? "<span>Player App feedback is limited to the most recent 50 submissions.</span>" : ""}
      ${feedbackUnavailable ? '<span role="status">Player App feedback is temporarily unavailable.</span>' : ""}
    </footer>` : ""}
  </article>`;
}

export function handleSquadHistoryFilter(event) {
  const button = event.target.closest("[data-squad-history-filter]");
  const panel = button?.closest(".squad-profile-history");
  if (!panel) return false;
  setSquadHistoryFilter(panel, button.dataset.squadHistoryFilter);
  return true;
}

function setSquadHistoryFilter(panel, source) {
  const filters = Array.from(panel.querySelectorAll("[data-squad-history-filter]"));
  if (!filters.some((filter) => filter.dataset.squadHistoryFilter === source)) source = "all";
  for (const filter of filters) {
    filter.setAttribute("aria-pressed", String(filter.dataset.squadHistoryFilter === source));
  }
  const limit = Number(panel.dataset.squadHistoryLimit);
  let shown = 0;
  for (const day of panel.querySelectorAll("[data-squad-history-day]")) {
    let hasVisibleEvents = false;
    for (const row of day.querySelectorAll("[data-squad-history-source]")) {
      const matches = source === "all" || row.dataset.squadHistorySource === source;
      row.hidden = !matches || shown >= limit;
      if (!row.hidden) shown += 1;
      hasVisibleEvents ||= !row.hidden;
    }
    day.hidden = !hasVisibleEvents;
  }
}

export function replaceSquadHistoryPanel(panel, markup) {
  const documentRef = panel.ownerDocument;
  const filter = panel.querySelector('[data-squad-history-filter][aria-pressed="true"]');
  const opened = new Set(Array.from(panel.querySelectorAll("[data-squad-history-event] details[open]"),
    (disclosure) => disclosure.closest("[data-squad-history-event]").dataset.squadHistoryEvent));
  const active = documentRef.activeElement;
  const focusInHistory = panel.contains(active);
  const focusedEvent = focusInHistory && active.closest("[data-squad-history-event]")?.dataset.squadHistoryEvent;
  const focusedFilter = focusInHistory && active.dataset.squadHistoryFilter;
  const focusedAction = focusInHistory && ["more", "retry"].find((action) => active.hasAttribute(`data-squad-history-${action}`));
  const modalBody = panel.closest(".squad-profile-modal-body");
  const scrollTop = modalBody?.scrollTop;
  const template = documentRef.createElement("template");
  template.innerHTML = markup;
  const next = template.content.firstElementChild;
  panel.replaceWith(next);
  setSquadHistoryFilter(next, filter?.dataset.squadHistoryFilter || "all");
  let focusTarget;
  for (const event of next.querySelectorAll("[data-squad-history-event]")) {
    const disclosure = event.querySelector("details");
    if (disclosure && opened.has(event.dataset.squadHistoryEvent)) disclosure.open = true;
    if (focusedEvent && event.dataset.squadHistoryEvent === focusedEvent) focusTarget = event.querySelector("summary");
  }
  if (focusedFilter) {
    focusTarget = Array.from(next.querySelectorAll("[data-squad-history-filter]"))
      .find((button) => button.dataset.squadHistoryFilter === focusedFilter);
  }
  if (focusedAction) focusTarget = next.querySelector(`[data-squad-history-${focusedAction}]:not([disabled])`);
  if (focusInHistory) {
    focusTarget ||= next.closest("[role=dialog]")?.querySelector('[data-player-profile-tab="history"]');
    focusTarget?.focus({ preventScroll: true });
  }
  if (modalBody) modalBody.scrollTop = scrollTop;
  return next;
}
