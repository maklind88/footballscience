const { DateTime } = require("luxon");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { accessAllowed, validDepartments } = require("./workspace-people.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { isUuid } = require("./leaderboard-contract.js");
const { readAppStateRecord } = require("./app-state-records-database.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { scheduledRpeOpening, localDateTime } = require("./performance-rpe-schedule.js");
const { teamCoachAccess } = require("./periodization-insights.js");
const { validDate } = require("./periodization-history.js");
const { deliveryKey } = require("./periodization-templates.js");
const { deliveryWeek } = require("./periodization-delivery.js");
const { dayBounds, projectTime } = require("./schedule-agenda.js");

const rollout = "2026-12-21";
const zone = "America/New_York";
const planKey = "football-periodization-v2";
const sessionsKey = "football-session-planner-v3";
const minute = 60_000;
const coachRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);

async function stateRecord(read, key) {
  const result = await read(key);
  if (!result?.ok) throw new Error("Training data unavailable.");
  if (!result.entry || result.entry.removed) return null;
  if (result.entry.key !== key || result.entry.organizationId !== "global") throw new Error("Wrong training source.");
  return JSON.parse(result.entry.value);
}

async function workspaceAccess(read = readAppStateRecord) {
  const hub = await stateRecord(read, "football-workspace-hub-v3");
  if (!hub) throw new Error("Access unavailable.");
  // Reject malformed grants before the browser normalizer can omit them
  // and accidentally expose a role-based fallback to a Home reader.
  for (const [id, entry] of Object.entries(hub.workspaceAccess || {})) {
    if (entry && Object.hasOwn(entry, "departments") && !validDepartments(id, entry.departments)) {
      throw new Error("Access unavailable.");
    }
  }
  const [{ createWorkspaceAccessRuntimeService }, defaults] = await Promise.all([
    import("../../src/core/workspace-access-runtime-service.mjs"),
    import("../../src/core/app-runtime-constants.mjs"),
  ]);
  return createWorkspaceAccessRuntimeService(defaults).getWorkspaceAccessConfig(hub);
}

const canView = (actor, key, access) => hasModulePermission(actor, key, "read")
  && accessAllowed(actor, key, access[key]);
const canEdit = (actor, key, access) => hasModulePermission(actor, key, "write")
  && canView(actor, key, access) && accessAllowed(actor, key, access[key], true);

function canReflectRole(role, access, actor) {
  const person = actor?.role === role ? actor : { role };
  return coachRoles.has(role) && canEdit(person, "session-planner", access) && canView(person, "schedule", access);
}

// Verify the actual owner before reading any of the legacy, globally keyed snapshots.
async function permissions(ctx, deps) {
  const { actor, role, platform, team } = ctx;
  const identity = platform?.actor;
  if (!actor || actor.playerOnly || actor.status !== "active" || !isUuid(actor.id)
    || !platform?.ok || identity?.status !== "active" || identity.id !== actor.id
    || (identity.profile && (identity.profile.status !== "active" || identity.profile.userId !== actor.id))
    || !coachRoles.has(role) || !coachRoles.has(actor.role)
    || (identity.bootstrapRole && !coachRoles.has(identity.bootstrapRole))
    || team?.status !== "active" || !isUuid(team.id) || !isUuid(team.organizationId)) return null;
  const member = platform.scope?.memberships?.find(m => m.role === role && m.relationship === "staff"
    && m.organizationId === team.organizationId && membershipCoversTeam(m, team));
  if (!member) return null;
  const owner = await (deps.resolveTeam || resolvePerformanceTeam)(platform, "read");
  if (owner?.teamId !== team.id || owner.organizationId !== team.organizationId) return null;
  const read = deps.readRecord || readAppStateRecord;
  const access = await workspaceAccess(read);
  if (![member, actor].every(person => canReflectRole(person.role, access, actor))) return null;
  return { read, access };
}

async function trainingAccess(ctx, deps = {}) {
  return Boolean(await permissions(ctx, deps));
}

async function tacticalAccess(ctx, access, deps) {
  if (ctx.role !== "coach" || ctx.actor.role !== "coach" || !canEdit(ctx.actor, "periodization", access)) return false;
  const result = await (deps.checkCoach || teamCoachAccess)(ctx.actor,
    { readAccess: () => access, canView, canEdit }, "schedule");
  if (!result.ok && result.status >= 500) throw new Error("Training review unavailable.");
  return result.ok && result.teamId === ctx.team.id && result.organizationId === ctx.team.organizationId;
}

function agendaSlots(agenda, day) {
  if (agenda?.timeZone !== zone || !Array.isArray(agenda.entries)) return [];
  const slots = [];
  for (const { title, start, end } of agenda.entries) {
    if (!/^(?:(?:NC Courage|NCC|Team|First Team)\s+)?(?:training|practice|träning)\b/i.test(title)
      || /\b(cancelled|canceled|meeting|video|lift|idp|warm[- ]?up|review)\b/i.test(title)) continue;
    const range = projectTime({}, { dateTime: start }, { dateTime: end }, day);
    if (range && range.start && Date.parse(start) >= day.start) slots.push({
      start: range.start, end: range.end, due: Date.parse(end),
    });
  }
  return slots;
}

const clock = n => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
function reminderForDay(ctx, date, events, trainingSlot) {
  const bounds = dayBounds(date, zone);
  const slots = agendaSlots(ctx.agenda, bounds);
  // The verified agenda supplies actual times for generic Schedule markers.
  if (slots.length < events.length) {
    for (const event of events) {
      const range = trainingSlot(event.time);
      if (range) {
        const end = clock(range.end);
        slots.push({ start: clock(range.start), end, due: localDateTime(date, end) });
      } else if (/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(event.time)) {
        const start = event.time.padStart(5, "0");
        // Same conservative two-hour window as the existing training RPE flow.
        slots.push({ start, due: scheduledRpeOpening({ ...event, time: start }) });
      } else {
        // An unverified clock must not interrupt an afternoon session.
        slots.push({ due: bounds.end });
      }
    }
  }
  const latest = slots.sort((a, b) => b.due - a.due)[0];
  if (!Number.isFinite(latest.due)) return null;
  if (ctx.now < latest.due) {
    if (!ctx.history) ctx.onTrainingEnd?.(latest.due);
    return null;
  }
  const row = { kind: "training-review", date, time: bounds.clock.format(latest.due) };
  if (latest.start && latest.end) Object.assign(row, { start: latest.start, end: latest.end });
  if (!ctx.history) {
    // One daily task. The personal part opens at the final whistle, while
    // the shared team reminder retains its existing lunch / cooldown window.
    const teamDue = Math.max(localDateTime(date, "13:30"), latest.due + (latest.end ? 30 * minute : 0));
    row.personalPending = !ctx.personalDates?.has(date);
    row.teamPending = ctx.now >= teamDue && !ctx.completedDates?.has(date);
    if (!row.personalPending) row.time = bounds.clock.format(teamDue);
  }
  return row;
}

async function dueDays(ctx, read) {
  if (!validDate(ctx.date) || (!ctx.history && ctx.date < rollout) || !Number.isFinite(ctx.now)) return [];
  const [{ isTeamTraining, trainingSlot }, { scheduleStorageKey }] = await Promise.all([
    import("../../src/modules/periodization/periodization-plan-check.mjs"),
    import("../../src/modules/schedule/events.mjs"),
  ]);
  const schedule = await stateRecord(read, scheduleStorageKey);
  if (!Array.isArray(schedule?.events)) throw new Error("Training dates unavailable.");
  const dates = new Map();
  for (const event of schedule.events) {
    if (!validDate(event?.date) || (!ctx.history && event.date < rollout) || event.date > ctx.date || !isTeamTraining(event)
      || !Number.isFinite(scheduledRpeOpening({ ...event, time: "" }))) continue;
    if (!dates.has(event.date)) dates.set(event.date, []);
    dates.get(event.date).push(event);
  }
  return [...dates].map(([date, events]) => ctx.history && date < ctx.date
    ? { kind: "training-review", date } : reminderForDay(ctx, date, events, trainingSlot))
    .filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
}

async function getEligibleDays(ctx, deps = {}) {
  const auth = await permissions(ctx, deps);
  return auth ? dueDays(ctx, auth.read) : [];
}

async function trainingNotices(ctx, deps = {}) {
  const auth = await permissions(ctx, deps);
  if (!auth) return [];
  // A tactical report does not answer either reflection. Only a cancelled
  // training day can retire both without the coaching staff submitting them.
  const rows = (await dueDays(ctx, auth.read)).filter(day => day.teamPending || day.personalPending);
  if (!rows.length || !await tacticalAccess(ctx, auth.access, deps)) return rows;
  return withoutCancelled(ctx, auth.read, rows);
}

// Season Review uses the same completed training days and start of tracking as Home.
async function reviewDays(ctx) {
  const auth = await permissions(ctx, ctx.deps);
  if (!auth || !ctx.canView("periodization")) throw new Error("Training days unavailable.");
  const days = await dueDays(ctx, auth.read);
  return days.length ? withoutCancelled(ctx, auth.read, days) : days;
}

async function withoutCancelled(ctx, read, rows) {
  const store = (await stateRecord(read, planKey))?.[deliveryKey];
  if (!store) return rows;
  if (store.teamId !== ctx.team.id || store.organizationId !== ctx.team.organizationId || !store.days) {
    throw new Error("Invalid team review.");
  }
  // The most recent event is authoritative, including an undo with a null result.
  return rows.filter(day => store.days[day.date]?.events?.[0]?.result?.status !== "cancelled");
}

async function trainingContext(ctx, date, deps = {}) {
  const auth = await permissions(ctx, deps);
  if (!auth || !validDate(date) || (!ctx.history && date < rollout) || date > ctx.date) return { notes: [] };
  const session = (await stateRecord(auth.read, sessionsKey))?.sessions?.[date];
  const notes = [];
  function append(label, value) {
    if (typeof value !== "string" || !value.trim()) return;
    notes.push({ label: typeof label === "string" ? label.slice(0, 160) : "Block", note: value.trim() });
  }
  if (session && (!session.date || session.date === date)) {
    for (const block of session.blocks || []) append(block?.title || block?.label, block?.postSessionNotes);
    append("Goalkeepers", session.goalkeeperPlan?.postSessionNotes);
  }
  if (ctx.role !== "coach" || ctx.actor.role !== "coach" || !canEdit(ctx.actor, "periodization", auth.access)) return { notes };
  const start = DateTime.fromISO(date, { zone }).startOf("week").toISODate();
  const week = await (deps.delivery || deliveryWeek)({
    actor: ctx.actor, start, planKey, readRecord: auth.read, readAccess: () => auth.access,
    canEdit, canView, now: DateTime.fromMillis(ctx.now, { zone }),
  });
  const day = week.ok && week.days.find(d => d.date === date);
  if (!day) return { notes };
  const plan = {
    status: day.review?.result?.status || "pending", planned: day.plan, ready: day.ready,
    revision: week.revision, scheduleRevision: week.scheduleRevision,
  };
  if (day.review) plan.delivered = day.review.result.delivered;
  return { notes, plan };
}

module.exports = { trainingAccess, canReflectRole, getEligibleDays, trainingNotices, trainingContext, workspaceAccess, reviewDays };
