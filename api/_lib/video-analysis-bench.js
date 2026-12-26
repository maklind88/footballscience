const { resolvePlatformActorScope } = require("./platform-identity.js");
const { actorScope, buildTeamParams, insertRow, normalizeText, normalizeUuid, rejectForbiddenPayload, selectRows } =
  require("./video-analysis-database-core.js");
const { attachClipSharingState } = require("./video-analysis-clip-sharing.js");

const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const fail = (status, reason) => ({ ok:false, status, reason });
const denied = fail(403, "Active team staff access is required.");
const unavailable = fail(503, "Match bench is unavailable. Try again.");
const table = "video_analysis_operations";

function coversTeam(member, team, allowed) {
  if (member.status !== "active" || !member.acceptedAt || !allowed(member.role) ||
      member.organizationId !== team.organizationId || member.organization?.status !== "active") return false;
  if (member.scope === "organization") return member.role === "admin";
  if (member.clubId !== team.clubId) return false;
  if (member.scope === "club") return Boolean(team.clubId && member.role === "club-admin");
  return member.scope === "team" && member.teamId === team.id;
}

async function verifiedStaffTeam(actor, scope, write) {
  const allowed = role => hasModulePermission({ id:actor.id, role }, "video-analysis", write ? "write" : "read");
  if (!actor?.teamId || !actor.clubId || !normalizeUuid(actor.id) || actor.playerOnly ||
      !actor.appMetadataRole || !allowed(actor.appMetadataRole) || actor.status !== "active") return false;
  const identity = await resolvePlatformActorScope(actor, { includeLegacyTeamId:true });
  if (!identity.ok || identity.actor?.id !== actor.id || identity.actor.status !== "active" ||
      identity.actor.profile?.status !== "active" || !identity.actor.bootstrapRole || !allowed(identity.actor.bootstrapRole)) return false;
  const { teams, clubs, memberships } = identity.scope;
  const verified = teams.filter(t => t.status === "active" && (!t.clubId || clubs.some(c =>
    c.id === t.clubId && c.organizationId === t.organizationId && c.status === "active")) &&
    memberships.some(m => coversTeam(m, t, allowed)));
  const direct = verified.find(t => t.id === scope.teamId && t.clubId === scope.organizationId);
  if (direct) return direct;
  // Legacy video rows predate the canonical team UUIDs. Verify both mappings.
  if (!["club-ncc","club-north-carolina-courage"].includes(scope.organizationId) ||
      !["team-ncc-first","team-north-carolina-courage"].includes(scope.teamId)) return false;
  const legacy = verified.filter(t => t.legacyTeamId === "team-north-carolina-courage");
  if (legacy.length !== 1) return false;
  const org = await selectRows("platform_organizations", new URLSearchParams({
    select:"metadata", id:"eq." + legacy[0].organizationId, status:"eq.active", deleted_at:"is.null",
  }));
  return org.ok && org.payload[0]?.metadata?.legacyOrganization === "football-science-live" && legacy[0];
}

async function verifiedStaff(actor, scope, write) {
  return Boolean(await verifiedStaffTeam(actor, scope, write));
}

function sourceParams(scope, source) {
  const params = buildTeamParams(scope);
  params.set("match_id", "eq." + source.matchId);
  params.set("video_id", "eq." + source.videoId);
  return params;
}

async function sharedClips(scope, source, ids) {
  const params = sourceParams(scope, source);
  params.set("select", "id,revision,metadata,created_by,start_ms,end_ms");
  params.set("id", "in.(" + ids.join(",") + ")");
  params.set("status", "eq.active");
  params.set("archived_at", "is.null");
  const result = await selectRows("video_clip_instances", params);
  if (!result.ok) return null;
  return new Map(result.payload.map(attachClipSharingState)
    .filter(clip => clip.visibility === "team" && clip.owner_id)
    .map(clip => [clip.id, clip]));
}

async function send(scope, source, body) {
  rejectForbiddenPayload(body);
  const clipId = normalizeUuid(body.clipId);
  const requestId = normalizeUuid(body.requestId);
  if (!clipId || !requestId || !Number.isSafeInteger(body.revision) || body.revision < 1 ||
      typeof body.message !== "string" || body.message.length > 500) return fail(400, "Invalid bench message.");
  const clips = await sharedClips(scope, source, [clipId]);
  if (!clips) return unavailable;
  const clip = clips.get(clipId);
  if (clip?.owner_id !== scope.actorId) return denied;
  if (body.revision !== clip.revision || body.startMs !== clip.start_ms || body.endMs !== clip.end_ms) {
    return fail(409, "Clip changed. Reopen the saved tag.");
  }
  const key = "bench:" + scope.actorId + ":" + requestId;
  const message = body.message.trim();
  const result = await insertRow(table, {
    organization_id:scope.organizationId, team_id:scope.teamId, match_id:source.matchId, video_id:source.videoId,
    actor_id:scope.actorId, entity_type:"clip", entity_id:clipId, expected_revision:body.revision,
    operation_type:"bench.send", operation_status:"applied", idempotency_key:key, payload:{ message },
    applied_at:new Date().toISOString(),
  });
  if (!result.ok && result.status === 409) {
    const params = sourceParams(scope, source);
    params.set("select", "payload,expected_revision,entity_id");
    params.set("idempotency_key", "eq." + key);
    params.set("actor_id", "eq." + scope.actorId);
    params.set("operation_type", "eq.bench.send");
    const prior = await selectRows(table, params);
    const existing = prior.ok && prior.payload[0];
    if (existing?.entity_id !== clipId || existing.expected_revision !== body.revision ||
        existing.payload?.message !== message) return fail(409, "Check the bench inbox before sending again.");
  } else if (!result.ok) return unavailable;
  return { ok:true, payload:{ ok:true, sent:true } };
}

async function inbox(scope, source) {
  const params = sourceParams(scope, source);
  params.set("select", "id,entity_id,actor_id,expected_revision,payload,created_at");
  params.set("operation_type", "eq.bench.send");
  params.set("operation_status", "eq.applied");
  params.set("entity_type", "eq.clip");
  params.set("created_at", "gte." + new Date(Date.now() - 12 * 3600000).toISOString());
  params.set("order", "created_at.desc,id.desc");
  params.set("limit", "40");
  const result = await selectRows(table, params);
  if (!result.ok) return unavailable;
  const ids = [...new Set(result.payload.map(row => normalizeUuid(row.entity_id)).filter(Boolean))];
  const clips = ids.length ? await sharedClips(scope, source, ids) : new Map();
  if (!clips) return unavailable;
  const messages = result.payload.flatMap(row => {
    const clip = clips.get(row.entity_id);
    if (!clip || row.actor_id !== clip.owner_id || clip.revision !== row.expected_revision) return [];
    return [{ id:row.id, clipId:clip.id, revision:clip.revision, createdAt:row.created_at,
      message:normalizeText(row.payload?.message, 500) }];
  });
  return { ok:true, payload:{ ok:true, messages, viewerId:scope.actorId } };
}

async function matchBench(body, actor, write = false) {
  if (!body || typeof body !== "object") return fail(400, "Invalid request.");
  const source = { matchId:normalizeUuid(body.matchId), videoId:normalizeUuid(body.videoId) };
  if (!source.matchId || !source.videoId) return fail(400, "Choose a saved video.");
  const scope = actorScope(actor);
  if (!await verifiedStaff(actor, scope, write)) return denied;
  return write ? send(scope, source, body) : inbox(scope, source);
}

module.exports = { matchBench, verifiedStaff, verifiedStaffTeam };
