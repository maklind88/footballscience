import {
  formatScheduleDateValue,
  parseScheduleDateValue,
  scheduleEventTypes,
  scheduleMainEventPriority,
} from "./schedule-state.mjs";
import { normalizeScheduleOtherColor, scheduleOtherColors } from "./events.mjs";
import { clampHomeSeasonDate, formatHomeDate, isDateInHomeSeason } from "../home/home-season-dates.mjs";

function defaultEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getMonthGridDates(year, monthIndex) {
  const firstDay = new Date(year, monthIndex, 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - mondayOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });
}

function getMainEvent(events = []) {
  return [...events].sort((first, second) => {
    const priorityDelta =
      (scheduleMainEventPriority[first.type] ?? 99) - (scheduleMainEventPriority[second.type] ?? 99);
    if (priorityDelta !== 0) {
      return priorityDelta;
    }
    return `${first.time || "99:99"} ${first.title || ""}`.localeCompare(
      `${second.time || "99:99"} ${second.title || ""}`
    );
  })[0];
}

function getMonthAnchor(value, fallbackDate) {
  const parsed = parseScheduleDateValue(value, fallbackDate);
  return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
}

function shiftMonthValue(value, delta, fallbackDate = new Date()) {
  const anchor = getMonthAnchor(value, fallbackDate);
  return formatScheduleDateValue(new Date(anchor.getFullYear(), anchor.getMonth() + Number(delta || 0), 1));
}

export function createScheduleHomeMonthRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getNow = typeof options.getNow === "function" ? options.getNow : () => new Date();

  function renderDay(date, monthIndex, todayValue, selectedDate, eventsByDate, season) {
    if (date.getMonth() !== monthIndex) {
      return '<span class="dashboard-schedule-day-spacer" aria-hidden="true"></span>';
    }

    const dateValue = formatScheduleDateValue(date);
    const dateLabel = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
    if (!isDateInHomeSeason(dateValue, season)) {
      return `<button type="button" class="dashboard-schedule-day is-outside-season" aria-label="${escapeHtml(`${dateLabel}. Outside selected season`)}" disabled>${date.getDate()}</button>`;
    }

    const events = eventsByDate.get(dateValue) || [];
    const mainEvent = getMainEvent(events);
    const tone = scheduleEventTypes[mainEvent?.type]?.tone || "";
    const colorStyle = mainEvent?.type === "other"
      ? ` style="--schedule-other-color:${scheduleOtherColors[normalizeScheduleOtherColor(mainEvent.color)]}"`
      : "";
    const eventLabel = mainEvent?.title || scheduleEventTypes[mainEvent?.type]?.label || "";
    const accessibleLabel = eventLabel ? `${dateLabel}. ${eventLabel}` : dateLabel;

    return `
      <button
        type="button"
        class="dashboard-schedule-day${dateValue === todayValue ? " is-today" : ""}${dateValue === selectedDate ? " is-selected" : ""}${tone ? ` has-event is-${escapeHtml(tone)}` : ""}"
        data-dashboard-select-schedule-date="${escapeHtml(dateValue)}"
        aria-label="${escapeHtml(accessibleLabel)}"
        aria-pressed="${dateValue === selectedDate ? "true" : "false"}"
        title="${escapeHtml(accessibleLabel)}"
        ${colorStyle}
      >${date.getDate()}</button>
    `;
  }

  function renderLegend(monthEvents = [], shortcutDate = "") {
    const types = Array.from(new Set(monthEvents.map((event) => event.type)))
      .filter((type) => scheduleEventTypes[type])
      .sort((first, second) => (scheduleMainEventPriority[first] ?? 99) - (scheduleMainEventPriority[second] ?? 99));
    if (!types.length && !shortcutDate) {
      return "";
    }
    return `
      <div class="dashboard-schedule-legend" aria-label="Calendar colour legend">
        ${types
          .map((type) => {
            const eventType = scheduleEventTypes[type];
            return `<span class="is-${escapeHtml(eventType.tone)}"><i aria-hidden="true"></i>${escapeHtml(eventType.label)}</span>`;
          })
          .join("")}
        ${shortcutDate ? `
          <button type="button" class="dashboard-schedule-shortcut"
            data-dashboard-open-schedule-date="${escapeHtml(shortcutDate)}"
            aria-label="Open Schedule · ${escapeHtml(formatHomeDate(shortcutDate))}">
            Schedule
            <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.75">
              <path d="M4 12l8-8M4 4h8v8"/>
            </svg>
          </button>` : ""}
      </div>
    `;
  }

  function render(context = {}) {
    const { season = null } = context;
    const today = parseScheduleDateValue(context.todayValue, getNow());
    const todayValue = formatScheduleDateValue(today);
    const requestedDate = formatScheduleDateValue(parseScheduleDateValue(context.monthValue, today));
    const displayedMonth = getMonthAnchor(clampHomeSeasonDate(requestedDate, season), today);
    const displayedMonthValue = formatScheduleDateValue(displayedMonth);
    const displayedMonthKey = displayedMonthValue.slice(0, 7);
    const atFirstMonth = season && displayedMonthKey === season.startsOn.slice(0, 7);
    const atLastMonth = season && displayedMonthKey === season.endsOn.slice(0, 7);
    const year = displayedMonth.getFullYear();
    const monthIndex = displayedMonth.getMonth();
    const requestedSelection = String(context.selectedDate || "");
    const selectedDate = requestedSelection.startsWith(`${displayedMonthKey}-`) && isDateInHomeSeason(requestedSelection, season)
      ? requestedSelection
      : "";
    const visibleTypes = new Set(
      Array.isArray(context.state?.visibleEventTypes)
        ? context.state.visibleEventTypes
        : Object.keys(scheduleEventTypes)
    );
    const monthEvents = (Array.isArray(context.state?.events) ? context.state.events : []).filter(
      (event) => event?.date?.startsWith(`${displayedMonthKey}-`) && isDateInHomeSeason(event.date, season) && visibleTypes.has(event.type)
    );
    const eventsByDate = new Map();
    monthEvents.forEach((event) => {
      const events = eventsByDate.get(event.date) || [];
      events.push(event);
      eventsByDate.set(event.date, events);
    });
    const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(displayedMonth);

    return `
      <article class="dashboard-schedule-month-card">
        <header>
          <div>
            <p>Schedule</p>
            <h2>${escapeHtml(monthLabel)}</h2>
          </div>
          <div class="dashboard-schedule-controls" aria-label="Calendar month navigation">
            <button type="button" data-dashboard-schedule-prev data-dashboard-schedule-month="${escapeHtml(displayedMonthValue)}" aria-label="Previous month"${atFirstMonth ? " disabled" : ""}>&larr;</button>
            <button type="button" class="dashboard-schedule-today-button" data-dashboard-schedule-today aria-label="Go to today"${isDateInHomeSeason(todayValue, season) ? "" : " disabled"}>Today</button>
            <button type="button" data-dashboard-schedule-next data-dashboard-schedule-month="${escapeHtml(displayedMonthValue)}" aria-label="Next month"${atLastMonth ? " disabled" : ""}>&rarr;</button>
          </div>
        </header>
        <div class="dashboard-schedule-weekdays" aria-hidden="true">
          <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        </div>
        <div class="dashboard-schedule-days">
          ${getMonthGridDates(year, monthIndex)
            .map((date) => renderDay(date, monthIndex, todayValue, selectedDate, eventsByDate, season))
            .join("")}
        </div>
        ${renderLegend(monthEvents, context.shortcutDate)}
      </article>
    `;
  }

  return Object.freeze({ render, shiftMonthValue });
}
