const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { buildTeamParams, insertRow, patchRows, selectRows } = require("./idp-database-core.js");
const { isUuid } = require("./leaderboard-contract.js");
const { readPerformanceRoster, resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");

// resolvePerformanceTeam verifies the one tenant mapped to these legacy IDP keys.
const idpScope = { organizationId: "club-ncc", teamId: "team-ncc-first" };
const coachingRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });
const denied = fail(403, "Active coaching access for this player is required.");
const unavailable = fail(503, "Conversation notes are temporarily unavailable.");
const conflict = fail(409, "The player profile changed. Reload the notes before saving again.");

function validEdit(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 3 ||
    !["notes", "profileId", "rowVersion"].every((key) => Object.hasOwn(body, key))) return false;
  const { notes, profileId, rowVersion } = body;
  if (typeof notes !== "string" || notes.includes("\0") || notes.length > 1200) return false;
  if (profileId === "") return rowVersion === 0 && Boolean(notes.trim());
  return typeof profileId === "string" && profileId.length === 36 && isUuid(profileId) &&
    Number.isInteger(rowVersion) && rowVersion > 0 && rowVersion < 2147483647;
}

function verifiedCoach(platform, team, actorId, mode) {
  const primary = platform.scope?.primary;
  const profile = platform.actor?.profile;
  return platform.actor?.id === actorId && platform.actor.status === "active"
    && team?.actor?.id === actorId && isUuid(team.teamId) && isUuid(team.organizationId)
    && coachingRoles.has(team.actor.role) && hasModulePermission(team.actor, "idp", mode)
    && [primary?.teamId, profile?.primaryTeamId].every((id) => !id || id === team.teamId)
    && [primary?.organizationId, profile?.primaryOrganizationId].every((id) => !id || id === team.organizationId);
}

function matchesProfile(row, playerId) {
  return isUuid(row?.id) && row.player_id === playerId && row.deleted_at === null
    && row.organization_id === idpScope.organizationId && row.team_id === idpScope.teamId
    && ["active", "watch", "completed"].includes(row.status)
    && Number.isInteger(row.row_version) && row.row_version > 0
    && (row.learning_notes === null || typeof row.learning_notes === "string");
}

function projectNotes(playerId, row) {
  return { status: 200, payload: {
    ok: true, playerId, profileId: row?.id || "", rowVersion: row?.row_version || 0, notes: row?.learning_notes || "",
  } };
}

async function handleIdpProfileConversation({ actor, query, body }, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  readRows = selectRows, insert = insertRow, patch = patchRows,
} = {}) {
  const mode = body === undefined ? "read" : "write";
  if (!isUuid(actor?.id) || actor.status !== "active" || actor.playerOnly
    || !coachingRoles.has(actor.role) || !hasModulePermission(actor, "idp", mode)) return denied;
  const playerId = query.get("playerId");
  if (!playerId || playerId !== playerId.trim() || playerId.length > 160 || /[\x00-\x1f\x7f]/.test(playerId)
    || query.get("action") !== "profile-conversation" || [...query.keys()].length !== 2) {
    return fail(400, "Choose a single player.");
  }
  if (mode === "write" && !validEdit(body)) return fail(400, "Check the notes and the current profile version.");

  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable : denied;
    const team = await resolveTeam(platform, mode);
    if (!verifiedCoach(platform, team, actor.id, mode)) return denied;
    const matches = (await readRoster()).filter((player) => player.id === playerId);
    if (matches.length !== 1 || ["none", "archived"].includes(matches[0].idp?.status)) return denied;

    const params = buildTeamParams(idpScope);
    params.set("player_id", `eq.${playerId}`);
    params.set("deleted_at", "is.null");
    params.set("status", "neq.archived");
    params.set("select", "id,organization_id,team_id,player_id,status,deleted_at,row_version,learning_notes");
    const result = await readRows("idp_profiles", new URLSearchParams(params));
    if (!result.ok || !Array.isArray(result.payload) || result.payload.length > 1) return unavailable;
    const current = result.payload[0];
    if (result.payload.length && !matchesProfile(current, playerId)) return unavailable;
    if (mode === "read") return projectNotes(playerId, current);

    if ((current?.id || "") !== body.profileId || (current?.row_version || 0) !== body.rowVersion) return conflict;
    const notes = body.notes.replace(/\r\n?/g, "\n").trim() || null;
    const fields = { learning_notes: notes, updated_by: actor.id };
    let saved;
    if (current) {
      params.set("id", `eq.${current.id}`);
      params.set("row_version", `eq.${current.row_version}`);
      saved = await patch("idp_profiles", params, fields);
    } else {
      // The active profile unique index handles simultaneous first saves. Never assign ownership here.
      saved = await insert("idp_profiles", {
        ...fields, organization_id: idpScope.organizationId, team_id: idpScope.teamId,
        player_id: playerId, created_by: actor.id,
      });
    }
    if (!saved.ok) return saved.status === 409 ? conflict : unavailable;
    if (current && saved.payload?.length === 0) return conflict;
    const row = saved.payload?.[0];
    if (saved.payload?.length !== 1 || !matchesProfile(row, playerId) || row.learning_notes !== notes
      || (current && current.id !== row.id) || row.row_version !== body.rowVersion + 1) return unavailable;
    return projectNotes(playerId, row);
  } catch {
    return unavailable;
  }
}

module.exports = { handleIdpProfileConversation };
