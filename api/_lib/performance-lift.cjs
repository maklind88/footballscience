const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const { enforceApiPermission, guardApiRequest } = require("./platform-security.js");
const { callCheckinRpc, checkinWeekEnd } = require("./performance-checkins.js");
const { readPerformanceActivities, readPerformanceRoster } = require("./performance-load-sources.js");
const { fetchRows } = require("./leaderboard-database.js");
const { verifyPlayerScheduleScope } = require("./player-home-agenda.js");
const { validActivityId } = require("./player-home-schedule.js");
const { authorizationHeader, playerDay, playerRoute, playerWeek, readBoundPlayer, rejectPlayer } =
  require("../../apps/player/server/player-access.cjs");

const { uploadKind, validMedia, verifyFiles, mediaStore } = require("./performance-lift-media.cjs");

const staffRoles = new Set(["performance", "admin", "team-admin", "club-admin"]);
const staffOnly = "An active Performance or admin membership is required.";
const unavailable = "Lift sessions are temporarily unavailable. Try again.";
const invalid = "Check the date, session title and exercise details.";
const changed = "This Lift session has changed. Refresh before trying again.";
const activeRoster = () => readPerformanceRoster(undefined, { squadOnly: true });
const shift = (day, count) => new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);

function fail(res, status, reason) {
  return sendJson(res, status, { ok: false, reason });
}

function handleError(res, error) {
  if (error?.code === "42501") return fail(res, 403, "Access to this Lift session is unavailable.");
  if (error?.code === "22023") return fail(res, 400, invalid);
  if (error?.code === "BODY_TOO_LARGE") return fail(res, 413, "This request is too large.");
  return fail(res, 503, unavailable);
}

function isDay(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && shift(day, 0) === day;
}

function playerKey(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 193 &&
    id === id.trim() && !/[\u0000-\u001f\u007f]/.test(id);
}

function exerciseKey(id) {
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function validRevision(revision, minimum) {
  return Number.isInteger(revision) && revision >= minimum && revision < 2147483647;
}

function allowedKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
}

function validText(value, max, required = false) {
  return typeof value === "string" && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    && (!required || !!value.trim());
}

// Share limits between writes and reads. Completion is owned by the linked player.
function prescription({ title, note = "", exercises }, reading, teamId) {
  if (!validText(title, 100, true) || !validText(note, 500) ||
      !Array.isArray(exercises) || !exercises.length || exercises.length > 24) return null;
  const ids = new Set();
  const items = [];
  for (const item of exercises) {
    if (!reading && !allowedKeys(item, ["id", "name", "sets", "reps", "load", "rest", "note", "media"])) return null;
    const { id, name, sets, reps, load = "", rest = "", note = "", done, media } = item ?? {};
    if (!exerciseKey(id) || ids.has(id.toLowerCase()) || !validText(name, 100, true) ||
        !Number.isInteger(sets) || sets < 1 || sets > 99 || !validText(reps, 40, true) ||
        !validText(load, 40) || !validText(rest, 40) || !validText(note, 500) ||
        (reading && typeof done !== "boolean")) return null;
    if (media !== undefined && (!validMedia(media, reading) ||
        (reading && teamId && media.kind !== "youtube" && media.teamId !== teamId))) return null;
    ids.add(id.toLowerCase());
    items.push({ id: id.toLowerCase(), name: name.trim(), sets, reps: reps.trim(), load: load.trim(),
      rest: rest.trim(), note: note.trim(), ...exerciseMedia(media, reading, teamId), ...(reading ? { done } : {}) });
  }
  return { title: title.trim(), note: note.trim(), exercises: items };
}

function exerciseMedia(media, reading, teamId) {
  if (!media) return {};
  if (media.kind === "youtube") return { media };
  // Athletes address an exercise, never a storage object.
  if (reading && !teamId) return { media: { kind: media.kind } };
  return { media: { kind: media.kind, id: media.id, ...(!reading && { teamId }) } };
}

function staffChange(body, first, last, today, teamId) {
  const { action, day, revision, playerId } = body ?? {};
  if (!playerKey(playerId) || !isDay(day) || day < first || day > last) return null;
  const target = ["action", "playerId", "day", "revision"];
  if (action === "withdraw" || action === "archive") {
    return validRevision(revision, 1) && allowedKeys(body, target) ? { action, day, revision } : null;
  }
  if (day < today || !["draft", "publish"].includes(action) || !validRevision(revision, 0) ||
      !allowedKeys(body, [...target, "title", "note", "exercises"])) return null;
  const plan = prescription(body, false, teamId);
  return plan && { action, day, revision, ...plan };
}

