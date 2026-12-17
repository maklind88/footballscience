const { validDate, recent } = require("./periodization-history.js");
const invalid = () => ({ ok: false, status: 400, reason: "Select a previous training day and empty fields." });
const conflict = () => ({ ok: false, status: 409, reason: "Plan changed. Refresh and check the selection." });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function trainingCalendar(readRecord) {
  const { createPeriodizationStateAdapter } = await import("../../src/modules/periodization/periodization-state.mjs");
  const { scheduleStorageKey, scheduleEventTypes, selectScheduleEventsForDate } = await import("../../src/modules/schedule/events.mjs");
  const schedule = await readRecord(scheduleStorageKey);
  const events = schedule.ok && !schedule.entry?.removed && JSON.parse(schedule.entry?.value || "{}").events;
  if (!Array.isArray(events)) return { ok: false, status: 503, reason: "Cannot verify the training dates." };
  const adapter = createPeriodizationStateAdapter({
    getAllScheduleEvents: () => events, getScheduleEventsForDate: d => selectScheduleEventsForDate(events, d),
    getScheduleEventLabel: type => scheduleEventTypes[type]?.label || "",
  });
  return { ok: true, adapter, events, revision: schedule.entry.revision };
}

// The browser sends the exact preview for comparison, never the values to save.
async function previewFields(state, date, command, readRecord) {
  const { from, choices } = command;
  if (Object.keys(command).length !== 3 || !validDate(from) || from >= date || !Array.isArray(choices) ||
    !choices.length || choices.length > 4 || new Set(choices.map(item => item?.id)).size !== choices.length) return invalid();
  if (!state.days[from]) return conflict();
  const { reuseOptions } = await import("../../src/modules/periodization/periodization-reuse.mjs");
  const calendar = await trainingCalendar(readRecord);
  if (!calendar.ok) return calendar;
  const { adapter } = calendar;
  const target = adapter.getPeriodizationDay(date, state);
  const available = reuseOptions(adapter.getPeriodizationDay(from, state), target);
  const fields = {};
  for (const choice of choices) {
    const option = available.find(o => o.id === choice?.id);
    if (!option || !same(option.fields, choice.fields)) return conflict();
    Object.assign(fields, option.fields);
  }
  // Match the normal editor's initialization for a scheduled but unsaved date.
  state.days[date] ??= adapter.getDefaultPeriodizationDay(date);
  return { ok: true, fields, from };
}

function undoFields(entry, date, actor, command, day) {
  if (Object.keys(command).length !== 2 || command.undo !== true) return invalid();
  const event = recent(entry).find(item => item.revision === command.revision && item.date === date);
  if (!event?.reusedFrom || event.actorId !== actor.id || !day ||
      event.changes.some(c => !same(day[c.field], c.after))) return conflict();
  return { ok: true, undo: true, from: event.reusedFrom,
    fields: Object.fromEntries(event.changes.map(c => [c.field, c.before])) };
}

async function reuseValue(entry, date, actor, command, readRecord) {
  if (!validDate(date) || !Number.isSafeInteger(command?.revision) || command.revision < 1) return invalid();
  if (!entry?.value || entry.removed || entry.revision !== command.revision) return conflict();
  const state = JSON.parse(entry.value);
  if (!state?.days || typeof state.days !== "object" || Array.isArray(state.days)) return conflict();
  const reuse = command.undo ? undoFields(entry, date, actor, command, state.days[date])
    : await previewFields(state, date, command, readRecord);
  if (!reuse.ok) return reuse;
  if (!writeFields(state.days[date], reuse.fields)) return conflict();
  return { ok: true, value: JSON.stringify(state), reuse };
}

function writeFields(day, fields) {
  const times = { ...day.fieldUpdatedAt };
  for (const [field, value] of Object.entries(fields)) {
    const stamp = Math.max(Date.now(), (new Date(times[field]).getTime() || 0) + 1);
    if (!Number.isFinite(new Date(stamp).getTime())) return false;
    times[field] = new Date(stamp).toISOString();
    day[field] = value;
  }
  day.fieldUpdatedAt = times;
  return true;
}

module.exports = { reuseValue, trainingCalendar, writeFields };
