import { addCalendarDays } from "../../core/runtime-ui-helpers.mjs";
import { getSessionPlannerWeekDates } from "../session-planner/session-planner-date-navigation.mjs";
import { formatSessionPlannerMatchDayLabel } from "../session-planner/session-planner-matchday-label.mjs";
import { formatScheduleDateValue, getSchedulePlannerTone, normalizeScheduleOtherColor,
  parseScheduleDateValue, scheduleEventTypes, scheduleOtherColors, sortSchedulePlannerEvents } from "./events.mjs";

const weekFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short" });

export function shiftScheduleWeek(value, delta) {
  return formatScheduleDateValue(addCalendarDays(parseScheduleDateValue(value), 7 * delta));
}

function readDay(date, state, sources) {
  const value = formatScheduleDateValue(date);
  const events = sortSchedulePlannerEvents(sources.getEventsForDate(value));
  const [main] = events;
  const hasUnscheduledSession = !events.length && sources.getSessionSnapshot?.(value)?.blocks?.length > 0;
  const note = state.dayNotes?.[value] || "";
  const type = main?.type || "";
  const tone = main ? getSchedulePlannerTone(main) : type;
  const typeLabel = scheduleEventTypes[type]?.label || "";
  const label = events.some(event => event.title?.trim().toLowerCase() === typeLabel.toLowerCase()) ? "" : typeLabel;
  const md = formatSessionPlannerMatchDayLabel(sources.getMatchDay?.(value));
  const badge = type === "match" || type === "off" ? label : md || label;
  return { date, value, events, note, hasUnscheduledSession, tone, badge };
}

function renderActivity(event, escape) {
  const colorStyle = event.type === "other"
    ? ` style="--schedule-other-color:${scheduleOtherColors[normalizeScheduleOtherColor(event.color)]}"`
    : "";
  return `<span class="schedule-week-activity is-${escape(getSchedulePlannerTone(event))}"${colorStyle}>${escape(event.title)}</span>`;
}

function renderDaySummary({ events, hasUnscheduledSession }, escape) {
  const entries = events.map(event =>
    `<span class="schedule-week-entry">${renderActivity(event, escape)}</span>`
  );
  if (hasUnscheduledSession) entries.push("<strong>Unscheduled session</strong>");
  return entries.join(" ");
}

function renderWeekNote({ date, value }) {
  return `<span class="schedule-week-note" data-week-note="${value}">
    <button type="button" class="schedule-planner-note-indicator" data-open-schedule-day-note="${value}" aria-haspopup="dialog"
      aria-label="Day note for ${dayFormat.format(date)}" aria-describedby="week-note-${value}">i</button>
    <span role="tooltip" id="week-note-${value}" hidden></span>
  </span>`;
}

export function bindWeekNotePreviews(root, dayNotes) {
  for (const anchor of root.querySelectorAll("[data-week-note]")) {
    const button = anchor.querySelector("button");
    const preview = anchor.querySelector('[role="tooltip"]');
    const hide = () => {
      preview.hidden = true;
      preview.textContent = "";
    };
    const show = () => {
      const text = dayNotes?.[anchor.dataset.weekNote];
      if (!text) return;
      const rect = anchor.getBoundingClientRect();
      const below = root.ownerDocument.defaultView.innerHeight - rect.bottom - 12;
      // Leave space for the sticky header when opening upwards.
      const above = rect.top - 80;
      preview.classList.toggle("is-below", below > above);
      preview.style.maxHeight = Math.max(0, above, below) + "px";
      preview.style.maxWidth = "min(20rem, " + Math.max(0, rect.right - 12) + "px)";
      preview.textContent = text;
      preview.hidden = false;
    };
    anchor.addEventListener("pointerenter", event => {
      if (event.pointerType !== "touch") show();
    });
    anchor.addEventListener("pointerleave", () => {
      if (!button.matches(":focus-visible")) hide();
    });
    button.addEventListener("focus", () => {
      if (button.matches(":focus-visible")) show();
    });
    button.addEventListener("blur", hide);
    button.addEventListener("keydown", event => {
      if (event.key === "Escape") hide();
    });
  }
}

function renderDay(day, selected, today, escape) {
  const { date, value, tone, badge } = day;
  return `<div class="schedule-week-row-wrap">
  <button type="button" class="schedule-week-row" data-schedule-week-date="${value}"
    aria-pressed="${selected}" ${today ? 'aria-current="date"' : ""} aria-controls="scheduleWeekDetail">
    <span class="schedule-week-date">${weekdayFormat.format(date)}<b>${date.getDate()}</b></span>
    <span class="schedule-week-summary">${renderDaySummary(day, escape)}</span>
    ${badge ? `<span class="schedule-week-tag is-${escape(tone)}">${escape(badge)}</span>` : ""}
  </button>
  ${day.note ? renderWeekNote(day) : ""}
  </div>`;
}

function renderDetail({ date, value }) {
  return `<article id="scheduleWeekDetail" class="schedule-week-detail" aria-live="polite">
    <h2><time datetime="${value}">${dayFormat.format(date)}</time></h2>
    <section class="schedule-team-agenda" data-schedule-agenda="${value}" aria-label="Team agenda" hidden></section>
  </article>`;
}

export function renderScheduleWeek(state, sources, escape) {
  const dates = getSessionPlannerWeekDates(parseScheduleDateValue(state.selectedDate));
  const days = dates.map(date => readDay(date, state, sources));
  const selected = days.find(day => day.value === state.selectedDate) || days[0];
  const today = formatScheduleDateValue(new Date());
  const start = dates[0];
  const end = dates[6];
  const range = start.getMonth() === end.getMonth()
    ? `${start.getDate()}\u2013${weekFormat.format(end)}`
    : `${weekFormat.format(start)} \u2013 ${weekFormat.format(end)}`;
  const rows = days.map(day => renderDay(day, day === selected, day.value === today, escape)).join("");
  return {
    range,
    html: `<article class="schedule-week-agenda"><h2>${range}</h2>
      <div class="schedule-week-days">${rows}</div></article>${renderDetail(selected)}`,
  };
}