function playerChange(body, today) {
  const { action, day, revision, exerciseId } = body ?? {};
  if (!allowedKeys(body, ["action", "day", "revision", "exerciseId"]) || day !== today ||
      !["complete", "undo"].includes(action) || !validRevision(revision, 1) || !exerciseKey(exerciseId)) return null;
  return { action, day, revision, exerciseId: exerciseId.toLowerCase() };
}

// A calendar marker is independent of the player's published prescription.
// Keep the latter available even when the Schedule snapshot is slow or unavailable.
async function scheduleDays({ actorId, playerId, week, end, readRows, readActivities, scheduleTimeout }) {
  const deadline = AbortSignal.timeout(scheduleTimeout);
  const expired = new Promise(resolve => deadline.addEventListener("abort", () => resolve(), { once: true }));
  try {
    const scope = await Promise.race([verifyPlayerScheduleScope(readRows, actorId, playerId), expired]);
    if (!scope || deadline.aborted) return;
    const data = await Promise.race([expired, Promise.all([
      readActivities(week, end),
      import("../../src/modules/session-planner/session-player-sharing.mjs"),
      import("../../src/modules/schedule/events.mjs"),
    ])]);
    if (!data) return;
    const [events, { teamEvent }, { getSchedulePlannerTone }] = data;
    return [...new Set(events.filter(event => teamEvent(event) && validActivityId(event.id)
      && isDay(event.date) && event.date >= week && event.date < end && typeof event.title === "string"
      && getSchedulePlannerTone(event) === "lift").map(event => event.date))].sort();
  } catch {
    return undefined;
  }
}

async function respond(res, rpc, fields, { players, schedule, currentWeek } = {}) {
  const result = await rpc("performance_lift_access", fields);
  if (result?.unlinked) return fail(res, 409, "Link this player to FS Player before publishing. You can save a draft.");
  if (result?.conflict) return fail(res, 409, changed);
  if (!isDay(result?.today) || !Array.isArray(result.sessions)) return fail(res, 503, unavailable);

  const staff = fields.p_mode === "staff";
  if (!staff && (result.today < currentWeek || result.today > shift(currentWeek, 6))) {
    return fail(res, 409, "The week has changed. Refresh your Lift sessions.");
  }
  const eligible = staff ? new Set(players.map(player => player.id)) : new Set([fields.p_player]);
  const sessions = [];
  for (const row of result.sessions) {
    if (!eligible.has(row?.playerId) || (!staff && row.status !== "published")) continue;
    const { day, revision, playerId, status } = row;
    if (!isDay(day) || !validRevision(revision, 1) || !["draft", "published", "withdrawn", "archived"].includes(status)) {
      return fail(res, 503, unavailable);
    }
    if (day < fields.p_first || day > fields.p_last) continue;
    const plan = prescription(row, true, fields.p_team);
    if (!plan) return fail(res, 503, unavailable);
    sessions.push({ day, revision, ...plan, ...(staff ? { playerId, status } : {}) });
  }
  const scheduledDays = await schedule;
  return sendJson(res, 200, { ok: true, today: result.today, sessions,
    ...(staff && { players }), ...((staff || fields.p_first < currentWeek) && { week: fields.p_first }),
    ...(scheduledDays && { scheduledDays }) });
}

// Resolve every playback against the latest authorized revision, including past programs.
// Never accept a storage key from a viewer or use an old publication after withdrawal.
async function playback(res, rpc, store, body, actorId, playerId, teamId, last) {
  const { day, revision, exerciseId } = body;
  const keys = ["action", "day", "revision", "exerciseId", ...(teamId ? ["playerId"] : [])];
  if (!allowedKeys(body, keys) || !isDay(day) || day > last || !validRevision(revision, 1) ||
      !exerciseKey(exerciseId)) return fail(res, 400, invalid);
  const result = await rpc("performance_lift_access", {
    p_actor: actorId, p_team: teamId, p_player: playerId, p_first: day, p_last: day,
    p_mode: teamId ? "staff" : "player", p_change: null,
  });
  const row = result.sessions?.find(item => item.playerId === playerId && item.day === day && item.revision === revision);
  if (!row || (!teamId && row.status !== "published")) return fail(res, 409, changed);
  const file = row.exercises?.find(item => item.id === exerciseId)?.media;
  if (!validMedia(file, true) || file.kind === "youtube" || (teamId && file.teamId !== teamId)) {
    return fail(res, 403, "This demonstration is unavailable.");
  }
  return sendJson(res, 200, { ok: true, kind: file.kind, url: await store.sign(file) });
}

