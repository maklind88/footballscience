const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { validAttemptSave, projectAttemptList, projectAttemptProgress } = require("../../../api/_lib/idp-goal-attempts.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createPlayerGoalAttemptsHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "idp-goal-attempts",
    }).ok) return;

    const write = req.method === "POST";
    const reject = (code, reason) => sendJson(res, code, { ok: false, reason });
    if (demo) return write ? rejectPlayer(res) : sendJson(res, 200, { ok: true, progress: [] });
    const body = write ? await parseJsonBody(req, { maxBytes: 2048 }) : null;
    if (write && !validAttemptSave(body)) return reject(400, "Enter a valid session date and number of attempts.");
    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);
    const binding = { p_user_id: actor.id, p_player_id: playerId };
    if (!write) {
      const progress = await rpc("read_player_idp_goal_attempts", binding);
      if (progress === null) return rejectPlayer(res);
      return sendJson(res, 200, { ok: true, progress: projectAttemptList(progress) });
    }

    const result = await rpc("save_player_idp_goal_attempts", {
      ...binding, p_goal_id: body.goalId, p_entry_id: body.entryId,
      p_session_date: body.sessionDate, p_attempts: body.attempts, p_revision: body.revision,
    });
    if (result?.state === "unavailable") return reject(403, "This goal is not available for player logging.");
    if (result?.state === "invalid") return reject(400, "Choose a session date within the current goal week.");
    if (result?.state === "conflict") return reject(409, "This session entry has changed. Reload your progress and try again.");
    if (result?.state !== "saved") throw new Error("The session attempts were not saved.");
    const progress = projectAttemptProgress(result.progress);
    if (progress.goalId !== body.goalId.toLowerCase()) throw new Error("The saved session did not match the goal.");
    return sendJson(res, 200, { ok: true, progress });
  }, { config });
}

module.exports = createPlayerGoalAttemptsHandler();
module.exports.createPlayerGoalAttemptsHandler = createPlayerGoalAttemptsHandler;
