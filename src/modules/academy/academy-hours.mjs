import { academyDays, isGuest, validDate } from "./academy-state.mjs";
import { homeClock } from "../home/home-day.mjs";

const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const isTimeRange = hours => typeof hours?.start === "string" && clockPattern.test(hours.start) &&
  typeof hours.end === "string" && clockPattern.test(hours.end) && hours.start < hours.end;
export const duration = range => isTimeRange(range) ? minute(range.end) - minute(range.start) : 0;
export const formatHours = minutes => Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + minutes % 60 + "m" : "");
export const hoursLabel = hours => hours?.absent ? "Absent" : isTimeRange(hours) ? hours.start + "–" + hours.end : "Schedule";

// Standalone Schedule has a start, but usually no end. Never infer lunch's
// finish from its start or from the next appointment.
function standaloneMeals(events) {
  const slots = new Map();
  for (const event of events) {
    const title = event?.title?.trim() || "";
    if (!validDate(event?.date) || /\b(cancelled|canceled|optional|idp|unit)\b/i.test(title) ||
        /\b(before|after|pre|post|no)[\s-]+(technical|lunch)\b/i.test(title)) continue;
    const meeting = /\btechnical[\s-]+staff[\s-]+meeting\b/i.test(title) && !/\blunch\b/i.test(title);
    if (!meeting && (!/\blunch\b/i.test(title) || /\b(meetings?|briefing|review|möte)\b/i.test(title) ||
        (/\b(staff|coach(?:es)?|coaching|ledare)\b/i.test(title) && !/\b(players?|spelare)\b/i.test(title)))) continue;
    const [start, end] = String(event.time || "").split(/\s*[-–—]\s*/);
    const slot = slots.get(event.date) || { starts: new Set(), ends: new Set() };
    if (meeting) slot.starts.add(start);
    else slot.ends.add(/\b(lunch (end|ends|finish)|end of lunch)\b/i.test(title)
      ? start : event.endTime || end || "");
    slots.set(event.date, slot);
  }
  return Object.fromEntries([...slots].map(([date, { starts, ends }]) => [date, {
    start: starts.size === 1 ? [...starts][0] : "", end: ends.size === 1 ? [...ends][0] : "",
  }]));
}

function teamTime(now, zone) {
  try { return homeClock(now, zone || "America/New_York"); }
  catch { return homeClock(now, "America/New_York"); }
}

export function mealTimes({ state, events = [], now = new Date() }) {
  const meals = state.academyMeals;
  if (state.academyRestricted) return { windows: {}, unavailable: true };
  if (!meals) return { windows: standaloneMeals(events), unavailable: false };
  // A pending Squad edit can keep an older server projection in this browser.
  if (meals.rule !== "technical-staff-meeting") return { windows: {}, unavailable: true };
  const expired = meals.validUntil != null && meals.validUntil <= now.getTime();
  const windows = expired
    ? Object.fromEntries(Object.entries(meals.windows || {}).filter(([date]) => date < (meals.fromDate || "")))
    : meals.windows || {};
  return { windows, unavailable: expired || !!meals.unavailable };
}

function context({ state, events = [], month, now = new Date() }) {
  const meals = state.academyMeals;
  const clock = teamTime(now, meals?.timeZone);
  const period = validDate(month + "-01") ? month : clock.date.slice(0, 7);
  return {
    clock, month: period, training: academyDays(events),
    ...mealTimes({ state, events, now }),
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
