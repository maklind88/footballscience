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
  const snapshot = sources.getSessionSnapshot?.(value);
  const blocks = snapshot?.blocks || [];
  const minutes = snapshot?.minutes > 0 ? `${snapshot.minutes} min` : "";
  const title = main?.title || (blocks.length ? "Unscheduled session" : "");
  const note = state.dayNotes?.[value] || "";
  const type = main?.type || "";
  // A session belongs to the day, not necessarily its first activity.
  const singleTraining = events.length === 1 && type === "training";
  const meta = [main?.time, singleTraining && minutes].filter(Boolean).join(" · ");
  const tone = main ? getSchedulePlannerTone(main) : type;
  const typeLabel = scheduleEventTypes[type]?.label || "";
  const label = events.some(event => event.title?.trim().toLowerCase() === typeLabel.toLowerCase()) ? "" : typeLabel;
  const md = formatSessionPlannerMatchDayLabel(sources.getMatchDay?.(value));
  const badge = type === "match" || type === "off" ? label : md || label;
  return { date, value, events, note, title, tone, badge, meta };
}

function renderActivity(event, escape) {
  const colorStyle = event.type === "other"
    ? ` style="--schedule-other-color:${scheduleOtherColors[normalizeScheduleOtherColor(event.color)]}"`
    : "";
  return `<span class="schedule-week-activity is-${escape(getSchedulePlannerTone(event))}"${colorStyle}>${escape(event.title)}</span>`;
}

function renderEntryContent(event, info, escape) {
  return `${renderActivity(event, escape)} ${info ? `<small>${escape(info)}</small>` : ""}`;
}

function renderDaySummary({ events, title, meta, note }, escape) {
  if (!events.length) {
    if (!title && !note) return "";
    return `<strong>${escape(title || "Day note")}</strong>${title && note ? " <small>Note</small>" : ""}`;
  }
  const entries = events.map(event => {
    const info = events.length === 1 ? [meta, note && "Note"].filter(Boolean).join(" · ") : event.time;
    return `<span class="schedule-week-entry">${renderEntryContent(event, info, escape)}</span>`;
  });
  if (note && events.length > 1) entries.push("<small>Note</small>");
  return entries.join(" ");
}

function renderDay(day, selected, today, escape) {
  const { date, value, tone, badge } = day;
  return `<button type="button" class="schedule-week-row" data-schedule-week-date="${value}"
    aria-pressed="${selected}" ${today ? 'aria-current="date"' : ""} aria-controls="scheduleWeekDetail">
    <span class="schedule-week-date">${weekdayFormat.format(date)}<b>${date.getDate()}</b></span>
    <span class="schedule-week-summary">${renderDaySummary(day, escape)}</span>
    ${badge ? `<span class="schedule-week-tag is-${escape(tone)}">${escape(badge)}</span>` : ""}
  </button>`;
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
