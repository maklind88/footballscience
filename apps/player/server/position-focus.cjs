const { readPlayerPositionFocus } = require("../../../api/_lib/game-model-position-focus.js");
const { readOwnFocuses } = require("../../../api/_lib/game-model-personal-focus.js");
const { readPlayerTrainingSessions } = require("../../../api/_lib/game-model-focus-schedule.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createPlayerPositionFocusHandler({
  config, bind = readBoundPlayer, readFocus = input => readPlayerPositionFocus(input, { readPersonal: readOwnFocuses }),
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  readTrainingSessions = readPlayerTrainingSessions, now = () => new Date(),
} = {}) {
  return playerRoute(["GET"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "position-focus",
    }).ok) return;
    if (demo) return sendJson(res, 200, { ok: true, positionFocus: null });
    const date = playerDay(now());
    const [roster, activities] = await Promise.all([readRoster(), readTrainingSessions(date)]);
    const player = roster.find(({ id }) => id === playerId);
    if (!player) return rejectPlayer(res);
    const positionFocus = activities.length ? await readFocus({ actor, player, date, activities }) : null;
    return sendJson(res, 200, { ok: true, positionFocus });
  }, { config });
}

module.exports = createPlayerPositionFocusHandler();
module.exports.createPlayerPositionFocusHandler = createPlayerPositionFocusHandler;
