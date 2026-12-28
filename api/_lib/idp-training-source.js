const { DateTime } = require("luxon");
const { actorScope, buildTeamParams, selectRows } = require("./idp-database-core.js");
const { readPerformanceRoster } = require("./performance-load-sources.js");
const { readGameModelCatalog } = require("./game-model-catalog.js");
const { verifyCoach } = require("./home-coach-access.js");
const { readIdpTrainingActivities } = require("./idp-training-schedule.js");
const { trainingParticipation } = require("./idp-training-availability.js");

const idp = { organizationId: "club-ncc", teamId: "team-ncc-first" };

async function scopedRows(table, fields, filter, limit = 300) {
  const params = buildTeamParams(idp);
  params.set("select", fields);
  for (const [key, value] of Object.entries(filter)) params.set(key, value);
  params.set("limit", String(limit + 1));
  const result = await selectRows(table, params);
  if (!result.ok || result.payload.length > limit) throw new Error("Training records unavailable.");
  return result.payload;
}

async function snapshot(ctx, key) {
  const result = await ctx.deps.readRecord(key);
  if (!result?.ok || result.entry?.key !== key || result.entry.organizationId !== "global" || result.entry.removed) return null;
  return JSON.parse(result.entry.value);
}

async function linkedActions(ctx, focuses) {
  if (!focuses.some(f => f.metadata?.game_model_action?.actionId) || !ctx.canView("game-model")) return new Map();
  const result = await readGameModelCatalog({
    ok: true, teamId: ctx.team.id, organizationId: ctx.team.organizationId, actor: ctx.actor,
  });
  if (!result.ok) return new Map();
  const { buildSkillIndex } = await import("../../src/modules/game-model/skill-index.mjs");
  const index = buildSkillIndex(result.items);
  return new Map(result.items.filter(a => !a.archived && a.kind === "individual-action").map(a => [a.id, {
    ...a, directIds: index.byAction.get(a.id)?.direct.map(s => s.id) || [],
  }]));
}

// readIdpTrainingActivities verifies both canonical tenant membership and
// ownership of the legacy NCC data before any global or legacy rows are read.
async function readTrainingSource(ctx, allowedIds, playerId = "") {
  const scope = actorScope(ctx.actor);
  if (!ctx.canView("player-profiles") || scope.organizationId !== idp.organizationId || scope.teamId !== idp.teamId) return null;
  const activities = await readIdpTrainingActivities(ctx);
  // Past reviews are still available on this player's board between sessions.
  // An empty schedule may also mean the tenant check failed. Verify before reading.
  if (!activities.length && (!playerId || !await verifyCoach(ctx, ctx.deps.resolveTeam))) return null;
  const from = DateTime.fromISO(ctx.date).minus({ days: 42 }).toISODate();
  const ids = allowedIds?.filter(id => typeof id === "string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(id));
  if (allowedIds && !ids.length) return null;
  const filter = ids ? { player_id: "in.(" + ids.join(",") + ")" } : playerId ? { player_id: "eq." + playerId } : {};
  const [roster, profiles, focuses, blocks, medical, plan] = await Promise.all([
    ctx.deps.readIdpRoster?.() ?? readPerformanceRoster(undefined, { squadOnly: true }),
    scopedRows("idp_profiles", "id,player_id,primary_owner_id,position_label,role_label", { ...filter, deleted_at: "is.null", status: "in.(active,watch)" }),
    !activities.length ? [] : scopedRows("idp_focuses", "id,profile_id,player_id,focus_level,title,category,review_date,status,row_version,metadata", {
      ...filter, deleted_at: "is.null", completed_at: "is.null", status: "in.(Active,Needs Evidence,Ready For Review,Reviewed)", focus_level: "in.(main,secondary)",
    }),
    scopedRows("idp_training_blocks", !playerId
      ? "player_id,activity_id,focus_id,focus_version,schedule_version,exercise_id,skill_id,status,training_on,row_version,actual_minutes"
      : "*", { ...filter, training_on: "gte." + from, order: "training_on.desc,updated_at.desc" }, 999),
    !activities.length ? null : snapshot(ctx, "football-medical-team-v1").catch(() => null),
    activities.length && playerId && ctx.canView("periodization") ? snapshot(ctx, "football-periodization-v2").catch(() => null) : null,
  ]);
  const squad = new Map(roster.filter(p => !["none", "archived"].includes(p.idp?.status)).map(p => [p.id, p]));
  const people = profiles.filter(p => squad.has(p.player_id) && (!allowedIds || (allowedIds.includes(p.player_id)
    && p.primary_owner_id?.toLowerCase() === ctx.actor.id.toLowerCase())));
  const active = focuses.filter(f => people.some(p => p.id === f.profile_id && p.player_id === f.player_id));
  const [actions, participation] = await Promise.all([
    linkedActions(ctx, active),
    trainingParticipation({ medical, squad, people, activities }).catch(() => null),
  ]);
  // Only the original Individual Technical Training templates may supply a
  // shared suggestion. A matching name, folder or ID prefix is insufficient.
  async function loadLibrary() {
    if (!ctx.canView("session-planner")) return new Map();
    const { isIndividualTemplate } = await import("../../src/modules/exercise-library/individual-training.mjs");
    const rows = await snapshot(ctx, "football-session-exercise-library-v1").catch(() => null);
    return new Map((Array.isArray(rows) ? rows : [])
      .filter(isIndividualTemplate)
      .map(row => [row.id, row]));
  }
  return { squad, people, focuses: active, blocks, participation, days: plan?.days, activities, actions, loadLibrary };
}

module.exports = { readTrainingSource, idp, scopedRows };
