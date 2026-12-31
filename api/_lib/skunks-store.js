const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { writeAppStateRecord } = require("./app-state-records-database.js");
const { trainingAccess } = require("./home-training-notices.js");
const { validDate } = require("./periodization-history.js");
const { deliveryKey } = require("./periodization-templates.js");
const { accessAllowed } = require("./workspace-people.js");
const { deny, conflict, BriefError, canAssign, key, prefix, participant, newBrief, transition } = require("./skunks.js");

function allowed(actor, access) {
  return ["admin", "club-admin", "team-admin", "coach", "analyst"].includes(actor.role) &&
    !actor.playerOnly && !actor.staffIdentityUnknown && actor.status === "active" &&
    (actor.role === "admin" || accessAllowed(actor, "analysis-room", access["analysis-room"], true));
}

async function people(ctx, selected) {
  if (!canAssign(ctx)) deny();
  if (selected === ctx.actor.id) return [{ id: ctx.actor.id }];
  if (ctx.privateOnly) return [];
  if (selected && !isUuid(selected)) deny();
  const members = await fetchRows("platform_memberships", {
    select: "user_id,role", organization_id: "eq." + ctx.team.organizationId, team_id: "eq." + ctx.team.id,
    scope: "eq.team", relationship: "eq.staff", status: "eq.active", deleted_at: "is.null",
    role: "in.(coach,analyst)", accepted_at: "not.is.null", ...(selected ? { user_id: "eq." + selected } : {}),
  });
  if (!members.ok) throw new Error("Memberships unavailable");
  const roles = new Map();
  for (const { user_id: id, role } of members.rows) {
    if (id === ctx.actor.id || !isUuid(id) || !["analyst", "coach"].includes(role)) continue;
    if (allowed({ id, role, status: "active", appMetadataRole: role }, ctx.access)) roles.set(id, role);
  }
  const ids = [...roles.keys()];
  const result = [];
  for (let n = 0; n < ids.length; n += 50) {
    const profiles = await fetchRows("platform_user_profiles", {
      select: "user_id,display_name,first_name,last_name", status: "eq.active", deleted_at: "is.null",
      user_id: "in.(" + ids.slice(n, n + 50).join(",") + ")",
    });
    if (!profiles.ok) throw new Error("Profiles unavailable");
    for (const p of profiles.rows) {
      const name = (p.display_name || [p.first_name, p.last_name].filter(Boolean).join(" ")).trim();
      if (name && roles.has(p.user_id)) result.push({ id: p.user_id, name: name.slice(0, 120), role: roles.get(p.user_id) });
    }
  }
  return result.sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
}

async function trainingPlan(ctx, requested) {
  if (!canAssign(ctx)) deny();
  if (!await trainingAccess(ctx, ctx.deps)) return { date: requested || ctx.date, days: [], blocks: [] };
  async function read(key) {
    const { ok, entry } = await ctx.deps.readRecord(key);
    if (!ok) throw new Error("Planner unavailable");
    if (!entry || entry.removed) return {};
    if (entry.organizationId !== "global" || entry.key !== key) throw new Error("Wrong planning source");
    return JSON.parse(entry.value) || {};
  }
  const { scheduleStorageKey } = await import("../../src/modules/schedule/events.mjs");
  const [{ assignmentPlan }, schedule, planner, plan] = await Promise.all([
    import("../../src/modules/skunks/training-plan.mjs"),
    read(scheduleStorageKey), read("football-session-planner-v3"),
    ctx.canView("periodization") ? read("football-periodization-v2") : {},
  ]);
  const reviews = plan[deliveryKey];
  if (reviews && (reviews.teamId !== ctx.team.id || reviews.organizationId !== ctx.team.organizationId ||
      !reviews.days)) throw new Error("Invalid team plan");
  return assignmentPlan({ today: ctx.date, requested, validDate, schedule: schedule.events || [],
    sessions: planner.sessions || {}, days: plan.days || {}, reviews: reviews?.days || {} });
}

function decode(ctx, stateKey, value, revision) {
  const item = JSON.parse(value);
  if (!participant(ctx, item) || stateKey !== key(ctx, item.id) ||
    !item.id.startsWith(item.coach.id + ":" + item.analyst.id + ":")) deny();
  return { ...item, revision: Number(revision) };
}

async function list(ctx, read = fetchRows) {
  const result = await read("platform_app_state_records", {
    organization_id: "eq." + ctx.team.organizationId, module_id: "eq.skunks", removed: "eq.false",
    state_key: "like." + prefix(ctx) + "*" + ctx.actor.id + ":*", select: "state_key,value,revision",
    order: "updated_at.desc", limit: "100",
  });
  if (!result.ok) throw new Error("Read failed");
  return result.rows.map(row => decode(ctx, row.state_key, row.value, row.revision));
}

async function save(ctx, input, write = writeAppStateRecord, recipients = people) {
  const organizationId = ctx.team.organizationId;
  let next;
  let previous = 0;
  if (input.type === "create") {
    if (!canAssign(ctx) || !isUuid(input.analystId)) deny();
    const options = await recipients(ctx, input.analystId);
    next = newBrief(ctx, input, options.find(p => p.id === input.analystId));
  } else {
    const stateKey = key(ctx, input.id);
    const { ok, entry } = await ctx.deps.readRecord(stateKey, organizationId);
    if (!ok) throw new Error("Read failed");
    if (!entry || entry.removed || entry.key !== stateKey || entry.organizationId !== organizationId ||
      entry.moduleId !== "skunks") deny();
    const item = decode(ctx, stateKey, entry.value, entry.revision);
    if (ctx.privateOnly && item.coach.id !== item.analyst.id) deny();
    previous = item.revision;
    next = transition(ctx, item, input);
    if (input.type === "follow" && !(await recipients(ctx, next.analyst.id)).some(p => p.id === next.analyst.id)) deny();
  }
  delete next.revision;
  const record = { organizationId, key: key(ctx, next.id), moduleId: "skunks", mergePolicy: "skunks-v1",
    updatedBy: ctx.actor.id, revision: previous + 1, value: JSON.stringify(next) };
  if (Buffer.byteLength(record.value) > 256000) throw new BriefError(400, "Start a new assignment.");
  const { ok, entry, status } = await write(record, previous);
  if (status === 409) conflict();
  if (!ok || entry?.key !== record.key || entry.organizationId !== organizationId ||
    entry.revision !== record.revision || entry.value !== record.value) throw new Error("Save unconfirmed");
  return { ...next, revision: entry.revision };
}
module.exports = { allowed, people, trainingPlan, list, save };
