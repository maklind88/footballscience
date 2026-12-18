import { addCalendarDays } from "../../core/runtime-ui-helpers.mjs";
import { getSessionPlannerWeekDates } from "../session-planner/session-planner-date-navigation.mjs";
import { formatSessionPlannerMatchDayLabel } from "../session-planner/session-planner-matchday-label.mjs";
import { getReadonlyTacticalView } from "../session-planner/session-planner-readonly-playback-renderer.mjs";
import { formatScheduleDateValue, getSchedulePlannerTone, isScheduleTrainingEvent, normalizeScheduleOtherColor,
  parseScheduleDateValue, scheduleEventTypes, scheduleOtherColors, sortSchedulePlannerEvents } from "./events.mjs";

const weekFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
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
  const sessionMinutes = singleTraining ? "" : minutes;
  const tone = main ? getSchedulePlannerTone(main) : type;
  const typeLabel = scheduleEventTypes[type]?.label || "";
  const label = events.some(event => event.title?.trim().toLowerCase() === typeLabel.toLowerCase()) ? "" : typeLabel;
  const md = formatSessionPlannerMatchDayLabel(sources.getMatchDay?.(value));
  const badge = type === "match" || type === "off" ? label : md || label;
  const scheduled = events.some(isScheduleTrainingEvent);
  const canOpen = Boolean(sources.getSessionSnapshot && (blocks.length || scheduled));
  return { date, value, events, main, note, title, tone, label, badge, meta, sessionMinutes, scheduled, blocks, canOpen };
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

function renderDrawing(day, renderVisual, escape) {
  if (!renderVisual) return "";
  for (const block of day.blocks) {
    const view = getReadonlyTacticalView(block);
    if (!view?.visualImage && !view?.tacticalElements?.length) continue;
    const picture = renderVisual({ ...view, id: `schedule-week-${day.value}` });
    if (picture) return `<figure class="schedule-week-picture" aria-label="${escape(block.title || block.label || "Exercise")}">
      <div inert>${picture}</div></figure>`;
  }
  return "";
}

function renderSession(day, sources, escape) {
  if (!day.canOpen) return "";
  const rows = day.blocks.map((block, i) => `<li>
      <strong>${escape(block.title || block.label || `Block ${i + 1}`)}</strong>
      <small>${Number(block.minutes) > 0 ? `${Number(block.minutes)} min` : "—"}</small>
    </li>`).join("");
  const plan = rows ? `${renderDrawing(day, sources.renderVisual, escape)}
    <div class="schedule-week-blocks"><h4>${day.scheduled ? "Session plan" : "Session without scheduled training"}${day.sessionMinutes ? " · " + day.sessionMinutes : ""}</h4>
      <ol>${rows}</ol>
    </div>` : "";
  return `${plan}
    <footer><button type="button" data-schedule-open-session-date="${day.value}">Open session
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
    </button></footer>`;
}

function renderActivities({ events, title, note, main, meta }, escape) {
  if (events.length > 1) {
    const entries = events.map(event => `<li class="schedule-week-entry">
      ${renderEntryContent(event, event.time, escape)}
      ${event.note ? `<p>${escape(event.note)}</p>` : ""}
    </li>`).join("");
    return `<ol class="schedule-week-summary">${entries}</ol>`;
  }
  if (!title && !note && !main) return "";
  return `<div>
    ${title || note ? `<h3>${main ? renderActivity(main, escape) : escape(title || "Day note")}</h3>` : ""}
    ${meta ? `<small>${escape(meta)}</small>` : ""}
    ${main?.note ? `<p>${escape(main.note)}</p>` : ""}
  </div>`;
}

function renderDetail(day, sources, escape) {
  const { date, title, badge, label, tone, note } = day;
  const tags = [...new Set([label, badge].filter(Boolean))].join(" · ");
  return `<article id="scheduleWeekDetail" class="schedule-week-detail" aria-live="polite">
    <header><time datetime="${day.value}">${dayFormat.format(date)}</time>
      ${tags ? `<span class="schedule-week-tag is-${escape(tone)}">${escape(tags)}</span>` : ""}
    </header>
    ${renderActivities(day, escape)}
    <section class="schedule-team-agenda" data-schedule-agenda="${day.value}" aria-label="Team agenda" hidden></section>
    ${note ? `<aside>${title ? "<h4>Day note</h4>" : ""}<p>${escape(note)}</p></aside>` : ""}
    ${renderSession(day, sources, escape)}
  </article>`;
}

export function renderScheduleWeek(state, sources, escape) {
  const dates = getSessionPlannerWeekDates(parseScheduleDateValue(state.selectedDate));
  const days = dates.map(date => readDay(date, state, sources));
  const selected = days.find(day => day.value === state.selectedDate) || days[0];
  const today = formatScheduleDateValue(new Date());
  const range = weekFormat.formatRange(dates[0], dates[6]);
  const rows = days.map(day => renderDay(day, day === selected, day.value === today, escape)).join("");
  return {
    range,
    html: `<article class="schedule-week-agenda"><h2>${range}</h2>
      <div class="schedule-week-days">${rows}</div></article>${renderDetail(selected, sources, escape)}`,
  };
}
