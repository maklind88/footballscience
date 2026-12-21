const { validDate } = require("./periodization-history.js");
const { fetchRows } = require("./leaderboard-database.js");
const { writeAppStateRecord } = require("./app-state-records-database.js");
const { trainingAccess, getEligibleDays, trainingContext } = require("./home-training-notices.js");

// A whole-day review is independent of exercise notes, notifications and the mutable training plan.
// One CAS record per team/day. Later reflections are appended, never replaced by an older tab.
const prefix = ctx => "fs-training-reflection-v1:" + ctx.team.id + ":";
const prompts = ["worked", "adjust", "next"];
const validAnswer = text => typeof text === "string" && text.trim().length > 0 && text.length <= 1500
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text);
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });

// Only keys are needed to reconcile reminders. Never load coaching prose in the bell.
async function completedDates(ctx, { rows = fetchRows } = {}) {
  const days = new Set();
  for (let offset = 0; ; offset += 500) {
    const result = await rows("platform_app_state_records", {
      organization_id: "eq." + ctx.team.organizationId, state_key: "like." + prefix(ctx) + "*",
      module_id: "eq.session-planner", removed: "eq.false", select: "state_key", order: "state_key.desc",
      limit: "500", offset: String(offset),
    });
    if (!result.ok || !Array.isArray(result.rows)) throw new Error("History unavailable");
    for (const row of result.rows) {
      const day = row.state_key?.slice(prefix(ctx).length);
      if (!validDate(day) || row.state_key !== prefix(ctx) + day || days.has(day)) throw new Error("Invalid history");
      days.add(day);
    }
    if (result.rows.length < 500) return days;
  }
}

async function dayRecord(ctx, date) {
  const key = prefix(ctx) + date;
  const { ok, entry } = await ctx.deps.readRecord(key, ctx.team.organizationId);
  if (!ok) throw new Error("Read unavailable");
  if (!entry) return { revision: 0, entries: [] };
  if (entry.key !== key || entry.organizationId !== ctx.team.organizationId || entry.moduleId !== "session-planner" ||
    entry.removed || !Number.isSafeInteger(entry.revision) || entry.revision < 1) throw new Error("Invalid record");
  const record = JSON.parse(entry.value);
  if (record.date !== date || record.teamId !== ctx.team.id || !Array.isArray(record.entries)
    || !record.entries.length || record.entries.some(r => !Number.isSafeInteger(r.at)
      || typeof r.author !== "string" || !prompts.every(p => validAnswer(r[p])))) throw new Error("Invalid review");
  return { revision: entry.revision, entries: record.entries };
}

async function reflect(ctx, requestedDate, body, {
  access = trainingAccess, eligible = getEligibleDays, context = trainingContext, completed = completedDates,
  write = writeAppStateRecord,
} = {}) {
  if (!await access(ctx, ctx.deps)) return fail(403, "Coaching access required.");
  if (body !== undefined && !requestedDate) return fail(400, "Choose a training day.");
  const history = { ...ctx, history: true };
  const [slots, saved] = await Promise.all([eligible(history, ctx.deps), completed(ctx)]);
  const days = [...new Set([...saved, ...slots.map(row => row.date)])].sort().reverse();
  const date = requestedDate || days[0];
  if (requestedDate && (!validDate(date) || !days.includes(date))) return fail(400, "Choose a training day.");
  const success = data => ({ status: 200, payload: { ok: true, userId: ctx.actor.id, teamId: ctx.team.id, ...data } });
  if (body === undefined && !date) return success({ days: [] });
  const record = await dayRecord(ctx, date);
  if (body !== undefined) {
    if (!body || body.teamId !== ctx.team.id || body.date !== date ||
      Object.keys(body).sort().join(",") !== "adjust,date,next,revision,teamId,worked" ||
      !prompts.every(p => validAnswer(body[p]))) return fail(400, "Complete all three reflections.");
    if (body.revision !== record.revision) return fail(409, "Another coach saved a reflection. Reload this day before adding yours.");
    const item = { at: ctx.now, author: ctx.actor.id, ...Object.fromEntries(prompts.map(p => [p, body[p].trim()])) };
    const value = JSON.stringify({ teamId: ctx.team.id, date, entries: [item, ...record.entries] });
    if (Buffer.byteLength(value) > 512 * 1024) return fail(413, "This training day is full.");
    const result = await write({ key: prefix(ctx) + date, organizationId: ctx.team.organizationId,
      moduleId: "session-planner", mergePolicy: "training-reflections-v1", updatedBy: ctx.actor.id,
      value, revision: record.revision + 1 }, record.revision);
    if (result.status === 409) return fail(409, "Another coach saved a reflection. Reload this day before adding yours.");
    if (!result.ok || result.entry?.value !== value || result.entry.revision !== record.revision + 1 ||
      result.entry.key !== prefix(ctx) + date || result.entry.organizationId !== ctx.team.organizationId ||
      result.entry.moduleId !== "session-planner" || result.entry.removed)
      return fail(503, "Save could not be confirmed.");
    return success({ date, saved: true });
  }
  const extra = await context(history, date, ctx.deps);
  return success({
    days: days.map(day => ({ date: day, saved: saved.has(day) })), date, revision: record.revision,
    entries: record.entries.map(({ author, at, worked, adjust, next }) => ({ mine: author === ctx.actor.id, at, worked, adjust, next })),
    notes: extra.notes, ...(extra.plan && { plan: extra.plan }),
  });
}

module.exports = { reflect, completedDates };
