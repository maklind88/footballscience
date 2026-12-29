const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { enforceApiPermission, guardApiRequest } = require("./_lib/platform-security.js");
const { readGameModelCatalog, saveGameModelItem } = require("./_lib/game-model-catalog.js");
const { readGameModelSkillEdits, saveGameModelSkill } = require("./_lib/game-model-skills.js");
const { readGameModelPositionFocuses, saveGameModelPositionFocus } = require("./_lib/game-model-position-focus.js");
const { readGameModelFocusSchedule } = require("./_lib/game-model-focus-schedule.js");
const { readFocusPlayers } = require("./_lib/game-model-personal-focus.js");
const { resolveGameModelScope } = require("./_lib/game-model-scope.js");

const route = "/api/game-model";
const moduleId = "game-model";

function createGameModelHandler(dependencies = {}) {
  const readActor = dependencies.getCurrentActor || getCurrentActor;
  const parseBody = dependencies.parseJsonBody || parseJsonBody;
  const cors = dependencies.sendCorsHeaders || sendCorsHeaders;
  const reply = dependencies.sendJson || sendJson;
  const preflight = dependencies.guardApiRequest || guardApiRequest;
  const enforce = dependencies.enforceApiPermission || enforceApiPermission;
  const resolveScope = dependencies.resolveGameModelScope || resolveGameModelScope;
  const readCatalog = dependencies.readGameModelCatalog || readGameModelCatalog;
  const saveItem = dependencies.saveGameModelItem || saveGameModelItem;
  const readSkills = dependencies.readGameModelSkillEdits || readGameModelSkillEdits;
  const saveSkill = dependencies.saveGameModelSkill || saveGameModelSkill;
  const readPositionFocuses = dependencies.readGameModelPositionFocuses || readGameModelPositionFocuses;
  const savePositionFocus = dependencies.saveGameModelPositionFocus || saveGameModelPositionFocus;
  const readFocusSchedule = dependencies.readGameModelFocusSchedule || readGameModelFocusSchedule;
  const readPlayers = dependencies.readFocusPlayers || readFocusPlayers;

  return async (req, res) => {
    cors(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") {
      res.statusCode = 200;
      res.end();
      return;
    }
    if (req.method !== "GET" && req.method !== "POST") {
      return reply(res, 405, { ok: false, reason: "Method not allowed." });
    }
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!actor) return reply(res, 401, { ok: false, reason: "You must be signed in." });
      if (!preflight(req, res, { route, moduleId, actor, requireAuth: true, enforcePermission: false }).ok) return;
      const writing = req.method === "POST";
      const body = writing ? await parseBody(req, { maxBytes: 16 * 1024 }) : null;
      const validBody = body && typeof body === "object" && !Array.isArray(body);
      const publishing = validBody && Object.hasOwn(body, "positionFocus");
      const editingSkill = validBody && Object.hasOwn(body, "skill");
      const operations = validBody && ["positionFocus", "item", "skill"].filter((key) => Object.hasOwn(body, key));
      if (writing && (!validBody || operations.length !== 1 || !body[operations[0]])) {
        return reply(res, 400, { ok: false, reason: "Choose a Game Model item to save." });
      }
      const params = new URL(req.url || route, "https://footballscience.local").searchParams;
      const requestedTeamId = writing ? body.teamId : params.get("teamId");
      const scope = await resolveScope(actor, requestedTeamId);
      if (!scope.ok) return reply(res, scope.status, { ok: false, reason: scope.reason });
      if (!enforce(req, res, { route, moduleId, actor: scope.actor, enforcePermission: true }).ok) return;
      const access = await guardStaffWorkspace(req, res, actor, moduleId, { readAccess: dependencies.readAccess });
      if (!access) return;
      let focusSchedule;
      if (publishing || (!writing && (params.has("focusDate") || params.has("activityId")))) {
        const focusDate = publishing ? body.focusDate : params.get("focusDate");
        const requestedActivity = publishing ? body.activityId : params.get("activityId") ?? undefined;
        if ((publishing && typeof requestedActivity !== "string") ||
            (!writing && ["focusDate", "activityId"].some((key) => params.getAll(key).length > 1))) {
          return reply(res, 400, { ok: false, reason: "Choose a training session in Schedule before publishing." });
        }
        const schedule = await readFocusSchedule(scope, focusDate, requestedActivity);
        if (!schedule.ok) return reply(res, schedule.status, { ok: false, reason: schedule.reason });
        focusSchedule = schedule.focusSchedule;
      }
      if (writing) {
        if (editingSkill) {
          const result = await saveSkill(scope, body.skill);
          return reply(res, result.ok ? 200 : result.status, result.ok ? result : { ok: false, reason: result.reason });
        }
        if (publishing && !focusSchedule.activityId) {
          return reply(res, 409, { ok: false, reason: "This training session is no longer available on the selected date." });
        }
        const result = publishing
          ? await savePositionFocus(scope, body.positionFocus, { activityId: focusSchedule.activityId, date: focusSchedule.date })
          : await saveItem(scope, body.item);
        return reply(res, result.ok ? 200 : result.status, result.ok
          ? { ...result, ...(publishing ? { activityId: focusSchedule.activityId } : {}) }
          : { ok: false, reason: result.reason });
      }
      const positionsRequest = focusSchedule
        ? (focusSchedule.activityId
          ? readPositionFocuses(scope, { activityId: focusSchedule.activityId })
          : { ok: true, positionFocuses: [] })
        : readPositionFocuses(scope);
      const skillsRequest = !focusSchedule && params.get("includeSkills") === "1" ? readSkills(scope) : { ok: true };
      const [catalog, positions, skills] = await Promise.all([readCatalog(scope), positionsRequest, skillsRequest]);
      const failure = [catalog, positions, skills].find((result) => !result.ok);
      if (failure) return reply(res, failure.status, { ok: false, reason: failure.reason });
      const personal = focusSchedule?.activityId && params.get("includePlayers") === "1"
        ? await readPlayers(scope, focusSchedule, catalog.items).catch(() => ({ playersUnavailable: true }))
        : {};
      return reply(res, 200, {
        ok: true, teamId: scope.teamId, canEdit: scope.canEdit && access.canEdit, items: catalog.items, positionFocuses: positions.positionFocuses,
        ...personal,
        ...(skills.skillEdits ? { skillEdits: skills.skillEdits } : {}),
        ...(focusSchedule ? { focusSchedule } : {}),
      });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return reply(res, 413, { ok: false, reason: "Request body is too large." });
      if (error?.code === "42501") return reply(res, 403, { ok: false, reason: "Active staff membership for this team is required." });
      if (error?.code === "22023") return reply(res, 400, { ok: false, reason: "Choose valid Game Model actions for the position." });
      return reply(res, 503, { ok: false, reason: "Game Model is unavailable. Please try again." });
    }
  };
}

module.exports = createGameModelHandler();
module.exports.createGameModelHandler = createGameModelHandler;