// Staff programs share Lift's validation and media bucket. The library never receives a player or a day.
async function library(res, { actor, scope, rpc, store, program, body }) {
  const team = scope.teamId;
  const query = p_request => rpc("performance_lift_library", { p_actor: actor.id, p_team: team, p_request });
  if (program === "list") {
    const { programs } = await query({ action: "list" });
    if (!Array.isArray(programs) || !programs.every(item => exerciseKey(item?.id) && validText(item.title, 100, true)
      && Array.isArray(item.names) && item.names.length > 0 && item.names.length <= 24
      && item.names.every(name => validText(name, 100, true)))) throw Error();
    return sendJson(res, 200, { ok: true, programs: programs.map(({ id, title, names }) => ({ id, title, names })) });
  }
  if (body?.action === "program-upload") {
    const kind = uploadKind(body.mime, body.size);
    if (!allowedKeys(body, ["action", "mime", "size"]) || !kind) return fail(res, 400, "Check the size and format of the file.");
    return sendJson(res, 200, { ok: true, ...await store.upload(team, kind) });
  }
  if (body?.action === "save-program") {
    if (!allowedKeys(body, ["action", "title", "exercises"])) return fail(res, 400, invalid);
    const plan = prescription(body, false, team);
    if (!plan) return fail(res, 400, invalid);
    if (!await verifyFiles(plan.exercises, store)) return fail(res, 422, "Remove or replace unverified exercise media.");
    const saved = await query({ action: "save", title: plan.title, exercises: plan.exercises });
    if (saved?.conflict) return fail(res, 409, "This program name is taken. Choose another name.");
    if (!exerciseKey(saved?.id) || saved.title !== plan.title) throw Error();
    return sendJson(res, 200, { ok: true, id: saved.id, title: saved.title });
  }
  const id = program ?? body?.programId;
  if (!exerciseKey(id) || (body && (!allowedKeys(body, ["action", "programId", "exerciseId"]) ||
      !exerciseKey(body.exerciseId)))) return fail(res, 400, invalid);
  const result = await query({ action: "read", id });
  if (result?.missing) return fail(res, 404, "This program is unavailable.");
  if (result?.id !== id || !Array.isArray(result.exercises)) throw Error();
  const plan = prescription(result, true, team);
  if (!plan) throw Error();
  if (body) {
    const file = result.exercises.find(item => item.id === body.exerciseId)?.media;
    if (!file || file.kind === "youtube" || file.teamId !== team) return fail(res, 403, "This demonstration is unavailable.");
    return sendJson(res, 200, { ok: true, kind: file.kind, url: await store.sign(file) });
  }
  const exercises = plan.exercises.map(({ done, ...row }) => row);
  return sendJson(res, 200, { ok: true, program: { id, title: plan.title, exercises } });
}

