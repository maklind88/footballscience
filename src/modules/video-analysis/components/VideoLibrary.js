import { buildVideoLibraryItems, filterVideoLibraryItems, isIdpSession, isVideoCalendarItem, normalizeLibraryMatch } from "../services/videoLibraryService.js";
import { addMonths, calendarMonthDates, calendarMonthNames, calendarWeekdays, currentIsoDate, formatDate, isoMonth } from "../services/videoCalendarDates.js";
import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { renderVideoLibraryDatePicker } from "./VideoLibraryDatePicker.js";

const resultDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const SEARCH_RESULT_LIMIT = 24;

function eventTypeLabel(type = "") {
  return String(type || "").toLowerCase() === "match" ? "Match" : "Training";
}

function itemStatus(item = {}) {
  if (!item.hasVideo) return { key: "missing", label: "Needs video", tone: "warning" };
  if (Number(item.clipCount || 0) > 0) return { key: "analysis", label: `${item.clipCount} clips`, tone: "success" };
  return { key: "ready", label: "Ready to analyse", tone: "ready" };
}

function renderScheduleOptions(candidates = [], selectedId = "") {
  const options = candidates
    .map((candidate) => `
      <option value="${escapeHtml(candidate.scheduleEventId)}" ${candidate.scheduleEventId === selectedId ? "selected" : ""}>
        ${escapeHtml(`${formatDate(candidate.matchDate)} - ${eventTypeLabel(candidate.eventType)} - ${candidate.title}`)}
      </option>
    `)
    .join("");
  return `<option value="">No schedule day</option>${options}`;
}

export function renderLibraryDayLink(state, matchId) {
  const match = state.library?.matches?.find((item) => String(item.id) === matchId);
  if (!state.canEdit || !match) return "";
  const item = normalizeLibraryMatch(match);
  const isSaving = state.library?.savingLinkId === item.id;
  const scheduleOptions = renderScheduleOptions(state.library?.scheduleCandidates || [], item.scheduleEventId);
  return `
    <div class="video-analysis-library-row__controls" aria-label="Saved day link">
      <label>
        <span>Schedule</span>
        <select data-video-analysis-link-schedule="${escapeHtml(item.id)}" ${isSaving ? "disabled" : ""}>
          ${scheduleOptions}
        </select>
      </label>
      <label>
        <span>Date</span>
        <input type="date" value="${escapeHtml(item.matchDate)}" data-video-analysis-link-date="${escapeHtml(item.id)}" ${isSaving ? "disabled" : ""}>
      </label>
      <label>
        <span>Type</span>
        <select data-video-analysis-link-type="${escapeHtml(item.id)}" ${isSaving ? "disabled" : ""}>
          <option value="match" ${item.eventType === "match" ? "selected" : ""}>Match</option>
          <option value="training" ${item.eventType === "training" ? "selected" : ""}>Training</option>
        </select>
      </label>
      ${isSaving ? '<span class="video-analysis-library-row__saving" role="status">Saving day link</span>' : ""}
    </div>
  `;
}

function renderCalendarEvent(item = {}) {
  const status = itemStatus(item);
  return `
    <button
      type="button"
      class="video-analysis-calendar-event is-${escapeHtml(status.tone)}"
      data-video-analysis-open-library-item="${escapeHtml(item.key)}"
      title="${escapeHtml(item.title)}"
    >
      <span>${escapeHtml(item.title)}</span>
      <small>${escapeHtml(status.label)}</small>
    </button>
  `;
}

function renderCalendarDay(date, items, isSelected, canEdit) {
  const day = Number(String(date).slice(-2)) || "";
  const isToday = date === currentIsoDate();
  const addLabel = "Add IDP session on " + formatDate(date);
  return `
    <div class="video-analysis-calendar-day${items.length ? " has-items" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}" aria-label="${escapeHtml(`${isSelected ? "Selected date, " : ""}${isToday ? "Today, " : ""}${formatDate(date)}`)}">
      ${canEdit ? `<button type="button" class="video-analysis-calendar-day__number" data-add-idp-date="${date}" aria-label="${addLabel}" title="${addLabel}" aria-haspopup="dialog">${day}</button>`
        : `<span class="video-analysis-calendar-day__number">${day}</span>`}
      ${items.map(renderCalendarEvent).join("")}
    </div>
  `;
}

