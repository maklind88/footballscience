const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { feedbackMessage, maxFeedbackBytes, maxFeedbackCharacters, projectFeedbackEntries, projectFeedbackEntry } =
  require("../../../api/_lib/idp-feedback-contract.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");

function createPlayerIdpFeedbackHandler({
  config, bind = readBoundPlayer, rpc = callCheckinRpc, readRoster = readPerformanceRoster,
} = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false }).ok) return;

    const write = req.method === "POST";
    const fail = (code, reason) => sendJson(res, code, { ok: false, reason });
    const invalid = `Enter feedback between 1 and ${maxFeedbackCharacters} characters.`;
    if (demo) return write
      ? fail(403, "Practice accounts cannot share feedback with the team.")
      : sendJson(res, 200, { ok: true, entries: [], practice: true });

    const body = write ? await parseJsonBody(req, { maxBytes: maxFeedbackBytes }) : null;
    const message = feedbackMessage(body?.message);
    if (write && (!body || Object.keys(body).length !== 2 || !isUuid(body.id) || !message)) return fail(400, invalid);

    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);
    const binding = { p_user_id: actor.id, p_player_id: playerId };
    if (!write) {
      const entries = await rpc("read_player_idp_feedback", binding);
      if (entries === null) return rejectPlayer(res);
      return sendJson(res, 200, { ok: true, entries: projectFeedbackEntries(entries) });
    }

    const saved = await rpc("submit_player_idp_feedback", { ...binding, p_feedback_id: body.id, p_message: message });
    if (saved?.state === "unavailable") return rejectPlayer(res);
    if (saved?.state === "invalid") return fail(400, invalid);
    if (saved?.state === "conflict") return fail(409, "This feedback was already submitted. Reload feedback before sending again.");
    if (saved?.state !== "saved") throw new Error("Feedback was not saved.");
    const entry = projectFeedbackEntry(saved.entry);
    if (entry.id !== body.id.toLowerCase() || entry.message !== message) throw new Error("Feedback receipt did not match.");
    return sendJson(res, 200, { ok: true, entry });
  }, { config });
}

module.exports = createPlayerIdpFeedbackHandler();
module.exports.createPlayerIdpFeedbackHandler = createPlayerIdpFeedbackHandler;
