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

// Sessions retains its own access policy. This narrower, date-only projection
// requires a direct Coach membership in the team owning the legacy snapshots.
async function sessionInsights(actor, date, { readAccess, canView, readSession }) {
  if (!validDate(date)) return { ok: false, status: 400, reason: "Invalid training date." };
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
    for (const id of ["periodization", "session-planner"]) {
      if (!hasModulePermission(member, id, "read") || !canView(member, id, access)) return denied();
    }
    const result = await readSession();
    if (!result.ok) return unavailable();
    return { ok: true, date, notes: projectNotes(result.entry, date) };
  } catch {
    return unavailable();
  }
}

module.exports = { sessionInsights };
