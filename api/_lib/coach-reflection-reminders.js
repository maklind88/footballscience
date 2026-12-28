const { isOwner } = require("./reflection-readers.js");
const { isUuid } = require("./leaderboard-contract.js");
const { validDate } = require("./periodization-history.js");
const { fail, success } = require("./session-reflections.js");
const { listAppStateRecords, writeAppStateRecord } = require("./app-state-records-database.js");

const policy = "coach-reflection-reminder-v1";
const keyFor = (team, date) => "fs-" + policy + ":" + team.id + ":" + date;
const uuid = id => typeof id === "string" && id.trim() === id && isUuid(id);
const recipients = ids => Array.isArray(ids) && ids.length <= 500 && ids.every(uuid) && new Set(ids).size === ids.length;
const active = ctx => ctx.team?.status === "active" && uuid(ctx.team.id) && uuid(ctx.team.organizationId);

function parse(team, date, entry) {
  if (!entry || entry.key !== keyFor(team, date) || entry.organizationId !== team.organizationId ||
      entry.moduleId !== "session-planner" || entry.mergePolicy !== policy || entry.removed !== false ||
      !uuid(entry.updatedBy) || !Number.isSafeInteger(entry.revision) || entry.revision < 1)
    throw new Error("Invalid reminder record.");
  const data = JSON.parse(entry.value);
  if (data.teamId !== team.id || data.date !== date || !recipients(data.recipientIds) ||
      !Number.isSafeInteger(data.at) || data.at <= 0) throw new Error("Invalid reminder.");
  return data;
}

// Only the server's refreshed training-day roster may supply pendingIds.
// A single compare-and-swap covers all recipients, including simultaneous clicks.
async function remindPending(ctx, date, pendingIds, { write = writeAppStateRecord } = {}) {
  if (!isOwner(ctx.actor) || !active(ctx)) return fail(403, "Owner access required.");
  if (!validDate(date) || !validDate(ctx.date) || date > ctx.date || !Number.isSafeInteger(ctx.now) ||
      !recipients(pendingIds)) return fail(400, "Choose a completed training day.");
  if (!pendingIds.length) return success(ctx, { date, reminded: 0 });

  const { team, now } = ctx;
  const key = keyFor(team, date);
  const current = await ctx.deps.readRecord(key, team.organizationId);
  if (!current?.ok) return fail(503, "Reminders unavailable.");
  const previous = current.entry === null ? null : parse(team, date, current.entry);
  if (previous && now - previous.at < 60_000) return fail(429, "A reminder was just sent.");

  const revision = current.entry?.revision ?? 0;
  const entry = { key, organizationId: team.organizationId, moduleId: "session-planner",
    mergePolicy: policy, updatedBy: ctx.actor.id, removed: false, revision: revision + 1,
    value: JSON.stringify({ teamId: team.id, date, at: now, recipientIds: pendingIds }) };
  const saved = await write(entry, revision);
  if (saved?.conflict || saved?.status === 409) return fail(409, "Reminders changed. Refresh this day.");
  if (!saved?.ok || Object.keys(entry).some(field => saved.entry?.[field] !== entry[field]))
    return fail(503, "Reminder could not be confirmed.");
  return success(ctx, { date, reminded: pendingIds.length, remindedAt: now });
}

// Home already removed completed or ineligible tasks. A reminder may only
// promote an existing personal task for this account, never create a new one.
async function withReminders(ctx, notices, list = listAppStateRecords) {
  if (!active(ctx) || !uuid(ctx.actor?.id)) return notices;
  const keys = new Map(notices.filter(row => row.kind === "training-review" && row.personalPending && validDate(row.date))
    .map(row => [keyFor(ctx.team, row.date), row.date]));
  const requested = [...keys.keys()];
  if (!requested.length) return notices;
  const reminders = new Map();
  // Bound the PostgREST URL. Never fetch a whole team's app-state or reflection text.
  for (let i = 0; i < requested.length; i += 50) {
    const batch = requested.slice(i, i + 50);
    const data = await list(ctx.team.organizationId, batch);
    if (!data?.ok || !Array.isArray(data.entries)) throw new Error("Reminders unavailable.");
    for (const entry of data.entries) {
      if (!batch.includes(entry.key)) throw new Error("Unexpected reminder.");
      const reminder = parse(ctx.team, keys.get(entry.key), entry);
      if (reminder.recipientIds.includes(ctx.actor.id)) reminders.set(reminder.date, reminder.at);
    }
  }
  return notices.map(row => row.kind === "training-review" && row.personalPending && reminders.has(row.date)
    ? { ...row, remindedAt: reminders.get(row.date) } : row);
}

module.exports = { remindPending, withReminders };
