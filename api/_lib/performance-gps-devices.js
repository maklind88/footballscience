const staffRoles = new Set(["admin", "club-admin", "team-admin", "performance"]);

// Use the same authenticated team resolver, Squad selector and Schedule read as Team week.
async function handleDevices({ scope, week, end, write, params, body, readSources, registerRpc, reply, fail }) {
  if (!scope.canEdit || !staffRoles.has(scope.actor.role)) return fail(403, "Performance staff required.");
  if (params.get("provider") === "whistle") {
    const { handleIdentities } = require("./performance-external-identities.js");
    return handleIdentities({ scope, week, end, write, params, body, readSources, registerRpc, reply, fail });
  }
  const { provider, assignmentRows, parseAssignmentCsv, reviewSessionDevices } =
    await import("../../src/modules/performance/performance-gps-devices.mjs");
  const activityId = params.get("activityId");
  const date = params.get("date");
  if (params.get("provider") !== provider || activityId === null || date === null ||
      Boolean(activityId) !== Boolean(date) || params.get("week") !== week)
    return fail(400, "Check device source and scope.");
  const { squadPlayerIds: players, activities } = await readSources(week, end);
  if (activityId && !activities.some(a => a.id === activityId && a.date === date))
    return fail(422, "Choose a scheduled session in this week.");
  const fields = {
    p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
    p_provider: provider, p_activity_id: activityId, p_date: date || null,
  };
  const run = async (changes = {}) => {
    const data = await registerRpc("performance_gps_devices", { ...fields, ...changes });
    const items = assignmentRows(data.items.filter(r => players.has(r.playerId)), players);
    return { revision: data.revision, recordedAt: data.recordedAt, source: data.source, items, changed: data.changed };
  };
  const respond = data => reply(200, { ok: true, provider, week, activityId, date, ...data });
  const conflict = () => fail(409, "Assignments or schedule changed. Reload before saving.");
  try {
    if (!write) return respond(await run());
    const { revision, raw, items, mode } = body;
    if (mode === "match") {
      if (!activityId || raw !== undefined || items !== undefined) return fail(400, "Select a session for matching.");
      const [defaults, session] = await Promise.all([run({ p_activity_id: "", p_date: null }), run()]);
      try {
        const results = reviewSessionDevices({ players, defaults: defaults.items, session: session.items, observations: body.observations });
        return respond({ results, revisions: [defaults.revision, session.revision], preview: true });
      } catch {
        return fail(422, "Check the device and athlete IDs.");
      }
    }
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > 2147483646 ||
        !["preview", "save"].includes(mode) || (raw === undefined) === (items === undefined) ||
        (raw !== undefined && typeof raw !== "string"))
      return fail(400, "Check device changes.");
    const current = await run();
    let next;
    try {
      next = raw === undefined ? assignmentRows(items, players) : parseAssignmentCsv(raw, players, current.items);
    } catch (error) {
      return fail(422, error.message);
    }
    const same = JSON.stringify(current.items) === JSON.stringify(next);
    if (revision !== current.revision && !same) return conflict();
    if (mode === "preview") return respond({ ...current, items: next, preview: true });
    if (same) return respond(current);
    return respond(await run({ p_base: revision, p_assignments: next, p_raw_csv: raw ?? null }));
  } catch (error) {
    if (error.code === "40001") return conflict();
    if (error.code === "42501") return fail(403, "Performance staff required.");
    if (error.code === "22023") return fail(422, "Check the device IDs and players.");
    return fail(503, "Device assignments are unavailable.");
  }
}
module.exports = { handleDevices };
