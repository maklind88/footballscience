const { validDate } = require("./periodization-history.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { canReadCoaches, namesForCoaches, isOwner } = require("./reflection-readers.js");
const { expectedResponses, distinctNames } = require("./coach-response-overview.js");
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
  allowed = canReadCoaches, names = namesForCoaches, rows = fetchRows, range, roster, training,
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
  // Only the owner's season view includes the coaching roster. Granted readers
  // continue to receive the saved-answer archive, without the attendance list.
  const ownerView = range && isOwner(ctx.actor);
  const [dates, overview] = await Promise.all([
    !ownerView && range && requestedDate ? new Map() : coachDays(rows, filters, prefix, range),
    ownerView ? expectedResponses(ctx, range, { roster, training }).catch(() => null) : null,
  ]);
  const status = overview ? { overview: true } : ownerView ? { overviewUnavailable: true } : {};
  if (overview) for (const day of overview.expected.keys()) {
    if (!dates.has(day)) dates.set(day, new Set());
  }
  if (requestedDate && !dates.has(requestedDate)) dates.set(requestedDate, new Set());
  const days = [...dates.keys()].sort().reverse().map(date => ({ date }));
  const date = requestedDate || days[0]?.date;
  if (!date) return success(ctx, { view: "coaches", days, coaches: [], ...status });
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
  const unknown = [...authors].filter(id => !overview?.byId.has(id));
  const labels = unknown.length ? await names(ctx, unknown) : new Map();
  const nameOf = id => overview?.byId.get(id)?.name || labels.get(id) || (id === ctx.actor.id ? "You" : "Coach");
  if (overview) for (const id of overview.byId.keys()) authors.add(id);
  const distinct = overview && distinctNames(authors, nameOf);
  const label = id => distinct?.get(id) || nameOf(id);
  if (range) {
    dates.set(date, new Set(records.keys()));
    const sorted = ids => [...ids].map(label).sort((a, b) => a.localeCompare(b));
    for (const day of days) {
      const saved = dates.get(day.date);
      day.names = sorted(saved);
      if (!overview) continue;
      const expected = overview.expected.get(day.date);
      day.tracked = Boolean(expected);
      day.pending = sorted((expected || []).filter(id => !saved.has(id)));
      // Keep historic submissions readable without inventing a perfect season
      // rate for former staff whose expected dates are no longer known.
      if (expected) {
        const extra = [...saved].filter(id => !expected.includes(id));
        if (extra.length) day.outsideRoster = sorted(extra);
      }
    }
  }
  const coaches = Array.from(records, ([id, entries]) => ({
    name: label(id), entries,
  })).sort((a, b) => a.name.localeCompare(b.name));
  return success(ctx, { view: "coaches", days, date, coaches, ...status });
}

module.exports = { readCoaches };
