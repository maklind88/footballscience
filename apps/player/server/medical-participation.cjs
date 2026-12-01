const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { defaultReadRoster, isDay, participationLevels } = require("../../../api/_lib/medical-player-participation.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createMedicalParticipationHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc, readRoster = defaultReadRoster,
} = {}) {
  return playerRoute(["GET"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "medical-participation",
    }).ok) return;
    if (demo || !(await readRoster()).some(({ id }) => id === playerId)) {
      return sendJson(res, 200, { ok: true, recommendation: null });
    }
    const result = await rpc("read_player_medical_participation", { p_user_id: actor.id, p_player_id: playerId });
    if (result === null) return sendJson(res, 200, { ok: true, recommendation: null });
    if (!isDay(result?.date) || !participationLevels.has(result?.percent)) throw new Error("Invalid participation response.");
    return sendJson(res, 200, { ok: true, recommendation: { date: result.date, percent: result.percent } });
  }, { config });
}

module.exports = createMedicalParticipationHandler();
module.exports.createMedicalParticipationHandler = createMedicalParticipationHandler;
