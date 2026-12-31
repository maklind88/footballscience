const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { feedbackSubmission, maxFeedbackBytes, maxFeedbackCharacters, projectFeedbackEntries, projectReceipt, publication, validId, leadershipThread } =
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
    const submitted = feedbackSubmission(body);
    if (write && !submitted) return fail(400, invalid);
    const params = new URL(req.url, "https://footballscience.local").searchParams;
    const filtered = params.has("clipId") || params.has("sharedAt");
    const goalId = params.get("goalId");
    if (goalId !== null && (filtered || write || params.getAll("goalId").length !== 1 || !validId(goalId))) {
      return fail(400, "Choose one Leadership challenge.");
    }
    const clip = filtered && publication(params.get("clipId"), params.get("sharedAt"));
    if (filtered && (!clip || write)) return fail(400, "Choose a shared video.");

    const player = (await readRoster()).find((item) => item.id === playerId);
    if (!player) return rejectPlayer(res);
    // IDP also accepts active profiles outside the squad. Video grants do not.
    const { selectPerformanceSquadPlayers } = await import("../../../src/modules/performance/performance-squad-roster.mjs");
    const onSquad = selectPerformanceSquadPlayers({ players: [player] }).length === 1;
    if (!onSquad && (clip || submitted?.context?.kind === "video")) return rejectPlayer(res);
    const visibleEntry = (entry) => {
      if (!onSquad && entry.context?.kind === "video") {
        delete entry.context.title;
        entry.context.available = false;
      }
      return entry;
    };
    const binding = { p_user_id: actor.id, p_player_id: playerId };
    if (!write) {
      const entries = goalId ? await rpc("read_player_leadership_feedback", { ...binding, p_goal_id: goalId })
        : clip ? await rpc("read_player_video_reflections", {
        ...binding, p_clip_id: clip.clipId, p_shared_at: clip.sharedAt,
      }) : await rpc("read_player_idp_feedback", binding);
      if (entries === null || (goalId && !leadershipThread(entries,goalId))) return rejectPlayer(res);
      return sendJson(res, 200, { ok: true, entries: projectFeedbackEntries(entries).map(visibleEntry) });
    }

    const fields = { ...binding, p_feedback_id: submitted.id, p_message: submitted.message };
    const saved = submitted.context || submitted.parentId
      ? await rpc(submitted.leadership ? "submit_player_leadership_reflection" : "submit_player_idp_reflection", { ...fields,
        p_context: submitted.context ?? null, p_parent_id: submitted.parentId ?? null })
      : await rpc("submit_player_idp_feedback", fields);
    if (saved?.state === "missing") return fail(409, "This item is no longer available. Refresh to check the latest updates.");
    if (saved?.state === "unavailable") return rejectPlayer(res);
    if (saved?.state === "invalid") return fail(400, invalid);
    if (saved?.state === "conflict") return fail(409, "This feedback was already submitted. Reload feedback before sending again.");
    if (saved?.state !== "saved") throw new Error("Feedback was not saved.");
    const entry = visibleEntry(projectReceipt(saved.entry, submitted, "player"));
    return sendJson(res, 200, { ok: true, entry });
  }, { config });
}

module.exports = createPlayerIdpFeedbackHandler();
module.exports.createPlayerIdpFeedbackHandler = createPlayerIdpFeedbackHandler;
