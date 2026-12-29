import { academyDays, isGuest, validDate } from "./academy-state.mjs";
import { plannerTraining } from "../session-planner/session-planner-training.mjs";
import { trainingSlot } from "../periodization/periodization-plan-check.mjs";
import { hoursRule, isTrainingTitle, trainingWindows } from "./academy-training-hours.mjs";
import { homeClock } from "../home/home-day.mjs";

const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const isTimeRange = hours => typeof hours?.start === "string" && clockPattern.test(hours.start) &&
  typeof hours.end === "string" && clockPattern.test(hours.end) && hours.start < hours.end;
export const duration = range => isTimeRange(range) ? minute(range.end) - minute(range.start) : 0;
export const formatHours = minutes => Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + minutes % 60 + "m" : "");
export const hoursLabel = hours => hours?.absent ? "Absent" : isTimeRange(hours) ? hours.start + "–" + hours.end : "Schedule";

// Without a published team agenda, use only explicit Schedule ranges.
// A start-only marker cannot establish a departure time.
function standaloneWindows(events) {
  const slots = [];
  for (const event of events) {
    if (!validDate(event?.date)) continue;
    const session = plannerTraining(event);
    if (!session || (session.title && !isTrainingTitle(session.title))) continue;
    const range = trainingSlot(session.time) ||
      (session.endTime && trainingSlot(session.time + "–" + session.endTime));
    if (range) slots.push({ date: session.date, ...range });
  }
  return trainingWindows(slots);
}

function teamTime(now, zone) {
  try { return homeClock(now, zone || "America/New_York"); }
  catch { return homeClock(now, "America/New_York"); }
}

export function scheduleHours({ state, events = [], now = new Date() }) {
  const projection = state.academyMeals;
  if (state.academyRestricted) return { windows: {}, unavailable: true };
  if (!projection) return { windows: standaloneWindows(events), unavailable: false };
  // A pending Squad edit can keep an older server projection in this browser.
  if (projection.rule !== hoursRule) return { windows: {}, unavailable: true };
  const expired = projection.validUntil != null && projection.validUntil <= now.getTime();
  const windows = expired
    ? Object.fromEntries(Object.entries(projection.windows || {}).filter(([date]) => date < (projection.fromDate || "")))
    : projection.windows || {};
  return { windows, unavailable: expired || !!projection.unavailable };
}

function context({ state, events = [], month, now = new Date() }) {
  const projection = state.academyMeals;
  const clock = teamTime(now, projection?.timeZone);
  const period = validDate(month + "-01") ? month : clock.date.slice(0, 7);
  return {
    clock, month: period, training: academyDays(events),
    ...scheduleHours({ state, events, now }),
  };
}

function occurrence(date, entry, ctx) {
  const manual = entry.hours;
  const schedule = ctx.windows[date];
  const span = manual || schedule;
  const absent = manual?.absent === true;
  const valid = isTimeRange(span);
  const planned = date > ctx.clock.date || (date === ctx.clock.date && valid && ctx.clock.time < span.end);
  return {
    date, manual, schedule, absent, planned: !absent && planned, missing: !absent && !valid,
    start: valid ? span.start : "", end: valid ? span.end : "",
    minutes: absent ? 0 : duration(span),
  };
}

function summarize(member, ctx) {
  const { month } = ctx;
  const summary = { month, days: [], minutes: 0, visits: 0, plannedMinutes: 0, missing: 0,
    yearMinutes: 0, yearMissing: 0, absent: 0 };
  for (const [date, entry] of Object.entries(member.days || {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (!date.startsWith(month.slice(0, 4) + "-") || date.slice(0, 7) > month ||
        entry?.status !== "scheduled" || !ctx.training[date]?.training) continue;
    const day = occurrence(date, entry, ctx);
    if (!day.planned) {
      summary.yearMinutes += day.minutes;
      if (day.missing) summary.yearMissing++;
    }
    if (!date.startsWith(month + "-")) continue;
    summary.days.push(day);
    if (day.absent) summary.absent++;
    else if (day.missing) summary.missing++;
    else if (day.planned) summary.plannedMinutes += day.minutes;
    else {
      summary.visits++;
      summary.minutes += day.minutes;
    }
  }
  return summary;
}

export function playerHours(options) {
  const { state, playerId } = options;
  if (!Array.isArray(state?.academy?.members) || state.academyRestricted) return null;
  const member = state.academy.members.find(m => m.playerId === playerId);
  return member ? summarize(member, context(options)) : null;
}

export function academyHours(options) {
  const { state } = options;
  const ctx = context(options);
  const rows = [];
  const total = { minutes: 0, visits: 0, plannedMinutes: 0, missing: 0, yearMinutes: 0, yearMissing: 0, absent: 0 };
  if (!state.academyRestricted) {
    const people = new Map([...(state.archivedPlayers || []), ...state.players].map(p => [p.id, p]));
    for (const member of state.academy?.members || []) {
      const p = people.get(member.playerId);
      if (!p) continue;
      const report = summarize(member, ctx);
      const active = isGuest(p);
      if (!active && !report.days.length && !report.yearMinutes && !report.yearMissing) continue;
      const { id, name, position, photoUrl } = p;
      rows.push({ id, name, position, photoUrl, active, ...report });
      for (const key of Object.keys(total)) total[key] += report[key];
    }
  }
  return { rows, total, month: ctx.month, today: ctx.clock.date, unavailable: ctx.unavailable };
}

function cell(value) {
  const raw = String(value);
  const text = /^\s*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function hoursCsv({ rows, month }) {
  const hours = minutes => (minutes / 60).toFixed(2);
  return [
    ["Month", "Player", "Days counted", "Month minutes", "Month hours", "Year to date minutes", "Year to date hours",
      "Month missing times", "Year to date missing times", "Absences", "Planned hours (excluded)"],
    ...rows.map(p => [month, p.name, p.visits, p.minutes, hours(p.minutes), p.yearMinutes, hours(p.yearMinutes),
      p.missing, p.yearMissing, p.absent, hours(p.plannedMinutes)]),
  ].map(record => record.map(cell).join(",")).join("\r\n") + "\r\n";
}
