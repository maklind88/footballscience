const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;
const sources = [
  ["all", "All activity"],
  ["squad", "Squad Room"],
  ["medical", "Medical"],
];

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

const getSource = (entry) => entry.module === "Medical" ? "medical" : "squad";

function renderDetails(details, escapeHtml) {
  return `<dl class="squad-history-details">
    ${details.map(({ label, value }) => `<div${label === "Coach note" ? ' class="squad-history-detail-note"' : ""}>
      <dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>
    </div>`).join("")}
  </dl>`;
}

function renderEvent({ entry, time }, escapeHtml) {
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
  return `<li class="squad-history-event" data-squad-history-source="${source}">
    ${time ? `<time class="squad-history-event-time" datetime="${escapeHtml(entry.createdAt)}">${escapeHtml(time)}</time>` : ""}
    ${details.length ? `<details class="squad-history-disclosure">
      <summary class="squad-history-event-summary">${heading}<span class="squad-history-chevron" aria-hidden="true"></span></summary>
      ${renderDetails(details, escapeHtml)}
    </details>` : `<div class="squad-history-event-summary">${heading}</div>`}
  </li>`;
}

export function renderSquadPlayerHistory({ name, entries, escapeHtml }) {
  const hasMultipleSources = new Set(entries.map(getSource)).size > 1;
  return `<article class="squad-profile-section squad-profile-information squad-profile-history">
    <header class="squad-history-head">
      <h2 class="squad-profile-information-title">Player Work History</h2>
      ${hasMultipleSources ? `<div class="squad-history-filters" role="group" aria-label="Filter history by source">
        ${sources.map(([key, label]) => `<button type="button" data-squad-history-filter="${key}" aria-pressed="${key === "all"}">${label}</button>`).join("")}
      </div>` : ""}
    </header>
    ${entries.length ? `<ol class="squad-history-timeline" role="list" aria-label="History for ${escapeHtml(name)}">
      ${groupByDay(entries).map(({ key, label, events }) => `<li class="squad-history-day" data-squad-history-day>
        <h3>${key ? `<time datetime="${key}">${escapeHtml(label)}</time>` : label}</h3>
        <ul class="squad-history-events" role="list">
          ${events.map((event) => renderEvent(event, escapeHtml)).join("")}
        </ul>
      </li>`).join("")}
    </ol>` : '<p class="squad-change-empty">No player work has been recorded yet.</p>'}
  </article>`;
}

export function handleSquadHistoryFilter(event) {
  const button = event.target.closest("[data-squad-history-filter]");
  const panel = button?.closest(".squad-profile-history");
  if (!panel) return false;

  const source = button.dataset.squadHistoryFilter;
  for (const filter of panel.querySelectorAll("[data-squad-history-filter]")) {
    filter.setAttribute("aria-pressed", String(filter === button));
  }
  for (const day of panel.querySelectorAll("[data-squad-history-day]")) {
    let hasVisibleEvents = false;
    for (const row of day.querySelectorAll("[data-squad-history-source]")) {
      row.hidden = source !== "all" && row.dataset.squadHistorySource !== source;
      hasVisibleEvents ||= !row.hidden;
    }
    day.hidden = !hasVisibleEvents;
  }
  return true;
}
