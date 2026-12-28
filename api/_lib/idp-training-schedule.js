const { verifyCoach } = require("./home-coach-access.js");

// Called only with staffContext. Reuse its request-scoped team verification,
// workspace permissions, approved calendar window and central record cache.
async function readIdpTrainingActivities(input) {
  const { actor, role, team, canView, deps, source, agenda, now, zone } = input || {};
  if (!actor || role !== actor.role || !Number.isFinite(now)
    || !canView?.("idp") || !canView("schedule") || !deps?.readRecord || !deps.resolveTeam
    || !await verifyCoach(input, deps.resolveTeam)) return [];

  const [{ scheduleStorageKey }, { selectIdpTrainingActivities }] = await Promise.all([
    import("../../src/modules/schedule/events.mjs"),
    import("../../src/modules/idp/idp-training-schedule.mjs"),
  ]);
  const result = await deps.readRecord(scheduleStorageKey);
  if (!result?.ok) throw new Error("IDP schedule unavailable.");
  const { entry } = result;
  if (!entry || entry.removed) return [];
  if (entry.key !== scheduleStorageKey || entry.organizationId !== "global") {
    throw new Error("Unexpected IDP schedule source.");
  }
  // Normalizing a Schedule event for editing would synthesize missing IDs or
  // dates and discard participant restrictions. Inspect the stored rows here.
  const state = JSON.parse(entry.value);
  const events = Array.isArray(state) ? state : state?.events;
  if (!Array.isArray(events)) throw new Error("Invalid IDP schedule.");
  const approved = source?.type === "approved" && source.teamId === team.id
    && source.organizationId === team.organizationId && source.timeZone === zone;
  return selectIdpTrainingActivities({
    events, now, timeZone: zone, teamId: team.id, organizationId: team.organizationId,
    agenda: approved ? agenda : null,
  });
}

module.exports = { readIdpTrainingActivities };
