const { isDeepStrictEqual } = require("node:util");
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

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const meetingFields = ["playerStep", "coachStep", "identity", "strength", "feedback", "life"];
// Keep the persisted V1 keys stable even if Squad changes its role options.
const ratingRoles = new Set(["GK", "LB", "CB", "RB", "LWB", "RWB", "6", "8", "10", "LW", "ST", "RW"]);
const validRating = (rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5;
const normalize = (text) => text.replace(/\r\n?/g, "\n").trim();

function parseMeeting(value) {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== "strongFoot" && !meetingFields.includes(key))) return null;
  const foot = Object.hasOwn(value, "strongFoot") ? value.strongFoot : "";
  if (!["", "Left", "Right", "Both"].includes(foot)) return null;
  const meeting = { strongFoot: foot };
  for (const key of meetingFields) {
    const required = key === "playerStep" || key === "coachStep";
    const text = Object.hasOwn(value, key) ? value[key] : "";
    if (typeof text !== "string" || text.length > (required ? 280 : 240) || text.includes("\0")) return null;
    meeting[key] = normalize(text);
    if (required && !meeting[key]) return null;
  }
  return meeting;
}

function parseEdit(body) {
  if (!isRecord(body) || Object.keys(body).length !== 3 ||
    !Object.hasOwn(body, "profileId") || !Object.hasOwn(body, "rowVersion")) return null;
  const { notes, profileId, rowVersion } = body;
  if (profileId === "") {
    if (rowVersion !== 0) return null;
  } else if (typeof profileId !== "string" || profileId.length !== 36 || !isUuid(profileId) ||
    !Number.isInteger(rowVersion) || rowVersion < 1 || rowVersion >= 2147483647) return null;
  if (Object.hasOwn(body, "meeting")) {
    const meeting = parseMeeting(body.meeting);
    return meeting ? { meeting } : null;
  }
  if (Object.hasOwn(body, "positionRating")) {
    const value = body.positionRating;
    if (!isRecord(value) || Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, "role") || !Object.hasOwn(value, "rating")) return null;
    const { role, rating } = value;
    if (!ratingRoles.has(role) || (rating === null ? !profileId : !validRating(rating))) return null;
    return { positionRating: { role, rating } };
  }
  if (!Object.hasOwn(body, "notes") || typeof notes !== "string" || notes.includes("\0") || notes.length > 1200) return null;
  if (!profileId && !notes.trim()) return null;
  return { notes: normalize(notes) || null };
}

function validName(name) {
  return typeof name === "string" && name.length <= 180 && !!name.trim() && !name.includes("@");
}

function coachName(profile) {
  if (validName(profile?.displayName)) return profile.displayName.trim();
  const name = [profile?.firstName, profile?.lastName].filter(validName).join(" ");
  return validName(name) ? name.trim() : "Coach";
}

function validMeetingRecord(entry) {
  if (!isRecord(entry)) return false;
  const { coachName: name, createdAt, ...answer } = entry;
  return validName(name)
    && typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt)) && new Date(createdAt).toISOString() === createdAt
    && isDeepStrictEqual(answer, parseMeeting(answer));
}

function validMetadata(metadata) {
  if (!isRecord(metadata)) return false;
  if (Object.hasOwn(metadata, "staffPositionRatingsV1")) {
    const ratings = metadata.staffPositionRatingsV1;
    if (!isRecord(ratings) || !Object.entries(ratings).every(([role, rating]) => ratingRoles.has(role) && validRating(rating))) return false;
  }
  if (!Object.hasOwn(metadata, "staffMeetingsV1")) return true;
  return Array.isArray(metadata.staffMeetingsV1) && metadata.staffMeetingsV1.every(validMeetingRecord);
}

function editFields(edit, profile, actor) {
  if (edit.positionRating) {
    const { role, rating } = edit.positionRating;
    const metadata = { ...profile?.metadata };
    const ratings = { ...metadata.staffPositionRatingsV1 };
    if (rating === null) delete ratings[role];
    else ratings[role] = rating;
    if (Object.keys(ratings).length) metadata.staffPositionRatingsV1 = ratings;
    else delete metadata.staffPositionRatingsV1;
    return { metadata, updated_by: actor.id };
  }
  if (!edit.meeting) return { learning_notes: edit.notes, updated_by: actor.id };
  const entry = { ...edit.meeting, createdAt: new Date().toISOString(), coachName: coachName(actor.profile) };
  const history = profile?.metadata.staffMeetingsV1 || [];
  return { metadata: { ...profile?.metadata, staffMeetingsV1: [entry, ...history] }, updated_by: actor.id };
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
    && (row.learning_notes === null || typeof row.learning_notes === "string") && validMetadata(row.metadata);
}

function projectNotes(playerId, row) {
  const meetings = row?.metadata.staffMeetingsV1;
  const positionRatings = row?.metadata.staffPositionRatingsV1;
  return { status: 200, payload: {
    ok: true, playerId, profileId: row?.id || "", rowVersion: row?.row_version || 0, notes: row?.learning_notes || "",
    ...(meetings?.length ? { meetings } : {}),
    ...(positionRatings && Object.keys(positionRatings).length ? { positionRatings } : {}),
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
  const edit = mode === "write" ? parseEdit(body) : null;
  if (mode === "write" && !edit) return fail(400, "Check the conversation fields and the current profile version.");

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
    params.set("select", "id,organization_id,team_id,player_id,status,deleted_at,row_version,learning_notes,metadata");
    const result = await readRows("idp_profiles", new URLSearchParams(params));
    if (!result.ok || !Array.isArray(result.payload) || result.payload.length > 1) return unavailable;
    const current = result.payload[0];
    if (result.payload.length && !matchesProfile(current, playerId)) return unavailable;
    if (mode === "read") return projectNotes(playerId, current);

    if ((current?.id || "") !== body.profileId || (current?.row_version || 0) !== body.rowVersion) return conflict;
    // Every edit shares the profile version so notes, meetings and ratings cannot overwrite concurrent changes.
    const fields = editFields(edit, current, platform.actor);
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
    const expectedNotes = fields.metadata ? (current?.learning_notes ?? null) : edit.notes;
    const expectedMetadata = fields.metadata || current?.metadata;
    if (saved.payload?.length !== 1 || !matchesProfile(row, playerId) || row.learning_notes !== expectedNotes
      || (expectedMetadata && !isDeepStrictEqual(row.metadata, expectedMetadata))
      || (current && current.id !== row.id) || row.row_version !== body.rowVersion + 1) return unavailable;
    return projectNotes(playerId, row);
  } catch {
    return unavailable;
  }
}

module.exports = { handleIdpProfileConversation };
