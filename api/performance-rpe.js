const { getCurrentActor, parseJsonBody, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { callCheckinRpc, checkinWeekEnd, currentCourageActivity, projectWellness } = require("./_lib/performance-checkins.js");
const { readPlayerPortalSources } = require("./_lib/performance-load-sources.js");
const { projectPlayerProfile, projectPlayerModules } = require("./_lib/player-profile.js");

const route = "/api/performance-rpe";
const demoActivityId = "performance-qa-session";
const unavailable = "No active player profile is linked to this account. Contact your team administrator.";

function createRpeResponseHandler({
  readActor = getCurrentActor, rpc = callCheckinRpc, readSources = readPlayerPortalSources, now = () => new Date(),
  standalone = false,
} = {}) {
  return async function performanceRpe(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });

    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { route, actor, requireAuth: true, enforcePermission: false }).ok) return;
      if (!isUuid(actor?.id) || actor.role !== "guest" || actor.status !== "active") return fail(403, unavailable);
      const write = req.method === "POST";
      const body = write ? await parseJsonBody(req, { maxBytes: 2048 }) : null;
      const params = new URL(req.url, "http://localhost").searchParams;
      const includeProfile = standalone || params.get("view") === "profile";
      const week = write ? body?.week : params.get("week");
      const end = checkinWeekEnd(week);
      if (!end) return fail(400, "Choose the Monday of the week.");
      if (write && (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 10 ||
          typeof body.activityId !== "string" || !body.activityId.length || body.activityId.length > 180)) {
        return fail(400, "Choose an activity and a rating from 1 to 10.");
      }

      const portal = await rpc("read_performance_player_portal", { p_user_id: actor.id, p_week: week });
      if (!portal) return fail(403, unavailable);
      if (!Array.isArray(portal.rpe) || !Array.isArray(portal.wellness)) throw new Error("Invalid player portal payload.");
      const demo = portal.demo === true;
      let activities;
      let player;
      if (demo) {
        if (portal.playerId !== `performance-qa-${actor.id}`) return fail(403, unavailable);
        const fixture = portal.rpe.find(({ activityId, date }) => activityId === demoActivityId && date >= week && date < end);
        activities = fixture ? new Map([[demoActivityId, {
          id: demoActivityId, date: fixture.date, title: "RPE practice session",
        }]]) : new Map();
      } else {
        const sources = await readSources(week, end);
        if (!sources.subjectKeys.has(`player:${portal.playerId}`)) return fail(403, unavailable);
        player = sources.players.find(({ id }) => id === portal.playerId);
        activities = new Map(sources.activities.map((activity) => [activity.id, activity]));
      }
      const currentTime = now();
      const rpe = portal.rpe.flatMap((entry) => {
        const activity = activities.get(entry.activityId);
        if (activity?.date !== entry.date || !currentCourageActivity(activity, currentTime)) return [];
        const rating = Number.isInteger(entry.rating) && entry.rating >= 0 && entry.rating <= 10 ? entry.rating : null;
        return [{ activityId: activity.id, date: activity.date,
          title: typeof activity.title === "string" ? activity.title.slice(0, 160) : "Activity", rating }];
      });
      if (!write) {
        const dates = new Set(Array.from({ length: 7 }, (_, offset) =>
          new Date(Date.parse(`${week}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10)));
        const playerIds = new Set([portal.playerId]);
        const wellness = projectWellness(portal.wellness.map((row) => ({ ...row, playerId: portal.playerId })), playerIds, dates)
          .map(({ playerId, ...row }) => row);
        const result = { ok: true, week, rpe, wellness: demo ? [] : wellness, ...(demo ? { demo: true } : {}) };
        if (!includeProfile) return sendJson(res, 200, result);
        const fields = { p_user_id: actor.id, p_week: week };
        const profile = projectPlayerProfile(actor, player);
        if (demo) {
          if (standalone && await rpc("read_courage_player_profile_modules", fields) !== null) {
            throw new Error("Practice account received live player modules.");
          }
          return sendJson(res, 200, { ...result, profile, development: null, gps: [] });
        }
        const modules = await rpc("read_courage_player_profile_modules", fields).catch(() => undefined);
        if (modules === null) return fail(403, unavailable);
        if (modules === undefined && !standalone) return sendJson(res, 200, { ...result, profile, modulesUnavailable: true });
        const projection = projectPlayerModules(modules, portal.playerId, activities);
        if (!projection) return fail(503, "Your profile is temporarily unavailable. Try again.");
        return sendJson(res, 200, { ...result, profile, ...projection });
      }

      const assignment = rpe.find(({ activityId }) => activityId === body.activityId);
      if (!assignment) return fail(404, "No open RPE check-in for that activity.");
      const state = await rpc("submit_performance_rpe", {
        p_user_id: actor.id, p_activity_id: assignment.activityId, p_activity_date: assignment.date, p_rating: body.rating,
      });
      if (state === "saved") return sendJson(res, 200, { ok: true, rating: body.rating });
      if (state === "answered") return fail(409, "A response has already been submitted.");
      return fail(404, "No open RPE check-in for that activity.");
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "The response is too large.");
      return fail(503, "Player check-ins are temporarily unavailable. Try again.");
    }
  };
}

module.exports = createRpeResponseHandler();
module.exports.createRpeResponseHandler = createRpeResponseHandler;
