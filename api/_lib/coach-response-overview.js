const { validDate } = require("./periodization-history.js");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { isOwner, canReadCoaches } = require("./reflection-readers.js");
const { myPrefix, fail } = require("./session-reflections.js");
const { reviewDays } = require("./home-training-notices.js");
const { reflectionRoster } = require("./coach-reflection-roster.js");
const { remindPending } = require("./coach-reflection-reminders.js");

// Expected responses are scoped to the current coaching staff and the dates on
// which their membership covers training. Never infer absences from past authors.
async function expectedResponses(ctx, range, { roster = reflectionRoster, training = reviewDays } = {}) {
  const [people, trainingDays] = await Promise.all([roster(ctx), training(ctx)]);
  const byId = new Map();
  for (const { id, name, since } of people) {
    if (!isUuid(id) || !name || byId.has(id) || (since && !validDate(since))) throw new Error("Invalid coaching staff.");
    byId.set(id, { name, since });
  }
  const expected = new Map();
  for (const { date } of trainingDays) {
    if (date < range.from || date > range.to || date > ctx.date) continue;
    const eligible = people.filter(person => !person.since || person.since <= date);
    expected.set(date, eligible.map(person => person.id));
  }
  return { byId, expected };
}

// Assign distinct display labels without sending membership or author IDs to the browser.
function distinctNames(ids, nameOf) {
  const labels = new Map();
  const used = new Set();
  for (const id of [...ids].sort()) {
    const base = nameOf(id);
    let label = base;
    for (let i = 2; used.has(label); i++) label = base + " (" + i + ")";
    used.add(label);
    labels.set(id, label);
  }
  return labels;
}

async function sendCoachReminder(ctx, date, body, {
  allowed = canReadCoaches, rows = fetchRows, remind = remindPending, ...sources
} = {}) {
  if (!isOwner(ctx.actor) || await allowed(ctx) !== true) return fail(403, "Team owner required.");
  if (!validDate(date) || date > ctx.date || !body || body.action !== "remind-pending" ||
      body.teamId !== ctx.team.id || body.date !== date || Object.keys(body).length !== 3)
    return fail(400, "Choose a completed training day.");
  const { expected } = await expectedResponses(ctx, { from: date, to: date }, sources);
  if (!expected.has(date)) return fail(409, "Training is no longer due.");
  // Recheck completion at send time, never accept recipients or text from the browser.
  const prefix = myPrefix(ctx) + date + ":";
  const replies = await rows("platform_app_state_records", {
    organization_id: "eq." + ctx.team.organizationId, module_id: "eq.session-planner",
    removed: "eq.false", select: "state_key", state_key: "like." + prefix + "*", limit: "201",
  });
  if (!replies.ok || !Array.isArray(replies.rows) || replies.rows.length > 200) throw new Error("Responses unavailable.");
  const pending = new Set(expected.get(date));
  for (const { state_key: key } of replies.rows) {
    const author = key.slice(prefix.length);
    if (!isUuid(author) || key !== prefix + author) throw new Error("Invalid response.");
    pending.delete(author);
  }
  return remind(ctx, date, [...pending]);
}

module.exports = { expectedResponses, distinctNames, sendCoachReminder };
