const { DateTime } = require("luxon");
const { isOwner, coachingDirectory } = require("./reflection-readers.js");
const { canReflectRole, trainingAccess, workspaceAccess } = require("./home-training-notices.js");

function startDate(since, zone) {
  if (!since) return "";
  const date = DateTime.fromISO(since, { zone });
  if (!date.isValid) throw new Error("Unknown coaching appointment date.");
  return date.toISODate();
}

// Active appointments provide a lower bound, not a history of past roles or attendance.
async function reflectionRoster(ctx, deps = {}) {
  const sources = { ...ctx?.deps, ...deps };
  if (!isOwner(ctx?.actor) || !await trainingAccess(ctx, sources)) throw new Error("Coach review unavailable.");
  const access = await workspaceAccess(sources.readRecord);
  const people = await coachingDirectory({ ...ctx, deps: sources });
  const roster = [];
  for (const { id, name, title, appointments } of people.values()) {
    // Administrative access alone does not make someone a coach. The owner also coaches.
    const coaches = /\bcoach\b|tränare\b/i.test(title) || (id === ctx.actor.id && !title);
    const roles = appointments.filter(m => (m.role === "coach" || coaches) &&
      canReflectRole(m.role, access, { id, role: m.role, status: "active" }));
    if (!roles.length) continue;
    const dates = roles.map(m => startDate(m.since, ctx.zone || "America/New_York")).filter(Boolean);
    roster.push({ id, name, since: dates.sort()[0] || "" });
  }
  return roster.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
}

module.exports = { reflectionRoster };
