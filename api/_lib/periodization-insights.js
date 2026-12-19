const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { validDate } = require("./periodization-history.js");

const denied = () => ({ ok: false, status: 403, reason: "Session insights unavailable." });
const unavailable = () => ({ ok: false, status: 503, reason: "Session insights unavailable." });

function projectNotes(entry, date) {
  if (!entry || entry.removed) return [];
  const state = JSON.parse(entry.value);
  const session = state?.sessions?.[date];
  if (!session) return [];
  if ((session.date && session.date !== date) || !Array.isArray(session.blocks)) {
    throw new Error("Invalid session date or blocks.");
  }
  const text = value => typeof value === "string" ? value.trim() : "";
  return session.blocks.flatMap(block => {
    const note = text(block?.postSessionNotes);
    return note ? [{ label: text(block.label), title: text(block.title), note }] : [];
  });
}

// A direct Coach membership must cover the team owning the legacy snapshots.
async function teamCoachAccess(actor, { readAccess, canView, canEdit }, source) {
  if (!actor?.id || actor.playerOnly || actor.status !== "active" || actor.role !== "coach") return denied();
  try {
    const platform = await resolvePlatformActorScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable() : denied();
    const current = platform.actor;
    if (current.id !== actor.id || current.status !== "active" ||
        (current.profile && current.profile.status !== "active") ||
        (current.bootstrapRole && current.bootstrapRole !== "coach")) return denied();
    const owner = await resolvePerformanceTeam(platform, "read");
    if (!owner) return denied();
    const member = platform.scope.memberships.find(m => m.scope === "team" && m.status === "active" &&
      m.role === "coach" && m.teamId === owner.teamId && m.organizationId === owner.organizationId &&
      Number.isFinite(Date.parse(m.acceptedAt)));
    if (!member) return denied();
    const access = await readAccess();
    for (const id of ["periodization", source]) {
      if (!hasModulePermission(member, id, "read") || !canView(member, id, access)) return denied();
    }
    if (canEdit && (!canEdit(member, "periodization", access) || !hasModulePermission(member, "periodization", "write"))) return denied();
    return { ok: true, teamId: owner.teamId, organizationId: owner.organizationId };
  } catch {
    return unavailable();
  }
}

async function sessionInsights(actor, date, options) {
  if (!validDate(date)) return { ok: false, status: 400, reason: "Invalid training date." };
  const access = await teamCoachAccess(actor, options, "session-planner");
  if (!access.ok) return access;
  try {
    const result = await options.readSession();
    if (!result.ok) return unavailable();
    return { ok: true, date, notes: projectNotes(result.entry, date) };
  } catch {
    return unavailable();
  }
}

module.exports = { sessionInsights, teamCoachAccess };
