const { validDate } = require("./periodization-history.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { canReadCoaches, namesForCoaches } = require("./reflection-readers.js");
const { myPrefix, parseDay, personalAnswers, success, fail } = require("./session-reflections.js");

// The private reader is read-only and completely independent of the editor.
// It never returns the exercise notes, shared record, roster, or author IDs.
async function readCoaches(ctx, requestedDate, {
  allowed = canReadCoaches, names = namesForCoaches, rows = fetchRows,
} = {}) {
  if (await allowed(ctx) !== true) return fail(403, "Reader access required.");
  if (requestedDate && !validDate(requestedDate)) return fail(400, "Choose a date.");
  const prefix = myPrefix(ctx);
  const filters = {
    organization_id: "eq." + ctx.team.organizationId, module_id: "eq.session-planner", removed: "eq.false",
    order: "state_key.desc",
  };
  const dates = new Set();
  for (let offset = 0; ; offset += 500) {
    const list = await rows("platform_app_state_records", {
      ...filters, state_key: "like." + prefix + "*", select: "state_key", offset: String(offset), limit: "500",
    });
    if (!list.ok || !Array.isArray(list.rows)) throw new Error("Unable to list training days.");
    for (const { state_key: key } of list.rows) {
      const [date, author] = key.slice(prefix.length).split(":");
      if (!isUuid(author) || !validDate(date) || key !== prefix + date + ":" + author) throw new Error("Wrong record.");
      dates.add(date);
    }
    if (list.rows.length < 500) break;
  }
  if (requestedDate) dates.add(requestedDate);
  const days = [...dates].sort().reverse().map(date => ({ date }));
  const date = requestedDate || days[0]?.date;
  if (!date) return success(ctx, { view: "coaches", days, coaches: [] });
  const keyPrefix = prefix + date + ":";
  const result = await rows("platform_app_state_records", {
    ...filters, state_key: "like." + keyPrefix + "*", limit: "201",
    select: "organization_id,state_key,module_id,removed,value,revision",
  });
  if (!result.ok || !Array.isArray(result.rows) || result.rows.length > 200) throw new Error("Review unavailable.");
  const records = new Map();
  for (const row of result.rows) {
    const author = row.state_key.slice(keyPrefix.length);
    if (!isUuid(author) || records.has(author) || row.removed !== false) throw new Error("Invalid coach record.");
    const record = parseDay(ctx, date, author, {
      key: row.state_key, organizationId: row.organization_id, moduleId: row.module_id, removed: row.removed,
      revision: row.revision, value: row.value,
    });
    records.set(author, record.entries.map(personalAnswers));
  }
  const labels = records.size ? await names(ctx, [...records.keys()]) : new Map();
  const coaches = Array.from(records, ([id, entries]) => ({
    name: labels.get(id) || (id === ctx.actor.id ? "You" : "Coach"), entries,
  })).sort((a, b) => a.name.localeCompare(b.name));
  return success(ctx, { view: "coaches", days, date, coaches });
}

module.exports = { readCoaches };
