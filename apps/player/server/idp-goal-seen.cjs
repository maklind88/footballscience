const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function validView(view) {
  return view && Object.keys(view).length === 2 && typeof view.id === "string" && view.id.length === 36 && isUuid(view.id)
    && Number.isInteger(view.revision) && view.revision > 0 && view.revision < 2147483647;
}

function createGoalSeenHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor || demo) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "idp-goal-seen",
    }).ok) return;

    const body = await parseJsonBody(req, { maxBytes: 8192 });
    const seen = body?.seen;
    if (!Array.isArray(seen) || Object.keys(body).length !== 1 || !seen.length || seen.length > 50 || !seen.every(validView)) {
      return sendJson(res, 400, { ok: false, reason: "Provide goal IDs and the versions displayed." });
    }
    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);
    const saved = await rpc("mark_player_idp_goals_seen", {
      p_user_id: actor.id, p_player_id: playerId, p_seen: seen,
    });
    if (saved === null) return rejectPlayer(res);
    if (saved !== true) throw new Error("Goal views could not be saved.");
    return sendJson(res, 200, { ok: true });
  }, { config });
}

module.exports = createGoalSeenHandler();
module.exports.createGoalSeenHandler = createGoalSeenHandler;
