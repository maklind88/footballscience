const { validDate, recent } = require("./periodization-history.js");
const { trainingCalendar, writeFields } = require("./periodization-reuse.js");

const invalid = () => ({ ok: false, status: 400, reason: "Choose a training day and a valid focus." });
const conflict = () => ({ ok: false, status: 409, reason: "The plan or Schedule changed. Review the week again." });

function undoAddition(entry, start, actor, day) {
  const events = recent(entry).filter(event => event.revision === entry.revision);
  const [last] = events;
  if (events.length !== 1 || last.actorId !== actor.id || last.weekAction !== "focus" ||
      last.weekStart !== start || last.date !== day.date || !last.changes.length ||
      last.changes.some(c => !["matchPhases", "subPhases"].includes(c.field) ||
        JSON.stringify(day[c.field]) !== JSON.stringify(c.after))) return null;
  return Object.fromEntries(last.changes.map(change => [change.field, change.before]));
}

async function focusOperation(entry, start, actor, command, readRecord, canRestore) {
  if (!validDate(start) || new Date(start).getUTCDay() !== 1 || start > "9999-12-25") return invalid();
  if (!entry?.value || entry.removed || !Number.isSafeInteger(entry.revision) || entry.revision < 1) return conflict();
  const state = JSON.parse(entry.value);
  if (!state?.days || typeof state.days !== "object" || Array.isArray(state.days)) return conflict();
  const undo = command?.action === "undo";
  if (command !== undefined) {
    if (!validDate(command?.date) || !["add", "undo"].includes(command.action) ||
        Object.keys(command).length !== (undo ? 4 : 5) || (!undo && typeof command.label !== "string")) return invalid();
    if (undo && !canRestore) return { ok: false, status: 403, reason: "Restore access required." };
    if (command.revision !== entry.revision) return conflict();
  }
  const calendar = await trainingCalendar(readRecord);
  if (!calendar.ok) return calendar;
  const { adapter, events, revision: scheduleRevision } = calendar;
  if (!Number.isSafeInteger(scheduleRevision) || scheduleRevision < 1) return conflict();
  const { focusWeek, focusAddition, focusOptions } = await import("../../src/modules/periodization/periodization-focus.mjs");
  const days = focusWeek(start, date => adapter.getPeriodizationDay(date, state), () => events);
  if (command === undefined) return { ok: true, start, revision: entry.revision, scheduleRevision, days, canUndo: canRestore };
  if (command.scheduleRevision !== scheduleRevision) return conflict();
  const day = days.find(item => item.date === command.date);
  if (!day || (!undo && !focusOptions.some(option => option.label === command.label))) return invalid();
  const patch = undo ? undoAddition(entry, start, actor, day) : focusAddition(day, command.label);
  if (!patch) return conflict();
  state.days[day.date] ??= adapter.getDefaultPeriodizationDay(day.date);
  if (!writeFields(state.days[day.date], patch)) return conflict();
  return { ok: true, value: JSON.stringify(state), week: {
    start, action: undo ? "undoFocus" : "focus", patches: { [day.date]: patch },
  } };
}

module.exports = { focusOperation };
