const { verifiedStaff } = require("./video-analysis-bench.js");

// The two NCC libraries both contain recordings. Never combine them based on
// display name or a club/team id supplied by the browser.
const firstTeam = Object.freeze({ organizationId: "club-ncc", teamId: "team-ncc-first" });
const staffRoles = new Set(["coach", "analyst"]);
const isNccStaff = user => !user.playerOnly && staffRoles.has(user.role)
  && user.clubId === "club-north-carolina-courage" && user.teamId === "team-north-carolina-courage";

async function staffLibraryChange(actor, target, values) {
  const choice = values.fsPlayerLibrary;
  const linked = target.fsPlayerLibrary === "ncc-first";
  const next = { ...target, ...values };
  if (choice === undefined || (choice === "default" && !linked)) return { ok: true };
  const denied = { ok: false, status: 403, reason: "Cannot change this FS Player library." };
  if (!actor?.id || !target.id || actor.id === target.id || actor.playerOnly || actor.status !== "active"
      || actor.appMetadataRole !== "admin" || actor.role !== "admin") return denied;
  if (choice === "default") return { ok: true, assignment: "default" };
  if (choice !== "ncc-first") return denied;
  if (linked) return isNccStaff(next) ? { ok: true } : { ok: true, assignment: "default" };
  if (!isNccStaff(target) || !isNccStaff(next)) return denied;
  if (!await verifiedStaff(actor, firstTeam, true)) return denied;
  return { ok: true, assignment: "ncc-first" };
}

function videoActor(actor) {
  if (actor.fsPlayerLibrary !== "ncc-first") return actor;
  if (!isNccStaff(actor) || actor.status !== "active" || actor.role !== actor.appMetadataRole) return null;
  return { ...actor, clubId: firstTeam.organizationId, teamId: firstTeam.teamId };
}

module.exports = { staffLibraryChange, videoActor, firstTeam, isNccStaff };
