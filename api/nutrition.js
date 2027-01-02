const { sendCorsHeaders, getCurrentActor, sendJson, parseJsonBody } = require("./_lib/supabase-admin.js");
const { guardApiRequest, readStaffAuth, enforceApiPermission } = require("./_lib/platform-security.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { MAX_BYTES, only, validDocument, validChanges, monday, during, validPlayer } = require("./_lib/nutrition-contract.js");
const { nutritionRpc, readNutritionRoster, fail, errorBody } = require("./_lib/nutrition-data.js");

const { archiveChange, archiveRoster } = require("./_lib/nutrition-archive.js");
const { noticeLog } = require("./_lib/nutrition-notices.js");

const policy = { route: "/api/nutrition", moduleId: "nutrition", requireAuth: true };
const clubDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format;

function parseQuery(req) {
  const params = new URL(req.url || policy.route, "https://footballscience.local").searchParams;
  const fields = [...params.keys()];
  const view = params.get("view");
  const team = params.get("teamId");
  if (fields.some(k => !["teamId", "view"].includes(k)) || new Set(fields).size !== fields.length ||
      (view !== null && (!["access", "updates"].includes(view) || req.method !== "GET"))) fail(400);
  if (team !== null && team !== "team-north-carolina-courage" && !isUuid(team)) fail(403);
  return { access: view === "access", updates: view === "updates", teamId: isUuid(team) ? team : null };
}

// A bell refresh must never return the meal plan, messages or the rest of the squad.
async function pendingAdjustments(snapshot, readRoster) {
  if (!Array.isArray(snapshot.rows) || !Number.isSafeInteger(snapshot.version) || snapshot.version < 0) fail(503);
  if (!snapshot.rows.length) return [];
  const active = new Set((await readRoster()).map(player => player.id));
  const rows = [];
  for (const { playerId, week, date, number } of snapshot.rows) {
    if (!validPlayer(playerId) || !monday(week) || !during(date, week) ||
        !Number.isInteger(number) || number < 1 || number > 100) fail(503);
    if (active.has(playerId)) rows.push({ id: week + "/" + playerId + "/" + number, playerId, week, date });
  }
  return rows;
}

async function mutation(req, actor, teamId, snapshot, roster) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") fail(400);
  const body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes: MAX_BYTES });
  if (!only(body, ["actorId", "teamId", "version", "data", "archive"])) fail(400);
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BYTES) fail(413);
  if (actor.id !== body.actorId || body.teamId !== teamId) fail(403);
  if (snapshot.version !== body.version) fail(409);
  if (body.archive !== undefined) return archiveChange(body, snapshot, roster);
  if (!validDocument(body.data) || !validChanges(snapshot.data, body.data, roster)) fail(422);
  // Presence of "chat" marks a retained conversation in the database.
  // An empty list must never prevent removal of a published week.
  for (const plan of Object.values(body.data.plans)) {
    if (plan.chat?.length === 0) delete plan.chat;
  }
  const events = noticeLog(snapshot, body.data);
  return { p_expected: body.version, p_document: events.length ? { ...body.data, noticeLog: events } : body.data };
}

function createNutritionHandler({ readActor = getCurrentActor, rpc = nutritionRpc, readRoster = readNutritionRoster } = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Authorization");
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false });
    try {
      const { actor, authFailureStatus } = await readStaffAuth(req, readActor, { fresh: true });
      if (!guardApiRequest(req, res, { ...policy, actor, authFailureStatus, enforcePermission: false }).ok) return;
      if (!isUuid(actor?.id) || actor.status !== "active" || actor.playerOnly ||
          !["admin", "performance"].includes(actor.role) || actor.appMetadataRole !== actor.role) fail(403);
      const { access, updates, teamId } = parseQuery(req);
      const read = async extra => {
        const result = await rpc(updates ? "nutrition_staff_updates" : access ? "nutrition_staff_snapshot" : "nutrition_staff_workspace", {
          p_actor: actor.id, p_role: actor.role, p_team: teamId, ...(access && { p_access: true }), ...extra,
        });
        if (result?.actorId !== actor.id || !isUuid(result.teamId) || (teamId && result.teamId !== teamId)) fail(403);
        if (access || updates) return result;
        if (result.data) {
          const { noticeLog: events, ...data } = result.data;
          if (events !== undefined && !Array.isArray(events)) fail(503);
          if (!Number.isSafeInteger(result.version) || !validDocument(data)) fail(503);
          return { ...result, data, noticeLog: events };
        }
        fail(503);
      };
      const snapshot = await read();
      const assigned = { ...actor, nutritionAssigned: true };
      if (!enforceApiPermission(req, res, { ...policy, actor: assigned }).ok) return;
      const scope = { ok: true, teamId: snapshot.teamId, actorId: actor.id };
      if (access) return sendJson(res, 200, scope);
      if (updates) return sendJson(res, 200, { ...scope, version: snapshot.version, rows: await pendingAdjustments(snapshot, readRoster) });
      const roster = await readRoster(snapshot.teamId);
      const result = req.method === "POST"
        ? await read({ p_team: snapshot.teamId, ...await mutation(req, actor, snapshot.teamId, snapshot, roster) })
        : snapshot;
      return sendJson(res, 200, { ...scope, roster: archiveRoster(roster, result.archives), version: result.version, data: result.data, today: clubDay() });
    } catch (error) {
      const { status, body } = errorBody(error);
      return sendJson(res, status, body);
    }
  };
}

module.exports = createNutritionHandler();
module.exports.createNutritionHandler = createNutritionHandler;
