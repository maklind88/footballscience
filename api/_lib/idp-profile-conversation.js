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
const teamDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const followUpFields = new Set([
  "reflection", "support", "updateFeedback", "nextConversationDate",
  "playerDecision", "playerStep", "coachDecision", "coachStep",
]);
const validText = (text, limit) => typeof text === "string" && text.length <= limit && !text.includes("\0");

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

// Only a new appointment must be in the future. Past dates remain readable in history.
function parseFollowUp(value, stored = false) {
  if (!isRecord(value) || Object.keys(value).some((field) => !followUpFields.has(field))) return null;
  const { reflection, support = "", updateFeedback, nextConversationDate } = value;
  if (!validText(reflection, 480) || !reflection.trim() || !validText(support, 240)
    || typeof updateFeedback !== "boolean" || (updateFeedback && !support.trim())
    || !validDate(nextConversationDate) || (!stored && nextConversationDate <= teamDay.format())) return null;
  const result = { reflection: normalize(reflection), support: normalize(support), updateFeedback, nextConversationDate };
  for (const role of ["player", "coach"]) {
    const decision = role + "Decision";
    const step = role + "Step";
    if (!["keep", "adjust", "close"].includes(value[decision])) return null;
    result[decision] = value[decision];
    // Clients provide new text only for adjustments. Saved history contains both resolved steps.
    if (stored || value[decision] === "adjust") {
      if (!validText(value[step], 280)) return null;
      result[step] = normalize(value[step]);
      if ((value[decision] === "adjust" && !result[step]) || (value[decision] === "close" && result[step])) return null;
    } else if (Object.hasOwn(value, step)) return null;
  }
  return result;
}

function parseMeeting(value) {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== "strongFoot" && !meetingFields.includes(key))) return null;
  const foot = Object.hasOwn(value, "strongFoot") ? value.strongFoot : "";
  if (!["", "Left", "Right", "Both"].includes(foot)) return null;
  const meeting = { strongFoot: foot };
  for (const key of meetingFields) {
    const required = key === "playerStep" || key === "coachStep";
    const text = Object.hasOwn(value, key) ? value[key] : "";
    if (!validText(text, required ? 280 : 240)) return null;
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
  if (profileId && Object.hasOwn(body, "followUp")) {
    const followUp = parseFollowUp(body.followUp);
    return followUp ? { followUp } : null;
  }
  if (profileId && Object.hasOwn(body, "nextConversationDate")) {
    const { nextConversationDate } = body;
    return validDate(nextConversationDate) && nextConversationDate > teamDay.format() ? { nextConversationDate } : null;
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

function validMeetingRecord(entry, followUp = false) {
  if (!isRecord(entry)) return false;
  const { coachName: name, createdAt, ...answer } = entry;
  return validName(name)
    && typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt)) && new Date(createdAt).toISOString() === createdAt
    && isDeepStrictEqual(answer, followUp ? parseFollowUp(answer, true) : parseMeeting(answer));
}

function validMetadata(metadata) {
  if (!isRecord(metadata)) return false;
  if (Object.hasOwn(metadata, "staffPositionRatingsV1")) {
    const ratings = metadata.staffPositionRatingsV1;
    if (!isRecord(ratings) || !Object.entries(ratings).every(([role, rating]) => ratingRoles.has(role) && validRating(rating))) return false;
  }
  const { staffMeetingsV1: meetings, staffFollowUpsV1: followUps, staffNextConversationV1: date } = metadata;
  if (Object.hasOwn(metadata, "staffMeetingsV1") &&
    (!Array.isArray(meetings) || !meetings.every((entry) => validMeetingRecord(entry)))) return false;
  if (Object.hasOwn(metadata, "staffNextConversationV1") && (!meetings?.length || !validDate(date))) return false;
  return !Object.hasOwn(metadata, "staffFollowUpsV1") || (meetings?.length > 0 && Array.isArray(followUps)
    && followUps.every((entry) => validMeetingRecord(entry, true)));
}

function followUpFieldsForEdit(edit, profile, actor) {
  const metadata = { ...profile.metadata };
  const meeting = metadata.staffMeetingsV1?.[0];
  if (!meeting) return null;
  const { followUp } = edit;
  metadata.staffNextConversationV1 = followUp?.nextConversationDate || edit.nextConversationDate;
  if (followUp) {
    const history = metadata.staffFollowUpsV1 || [];
    const previous = history[0]?.createdAt >= meeting.createdAt ? history[0] : meeting;
    const entry = { ...followUp, createdAt: new Date().toISOString(), coachName: coachName(actor.profile) };
    for (const role of ["player", "coach"]) {
      const step = role + "Step";
      const decision = followUp[role + "Decision"];
      if (decision === "keep") entry[step] = previous[step];
      if (decision === "close") {
        if (!previous[step]) return null;
        entry[step] = "";
      }
    }
    metadata.staffFollowUpsV1 = [entry, ...history];
  }
  return { metadata, updated_by: actor.id };
}

function editFields(edit, profile, actor) {
  if (edit.followUp || edit.nextConversationDate) return followUpFieldsForEdit(edit, profile, actor);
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
  const followUps = row?.metadata.staffFollowUpsV1;
  const nextConversationDate = row?.metadata.staffNextConversationV1;
  const positionRatings = row?.metadata.staffPositionRatingsV1;
  return { status: 200, payload: {
    ok: true, playerId, profileId: row?.id || "", rowVersion: row?.row_version || 0, notes: row?.learning_notes || "",
    ...(meetings?.length ? { meetings } : {}),
    ...(followUps?.length ? { followUps } : {}),
    ...(nextConversationDate ? { nextConversationDate } : {}),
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
    if (!fields) return fail(400, "Check the latest conversation and active commitments before saving.");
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
