const { validDate } = require("./periodization-history.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { canReadCoaches, namesForCoaches } = require("./reflection-readers.js");
const { myPrefix, parseDay, personalAnswers, success, fail } = require("./session-reflections.js");

// Build the season index from record keys. Only the requested day needs answer text.
async function coachDays(rows, filters, prefix, range) {
  const dates = new Map();
  for (let offset = 0; ; offset += 500) {
    const list = await rows("platform_app_state_records", {
      ...filters, state_key: "like." + prefix + "*", select: "state_key", offset: String(offset), limit: "500",
    });
    if (!list.ok || !Array.isArray(list.rows)) throw new Error("Unable to list training days.");
    for (const { state_key: key } of list.rows) {
      const [date, author] = key.slice(prefix.length).split(":");
      if (!isUuid(author) || !validDate(date) || key !== prefix + date + ":" + author) throw new Error("Wrong record.");
      if (range && (date < range.from || date > range.to)) continue;
      if (!dates.has(date)) dates.set(date, new Set());
      dates.get(date).add(author);
    }
    if (list.rows.length < 500) break;
  }
  return dates;
}

// Keep author IDs, the shared reflection and exercise notes out of the reader.
async function readCoaches(ctx, requestedDate, {
  allowed = canReadCoaches, names = namesForCoaches, rows = fetchRows, range,
} = {}) {
  if (await allowed(ctx) !== true) return fail(403, "Reader access required.");
  if (requestedDate && !validDate(requestedDate)) return fail(400, "Choose a date.");
  if (range && (!validDate(range.from) || !validDate(range.to) || range.from > range.to ||
    (requestedDate && (requestedDate < range.from || requestedDate > range.to)))) return fail(400, "Choose a valid season.");
  const prefix = myPrefix(ctx);
  const filters = {
    organization_id: "eq." + ctx.team.organizationId, module_id: "eq.session-planner", removed: "eq.false",
    order: "state_key.desc",
  };
  // The legacy day picker needs its full list on each response. Season Review
  // requests the index once and rechecks reader access for each subsequent day.
  const dates = range && requestedDate ? new Map() : await coachDays(rows, filters, prefix, range);
  if (requestedDate && !dates.has(requestedDate)) dates.set(requestedDate, new Set());
  const days = [...dates.keys()].sort().reverse().map(date => ({ date }));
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
  const authors = new Set(records.keys());
  if (range) for (const ids of dates.values()) for (const id of ids) authors.add(id);
  const labels = authors.size ? await names(ctx, [...authors]) : new Map();
  const label = id => labels.get(id) || (id === ctx.actor.id ? "You" : "Coach");
  if (range) {
    dates.set(date, new Set(records.keys()));
    for (const day of days) day.names = [...dates.get(day.date)].map(label).sort((a, b) => a.localeCompare(b));
  }
  const coaches = Array.from(records, ([id, entries]) => ({
    name: label(id), entries,
  })).sort((a, b) => a.name.localeCompare(b.name));
  return success(ctx, { view: "coaches", days, date, coaches });
}

module.exports = { readCoaches };
