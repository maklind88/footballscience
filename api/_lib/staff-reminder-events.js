const { createHash } = require("node:crypto");
const { collect } = require("../home-notices.js");
const { staffReminderCandidates } = require("../season-review.js");
const { staffContext } = require("./home-staff-context.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { homeTasksStorageKey, projectHomeTaskEntry } = require("./home-task-authorization.js");
const { isOwner } = require("./reflection-readers.js");
const { isUuid } = require("./leaderboard-contract.js");

const digest = parts => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const updates = new Set(["schedule-change", "availability", "participation", "body-performance", "session-load", "wellness-complete"]);

// Cron has no browser session. Derive the role from fresh, server-owned Auth
// metadata, then use the same membership and workspace checks as the bell.
async function reminderContext(userId, teamId, readScope = resolvePlatformActorScope, context = staffContext) {
  if (!isUuid(userId) || !isUuid(teamId)) return null;
  const platform = await readScope({ id: userId }, { requestedTeamId: teamId, includeLegacyTeamId: true });
  const identity = platform?.actor;
  if (!platform?.ok || identity?.id !== userId || identity.status !== "active" ||
      !identity.bootstrapRole || identity.bootstrapRole === "guest") return null;
  // The primary team's role can differ. staffContext must find an active
  // membership with this exact server role covering the requested team.
  const actor = { id: userId, role: identity.bootstrapRole, appMetadataRole: identity.bootstrapRole, status: "active",
    ...(identity.staffDepartment !== undefined && { staffDepartment: identity.staffDepartment }),
    canPreviewWorkspaces: identity.bootstrapRole === "admin" &&
      userId === process.env.PLATFORM_PREVIEW_OWNER_USER_ID?.trim().toLowerCase() };
  const ctx = await context(actor, teamId, { readScope: async () => platform });
  return ctx?.homeHidden ? null : ctx;
}

async function read(ctx, key, org = "global") {
  const result = await ctx.deps.readRecord(key, org);
  if (!result?.ok) throw new Error("Reminder source unavailable.");
  const entry = result.entry;
  if (!entry || entry.removed) return null;
  if (entry.key !== key || entry.organizationId !== org) throw new Error("Unexpected reminder source.");
  return entry;
}

async function tasks(ctx) {
  const entry = await read(ctx, homeTasksStorageKey);
  if (!entry) return [];
  const own = await projectHomeTaskEntry(ctx.actor, entry);
  const { normalizeHomeTask } = await import("../../src/modules/home/tasks.mjs");
  return JSON.parse(own.value).map(task => normalizeHomeTask(task))
    .filter(t => t.scope === "team" && t.assignedTo === ctx.actor.id && t.createdBy !== ctx.actor.id && t.status === "open")
    .map(t => ["task", t.id, ""]);
}

async function followUps(ctx) {
  if (!isOwner(ctx.actor)) return [];
  const items = await staffReminderCandidates(ctx.actor, ctx.team, ctx.date);
  if (!items.length) return [];
  const { reviewRows } = await import("../../src/modules/platform/season-review-reminders.mjs");
  let events = [];
  if (items.some(item => item.nextMatch) && ctx.canView("schedule")) {
    const owner = await ctx.deps.resolveTeam(ctx.platform, "read");
    if (owner?.teamId === ctx.team.id && owner.organizationId === ctx.team.organizationId) {
      const { scheduleStorageKey } = await import("../../src/modules/schedule/events.mjs");
      const schedule = await read(ctx, scheduleStorageKey);
      if (schedule) events = JSON.parse(schedule.value).events || [];
    }
  }
  return reviewRows(items, ctx.date, events).map(row => ["private", row.id]);
}

// Match the bell's receipt identity for dismissible rows. Only digests leave
// this projection. Never send a player's identity, health details, task text
// or a private note to the push service.
async function reminderEvents(ctx, { feed = collect, assigned = tasks, personal = followUps } = {}) {
  const { actor, team } = ctx;
  const [home, taskKeys, reviewKeys, receipts] = await Promise.all([
    feed({ ...ctx, deps: { ...ctx.deps, skipFeedback: true } }),
    assigned(ctx), personal(ctx),
    read(ctx, "fs-bell-v1:" + team.id + ":" + actor.id, team.organizationId),
  ]);
  const stored = receipts ? JSON.parse(receipts.value) : [];
  if (!Array.isArray(stored) || stored.some(key => !/^[a-f0-9]{64}$/.test(key))) throw new Error("Invalid receipts.");
  const seen = new Set(stored);
  const events = new Map();
  function addUnread(key, category) {
    const id = digest(["bell-v1", actor.id, team.id, JSON.stringify(key)]);
    if (!seen.has(id)) events.set(id, category);
  }
  taskKeys.forEach(key => addUnread(key, "task"));
  reviewKeys.forEach(key => addUnread(key, "reminder"));
  for (const row of home.notices) {
    if (row.kind === "reflections") continue; // Already delivered by the feedback opt-in.
    if (row.kind === "schedule-change" && (!ctx.agenda || Date.now() - ctx.now >= ctx.agenda.remainingMs)) continue;
    if (updates.has(row.kind)) addUnread(["update", row.date, row.revision],
      row.kind === "schedule-change" ? "schedule" : "reminder");
    else if (row.kind === "training-review") {
      // Completing one part is not a new reminder for the other part.
      if (row.personalPending) events.set(digest(["personal", row.date, row.remindedAt || 0]), "training");
      if (row.teamPending) events.set(digest(["team", row.date]), "training");
    } else if (["idp-training", "idp-reviews", "body-medical", "medical-followup", "rtp-review", "rpe-missing"].includes(row.kind)) {
      events.set(digest([row.kind, row.revision]), row.kind.startsWith("idp-") ? "idp" : "reminder");
    }
  }
  // Categories stay in memory. Preserve all existing digest and read identities.
  return { events: [...events.keys()].sort(), categories: events, partial: home.partial };
}

module.exports = { reminderContext, reminderEvents };
