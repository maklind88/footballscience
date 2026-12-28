import { validSchedule } from "./performance-schedule-source.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../schedule/events.mjs";

export function shiftDate(date, days) {
  const value = parseScheduleDateValue(date);
  value.setDate(value.getDate() + days);
  return formatScheduleDateValue(value);
}

export function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value === shiftDate(value, 0);
}

export function weekDates(date) {
  const weekday = (parseScheduleDateValue(date).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, index) => shiftDate(date, index - weekday));
}

export function dateLabel(value, options = { weekday: "short", day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat("en-GB", options).format(parseScheduleDateValue(value));
}

export function weekRangeLabel(days) {
  const format = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return format.formatRange(parseScheduleDateValue(days[0].date), parseScheduleDateValue(days.at(-1).date));
}

function sessionPlan(session) {
  const blocks = (session?.blocks ?? []).map((block) => {
    const minutes = Number(block.minutes);
    return {
      title: block.title || block.label || "Training block",
      minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
      intensity: block.intensity,
      exerciseId: block.libraryExerciseId,
    };
  });
  if (!blocks.length) return null;
  const timed = blocks.filter((block) => block.minutes !== null);
  return {
    blocks,
    minutes: timed.length ? timed.reduce((total, block) => total + block.minutes, 0) : null,
    hasUntimedBlocks: timed.length !== blocks.length,
  };
}

export const availabilityLabels = {
  full: "Full training",
  modified: "Modified",
  unavailable: "Unavailable",
  unknown: "Not set",
};

export function participationStatus(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return "unknown";
  if (value === 100) return "full";
  return value === 0 ? "unavailable" : "modified";
}

const training = event => ["training", "recovery"].includes(event.type);

export function createPerformanceOverview({ date, events, getPeriodization, sessions, players, getAvailability }) {
  events = validSchedule(events);
  const week = weekDates(date);
  const eventsByDate = new Map(week.map((day) => [day, []]));
  for (const event of events) eventsByDate.get(event.date)?.push(event);
  const days = week.map((day) => {
    const periodization = getPeriodization(day);
    const linked = eventsByDate.get(day).some(training);
    const blocks = sessionPlan(sessions[day]);
    return {
      date: day,
      events: eventsByDate.get(day).sort((first, second) => (first.time || "99:99").localeCompare(second.time || "99:99")),
      plan: linked ? blocks : null,
      detachedPlan: linked ? null : blocks,
      matchDay: periodization.matchDay,
      physicalLoad: periodization.physicalLoad,
      sessionType: periodization.sessionType,
      gpsReport: periodization.gpsReport,
    };
  });
  const availability = getAvailability(date);
  const squad = players.map((player) => ({ ...player, availability: participationStatus(availability.get(player.id)) }));
  const counts = countAvailability(squad);
  const nextMatch = events.reduce((next, event) => {
    if (event.type !== "match" || event.date < date) return next;
    return !next || `${event.date} ${event.time || "99:99"}` < `${next.date} ${next.time || "99:99"}` ? event : next;
  }, null);
  return { days, selected: days.find((day) => day.date === date), squad, counts, nextMatch };
}

export function countAvailability(squad) {
  return squad.reduce((summary, player) => {
    summary[player.availability] += 1;
    return summary;
  }, { full: 0, modified: 0, unavailable: 0, unknown: 0 });
}

export function summarizePlannedRange({ date, range, events, sessions }) {
  const from = range === "season" ? `${date.slice(0, 4)}-01-01` : shiftDate(date, 1 - Number(range));
  const through = range === "season" ? `${date.slice(0, 4)}-12-31` : date;
  const inRange = (day) => day >= from && day <= through;
  // Some imported calendar markers use the training type. Exclude only stand-alone notices.
  const notice = event => event.type === "training" &&
    /^(?:(?:fifa|international) window$|off(?: day)?$|pool\s*party\b)/i.test(String(event.title || "").trim());
  const calendar = validSchedule(events).filter(event => (training(event) || event.type === "match") && !notice(event) &&
    !event.cancelled && !event.canceled && !["cancelled", "canceled"].includes(event.status))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99:99").localeCompare(b.time || "99:99"));
  const scheduled = calendar.filter(event => inRange(event.date));
  const linkedDates = new Set(scheduled.filter(training).map(event => event.date));
  const allPlans = Object.entries(sessions).filter(([day]) => inRange(day))
    .map(([day, session]) => ({ date: day, plan: sessionPlan(session) }))
    .filter(({ plan }) => plan)
    .sort((first, second) => second.date.localeCompare(first.date));
  const plans = allPlans.filter(({date}) => linkedDates.has(date));
  const detached = allPlans.filter(({date}) => !linkedDates.has(date));
  const timed = plans.filter(({ plan }) => plan.minutes !== null);
  return {
    from, through, plans, detached, scheduled,
    previous: calendar.findLast(event => event.date < from),
    next: calendar.find(event => event.date > through),
    minutes: timed.length ? timed.reduce((sum, { plan }) => sum + plan.minutes, 0) : null,
    matches: scheduled.filter((event) => event.type === "match").length,
    trainings: scheduled.filter((event) => event.type === "training").length,
  };
}
