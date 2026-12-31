const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const pageSize = 40;
const day = value => typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const bounded = (value, size) => typeof value === "string" ? value.slice(0, size) : "";

// Project published text only. Neither the Staff archive object nor its internal
// identifiers, audit fields, clinical notes or media can cross this boundary.
function playerItem(item) {
  if (!day(item?.archivedOn)) throw new Error("Invalid archive date");
  const { module, kind, archivedOn } = item;
  if (module === "rtp" && kind === "rehab" && day(item.day) && count(item.completed)
    && count(item.planned) && item.planned > 0 && item.planned <= 32 && item.completed <= item.planned) {
    return { module, kind, archivedOn, day: item.day, description: bounded(item.description, 3000),
      completed: item.completed, planned: item.planned };
  }
  if (!["idp", "leadership"].includes(module) || !["focus", "goal", "exercise"].includes(kind)
    || !bounded(item.title, 180).trim()) throw new Error("Invalid archive item");
  const row = { module, kind, archivedOn, title: bounded(item.title, 180) };
  if (item.description) row.description = bounded(item.description, 1200);
  if (kind === "focus" && item.nextStep) row.nextStep = bounded(item.nextStep, 800);
  if (kind === "goal" && count(item.attempts)) row.attempts = item.attempts;
  return row;
}

function createArchiveHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET"], async (req, res) => {
    const offset = new URL(req.url, "http://localhost").searchParams.get("offset") ?? "0";
    if (!/^(0|[1-9]\d{0,5}|1000000)$/.test(offset) || Number(offset) % pageSize) {
      return sendJson(res, 400, { ok: false, reason: "Invalid archive page." });
    }
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, {
      route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "player-archive",
    }).ok) return;
    if (demo) return sendJson(res, 200, { ok: true, items: [], more: false });
    if (!(await readRoster()).some(row => row.id === playerId)) return rejectPlayer(res);
    const page = await rpc("read_player_archive", {
      p_user_id: actor.id, p_player_id: playerId, p_offset: Number(offset),
    });
    if (page === null) return rejectPlayer(res);
    if (!Array.isArray(page) || page.length > pageSize + 1) throw new Error("Invalid archive page");
    return sendJson(res, 200, { ok: true, items: page.slice(0, pageSize).map(playerItem), more: page.length > pageSize });
  }, { config });
}

module.exports = createArchiveHandler();
module.exports.createArchiveHandler = createArchiveHandler;
