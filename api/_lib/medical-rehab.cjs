const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { defaultReadRoster, isDay } = require("./medical-player-participation.js");
const { medicalReaderScope } = require("./medical-wellness-reader.cjs");
const { guardApiRequest } = require("./platform-security.js");
const { authorizationHeader, playerDay, playerRoute, readBoundPlayer, rejectPlayer } =
  require("../../apps/player/server/player-access.cjs");
const { check, shift, weekday, id, changeSchedule, planWindow, respond, playerView } = require("./rehab-schedule.cjs");
const { prepareMedia, readImage, saveWithMedia } = require("./rehab-media.cjs");

async function catalog() {
  const { getMedicalRtpExerciseCatalogItems } = await import("../../src/modules/medical/medical-rtp-exercise-bank-data.mjs");
  const { getMedicalExerciseDemonstration } = await import("../../src/modules/medical/medical-rtp-exercise-media.mjs");
  return new Map(getMedicalRtpExerciseCatalogItems().map(item => [
    item.id, { name: item.name, video: getMedicalExerciseDemonstration(item)?.videoId || null },
  ]));
}

function database(actor, teamId, playerId, planId, mode, rpc) {
  return async (first, last, changes = null) => {
    const result = await rpc("medical_rehab_access", { p_actor: actor.id, p_team: teamId, p_player: playerId,
      p_plan: planId, p_first: first, p_last: last, p_mode: mode, p_changes: changes });
    check(!result?.conflict, "Plan or exercise changed. Refresh and try again.", 409);
    if (!isDay(result?.today) || !Array.isArray(result.days)) throw Error("Unavailable");
    return result;
  };
}

function reject(res, error) {
  if (error?.rehabStatus) return sendJson(res, error.rehabStatus, { ok: false, reason: error.message });
  const code = error?.code === "42501" ? 403 : error?.code === "BODY_TOO_LARGE" ? 413 : 503;
  return sendJson(res, code, { ok: false, reason: "Rehab schedule unavailable." });
}

const roles = new Set(["medical", "admin", "club-admin", "team-admin"]);

// Read access alone never confers review rights. The database also checks
// the personal grant, including current team membership on writes.
function acknowledge(rpc, actor, team, player, command) {
  return rpc("medical_rehab_acknowledge", {
    p_actor: actor.id, p_team: team.teamId, p_player: player,
    p_plan: command?.planId ?? null, p_day: command?.day ?? null,
    p_exercise: command?.exerciseId ?? null, p_revision: command?.revision ?? null,
  });
}

function staffHandler({ rpc = callCheckinRpc, roster = defaultReadRoster, identity = resolvePlatformActorScope, store,
  resolve = resolvePerformanceTeam, reader = medicalReaderScope, today = playerDay } = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      check(["GET", "POST"].includes(req.method), "Method not allowed.", 405);
      check(actor?.status === "active" && !actor.playerOnly && roles.has(actor.role), "Medical access required.", 403);
      const write = req.method === "POST";
      const body = write ? await parseJsonBody(req, { maxBytes: 520 * 1024 }) : Object.fromEntries(params);
      const player = body?.playerId ?? null, plan = body?.planId ?? null;
      check((id(player) && id(plan)) || (!write && player === null && plan === null));
      const platform = await identity(actor);
      check(platform.ok && platform.actor.id === actor.id, "Medical access required.", 403);
      const membership = platform.scope.memberships.filter(m => m.status === "active" && m.role === actor.role);
      const team = await resolve({ ...platform, scope: { ...platform.scope, memberships: membership } }, write ? "write" : "read");
      check(team && (body.teamId === "team-north-carolina-courage" || body.teamId === team.teamId), "Wrong team.", 403);
      const review = write && body.action === "review";
      const medical = actor.role === "medical";
      const scope = !medical && (!write || review) ? await reader(actor, team.teamId) : null;
      const delegated = actor.role === "admin" && scope?.teamId === team.teamId &&
        scope.organizationId === team.organizationId;
      const covers = playerId => delegated && (scope.onlyPlayer === undefined
        ? scope.teamReceipts === true : id(scope.onlyPlayer) && scope.onlyPlayer === playerId);
      check(!review || medical || covers(player), "Medical follow-up only.", 403);
      const players = new Set((await roster()).map(x => x.id));
      check(!player || players.has(player), "Select an active player.", 403);
      if (review && !medical) {
        check(isDay(body.day) && id(body.exerciseId) && Number.isSafeInteger(body.revision) && body.revision > 0);
        const result = await acknowledge(rpc, actor, team, player, body);
        check(result !== "denied", "Medical follow-up only.", 403);
        check(result === "reviewed", "Report changed. Refresh and try again.", 409);
        return sendJson(res, 200, { ok: true, count: 1 });
      }
      const db = database(actor, team.teamId, player, plan, review ? "review" : "staff", rpc);
      const current = today();
      if (!write) {
        if (body.action === "image") {
          check(player && plan && id(body.exerciseId) && isDay(body.day));
          const snapshot = await db(body.day, body.day);
          return sendJson(res, 200, await readImage(snapshot, { ...body, revision: Number(body.revision) }, store));
        }
        const { first, last } = body;
        check(isDay(first) && isDay(last) && first <= last && last <= shift(first, player ? 6 : 90));
        const snapshot = await db(first, last);
        const pending = snapshot.days.some(row => players.has(row.playerId) && covers(row.playerId)
          && row.exercises.some(x => x.response?.state === "issue" && !x.response.reviewedAt));
        const allowed = pending && await acknowledge(rpc, actor, team, scope.onlyPlayer ?? null).catch(() => "denied") === "allowed";
        const days = snapshot.days.filter(row => players.has(row.playerId)).map(saved => {
          const row = { ...saved, exercises: saved.exercises.map(x => x.media?.image ? { ...x, media: { image: true } } : x) };
          if (medical) return row;
          if (scope && (!scope.onlyPlayer || scope.onlyPlayer === row.playerId)) {
            return { ...row, canReview: allowed && covers(row.playerId) };
          }
          return { ...row, exercises: row.exercises.map(x => {
            const { response, ...entry } = x;
            return response ? { ...entry, response: { state: response.state, reviewedAt: response.reviewedAt } } : entry;
          }) };
        });
        return sendJson(res, 200, { ok: true, ...snapshot, days, canReview: medical || (allowed && !!player && covers(player)) });
      }
      check(isDay(body.day));
      const [first, last] = review ? [body.day, body.day] : planWindow(body, current);
      const before = await db(first, last);
      check(before.today === current, "Reload today's plan.", 409);
      let source = [];
      if (body.action === "paste") {
        source = (await db(body.source, body.source)).days;
      } else if (body.action === "copy") {
        source = (await db(body.source, shift(body.source, body.span - 1))).days;
      }
      const upload = prepareMedia(body);
      const changes = review ? respond(body, before, true) : changeSchedule(body, before, await catalog(), source, upload.media);
      const saved = await saveWithMedia(upload, () => db(first, last, changes), store);
      return sendJson(res, 200, { ok: true, count: changes.length, connected: saved.connected });
    } catch (error) {
      return reject(res, error);
    }
  };
}

