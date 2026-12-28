const { createHash } = require("node:crypto");
const { getCurrentActor, sendJson, sendCorsHeaders, parseJsonBody, readConfig, buildSupabaseKeyHeaders } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { hasModulePermission } = require("../src/core/permission-matrix.cjs");
const { actorScope } = require("./_lib/idp-database-core.js");

const policy = { route: "/api/season-review", moduleId: "season-review", requireAuth: true };
const maxBytes = 192 * 1024;

function fail(status) {
  throw Object.assign(new Error("Request failed."), { status });
}

async function snapshot(actorId, input = null) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) fail(503);
  const response = await fetch(url + "/rest/v1/rpc/season_review_snapshot", {
    method: "POST", headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify({ p_actor: actorId, p_input: input }),
    signal: AbortSignal.timeout(12000), redirect: "error", cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) {
    if (data?.code === "42501") fail(403);
    if (["40001", "23505"].includes(data?.code)) fail(409);
    if (data?.code === "22023") fail(422);
    fail(503);
  }
  return data;
}

function verifyState(state, actor) {
  if (state?.actorId !== actor.id || !isUuid(state.teamId) || !isUuid(state.clubId)) fail(403);
  if (!Number.isSafeInteger(state.version) || !Array.isArray(state.seasons) ||
      !Array.isArray(state.reflections) || !Array.isArray(state.followUps)) fail(503);
  const { idpScope, ...model } = state;
  // Refuse the entire response if a stored row declares another account, team or club.
  // The bell and the full workspace share this guard, including after a write.
  const outside = row => !row || typeof row !== "object" ||
    ["actorId", "teamId", "clubId"].some(key => key in row && row[key] !== model[key]);
  if (model.seasons.some(outside) || (model.document && outside(model.document)) ||
      model.reflections.some(n => outside(n) || n.revisions?.some(outside)) ||
      model.followUps.some(f => outside(f) || f.reschedules?.some(outside) ||
        f.history?.some(h => outside(h) || (h.summary && outside(h.summary))))) fail(403);
  const source = actorScope(actor);
  model.idpEnabled = Boolean(idpScope && hasModulePermission(actor, "idp", "read") &&
    idpScope.teamId === source.teamId && idpScope.organizationId === source.organizationId);
  if (model.document && (!model.importSeasonId || model.document.seasonId !== model.importSeasonId ||
      !model.seasons.some(s => s.id === model.document.seasonId))) fail(403);
  // Presence of the scoped array signals multi-season support. Older snapshots
  // retain their original single-season contract during a rolling deployment.
  if (model.additionalOriginals !== undefined) {
    if (!Array.isArray(model.additionalOriginals)) fail(503);
    const seen = new Set(model.document ? [model.document.seasonId] : []);
    for (const doc of model.additionalOriginals) {
      if (!doc?.seasonId || typeof doc.text !== "string" || seen.has(doc.seasonId) ||
          !model.seasons.some(s => s.id === doc.seasonId) ||
          outside(doc)) fail(403);
      seen.add(doc.seasonId);
    }
  }
  return model;
}

