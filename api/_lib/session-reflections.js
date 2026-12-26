const { validDate } = require("./periodization-history.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { writeAppStateRecord } = require("./app-state-records-database.js");
const { trainingAccess, getEligibleDays, trainingContext } = require("./home-training-notices.js");

// Keep the existing team record and schema. Each coach has a separate record
// and revision for their personal reflection. Never accept a target author.
const teamPrefix = ctx => "fs-training-reflection-v1:" + ctx.team.id + ":";
const myPrefix = ctx => "fs-coach-reflection-v1:" + ctx.team.id + ":";
const keyFor = (ctx, date, author) => author ? myPrefix(ctx) + date + ":" + author : teamPrefix(ctx) + date;
const teamPrompts = ["worked", "adjust", "next"];
const personalPrompts = ["performance", "next"];
const legacyPersonalPrompts = ["observed", ...personalPrompts];
// Older clients and saved notes may include the retired question, even on the same day.
function answerFields(author, answers) {
  if (!author) return teamPrompts;
  return Object.hasOwn(answers, "observed") ? legacyPersonalPrompts : personalPrompts;
}
const validAnswer = text => typeof text === "string" && text.trim().length > 0 && text.length <= 1500
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text);
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });
const success = (ctx, data) => ({ status: 200, payload: { ok: true, userId: ctx.actor.id, teamId: ctx.team.id, ...data } });

// The bell reads only the shared keys and this coach's own keys. A separate
// authorized projection reads other coaches' records on explicit request.
async function dateIndex(ctx, prefix, suffix, rows) {
  const days = new Set();
  for (let offset = 0; ; offset += 500) {
    const result = await rows("platform_app_state_records", {
      organization_id: "eq." + ctx.team.organizationId, state_key: "like." + prefix + "*" + suffix,
      module_id: "eq.session-planner", removed: "eq.false", select: "state_key", order: "state_key.desc",
      limit: "500", offset: String(offset),
    });
    if (!result.ok || !Array.isArray(result.rows)) throw new Error("History unavailable");
    for (const row of result.rows) {
      const day = row.state_key?.slice(prefix.length, prefix.length + 10);
      if (!validDate(day) || row.state_key !== prefix + day + suffix || days.has(day)) throw new Error("Invalid history");
      days.add(day);
    }
    if (result.rows.length < 500) return days;
  }
}

function completedDates(ctx, { rows = fetchRows } = {}) {
  return dateIndex(ctx, teamPrefix(ctx), "", rows);
}

function personalDates(ctx, { rows = fetchRows } = {}) {
  if (!isUuid(ctx.actor.id)) throw new Error("Missing author");
  return dateIndex(ctx, myPrefix(ctx), ":" + ctx.actor.id, rows);
}

function parseDay(ctx, date, author, entry) {
  if (entry.key !== keyFor(ctx, date, author) || entry.organizationId !== ctx.team.organizationId ||
    entry.moduleId !== "session-planner" || entry.removed || !Number.isSafeInteger(entry.revision) || entry.revision < 1)
    throw new Error("Invalid record");
  const record = JSON.parse(entry.value);
  if (record.date !== date || record.teamId !== ctx.team.id || !Array.isArray(record.entries)
    || !record.entries.length || record.entries.some(r => !Number.isSafeInteger(r.at) || !isUuid(r.author)
      || (author && r.author !== author) || !answerFields(author, r).every(p => validAnswer(r[p])))) throw new Error("Invalid review");
  return { revision: entry.revision, entries: record.entries };
}

async function dayRecord(ctx, date, author) {
  const { ok, entry } = await ctx.deps.readRecord(keyFor(ctx, date, author), ctx.team.organizationId);
  if (!ok) throw new Error("Read unavailable");
  return entry ? parseDay(ctx, date, author, entry) : { revision: 0, entries: [] };
}

async function save(ctx, date, body, write) {
  const scope = body?.scope === undefined ? "team" : body.scope;
  const author = scope === "personal" ? ctx.actor.id : null;
  const fields = answerFields(author, body);
  const keys = [...fields, "teamId", "date", "revision"];
  // Older clients only know the three shared fields.
  if (author || body?.scope !== undefined) keys.push("scope");
  if (!body || !["team", "personal"].includes(scope) || body.teamId !== ctx.team.id || body.date !== date ||
    Object.keys(body).sort().join(",") !== keys.sort().join(",") || !fields.every(p => validAnswer(body[p])))
    return fail(400, author ? "Answer both questions." : "Complete all three reflections.");
  const record = await dayRecord(ctx, date, author);
  if (body.revision !== record.revision) return fail(409, "This reflection has changed.");
  const item = { at: ctx.now, author: ctx.actor.id, ...Object.fromEntries(fields.map(p => [p, body[p].trim()])) };
  const value = JSON.stringify({ teamId: ctx.team.id, date, entries: [item, ...record.entries] });
  if (Buffer.byteLength(value) > 512 * 1024) return fail(413, "This training day is full.");
  const key = keyFor(ctx, date, author);
  const result = await write({ key, organizationId: ctx.team.organizationId, moduleId: "session-planner",
    mergePolicy: author ? "coach-reflections-v1" : "training-reflections-v1",
    updatedBy: ctx.actor.id, value, revision: record.revision + 1 }, record.revision);
  if (result.status === 409) return fail(409, "This reflection has changed.");
  if (!result.ok || result.entry?.value !== value || result.entry.revision !== record.revision + 1 ||
    result.entry.key !== key || result.entry.organizationId !== ctx.team.organizationId ||
    result.entry.moduleId !== "session-planner" || result.entry.removed)
    return fail(503, "Save could not be confirmed.");
  return success(ctx, { date, scope, saved: true });
}

const personalAnswers = ({ observed, performance, next, at }) => ({
  ...(observed && { observed }), performance, next, at,
});

async function reflect(ctx, requestedDate, body, {
  access = trainingAccess, eligible = getEligibleDays, context = trainingContext, completed = completedDates,
  personal = personalDates, write = writeAppStateRecord,
} = {}) {
  if (!await access(ctx, ctx.deps)) return fail(403, "Coaching access required.");
  if (body !== undefined && !requestedDate) return fail(400, "Choose a training day.");
  const history = { ...ctx, history: true };
  const [slots, shared, mine] = await Promise.all([eligible(history, ctx.deps), completed(ctx), personal(ctx)]);
  const days = [...new Set([...shared, ...mine, ...slots.map(row => row.date)])].sort().reverse();
  const date = requestedDate || days[0];
  if (requestedDate && (!validDate(date) || !days.includes(date))) return fail(400, "Choose a training day.");
  if (!date) return success(ctx, { days: [] });
  if (body !== undefined) return save(ctx, date, body, write);
  const [team, own, extra] = await Promise.all([
    dayRecord(ctx, date), dayRecord(ctx, date, ctx.actor.id), context(history, date, ctx.deps),
  ]);
  return success(ctx, {
    days: days.map(day => ({ date: day, saved: shared.has(day), personalSaved: mine.has(day) })),
    date, revision: team.revision,
    entries: team.entries.map(({ author, at, worked, adjust, next }) => ({ mine: author === ctx.actor.id, at, worked, adjust, next })),
    personal: { revision: own.revision, entries: own.entries.map(personalAnswers) },
    notes: extra.notes, ...(extra.plan && { plan: extra.plan }),
  });
}

module.exports = { reflect, completedDates, personalDates, myPrefix, parseDay, personalAnswers, success, fail };
