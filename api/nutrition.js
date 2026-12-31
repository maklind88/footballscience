const { sendCorsHeaders, getCurrentActor, sendJson, parseJsonBody } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { MAX_BYTES, only, validDocument, validChanges } = require("./_lib/nutrition-contract.js");
const { nutritionRpc, readNutritionRoster, fail, errorBody } = require("./_lib/nutrition-data.js");

const { noticeLog } = require("./_lib/nutrition-notices.js");

const policy = { route: "/api/nutrition", moduleId: "nutrition", requireAuth: true };
const clubDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format;

function parseQuery(req) {
  const params = new URL(req.url || policy.route, "https://footballscience.local").searchParams;
  const fields = [...params.keys()];
  const access = params.has("view");
  const team = params.get("teamId");
  if (fields.some(k => !["teamId", "view"].includes(k)) || new Set(fields).size !== fields.length ||
      (access && (params.get("view") !== "access" || req.method !== "GET"))) fail(400);
  if (team !== null && team !== "team-north-carolina-courage" && !isUuid(team)) fail(403);
  return { access, teamId: isUuid(team) ? team : null };
}

async function mutation(req, actor, teamId, snapshot, roster) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") fail(400);
  const body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes: MAX_BYTES });
  if (!only(body, ["actorId", "teamId", "version", "data"])) fail(400);
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BYTES) fail(413);
  if (actor.id !== body.actorId || body.teamId !== teamId) fail(403);
  if (snapshot.version !== body.version) fail(409);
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
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization, { fresh: true });
      if (!guardApiRequest(req, res, { ...policy, actor, enforcePermission: false }).ok) return;
      if (!isUuid(actor?.id) || actor.status !== "active" || actor.playerOnly ||
          !["admin", "performance"].includes(actor.role) || actor.appMetadataRole !== actor.role) fail(403);
      const { access, teamId } = parseQuery(req);
      const read = async extra => {
        const result = await rpc("nutrition_staff_snapshot", {
          p_actor: actor.id, p_role: actor.role, p_team: teamId, p_access: access, ...extra,
        });
        if (result?.actorId !== actor.id || !isUuid(result.teamId) || (teamId && result.teamId !== teamId)) fail(403);
        if (!access && result.data) {
          const { noticeLog: events, ...data } = result.data;
          if (events !== undefined && !Array.isArray(events)) fail(503);
          if (!Number.isSafeInteger(result.version) || !validDocument(data)) fail(503);
          return { ...result, data, noticeLog: events };
        }
        if (!access) fail(503);
        return result;
      };
      const snapshot = await read();
      const assigned = { ...actor, nutritionAssigned: true };
      if (!enforceApiPermission(req, res, { ...policy, actor: assigned }).ok) return;
      const scope = { ok: true, teamId: snapshot.teamId, actorId: actor.id };
      if (access) return sendJson(res, 200, scope);
      const roster = await readRoster(snapshot.teamId);
      const result = req.method === "POST"
        ? await read({ p_team: snapshot.teamId, ...await mutation(req, actor, snapshot.teamId, snapshot, roster) })
        : snapshot;
      return sendJson(res, 200, { ...scope, roster, version: result.version, data: result.data, today: clubDay() });
    } catch (error) {
      const { status, body } = errorBody(error);
      return sendJson(res, status, body);
    }
  };
}

module.exports = createNutritionHandler();
module.exports.createNutritionHandler = createNutritionHandler;
