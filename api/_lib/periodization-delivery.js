const { DateTime } = require("luxon");
const { validDate } = require("./periodization-history.js");
const { trainingCalendar } = require("./periodization-reuse.js");
const { teamCoachAccess } = require("./periodization-insights.js");

const { deliveryKey } = require("./periodization-templates.js");
const fail = (status, reason) => ({ ok: false, status, reason });
const invalid = () => fail(400, "Invalid tactical review.");
const conflict = () => fail(409, "The plan, Schedule or review changed.");
const unavailable = () => fail(503, "Tactical review unavailable.");
const same = (a, b) => a.length === b.length && a.every(item => b.includes(item));
const validRevision = value => Number.isSafeInteger(value) && value > 0;
const validLabels = labels => Array.isArray(labels) && labels.length <= 32 &&
  labels.every(label => typeof label === "string" && label.trim() && label.length <= 128) &&
  new Set(labels).size === labels.length;

// The mapped legacy Schedule uses the team's Eastern wall clock. Explicit
// ranges close at the end, otherwise use the last known start of the day.
function available(date, events, now) {
  if (date !== now.toISODate()) return date < now.toISODate();
  return events.every(({ time }) => {
    if (!time) return true;
    const slot = /^(\d{1,2}):([0-5]\d)(?:\s*[-\u2013\u2014]\s*(\d{1,2}):([0-5]\d))?$/.exec(String(time).trim());
    if (!slot) return false;
    const start = Number(slot[1]) * 60 + Number(slot[2]);
    const end = slot[3] ? Number(slot[3]) * 60 + Number(slot[4]) : start;
    return end >= start && end <= now.hour * 60 + now.minute;
  });
}

function visibleReview(event) {
  if (!event) return null;
  const { at, name, result, undo } = event;
  return { at, name, result, undo };
}

function describeDay(day, training, record, actor, revision, now) {
  const latest = record?.events[0];
  const reviewed = latest?.result != null;
  const plan = reviewed ? record.plan : day.subPhases;
  if (!validLabels(plan)) throw new Error("Invalid tactical plan.");
  return {
    date: day.date, md: day.md, plan, multiple: training.length > 1,
    changed: reviewed && !same(plan, day.subPhases),
    ready: available(day.date, training, now),
    review: reviewed ? visibleReview(latest) : null,
    history: (record?.events || []).slice(0, 10).map(visibleReview),
    canUndo: reviewed && !latest.undo && latest.actorId === actor.id && latest.revision === revision,
  };
}

function nextReview(command, day, record, allowed) {
  const { action, delivered } = command;
  if (action === "undo") {
    if (!day.canUndo) return conflict();
    return { ok: true, result: record.events[1]?.result ?? null };
  }
  if (action === "cancel") return { ok: true, result: { status: "cancelled", delivered: [] } };
  if (action !== "confirm" || !validLabels(delivered) ||
      delivered.some(label => !day.plan.includes(label) && !allowed.has(label))) return invalid();
  const status = same(day.plan, delivered) ? "same" : "adjusted";
  return { ok: true, result: { status, delivered } };
}

async function deliveryWeek({ actor, start, command, readRecord, readAccess, canView, canEdit, planKey, write,
  now = DateTime.now().setZone("America/New_York") }) {
  if (!validDate(start) || new Date(start).getUTCDay() !== 1 || start > "9999-12-25") return invalid();
  const access = await teamCoachAccess(actor, { readAccess, canView, canEdit }, "schedule");
  if (!access.ok) return fail(access.status, "Tactical review unavailable.");
  const read = await readRecord(planKey);
  const entry = read.entry;
  if (!read.ok || !entry?.value || entry.removed || !validRevision(entry.revision)) return unavailable();
  const state = JSON.parse(entry.value);
  if (!state?.days || typeof state.days !== "object" || Array.isArray(state.days)) return unavailable();
  const calendar = await trainingCalendar(readRecord);
  if (!calendar.ok || !validRevision(calendar.revision)) return unavailable();
  const { focusWeek, focusOptions } = await import("../../src/modules/periodization/periodization-focus.mjs");
  const { isTeamTraining } = await import("../../src/modules/periodization/periodization-plan-check.mjs");
  const { revision } = entry;
  const { teamId, organizationId } = access;
  const store = state[deliveryKey] ?? { teamId, organizationId, days: {} };
  if (store.teamId !== teamId || store.organizationId !== organizationId ||
      !store.days || typeof store.days !== "object" || Array.isArray(store.days)) return unavailable();
  const scheduleRevision = calendar.revision;
  const week = focusWeek(start, date => calendar.adapter.getPeriodizationDay(date, state), () => calendar.events);
  const days = week.flatMap(day => {
    const training = calendar.events.filter(e => e?.date === day.date && isTeamTraining(e) &&
      !e.archivedAt && !e.deletedAt && !["draft", "archived", "postponed"].includes(e.status));
    if (!training.length) return [];
    return [describeDay(day, training, store.days[day.date], actor, revision, now)];
  });
  if (command === undefined) return { ok: true, start, revision, scheduleRevision, days };
  if (!validDate(command?.date) || !["confirm", "cancel", "undo"].includes(command.action) ||
      Object.keys(command).length !== (command.action === "confirm" ? 5 : 4)) return invalid();
  if (command.revision !== revision || command.scheduleRevision !== scheduleRevision) return conflict();
  const day = days.find(item => item.date === command.date);
  if (!day || !day.ready) return invalid();
  const record = store.days[day.date];
  const next = nextReview(command, day, record, new Set(focusOptions.map(o => o.label)));
  if (!next.ok) return next;
  const previous = day.review?.result;
  if (previous && previous.status === next.result?.status && same(previous.delivered, next.result.delivered)) return conflict();
  const event = {
    actorId: actor.id, name: [actor.firstName, actor.lastName].filter(Boolean).join(" ").slice(0, 100) || "Coach",
    at: now.toUTC().toISO(), revision: revision + 1, undo: command.action === "undo", result: next.result,
  };
  // Freeze the first confirmed plan, not a guessed pre-session snapshot.
  // Keep the private record in the backed-up value, outside all shared day fields.
  store.days[day.date] = { plan: day.plan, events: [event, ...(record?.events || [])] };
  if (Buffer.byteLength(JSON.stringify(store)) > 1024 * 1024) return unavailable();
  state[deliveryKey] = store;
  const value = JSON.stringify(state);
  const saved = await write(entry, value);
  if (!saved.ok) return saved.conflict ? conflict() : unavailable();
  const persisted = saved.entry;
  if (persisted?.revision !== event.revision || persisted.value !== value) return unavailable();
  return { ok: true, start, savedRevision: event.revision, date: day.date, review: visibleReview(event) };
}

module.exports = { deliveryWeek };
