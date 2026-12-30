const { createHash } = require("node:crypto");
const { getCurrentActor, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { staffContext } = require("./_lib/home-staff-context.js");
const { coachNotices } = require("./_lib/home-coach-notices.js");
const { leadershipNotices } = require("./_lib/idp-leadership.js");
const { healthNotices } = require("./_lib/home-health-notices.js");
const { scheduleNotices } = require("./_lib/home-schedule-notices.js");
const { trainingAccess, trainingNotices } = require("./_lib/home-training-notices.js");
const { completedDates, personalDates } = require("./_lib/session-reflections.js");
const { withReminders } = require("./_lib/coach-reflection-reminders.js");
const { canReadCoaches } = require("./_lib/reflection-readers.js");
const { isWellnessDay } = require("./_lib/wellness-body-report.cjs");

const coachRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const source = {
  leadership: "idp",
  "training-review": "session-planner", reflections: "idp", "idp-reviews": "idp", "idp-training": "idp",
  availability: "player-profiles", participation: "player-profiles", "schedule-change": "schedule",
  "body-medical": "medical-team", "medical-followup": "medical-team", "rtp-review": "medical-team",
  "body-performance": "performance-room", "rpe-missing": "performance-room",
  "session-load": "performance-room", "wellness-complete": "performance-room",
};
const audiences = {
  coach: ["reflections", "idp-reviews", "idp-training", "availability", "training-review"],
  medical: ["body-medical", "medical-followup", "rtp-review"],
  performance: ["body-performance", "rpe-missing", "session-load", "wellness-complete", "participation", "leadership"],
};

function project(ctx, row) {
  const kind = row?.kind;
  const role = coachRoles.has(ctx.role) ? "coach" : ctx.role;
  if (kind !== "schedule-change" && !audiences[role]?.includes(kind)) return null;
  if (!ctx.canView(source[kind])) return null;
  const item = { kind, date: row.date || ctx.date };
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)) item.time = row.time;
  if (kind === "schedule-change") {
    if (!ctx.agenda || !ctx.source) return null;
    for (const key of ["title", "start", "previous", "location", "venueChanged"]) {
      if (row[key]) item[key] = row[key];
    }
  } else if (kind === "idp-training") {
    if (!ctx.canView("schedule") || !ctx.canView("player-profiles")
      || typeof row.playerId !== "string" || !row.playerId || row.playerId.trim() !== row.playerId
      || row.playerId.length > 160 || !isWellnessDay(row.date)) return null;
    item.playerId = row.playerId;
  } else if (kind === "training-review") {
    item.teamPending = row.teamPending === true;
    item.personalPending = row.personalPending === true;
    if (item.personalPending && Number.isSafeInteger(row.remindedAt)) item.remindedAt = row.remindedAt;
    if (!item.teamPending && !item.personalPending) return null;
    if (row.start && row.end) Object.assign(item, { start: row.start, end: row.end });
  } else {
    if (!Number.isSafeInteger(row.count) || row.count < 1) return null;
    item.count = row.count;
    if (Number.isSafeInteger(row.total)) item.total = row.total;
    if (kind === "session-load" && Number.isSafeInteger(row.value)) item.value = row.value;
    if (kind === "reflections" && ctx.canView("player-profiles") && Array.isArray(row.playerIds)) item.playerIds = row.playerIds;
  }
  item.revision = createHash("sha256").update(JSON.stringify([ctx.team.id, ctx.role, item, row.revision])).digest("hex");
  return item;
}

async function collect(ctx, {
  leadership = leadershipNotices,
  coach = coachNotices, health = healthNotices, training = trainingNotices,
  access = trainingAccess, completed = completedDates, personal = personalDates, schedule = scheduleNotices, listReminders,
} = {}) {
  let canReflect = false;
  const deps = ctx.canView("player-profiles") ? ctx.deps : { ...ctx.deps, participation: async () => null };
  const operations = [];
  if (ctx.agenda) operations.push(() => schedule(ctx));
  if (ctx.role === "performance" && ctx.canView("idp")) operations.push(() => leadership(ctx));
  if (coachRoles.has(ctx.role)) {
    if (ctx.canView("idp")) operations.push(() => coach(ctx, { ...deps, includeFeedbackLinks: ctx.canView("player-profiles") }));
    if (ctx.canView("session-planner")) operations.push(async () => {
      canReflect = await access(ctx, ctx.deps);
      if (!canReflect) return [];
      const [completedDates, personalDates] = await Promise.all([completed(ctx), personal(ctx)]);
      const tasks = await training({ ...ctx, completedDates, personalDates }, ctx.deps);
      // A failed optional highlight must not hide a coach's regular tasks.
      return withReminders(ctx, tasks, listReminders).catch(() => tasks);
    });
  } else if ((ctx.role === "medical" && ctx.canView("medical-team")) ||
      (ctx.role === "performance" && ctx.canView("performance-room"))) {
    operations.push(() => health(ctx, deps));
  }
  const results = await Promise.allSettled(operations.map(async op => (await op()).map(row => project(ctx, row)).filter(Boolean)));
  return { canReflect, partial: Boolean(ctx.agendaUnavailable || results.some(result => result.status === "rejected")),
    notices: results.flatMap(r => r.value || []) };
}

function createHandler({ readActor = getCurrentActor, context = staffContext, sources, readers = canReadCoaches, now = Date.now } = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (req.method !== "GET") return fail(405, "Method not allowed.");
    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { actor, route: "/api/home-notices", moduleId: "home", action: "read", requireAuth: true }).ok) return;
      const query = new URL(req.url, "https://localhost").searchParams;
      if (query.size !== 1 || !query.get("teamId")) return fail(400, "Choose one team.");
      const ctx = await context(actor, query.get("teamId"));
      if (!ctx) return fail(403, "Active staff required.");
      if (ctx.homeHidden) return fail(403, "Home access required.");
      let nextEnd = Infinity;
      const onTrainingEnd = end => { nextEnd = Math.min(nextEnd, end); };
      const [feed, reviewAccess] = await Promise.all([
        collect({ ...ctx, onTrainingEnd }, sources), Promise.resolve().then(() => readers(ctx)).catch(() => false),
      ]);
      const sent = now();
      const ttl = ctx.agenda ? Math.max(0, Math.min(ctx.agenda.remainingMs - (sent - ctx.now), 120000)) : 120000;
      // Wake the existing feed once at the boundary, even if processing crossed it.
      if (nextEnd - sent < 120000) feed.trainingRefreshMs = Math.max(250, nextEnd - sent);
      if (!ttl) {
        feed.notices = feed.notices.filter(item => item.kind !== "schedule-change" && item.kind !== "idp-training");
        feed.partial = true;
      }
      return sendJson(res, 200, { ok: true, userId: actor.id, teamId: ctx.team.id, role: ctx.role,
        today: ctx.date, refreshMs: ttl, canReadCoaches: reviewAccess === true, ...feed });
    } catch {
      return fail(503, "Staff notifications unavailable.");
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.collect = collect;