function validDay(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

// An invalid bell request must never fall through to the full private workspace.
function reminderDay(req) {
  const params = new URL(req.url || policy.route, "https://footballscience.local").searchParams;
  const query = req.query || {};
  const count = Object.keys(query).length;
  if (!params.size && !count) return "";
  const today = params.get("today") ?? query.today;
  if (req.method !== "GET" || !validDay(today) ||
      (params.size && (params.size !== 2 || params.get("reminders") !== "1" || params.get("today") !== today)) ||
      (count && (count !== 2 || query.reminders !== "1" || query.today !== today))) fail(400);
  return today;
}

function reminderProjection({ actorId, teamId, clubId, seasons, followUps }, today) {
  const started = new Map(seasons.filter(s => typeof s?.id === "string" && isUuid(s.id) &&
    validDay(s.startsOn) && validDay(s.endsOn) && s.startsOn <= s.endsOn && s.startsOn <= today)
    .map(s => [s.id, s]));
  const reminders = [];
  for (const item of followUps) {
    const season = started.get(item?.seasonId);
    if (!season || item.status !== "open" || typeof item.id !== "string" || !isUuid(item.id) ||
        typeof item.agreement !== "string" || !item.agreement.trim()) continue;
    const { id, seasonId, dueDate } = item;
    const { startsOn, endsOn } = season;
    const nextMatch = item.cadence === "matches-5" ? item.nextMatch : null;
    if (item.cadence === "matches-5") {
      // Home checks these candidates against the team's own match schedule.
      if (dueDate !== "" || !Number.isSafeInteger(nextMatch) || nextMatch <= 0 || nextMatch % 5 !== 0) continue;
    } else if (!validDay(dueDate) || dueDate < startsOn || dueDate > endsOn || dueDate > today) continue;
    const occurrence = ["season-review-v1", actorId, teamId, clubId, seasonId, id, dueDate, nextMatch];
    // A move back to a previously dismissed date is a new reminder. Existing receipts stay valid.
    const moves = item.reschedules?.filter(move => move.seasonId === seasonId && move.nextSeasonId === seasonId).length;
    if (moves) occurrence.push(moves);
    const receipt = createHash("sha256").update(JSON.stringify(occurrence)).digest("hex");
    const summary = Array.from(item.agreement.trim().replace(/\s+/g, " "));
    const title = summary.length > 96 ? summary.slice(0, 95).join("") + "…" : summary.join("");
    reminders.push({ id, seasonId, startsOn, endsOn, dueDate, nextMatch, receipt, title });
  }
  return { actorId, teamId, clubId, reminders };
}

function hasSavedLink(state, link) {
  const same = entry => entry?.playerId === link.playerId && entry.focusId === link.focusId;
  return state.reflections.some(note => same(note.idp)) ||
    state.followUps.some(item => item.history.some(check => same(check.link)));
}

async function execute(actor, state, body, call) {
  if (body?.actorId !== actor.id) fail(403);
  const { teamId, clubId, version } = state;
  if (teamId !== body.teamId || clubId !== body.clubId) fail(403);
  if (body.version !== version) fail(409);
  const cmd = body.command;
  if (!cmd || typeof cmd.type !== "string") fail(400);
  const { applyReviewCommand, focusLink } = await import("../src/modules/season-review/domain.mjs");
  if (cmd.type === "resolve") {
    const link = focusLink(cmd.idp);
    if (!state.idpEnabled || !hasSavedLink(state, link)) fail(422);
    const result = await call(actor.id, { action: "resolve", teamId, clubId, version, link });
    if (result?.ok !== true) fail(422);
    return {};
  }
  if (cmd.type === "import" && cmd.confirmed !== true) fail(400);
  const patch = applyReviewCommand(state, cmd);
  // The RPC's checkin action writes the validated followUps array as a whole.
  // Only the domain adds history, so a schedule change records no check-in.
  const action = cmd.type === "import" && Array.isArray(state.additionalOriginals) ? "importSeason" :
    ["reschedule", "rebook", "carry", "checkin-summary"].includes(cmd.type) ? "checkin" : cmd.type;
  const input = { teamId, clubId, version, action, ...seasonGuards(state, cmd, patch) };
  if (patch.document) input.body = patch.document.text;
  if (patch.reflections) input.reflections = patch.reflections;
  if (patch.followUps) input.followUps = patch.followUps;
  const source = cmd.type === "reflection" ? cmd.idp : cmd.type === "checkin" ? cmd.link : null;
  if (source) {
    if (!state.idpEnabled) fail(422);
    input.link = focusLink(source);
  }
  const result = verifyState(await call(actor.id, input), actor);
  if (result.teamId !== teamId || result.clubId !== clubId || result.version !== version + 1) fail(409);
  return result;
}

// The RPC locks the dates we actually validated, including both sides of a move.
function seasonGuards(state, cmd, patch) {
  const ids = new Set();
  if (cmd.type === "checkin" || cmd.type === "reschedule") {
    ids.add(state.followUps.find(item => item.id === cmd.id).seasonId);
    ids.add(patch.followUps.find(item => item.id === cmd.id).seasonId);
  } else if (cmd.type === "carry") {
    ids.add(cmd.seasonId);
    ids.add(cmd.nextSeasonId);
    patch.followUps.forEach((item, i) => {
      if (state.followUps[i] !== item) ids.add(item.sourceSeasonId);
    });
  } else if (cmd.type === "archive") {
    ids.add(state.reflections.find(note => note.id === cmd.id).seasonId);
  } else {
    ids.add(cmd.seasonId);
    if (cmd.type === "activate") {
      for (const item of patch.followUps.slice(state.followUps.length)) ids.add(item.sourceSeasonId);
    }
  }
  const [main, ...others] = [...ids].map(seasonId => {
    const season = state.seasons.find(s => s.id === seasonId);
    if (!season) fail(409);
    return { seasonId, startsOn: season.startsOn, endsOn: season.endsOn };
  });
  return others.length ? { ...main, seasonChecks: others } : main;
}

function createSeasonReviewHandler({ readActor = getCurrentActor, call = snapshot } = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Authorization");
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      return res.end();
    }
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { ...policy, actor }).ok) return;
      if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false });
      // canPreviewWorkspaces is set exclusively from server configuration and verified Auth app metadata.
      if (!isUuid(actor?.id) || actor.canPreviewWorkspaces !== true || actor.appMetadataRole !== "admin" ||
          actor.status !== "active" || actor.playerOnly) fail(403);
      const today = reminderDay(req);
      let body;
      if (req.method === "POST") {
        if (req.headers?.["content-type"]?.split(";")[0].trim() !== "application/json") fail(400);
        body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
        if (!body) fail(400);
        if (Buffer.byteLength(JSON.stringify(body)) > maxBytes) fail(413);
      }
      const state = verifyState(await call(actor.id), actor);
      if (today) return sendJson(res, 200, { ok: true, ...reminderProjection(state, today) });
      const data = body ? await execute(actor, state, body, call) : state;
      return sendJson(res, 200, { ...data, ok: true });
    } catch (error) {
      const status = error?.code === "BODY_TOO_LARGE" ? 413 : error?.status;
      const messages = {
        400: "Check the selected dates, source and required fields.",
        403: "Access unavailable.",
        409: "This selection has already been saved or changed. Refresh before continuing.",
        413: "This entry is too large.",
        422: "The linked source is unavailable.",
      };
      return Object.hasOwn(messages, status) ? sendJson(res, status, { ok: false, reason: messages[status] })
        : sendJson(res, 503, { ok: false, reason: "The workspace is unavailable. Refresh before trying again." });
    }
  };
}

module.exports = createSeasonReviewHandler();
module.exports.createSeasonReviewHandler = createSeasonReviewHandler;
// Only return the bell projection for the verified private workspace owner.
module.exports.staffReminderCandidates = async (actor, team, today) => {
  if (!isUuid(actor?.id) || actor.canPreviewWorkspaces !== true || actor.appMetadataRole !== "admin" ||
      actor.role !== "admin" || actor.status !== "active" || actor.playerOnly ||
      !hasModulePermission(actor, "season-review", "read") || !validDay(today)) return [];
  const state = verifyState(await snapshot(actor.id), actor);
  if (state.teamId !== team.id || state.clubId !== team.clubId) return [];
  return reminderProjection(state, today).reminders;
};
