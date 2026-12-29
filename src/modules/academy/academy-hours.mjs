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

const emptyCounts = () => ({ minutes: 0, visits: 0, plannedMinutes: 0, missing: 0, absent: 0 });

function countDay(summary, day) {
  if (day.absent) summary.absent++;
  else if (day.missing) summary.missing++;
  else if (day.planned) summary.plannedMinutes += day.minutes;
  else {
    summary.visits++;
    summary.minutes += day.minutes;
  }
}

// The monthly report, year grid and player profile share the same eligibility
// and departure cutoff. Each scheduled player/date contributes at most once.
function* scheduledDays(member, ctx) {
  const year = ctx.month.slice(0, 4) + "-";
  for (const [date, entry] of Object.entries(member.days || {})) {
    if (date.startsWith(year) && date.slice(0, 7) <= ctx.month &&
        entry?.status === "scheduled" && ctx.training[date]?.training) yield occurrence(date, entry, ctx);
  }
}

function summarize(member, ctx) {
  const { month } = ctx;
  const summary = { month, days: [], ...emptyCounts(), yearMinutes: 0, yearMissing: 0 };
  for (const day of scheduledDays(member, ctx)) {
    if (!day.planned) {
      summary.yearMinutes += day.minutes;
      if (day.missing) summary.yearMissing++;
    }
    if (!day.date.startsWith(month + "-")) continue;
    summary.days.push(day);
    countDay(summary, day);
  }
  summary.days.sort((a, b) => a.date.localeCompare(b.date));
  return summary;
}

export function playerHours(options) {
  const { state, playerId } = options;
  if (!Array.isArray(state?.academy?.members) || state.academyRestricted) return null;
  const member = state.academy.members.find(m => m.playerId === playerId);
  return member ? summarize(member, context(options)) : null;
}

function* reportPlayers(state) {
  if (state.academyRestricted) return;
  const people = new Map([...(state.archivedPlayers || []), ...state.players].map(p => [p.id, p]));
  for (const member of state.academy?.members || []) {
    const p = people.get(member.playerId);
    if (!p) continue;
    const { id, name, position, photoUrl } = p;
    yield { member, player: { id, name, position, photoUrl, active: isGuest(p) } };
  }
}

export function academyHours(options) {
  const ctx = context(options);
  const rows = [];
  const total = { ...emptyCounts(), yearMinutes: 0, yearMissing: 0 };
  for (const { member, player } of reportPlayers(options.state)) {
    const report = summarize(member, ctx);
    if (!player.active && !report.days.length && !report.yearMinutes && !report.yearMissing) continue;
    rows.push({ ...player, ...report });
    for (const key of Object.keys(total)) total[key] += report[key];
  }
  return { rows, total, month: ctx.month, today: ctx.clock.date, unavailable: ctx.unavailable };
}

const emptyYear = () => ({ ...emptyCounts(), months: Array.from({ length: 12 }, emptyCounts) });

export function academyYearHours(options) {
  const ctx = context({ ...options, month: options.year + "-12" });
  const year = ctx.month.slice(0, 4);
  ctx.month = year + "-12";
  const rows = [], total = emptyYear();
  for (const { member, player } of reportPlayers(options.state)) {
    const row = { ...player, ...emptyYear() };
    let hasDays = false;
    for (const day of scheduledDays(member, ctx)) {
      hasDays = true;
      const i = Number(day.date.slice(5, 7)) - 1;
      countDay(row.months[i], day);
      countDay(row, day);
      countDay(total.months[i], day);
      countDay(total, day);
    }
    if (row.active || hasDays) rows.push(row);
  }
  return { rows, total, year, today: ctx.clock.date, unavailable: ctx.unavailable };
}

function cell(value) {
  const raw = String(value);
  const text = /^\s*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

const hours = minutes => (minutes / 60).toFixed(2);

export function hoursCsv({ rows, month }) {
  return [
    ["Month", "Player", "Days counted", "Month minutes", "Month hours", "Year to date minutes", "Year to date hours",
      "Month missing times", "Year to date missing times", "Absences", "Planned hours (excluded)"],
    ...rows.map(p => [month, p.name, p.visits, p.minutes, hours(p.minutes), p.yearMinutes, hours(p.yearMinutes),
      p.missing, p.yearMissing, p.absent, hours(p.plannedMinutes)]),
  ].map(record => record.map(cell).join(",")).join("\r\n") + "\r\n";
}

export const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function yearHoursCsv({ year, rows }) {
  return [
    ["Year", "Player", ...monthNames, "Year hours", "Year minutes", "Days counted", "Missing times", "Absences", "Planned hours (excluded)"],
    ...rows.map(p => [year, p.name, ...p.months.map(month => hours(month.minutes)), hours(p.minutes),
      p.minutes, p.visits, p.missing, p.absent, hours(p.plannedMinutes)]),
  ].map(record => record.map(cell).join(",")).join("\r\n") + "\r\n";
}