async function handleStaffLift(req, res, { actor, params, readScope, resolveTeam,
  readRoster = activeRoster, rpc = callCheckinRpc, today = playerDay, store = mediaStore }) {
  const write = req.method === "POST";
  if (!write && req.method !== "GET") return fail(res, 405, "Method not allowed.");
  const week = params.get("week");
  const program = write ? null : params.get("program");
  if (params.size !== (program === null ? 2 : 3) || !checkinWeekEnd(week) || week < "0001-01-01" || !isDay(shift(week, 6))) {
    return fail(res, 400, "Choose the Monday of the Lift week.");
  }
  if (write && !/^application\/json(?:\s*;|$)/i.test(req.headers?.["content-type"] || "")) {
    return fail(res, 415, "Send the request as JSON.");
  }
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? fail(res, 503, unavailable) : fail(res, 403, staffOnly);
    // Individual Lift detail has the same membership requirements as editing, even on GET.
    const scope = await resolveTeam(platform, "write");
    if (!scope?.canEdit || !scope.teamId || scope.actor?.id !== actor.id || !staffRoles.has(scope.actor.role)) {
      return fail(res, 403, staffOnly);
    }
    if (!enforceApiPermission(req, res, { route: "/api/performance-load-plan", actor: scope.actor, requireAuth: true }).ok) return;
    const last = shift(week, 6);
    const body = write ? await parseJsonBody(req, { maxBytes: 96 * 1024 }) : null;
    if (program !== null || ["save-program", "program-media", "program-upload"].includes(body?.action)) {
      return await library(res, { actor, scope, rpc, store, program, body });
    }
    const media = ["upload", "media"].includes(body?.action);
    const change = write && !media ? staffChange(body, week, last, today(), scope.teamId) : null;
    if (write && !media && !change) return fail(res, 400, invalid);
    const players = (await readRoster()).filter(({ id }) => playerKey(id)).map(({ id, name }) =>
      ({ id, name: typeof name === "string" && name.trim() ? name.trim().slice(0, 160) : "Player" }));
    if (write && !players.some(({ id }) => id === body.playerId)) return fail(res, 403, "Select an active Squad player.");
    if (media) {
      if (!isDay(body.day) || body.day < week || body.day > last) return fail(res, 400, invalid);
      if (body.action === "media") return await playback(res, rpc, store, body, actor.id, body.playerId, scope.teamId, last);
      const kind = uploadKind(body.mime, body.size);
      if (!allowedKeys(body, ["action", "playerId", "day", "mime", "size"]) || body.day < today() || !kind) {
        return fail(res, 400, "Choose a JPG, PNG or WebP up to 8 MB, or MP4, MOV or WebM up to 50 MB.");
      }
      return sendJson(res, 200, { ok: true, ...await store.upload(scope.teamId, kind) });
    }
    if (change?.exercises && !await verifyFiles(change.exercises, store)) {
      return fail(res, 422, "Could not verify the exercise media. Remove or replace the file and try again.");
    }
    return await respond(res, rpc, {
      p_actor: actor.id, p_team: scope.teamId, p_player: write ? body.playerId : null,
      p_first: week, p_last: last, p_mode: "staff", p_change: change,
    }, { players });
  } catch (error) {
    return handleError(res, error);
  }
}

function playerHandler({ config, bind = readBoundPlayer, readRoster = activeRoster,
  readRows = fetchRows, readActivities = readPerformanceActivities, scheduleTimeout = 1800,
  rpc = callCheckinRpc, store = mediaStore, now = () => new Date() } = {}) {
  return playerRoute(["GET", "POST"], async (req, res) => {
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor,
      enforcePermission: false, rateLimitBucket: "player-lift", logLifecycle: false }).ok) return;
    try {
      const instant = now();
      const today = playerDay(instant);
      const currentWeek = playerWeek(instant);
      const write = req.method === "POST";
      // Explicit weeks are read-only history. Keep the existing two-week window
      // for the default read and for today's completion / undo responses.
      const params = new URL(req.url, "http://localhost").searchParams;
      const history = params.get("week");
      if (history !== null && (write || params.getAll("week").length !== 1 ||
          !checkinWeekEnd(history) || history < "0001-01-01" || history >= currentWeek)) {
        return fail(res, 400, "Choose the Monday of a previous Lift week.");
      }
      const week = history ?? currentWeek;
      const last = shift(week, history ? 6 : 13);
      const body = write ? await parseJsonBody(req, { maxBytes: 4096 }) : null;
      const viewing = body?.action === "media";
      const change = write && !viewing ? playerChange(body, today) : null;
      if (write && !viewing && !change) return fail(res, 400, "Select one of today's Lift exercises.");
      if (demo || !playerKey(playerId) || !(await readRoster()).some(({ id }) => id === playerId)) {
        return write ? rejectPlayer(res) : sendJson(res, 200, { ok: true, today, sessions: [],
          ...(history && { week }) });
      }
      if (viewing) return await playback(res, rpc, store, body, actor.id, playerId, null, last);
      const schedule = write ? undefined : scheduleDays({
        actorId: actor.id, playerId, week, end: shift(last, 1), readRows, readActivities, scheduleTimeout,
      });
      return await respond(res, rpc, {
        p_actor: actor.id, p_team: null, p_player: playerId,
        p_first: week, p_last: last, p_mode: "player", p_change: change,
      }, { schedule, currentWeek });
    } catch (error) {
      return handleError(res, error);
    }
  }, { config });
}

module.exports = { handleStaffLift, playerHandler, player: playerHandler() };
