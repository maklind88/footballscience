const { fetchRows } = require("../../../api/_lib/leaderboard-database.js");
const { playerNutrition } = require("../../../api/_lib/nutrition-player.js");
const { attachPlayerStaff } = require("../../../api/_lib/player-staff-contacts.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, readPlayerScope, rejectPlayer } = require("./player-access.cjs");

function onlyKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function createNutritionHandler({
  config, bind = readBoundPlayer, readRows = fetchRows, service = playerNutrition,
} = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor || demo) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false,
      rateLimitBucket: "player-nutrition", logLifecycle: false,
    }).ok) return;

    const write = req.method === "POST";
    const params = new URL(req.url, "http://localhost").searchParams;
    const invalid = () => sendJson(res, 400, { ok: false, reason: "Check the Nutrition request." });
    if (params.has("operation") && (params.get("operation") !== "nutrition" || params.getAll("operation").length !== 1)) return invalid();
    params.delete("operation");
    if (params.size !== (write ? 0 : 1) || (!write && !params.has("week"))) return invalid();
    if (write && !/^application\/json(?:;|$)/i.test(req.headers?.["content-type"] || req.headers?.["Content-Type"] || "")) {
      return sendJson(res, 415, { ok: false, reason: "Send the request as JSON." });
    }
    const body = write ? await parseJsonBody(req, { maxBytes: 4096 }) : null;
    if (write && (!onlyKeys(body, ["week", "change"]) ||
        !onlyKeys(body.change, ["action", "date", "version", "text"]))) return invalid();
    const week = write ? body.week : params.get("week");
    if (typeof week !== "string" || !week) return invalid();

    // Verify the active, unique, non-demo link and derive both tenant IDs on the server.
    const scope = await readPlayerScope(readRows, actor.id, playerId);
    if (!scope) return rejectPlayer(res);
    const response = await service({
      actorId: actor.id, playerId, teamId: scope.team_id.slice(3), organizationId: scope.organization_id.slice(3),
      week, change: body?.change,
    });
    if (response.status === 200 && response.body?.ok) {
      await attachPlayerStaff(response.body, "nutrition", { p_user_id: actor.id, p_player_id: playerId });
    }
    return sendJson(res, response.status, response.body);
  }, { config });
}

module.exports = createNutritionHandler();
module.exports.createNutritionHandler = createNutritionHandler;
