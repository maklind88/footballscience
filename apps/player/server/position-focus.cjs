const { readPlayerPositionFocus } = require("../../../api/_lib/game-model-position-focus.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createPlayerPositionFocusHandler({
  config, bind = readBoundPlayer, readFocus = readPlayerPositionFocus,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "position-focus",
    }).ok) return;
    if (demo) return sendJson(res, 200, { ok: true, positionFocus: null });
    const player = (await readRoster()).find(({ id }) => id === playerId);
    if (!player) return rejectPlayer(res);
    return sendJson(res, 200, { ok: true, positionFocus: await readFocus({ actor, player }) });
  }, { config });
}

module.exports = createPlayerPositionFocusHandler();
module.exports.createPlayerPositionFocusHandler = createPlayerPositionFocusHandler;
