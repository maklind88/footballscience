import { isTeamTraining, trainingSlot } from "../periodization/periodization-plan-check.mjs";
import { isTrainingDay } from "../periodization/periodization-reuse.mjs";
import { normalizePeriodizationMultiValue as values } from "../periodization/periodization-state.mjs";
import { blockMinutes, dayBlockRows, plannedSessionBlocks } from "../periodization/periodization-day-details.mjs";

const text = (s, limit = 180) => typeof s === "string" ? s.trim().slice(0, limit) : "";
const entries = value => values(value).map(v => text(v)).filter(Boolean);
const unique = list => [...new Set(list)];
const cancelled = event => event.cancelled === true || /^cancell?ed$/i.test(event.status) ||
  /\bcancell?ed\b/i.test(event.title);
const training = event => isTeamTraining(event) && !cancelled(event) &&
  !/\b(staff conference|meeting|medical|benchmarking|lift|gym|idp|recovery|video review)\b/i.test(event.title);

function eligible(day, events, hasExercises) {
  if (events.some(e => ["match", "off", "recovery"].includes(e.type) && !cancelled(e))) return false;
  const scheduled = events.some(training);
  if (!scheduled && events.some(e => e.type === "training" ||
      (e.type === "travel" && day.daySchedule !== "Training + Travel"))) return false;
  const planned = day.sessionType === "Training" || scheduled || hasExercises;
  return isTrainingDay({ ...day, daySchedule: day.daySchedule || (planned ? "Training" : "") });
}

function minuteOfDay(value) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text(value));
  return match ? Number(match[1]) * 60 + Number(match[2]) : trainingSlot(value)?.start;
}

function clock(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 1440) return "";
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
}

function timings(session, events) {
  const blocks = session?.blocks || [];
  const slot = events.length === 1 && trainingSlot(events[0].time);
  let next = minuteOfDay(session?.startTime);
  // The planner is keyed by day, not event. Don't invent an exercise time for
  // a partial plan, two practices, or a gap in the middle of a schedule slot.
  let inferred = false;
  if (next == null && slot && blocks.every(blockMinutes) &&
      blocks.reduce((sum, b) => sum + blockMinutes(b), 0) === slot.minutes) {
    next = slot.start;
    inferred = true;
  }
  const times = new Map();
  for (const block of blocks) {
    const explicit = minuteOfDay(block?.time);
    if (inferred && block?.time && explicit !== next) {
      return new Map(blocks.map(b => [b, clock(minuteOfDay(b?.time))]));
    }
    next = explicit ?? next;
    times.set(block, clock(next));
    next = next != null && blockMinutes(block) ? next + blockMinutes(block) : undefined;
  }
  return times;
}

function exercises(session, day) {
  const blocks = plannedSessionBlocks(session);
  const rows = blocks.map(b => ({ title: text(b.title, 120), source: b, minutes: blockMinutes(b) })).filter(b => b.title);
  // Keep every Sessions exercise, including blocks beyond the four plan slots.
  for (const row of dayBlockRows(day, session)) {
    if (row.source || !plannedSessionBlocks({ blocks: [row] }).length ||
        rows.some(b => b.title.trim().toLowerCase() === row.title.toLowerCase())) continue;
    rows.splice(row.number - 1, 0, row);
  }
  return rows;
}

function detail(row, times) {
  const b = row.source;
  const cues = typeof b?.principles === "string" ? b.principles.split(/[\n|;]+/) : b?.principles;
  const principles = entries(cues).map(s => s.replace(/^[-*\u2022]\s+/, "")).filter(Boolean);
  return { title: text(row.title, 120), minutes: row.minutes, time: times.get(b) || "",
    source: b ? "Session Planner" : "Periodization", principles: unique(principles),
    focus: entries(b?.subPhase).join(" / ") || text(b?.focus) || text(b?.phase),
    objective: text(b?.objective, 300) };
}

export function assignmentPlan({ today, requested, schedule, sessions, days, reviews, validDate }) {
  const events = new Map();
  for (const event of schedule) {
    if (!validDate(event?.date)) continue;
    if (!events.has(event.date)) events.set(event.date, []);
    events.get(event.date).push(event);
  }
  const dates = unique([...events.keys(), ...Object.keys(days), ...Object.keys(sessions)]).filter(validDate).sort();
  const choices = [];
  let selection;
  for (const date of dates) {
    if (reviews[date]?.events?.[0]?.result?.status === "cancelled") continue;
    const day = days[date] || {};
    const candidate = sessions[date];
    const session = Array.isArray(candidate?.blocks) && (!candidate.date || candidate.date === date) ? candidate : null;
    const activities = events.get(date) || [];
    const rows = exercises(session, day);
    if (!eligible(day, activities, rows.length > 0)) continue;
    const slots = activities.filter(training);
    const time = clock(minuteOfDay(session?.startTime) ?? (slots.length === 1 ? minuteOfDay(slots[0].time) : null));
    choices.push({ date, time, count: rows.length });
    if (requested ? requested !== date : selection || date < today) continue;
    const times = timings(session, slots);
    selection = { date, time, blocks: rows.map(row => detail(row, times)),
      focus: unique([text(day.mainFocus), ...entries(day.subPhases)].filter(Boolean)).join(" / ") ||
        entries(day.matchPhases).join(" / "),
      team: entries(day.teamPrinciples), miniGame: entries(day.miniGamePrinciples) };
  }
  return { days: choices, ...(selection || { date: requested || today, blocks: [] }) };
}
