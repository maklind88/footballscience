// Called after the same authenticated team and staff check as device assignments.
async function handleIdentities({ scope, week, end, write, params, body, readSources, registerRpc, reply, fail }) {
  if (params.get("week") !== week || params.get("activityId") !== "" || params.get("date") !== "")
    return fail(400, "Whistle names belong to the squad.");
  const { externalIdentities, reviewExternalNames } = await import("../../src/modules/performance/performance-external-identities.mjs");
  const { squadPlayerIds: players, players: roster } = await readSources(week,end);
  const args = {
    p_actor_id: scope.actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_provider: "whistle",
  };
  const run = changes => registerRpc("performance_gps_identities", { ...args, ...changes });
  const active = data => data.items.filter(r => players.has(r.playerId));
  const respond = (data, extra = {}) => reply(200, {
    ok:true, provider:"whistle", week, date:"", activityId:"", revision:data.revision,
    recordedAt:data.recordedAt, items:active(data), ...extra,
  });
  const conflict = () => fail(409, "Whistle names changed. Reload and review the current links.");
  try {
    const current = await run();
    if (!write) return respond(current);
    const { mode, revision, items, names } = body;
    if (mode === "match" && !Object.hasOwn(body,"items")) {
      try {
        return respond(current,{ preview:true, results:reviewExternalNames(active(current),roster,names) });
      } catch { return fail(422,"Check the names. Use up to 500 names per session."); }
    }
    if (!["preview","save"].includes(mode) || !Number.isSafeInteger(revision) || revision < 0 ||
        revision > 2147483646 || !Array.isArray(items) || !items.length ||
        Object.keys(body).some(k=>!["week","items","revision","mode"].includes(k)))
      return fail(400,"Review the Whistle changes.");
    const changes = new Map();
    for (const item of items) {
      if (!players.has(item?.playerId) || changes.has(item.playerId)) return fail(422,"Choose each active Squad player once.");
      if (item.clear !== undefined && (item.clear !== true || Object.keys(item).length !== 2))
        return fail(422,"Check the removal.");
      changes.set(item.playerId,item);
    }
    // Preserve inactive profiles without disclosing them. An explicit clear only affects the selected player.
    const retained = current.items.filter(row=>!changes.has(row.playerId));
    let next;
    try {
      next = externalIdentities([...retained,...items.filter(r=>!r.clear)],
        new Set([...players,...retained.map(r=>r.playerId)]), roster);
    } catch (e) { return fail(422,e.message); }
    const before = externalIdentities(current.items,new Set(current.items.map(r=>r.playerId)));
    const same = JSON.stringify(before) === JSON.stringify(next);
    if (revision !== current.revision && !same) return conflict();
    if (mode === "preview") return respond({ ...current,items:next },{ preview:true });
    if (same) return respond(current);
    return respond(await run({ p_base:revision, p_identities:next }));
  } catch (error) {
    if (error.code === "40001") return conflict();
    if (error.code === "42501") return fail(403,"Performance staff required.");
    if (error.code === "22023") return fail(422,"Check Whistle names and aliases.");
    return fail(503,"Whistle names are unavailable.");
  }
}
module.exports = { handleIdentities };
