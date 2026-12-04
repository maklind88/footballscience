const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { buildTeamParams, selectRows } = require("../../../api/_lib/idp-database-core.js");
const { projectPublicationReceipt } = require("../../../api/_lib/idp-player-sharing.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");
const { projectPitchBoard } = require("./idp-pitch-model.cjs");

const pitchScope = Object.freeze({ organizationId: "club-ncc", teamId: "team-ncc-first" });
const exerciseTable = "idp_player_shared_exercise_boards";
const exerciseLimit = 60;
const maxPayloadBytes = 3 * 1024 * 1024;
const unavailable = "IDP Pitch is temporarily unavailable. Try again.";

function pitchQuery(playerId, viewerUserId, linksOnly, includeReceipts = true) {
  const query = buildTeamParams(pitchScope);
  query.set("player_id", `eq.${playerId}`);
  query.set("viewer_user_id", `eq.${viewerUserId}`);
  query.set("status", "eq.active");
  query.set("deleted_at", "is.null");
  const assignmentFields = "id,focus_id,organization_id,team_id,player_id,viewer_user_id,status,deleted_at";
  const boardFields = `${assignmentFields},title,objective,coaching_cue,success_criteria,pitch_mode,board_state`;
  query.set("select", linksOnly ? assignmentFields : `${boardFields}${includeReceipts ? ",revision,player_seen_at" : ""}`);
  query.set("order", "updated_at.desc,id.desc");
  query.set("limit", String(exerciseLimit));
  return query;
}

function receiptColumnsMissing(read) {
  return !read.ok && ["42703", "PGRST204"].includes(read.payload?.code)
    && /\b(player_seen_at|revision)\b/.test(read.payload?.message || read.reason || "");
}

function activeAssignment(row, playerId, viewerUserId) {
  return isUuid(row?.id) && row.organization_id === pitchScope.organizationId && row.team_id === pitchScope.teamId &&
    row.player_id === playerId && row.viewer_user_id === viewerUserId && row.status === "active" && row.deleted_at === null;
}

const asText = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";

function projectExerciseLink(row) {
  return { id: row.id, focusId: isUuid(row.focus_id) ? row.focus_id : null };
}

function projectExercise(row) {
  return {
    ...projectExerciseLink(row),
    title: asText(row.title, 180) || "Individual exercise",
    objective: asText(row.objective, 1200),
    coachingCue: asText(row.coaching_cue, 800),
    successCriteria: Array.isArray(row.success_criteria)
      ? row.success_criteria.slice(0, 6).map((value) => asText(value, 160)).filter(Boolean)
      : [],
    ...projectPublicationReceipt({ revision: row.revision, playerSeenAt: row.player_seen_at }),
    ...projectPitchBoard(row.board_state, row.pitch_mode),
  };
}

function projectExercises(rows, playerId, viewerUserId, linksOnly) {
  const exercises = [];
  let bytes = Buffer.byteLength('{"ok":true,"exercises":[]}');
  for (const row of rows) {
    if (!activeAssignment(row, playerId, viewerUserId)) continue;
    const exercise = linksOnly ? projectExerciseLink(row) : projectExercise(row);
    bytes += Buffer.byteLength(JSON.stringify(exercise)) + Number(exercises.length > 0);
    if (bytes > maxPayloadBytes) return null;
    exercises.push(exercise);
    if (exercises.length === exerciseLimit) break;
  }
  return exercises;
}

function createIdpPitchHandler({
  config, bind = readBoundPlayer, queryRows = selectRows, linksOnly = false,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false }).ok) return;
    if (demo) return sendJson(res, 200, { ok: true, exercises: [] });
    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);

    let read = await queryRows(exerciseTable, pitchQuery(playerId, actor.id, linksOnly));
    if (!linksOnly && receiptColumnsMissing(read)) {
      read = await queryRows(exerciseTable, pitchQuery(playerId, actor.id, false, false));
    }
    if (!read.ok || !Array.isArray(read.payload)) return sendJson(res, 503, { ok: false, reason: unavailable });
    const exercises = projectExercises(read.payload, playerId, actor.id, linksOnly);
    if (!exercises) return sendJson(res, 503, { ok: false, reason: "The shared drawings are too large to load together." });
    return sendJson(res, 200, { ok: true, exercises });
  }, { config });
}

module.exports = createIdpPitchHandler();
module.exports.createIdpPitchHandler = createIdpPitchHandler;
module.exports.listIdpPitchLinks = createIdpPitchHandler({ linksOnly: true });