function renderCalendarOverview(allItems, visibleItems, state) {
  const filters = state.library?.filters || {};
  const todayMonth = isoMonth(currentIsoDate());
  const month = isoMonth(filters.calendarMonth) || todayMonth;
  const [year, monthNumber] = month.split("-");
  const previousMonth = addMonths(month, -1);
  const nextMonth = addMonths(month, 1);
  const itemsByDate = new Map();
  for (const item of allItems) {
    if (isoMonth(item.matchDate) !== month || !isVideoCalendarItem(item)) continue;
    const list = itemsByDate.get(item.matchDate) || [];
    list.push(item);
    itemsByDate.set(item.matchDate, list);
  }
  return `
    <section class="video-analysis-calendar-overview" aria-label="Video calendar overview">
      <div class="video-analysis-calendar-overview__header">
        <div class="fs-calendar-heading">
          <div>
            <p class="video-analysis-kicker">Video calendar</p>
            <h2>${escapeHtml(`${calendarMonthNames[Number(monthNumber) - 1].slice(0, 3)} ${year}`)}</h2>
          </div>
        </div>
        ${renderLibrarySearch(filters, visibleItems, state)}
        <div class="video-analysis-calendar-actions" role="group" aria-label="Calendar navigation">
          ${renderVideoLibraryDatePicker(month, filters.date)}
          <button type="button" data-video-analysis-calendar-month="${escapeHtml(previousMonth)}" aria-label="Previous month">
            <span aria-hidden="true">&#8249;</span>
          </button>
          <button type="button" data-video-analysis-calendar-month="${escapeHtml(todayMonth)}">Today</button>
          <button type="button" data-video-analysis-calendar-month="${escapeHtml(nextMonth)}" aria-label="Next month">
            <span aria-hidden="true">&#8250;</span>
          </button>
        </div>
      </div>
      <div class="video-analysis-calendar-weekdays" aria-hidden="true">
        ${calendarWeekdays.map((day) => `<span>${day}</span>`).join("")}
      </div>
      <div class="video-analysis-calendar-month" role="list">
        ${calendarMonthDates(month).map((date) => date
          ? renderCalendarDay(date, itemsByDate.get(date) || [], date === filters.date, state.canEdit)
          : `<div class="video-analysis-calendar-day is-empty" aria-hidden="true"></div>`).join("")}
      </div>
    </section>
  `;
}

function renderLibrarySearch(filters, visibleItems, state) {
  return `
    <section class="video-analysis-library-search" data-video-library-search aria-label="Search videos and match days">
      <div class="video-analysis-library-search__query">
        ${playerHeaderIcon("search")}
        <input
          type="search"
          placeholder="Team, date or video"
          value="${escapeHtml(filters.search || "")}"
          data-video-analysis-library-filter="search"
          aria-label="Search day, video, match, team or date"
          aria-controls="video-library-search-results"
        >
      </div>
      ${renderSearchResults(visibleItems, filters.type, state)}
    </section>
  `;
}

function renderLibraryRow(item = {}, state = {}) {
  const canLink = item.kind === "match" && state.canEdit && !isIdpSession(item.match);
  const status = itemStatus(item);
  const date = new Date(`${item.matchDate}T00:00:00Z`);
  const type = eventTypeLabel(item.eventType);
  const scheduledName = item.schedule?.opponent || item.schedule?.title;
  const showName = scheduledName && scheduledName !== type && !item.title.includes(scheduledName);
  const meta = [type, showName && scheduledName, item.location || item.venue].filter(Boolean).map(escapeHtml).join(" &middot; ");
  return `
    <article class="video-analysis-library-row${canLink ? " can-link" : ""}">
      <button type="button" class="video-analysis-library-row__main" data-video-analysis-open-library-item="${escapeHtml(item.key)}">
        <span class="video-analysis-library-row__date">${Number.isNaN(date.getTime()) ? "No date" : escapeHtml(resultDate.format(date))}</span>
        <span class="video-analysis-library-row__body">
          <strong>${escapeHtml(item.title)}</strong>
          <small>${meta}</small>
        </span>
        <span class="video-analysis-library-row__status is-${status.tone}">${escapeHtml(status.label)}</span>
        ${playerHeaderIcon("chevronRight")}
      </button>
      ${canLink ? `<details class="video-analysis-library-row__link" data-video-library-day-link="${escapeHtml(item.id)}">
        <summary aria-label="Edit day link for ${escapeHtml(item.title)}" title="Edit day link">${playerHeaderIcon("link")}</summary>
        <div data-video-library-day-link-fields></div>
      </details>` : ""}
    </article>
  `;
}

function renderSearchResults(items, type, state) {
  const displayed = items.slice(0, state.library?.searchLimit || SEARCH_RESULT_LIMIT);
  const count = displayed.length < items.length ? `${displayed.length} of ${items.length}` : String(items.length);
  return `<section id="video-library-search-results" class="video-analysis-library-archive" aria-label="Search results" hidden>
    <header class="video-analysis-library-archive__header">
      <h3>Matches &amp; training</h3>
      <span role="status">${count} ${items.length === 1 ? "result" : "results"}</span>
      <button type="button" data-video-library-search-close aria-label="Close search results" title="Close search results">${playerHeaderIcon("x")}</button>
    </header>
    <div class="video-analysis-library-search__filters">
      <select data-video-analysis-library-filter="type" aria-label="Filter by type">
        <option value="all" ${!type || type === "all" ? "selected" : ""}>All types</option>
        <option value="match" ${type === "match" ? "selected" : ""}>Matches</option>
        <option value="training" ${type === "training" ? "selected" : ""}>Training</option>
      </select>
      <button type="button" data-video-analysis-library-refresh aria-label="Refresh" title="Refresh">${playerHeaderIcon("refreshCw")}</button>
    </div>
    <div class="video-analysis-library__list">
      ${displayed.length ? displayed.map((item) => renderLibraryRow(item, state)).join("") : '<p class="video-analysis-library-archive__empty">No matches or training sessions found.</p>'}
      ${displayed.length < items.length ? `<button type="button" data-video-library-more="${displayed.length + SEARCH_RESULT_LIMIT}">Show more</button>` : ""}
    </div>
  </section>`;
}

export function renderVideoLibrary(state = {}) {
  const library = state.library || {};
  const allItems = buildVideoLibraryItems(state);
  const visibleItems = filterVideoLibraryItems(allItems, library.filters || {});
  return `
    <section class="video-analysis-library" data-video-analysis-library>
      ${renderCalendarOverview(allItems, visibleItems, state)}
    </section>
  `;
}
