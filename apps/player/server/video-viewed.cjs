const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { selectRows } = require("../../../api/_lib/video-analysis-database-core.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");
const { relayAuth } = require("./session-relay.cjs");
const { assetTable, hasPlayableVideoStorage, isPlayerClip, videoParams } = require("./video.cjs");

function createVideoViewedHandler({ config, bind = readBoundPlayer, queryRows = selectRows, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }), secret = () => process.env.PLAYER_SESSION_RELAY_SECRET } = {}) {
  return playerRoute(["POST"], async (req, res) => {
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (!relayAuth(req.headers?.["x-football-science-session-relay"], secret())) return fail(403, "Video receipts are unavailable.");

    const body = await parseJsonBody(req, { maxBytes: 512 });
    if (typeof body?.id !== "string" || body.id.length !== 36 || !isUuid(body.id) || Object.keys(body).length !== 1) {
      return fail(400, "Choose a valid video.");
    }
    const id = body.id.toLowerCase();
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor || demo) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "video-viewed",
    }).ok) return;
    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);

    const read = await queryRows(assetTable, videoParams(playerId, id));
    if (!read.ok || !Array.isArray(read.payload)) throw new Error("Player video is unavailable.");
    const playable = read.payload.some((row) => row?.id === id && isPlayerClip(row, playerId) && hasPlayableVideoStorage(row));
    if (!playable) return fail(404, "This video is unavailable.");

    const viewedAt = await rpc("record_player_video_view", { p_asset_id: id, p_player_id: playerId });
    if (viewedAt === null) return fail(404, "This video is unavailable.");
    const timestamp = typeof viewedAt === "string" ? Date.parse(viewedAt) : NaN;
    if (!Number.isFinite(timestamp)) throw new Error("Video receipt could not be recorded.");
    return sendJson(res, 200, { ok: true, viewedAt: new Date(timestamp).toISOString() });
  }, { config });
}

module.exports = { createVideoViewedHandler, recordPlayerVideoViewed: createVideoViewedHandler() };
