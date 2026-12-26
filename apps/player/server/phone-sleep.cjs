const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { isWellnessDay } = require("../../../api/_lib/wellness-body-report.cjs");
const { phoneSource, phoneMinutes } = require("../../../api/_lib/player-phone-sleep.cjs");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

const validVersion = tag => typeof tag === "string" && /^[a-f0-9]{32}$/.test(tag);
function input(body) {
  if (!body || !validVersion(body.version)) return;
  const { action, version, date, source, minutes, terms } = body;
  const params = { p_action: action, p_version: version };
  const count = Object.keys(body).length;
  if (action === "revoke" && count === 2) return params;
  if (!phoneSource(source)) return;
  if (action === "grant" && terms === 1 && count === 4) return { ...params, p_source: source, p_terms: 1 };
  if (action === "sync" && isWellnessDay(date) && phoneMinutes(minutes) && count === 5) {
    return { ...params, p_source: source, p_day: date, p_minutes: minutes };
  }
}

function createPhoneHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor || demo) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false }).ok) return;
    const params = req.method === "GET" ? { p_action: "status" } : input(await parseJsonBody(req, { maxBytes: 512 }));
    const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
    if (!params) return fail(400, "Invalid sleep sharing request.");
    // A roster transition must not stop a still-bound player from withdrawing.
    if (["grant","sync"].includes(params.p_action) && !(await readRoster()).some(p => p.id === playerId)) {
      return rejectPlayer(res);
    }
    const value = await rpc("player_phone_sleep", { p_user_id: actor.id, p_player_id: playerId, ...params });
    if (value?.state === "unavailable") return rejectPlayer(res);
    if (["changed","off","invalid"].includes(value?.state)) return fail(409, "Refresh Connected Devices to check sharing.");
    if (!isWellnessDay(value?.date) || !validVersion(value.version) ||
        (value.source !== undefined && !phoneSource(value.source)) ||
        (value.minutes !== undefined && (!value.source || !phoneMinutes(value.minutes))) ||
        (params.p_source && value.source !== params.p_source) ||
        (params.p_action === "sync" && (value.date !== params.p_day || value.minutes !== params.p_minutes)) ||
        (params.p_action === "revoke" && value.source)) throw new Error("Sleep sharing not confirmed.");
    const { date, version, source, minutes } = value;
    return sendJson(res, 200, { ok: true, date, version, source, minutes });
  }, { config });
}
module.exports = createPhoneHandler();
module.exports.createPhoneHandler = createPhoneHandler;
