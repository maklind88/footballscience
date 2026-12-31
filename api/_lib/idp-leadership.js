const { isUuid } = require("./leaderboard-contract.js");
const { projectLeadershipCoach } = require("./idp-leadership-coach.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");

const managers = new Set(["coach","admin","team-admin","club-admin","performance"]);
const writes = new Set(["leadership-goal","player-feedback-reply","player-feedback-status"]);
const fields = new Set(["playerId","id","title","description","reflectionPrompt","rowVersion","publishedRevision","share"]);
const finishFields = new Set(["operation","playerId","id","rowVersion","publishedRevision"]);
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });
const denied = fail(403, "Active Leadership access is required.");
const unavailable = fail(503, "Leadership is unavailable. Refresh before trying again.");
const validText = (v, limit) => typeof v === "string" && !v.includes("\0") && v.length <= limit;
const version = n => Number.isInteger(n) && n >= 0 && n < 2147483647;

// Only these three dedicated handlers have their own narrow role checks.
// Never allow a request body to select another IDP action via this route.
function leadershipWrite(req, actor) {
  if (req.method !== "POST" || actor.role !== "performance" || actor.playerOnly || actor.status !== "active") return false;
  const params = new URL(req.url, "https://footballscience.local").searchParams;
  return params.getAll("action").length === 1 && writes.has(params.get("action"));
}

async function isHead(actor, scope, rpc = callCheckinRpc) {
  if (scope?.actor?.id !== actor.id || actor.role !== "performance" || actor.status !== "active" || actor.playerOnly) return false;
  return await rpc("is_idp_leadership_head", {
    p_actor_id: actor.id,p_organization_id: scope.organizationId,p_team_id: scope.teamId,
  }) === true;
}

async function resolve(actor, action, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam, rpc = callCheckinRpc,
} = {}) {
  if (!isUuid(actor?.id) || actor.status !== "active" || actor.playerOnly || !managers.has(actor.role)) return null;
  const platform = await readScope(actor);
  if (!platform.ok || platform.actor?.id !== actor.id) return null;
  const scope = await resolveTeam(platform, action);
  if (scope?.actor?.id !== actor.id) return null;
  if (actor.role === "performance" && !await isHead(actor,scope,rpc)) return null;
  return { p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId };
}

async function leadershipDashboard(actor, players, deps = {}) {
  try {
    const scope = await resolve(actor,"read",deps);
    if (!scope) return {};
    const data = await (deps.rpc ?? callCheckinRpc)("read_idp_leadership_dashboard", scope);
    if (!Array.isArray(data?.goals)) return {};
    const byPlayer = new Map();
    for (const { playerId, ...goal } of data.goals) {
      if (!byPlayer.has(playerId)) byPlayer.set(playerId,[]);
      byPlayer.get(playerId).push(goal);
    }
    for (const row of players) row.leadershipGoals = byPlayer.get(row.profile?.player_id) ?? [];
    return { canManageLeadership: true, leadershipCoach: projectLeadershipCoach(data.coach) };
  } catch {
    // Unavailable optional data cannot disable the primary IDP view or grant access.
    return {};
  }
}

function validAssignment(input, finish) {
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).some(k => !(finish ? finishFields : fields).has(k))
    || !validText(input.playerId,160) || !input.playerId.trim() || input.playerId !== input.playerId.trim()) return false;
  if (input.id !== undefined) {
    if (typeof input.id !== "string" || input.id !== input.id.trim() || !isUuid(input.id)
      || !version(input.rowVersion) || input.rowVersion < 1 || !version(input.publishedRevision)) return false;
  } else if (finish || input.rowVersion !== undefined || (input.publishedRevision ?? 0) !== 0) return false;
  if (finish) return input.publishedRevision > 0;
  return validText(input.title,180) && input.title.trim() && validText(input.description ?? "",1200)
    && validText(input.reflectionPrompt ?? "",400) && typeof input.share === "boolean";
}

async function saveLeadershipGoal(actor, input, deps = {}) {
  const finish = input?.operation === "finish";
  if (!validAssignment(input,finish))
    return fail(400,"Check the player, assignment and reflection question.");
  try {
    const scope = await resolve(actor,"write",deps);
    if (!scope) return denied;
    const roster = await (deps.readRoster ?? readPerformanceRoster)(undefined, { squadOnly: true });
    if (!roster.some(player => player.id === input.playerId && !player.archived && player.idp?.status !== "archived")) return denied;
    const rpc = deps.rpc ?? callCheckinRpc;
    const saved = finish ? await rpc("finish_idp_leadership_goal", {
      ...scope, p_player_id: input.playerId, p_goal_id: input.id, p_version: input.rowVersion, p_revision: input.publishedRevision,
    }) : await rpc("save_idp_leadership_goal", {
      ...scope, p_player_id: input.playerId,p_goal_id: input.id ?? null,p_version: input.rowVersion ?? 0,
      p_revision: input.publishedRevision ?? 0,p_title: input.title.trim(),p_description: (input.description ?? "").trim(),
      p_prompt: (input.reflectionPrompt ?? "").trim(),p_share: input.share,
    });
    if (!saved) return denied;
    if (saved.state === "no-profile") return fail(409,"Create the player’s IDP profile first.");
    if (saved.state === "unlinked") return fail(409,"Link the player to FS Player before sharing.");
    if (saved.state === "no-coach") return fail(409,"An active leadership coach is required to share.");
    if (saved.state === "focus-not-shared") return fail(409,"Share the linked focus before this goal.");
    if (saved.state === "pending") return fail(409,"Reply to outstanding reflections before finishing this challenge.");
    if (saved.state === "completed") return fail(409,"This challenge has already been completed.");
    if (saved.state === "conflict") return fail(409,"This assignment changed. Refresh before editing.");
    if (saved.state !== "saved" || !isUuid(saved.goal?.id) || (input.id && saved.goal.id !== input.id)
      || saved.shared !== (finish || input.share) || !version(saved.goal.rowVersion) || saved.goal.rowVersion < 1) return unavailable;
    if (finish) {
      const { id, rowVersion, publishedRevision } = saved.goal;
      if (saved.completed !== true || !version(publishedRevision) || publishedRevision < 1) return unavailable;
      return { status: 200, payload: { ok:true, goal:{ id, rowVersion, publishedRevision }, shared:true, completed:true } };
    }
    return { status: 200,payload: { ok:true,goal:saved.goal,shared:saved.shared } };
  } catch (error) {
    return error?.code === "42501" ? denied : unavailable;
  }
}

async function leadershipNotices(ctx) {
  if (ctx.role !== "performance" || ctx.actor.role !== "performance" || !ctx.canView("idp")
    || ctx.platform?.actor?.profile?.title !== "Head of Leadership") return [];
  // The profile is only a prefilter. The RPC checks the actual team assignment.
  const rows = await (ctx.deps?.rpc ?? callCheckinRpc)("pending_idp_leadership_players", {
    p_actor_id: ctx.actor.id,p_organization_id: ctx.team.organizationId,p_team_id: ctx.team.id,
  });
  if (!Array.isArray(rows) || !rows.length) return [];
  const ids = new Set(rows);
  const roster = await ctx.deps.readIdpRoster();
  const count = roster.filter(p => ids.has(p.id) && !p.archived && p.idp?.status !== "archived").length;
  return count ? [{ kind:"leadership", count }] : [];
}

module.exports = { leadershipDashboard, saveLeadershipGoal, leadershipWrite, isHead, leadershipNotices };
