const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const shift = (week, offset) => new Date(Date.parse(week) + offset * 86400000).toISOString().slice(0, 10);
const staff = new Set(["performance", "admin", "club-admin", "team-admin"]);

// The server resolves the legacy team before entering here. Never take an actor, tenant or roster from an upload.
async function handleSourceRegister({
  params,
  scope,
  week,
  end,
  write,
  body,
  readSources,
  readBlocks,
  registerRpc,
  reply,
  fail,
}) {
  if (!scope.canEdit || !staff.has(scope.actor.role)) return fail(403, "Performance staff required.");
  const kind = params.get("kind");
  const weeks = Number(params.get("weeks") ?? 1);
  const history = params.get("history") === "1";
  const { inspectBatch, entryIdentity, sources } = await import("../../src/modules/performance/performance-intake.mjs");
  if (
    !Object.hasOwn(sources, kind) ||
    !Number.isInteger(weeks) ||
    weeks < 1 ||
    weeks > 13 ||
    (write && weeks !== 1) ||
    (history && (weeks !== 1 || write))
  )
    return fail(400, "Check type and range.");
  if (kind === "drill" && !hasModulePermission(scope.actor, "session-planner", "read"))
    return fail(403, "Session Planner access required.");
  const from = shift(week, (1 - weeks) * 7);
  const [data, blocks] = await Promise.all([readSources(from, end), kind === "drill" ? readBlocks(from, end) : []]);
  const players = data.squadPlayerIds;
  const activities = new Map(data.activities.map((a) => [a.id, a]));
  const args = {
    p_actor_id: scope.actor.id,
    p_organization_id: scope.organizationId,
    p_team_id: scope.teamId,
    p_week: week,
    p_kind: kind,
    p_weeks: weeks,
    p_history: history,
  };
  if (write) {
    const { raw, mapping = {}, links = [], label, revision, mode, version } = body;
    if (
      version !== 1 ||
      !["validate", "commit"].includes(mode) ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      revision > 2147483646 ||
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 80 ||
      /[\u0000-\u001f]/.test(label)
    ) {
      return fail(400, "Check source, mode and revision.");
    }
    const dates = new Set(Array.from({ length: 7 }, (_, i) => shift(week, i)));
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: scope.timeZone || "America/New_York" }).format(new Date());
    let batch;
    try {
      batch = inspectBatch(kind, raw, { players, activities, dates, today, blocks }, mapping, [], links);
    } catch {
      return fail(400, "Check input format, mapping and size.");
    }
    if (batch.issues.length)
      return reply(422, { ok: false, reason: "Resolve every row before saving.", issues: batch.issues });
    if (mode === "validate") return reply(200, { ok: true, kind, week, count: batch.count, validated: true, saved: false });
    Object.assign(args, {
      p_base: revision,
      p_source: label.trim(),
      p_raw: raw,
      p_mapping: { version, columns: mapping, links },
      p_entries: batch.items.map((item) => ({ ...item, key: entryIdentity(item) })),
    });
  }
  try {
    const result = await registerRpc("performance_source_register", args);
    const items = result.items.filter(
      (r) =>
        players.has(r.playerId) &&
        r.date >= from &&
        r.date < end &&
        (kind === "test" || activities.get(r.activityId)?.date === r.date),
    );
    return reply(200, { ok: true, week, kind, revision: result.revision, changed: result.changed, items });
  } catch (error) {
    if (error.code === "40001") return fail(409, "Updated elsewhere. Reload and review the latest results.");
    if (error.code === "42501") return fail(403, "Staff access changed.");
    if (error.code === "22023") return fail(422, "Check dates, duplicates or overlapping intervals.");
    if (error.code === "54000") return fail(413, "Select a shorter range.");
    return fail(503, "Performance register unavailable.");
  }
}
module.exports = { handleSourceRegister };