function playerHandler({ config, bind = readBoundPlayer, rpc = callCheckinRpc, roster = defaultReadRoster, store,
  today = playerDay, guard = guardApiRequest } = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, status, demo } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guard(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false, rateLimitBucket: "player-rehab" }).ok) return;
    try {
      const current = today();
      const monday = shift(current, -weekday(current));
      const params = new URL(req.url, "http://localhost").searchParams;
      const week = params.get("week");
      if (week !== null) {
        check(req.method === "GET" && params.getAll("week").length === 1 && isDay(week)
          && week >= "0001-01-01" && week < monday && weekday(week) === 0,
          "Choose the Monday of a previous rehab week.");
      }
      if (demo || !(await roster()).some(p => p.id === playerId)) {
        return req.method === "GET" ? sendJson(res, 200, { ok: true, today: current, days: [], ...(week && { week }) }) : rejectPlayer(res);
      }
      const read = database(actor, null, playerId, null, "player", rpc);
      // Preserve the player RPC's account-link and plan visibility checks.
      // Previous weeks never reach writes or the private image endpoint.
      if (week) {
        const end = shift(week, 6);
        const snapshot = await read(week, end);
        check(snapshot.today > end, "Refresh your rehab week.", 409);
        const days = snapshot.days.filter(row => row.playerId === playerId &&
          isDay(row.day) && row.day >= week && row.day <= end);
        const view = playerView({ today: snapshot.today, days }, await catalog());
        for (const row of view.days) {
          for (const exercise of row.exercises) delete exercise.image;
        }
        return sendJson(res, 200, { ...view, week });
      }
      const last = shift(monday, 13);
      if (req.method === "POST") {
        const body = await parseJsonBody(req, { maxBytes: 4096 });
        if (body?.action === "image") {
          check(isDay(body.day) && body.day >= monday && body.day <= last && id(body.planId) && id(body.exerciseId) &&
            Object.keys(body).every(key => ["action", "planId", "day", "revision", "exerciseId"].includes(key)));
          return sendJson(res, 200, await readImage(await read(body.day, body.day), body, store));
        }
        check(body?.day === current && id(body.planId) && id(body.exerciseId) &&
          Object.keys(body).every(key => ["action", "planId", "day", "revision", "exerciseId", "reason", "note"].includes(key)));
        const db = database(actor, null, playerId, body.planId, "player", rpc);
        const before = await db(current, current);
        await db(current, current, respond(body, before));
      }
      return sendJson(res, 200, playerView(await read(monday, last), await catalog()));
    } catch (error) {
      return reject(res, error);
    }
  }, { config });
}
module.exports = { staffHandler, playerHandler, staff: staffHandler(), player: playerHandler() };
