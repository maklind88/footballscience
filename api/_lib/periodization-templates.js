const { randomUUID } = require("node:crypto");
const { recent, validDate } = require("./periodization-history.js");
const { trainingCalendar, writeFields } = require("./periodization-reuse.js");
const key = "microcycleTemplatesV1";
const deliveryKey = "periodizationDeliveryV1";
const invalid = reason => ({ ok: false, status: 400, reason: reason || "Invalid template selection." });
const conflict = () => ({ ok: false, status: 409, reason: "The plan or Schedule changed. Refresh and review the week." });
const oneMatch = "Choose a week with exactly one match in Schedule.";

// Keep snapshots in the backed-up plan, but never include them in shared sync payloads.
function sharedPlan(value) {
  if (!value || (!value.includes(key) && !value.includes(deliveryKey))) return value;
  const plan = JSON.parse(value);
  if (!plan || (!Object.hasOwn(plan, key) && !Object.hasOwn(plan, deliveryKey))) return value;
  delete plan[key];
  delete plan[deliveryKey];
  return JSON.stringify(plan);
}

function manage(state, owner, templates, start, slots, command) {
  if (Object.keys(command).length !== 4) return invalid();
  if (command.action === "delete") {
    if (!templates.some(t => t.id === command.id)) return conflict();
    state[key] = state[key].filter(t => t.owner !== owner || t.id !== command.id);
    return { ok: true, value: JSON.stringify(state) };
  }
  const name = typeof command.name === "string" ? command.name.trim().normalize("NFC") : "";
  if (!name || name.length > 60 || /[<>\x00-\x1f\x7f]/.test(name)) return invalid("Enter a name of up to 60 characters.");
  if (!Object.keys(slots).length) return invalid("No training fields to save.");
  if (templates.some(t => t.name.toLowerCase() === name.toLowerCase())) return invalid("Choose a different template name.");
  if (templates.length >= 24) return invalid("Remove a template before saving another.");
  const template = { id: randomUUID(), owner, name, source: start, slots };
  if (Buffer.byteLength(JSON.stringify(template)) > 24576) return invalid("This week is too large for a template.");
  state[key] = [...(state[key] || []), template];
  if (Buffer.byteLength(JSON.stringify(state[key])) > 1024 * 1024) return invalid("Template storage is full.");
  return { ok: true, value: JSON.stringify(state), id: template.id };
}

function undoPatches(entry, state, owner, start, dates) {
  const events = recent(entry).filter(e => e.revision === entry.revision);
  const patches = {};
  for (const e of events) {
    if (e.weekStart !== start || e.weekAction !== "apply" || e.actorId !== owner ||
        !dates.includes(e.date) || e.changes.some(c =>
          JSON.stringify(state.days[e.date]?.[c.field]) !== JSON.stringify(c.after))) return null;
    patches[e.date] = Object.fromEntries(e.changes.map(c => [c.field, c.before]));
  }
  return patches;
}

async function weekOperation(entry, start, actor, command, readRecord) {
  if (!validDate(start) || new Date(start).getUTCDay() !== 1 || start > "9999-12-25") return invalid("Choose a Monday.");
  if (!entry?.value || !Number.isSafeInteger(entry.revision) || entry.revision < 1) return conflict();
  const state = JSON.parse(entry.value);
  if (!state?.days || typeof state.days !== "object" || Array.isArray(state.days)) return conflict();
  const calendar = await trainingCalendar(readRecord);
  if (!calendar.ok) return calendar;
  const { events, adapter, revision: scheduleRevision } = calendar;
  if (!Number.isSafeInteger(scheduleRevision) || scheduleRevision < 1) return conflict();
  const { describeWeek, weekPatches, captureSlots, templateGroups, weekDates } =
    await import("../../src/modules/periodization/periodization-templates.mjs");
  const days = describeWeek(start, events, date => adapter.getPeriodizationDay(date, state));
  const templates = (state[key] || []).filter(t => t.owner === actor.id).map(({ id, name, source, slots }) =>
    ({ id, name, source, slots }));
  if (command === undefined) return { ok: true, start, revision: entry.revision, scheduleRevision, templates,
    days: days || [], reason: days ? "" : oneMatch };
  if (!command || !["save", "delete", "apply", "undo"].includes(command.action)) return invalid();
  if (command.revision !== entry.revision || command.scheduleRevision !== scheduleRevision) return conflict();
  if (!days) return invalid(oneMatch);
  if (["save", "delete"].includes(command.action)) {
    return manage(state, actor.id, templates, start, captureSlots(days), command);
  }
  let patches;
  if (command.action === "undo") {
    if (Object.keys(command).length !== 3) return invalid();
    patches = undoPatches(entry, state, actor.id, start, weekDates(start));
  } else {
    const { id, groups } = command;
    if (Object.keys(command).length !== 5 || !Array.isArray(groups) || !groups.length ||
        new Set(groups).size !== groups.length || groups.some(g => typeof g !== "string" ||
          !Object.hasOwn(templateGroups, g))) return invalid();
    const template = templates.find(t => t.id === id);
    if (!template) return conflict();
    patches = weekPatches(days, template.slots, groups);
  }
  if (!patches || !Object.keys(patches).length) return conflict();
  for (const [date, fields] of Object.entries(patches)) {
    state.days[date] ??= adapter.getDefaultPeriodizationDay(date);
    if (!writeFields(state.days[date], fields)) return conflict();
  }
  return { ok: true, value: JSON.stringify(state), week: { start, action: command.action, patches } };
}

module.exports = { key, deliveryKey, sharedPlan, weekOperation };
