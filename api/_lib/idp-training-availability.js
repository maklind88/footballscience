const active = row => row && !row.archivedAt && !row.deletedAt && !row.archived_at && !row.deleted_at;
const full = row => row.status === "full" && Number(row.participation) === 100;

// Use only exact identifiers. A shared or ambiguous medical identity cannot
// grant a player clearance, even when one of the linked records is full.
function identities(squad, medicalPlayers) {
  const ids = new Map(), ambiguous = new Set();
  function link(id, playerId) {
    if (!id || !squad.has(playerId)) return;
    if (ids.has(id) && ids.get(id) !== playerId) {
      ambiguous.add(playerId);
      ambiguous.add(ids.get(id));
    } else ids.set(id, playerId);
  }
  for (const player of squad.values()) {
    link(player.id, player.id);
    link(player.medicalPlayerId, player.id);
  }
  for (const player of medicalPlayers.filter(active)) {
    for (const id of [player.playerId, player.profileId, player.medicalPlayerId]) link(player.id, id);
  }
  return { ids, ambiguous };
}

// This projection is internal to the verified coach request. Keep the
// Medical selectors' day, recency, Squad block and clearance rules. Never
// pass a clinical note, diagnosis or return-to-play detail to the IDP board.
async function trainingParticipation({ medical, squad, people, activities }) {
  if (!Array.isArray(medical?.records) || !Array.isArray(medical.injuryPlans ?? [])
    || !Array.isArray(medical.players ?? [])) return null;
  const [{ createMedicalRuntimeHelpers }, { createMedicalRuntimeActivitySelectors },
    { medicalClearanceRoles, medicalLoadGateOptions, medicalGateOptions }, { playerProfileStatusOptions }] = await Promise.all([
    import("../../src/modules/medical/medical-runtime-helpers.mjs"),
    import("../../src/modules/medical/medical-runtime-activity-selectors.mjs"),
    import("../../src/modules/medical/medical-options.mjs"),
    import("../../src/modules/squad/player-profile-options.mjs"),
  ]);
  const { ids, ambiguous } = identities(squad, medical.players || []);
  const players = people.map(({ player_id }) => {
    const { id, status, availabilityStatus, availability_status, updatedAt } = squad.get(player_id);
    return { id, status: status || availabilityStatus || availability_status, updatedAt };
  });
  const allowed = new Set(players.map(player => player.id));
  const relevant = row => active(row) && allowed.has(ids.get(row.playerId));
  const fields = row => ({
    playerId: ids.get(row.playerId), status: row.status, participation: row.participation,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  });
  const state = {
    players,
    records: medical.records.filter(relevant).map(row => ({ ...fields(row), date: row.date })),
    injuryPlans: (medical.injuryPlans || []).filter(relevant).map(row => ({
      ...fields(row), startDate: row.startDate, endDate: row.endDate, clearance: row.clearance, gates: row.gates,
    })),
  };
  const options = {
    medicalClearanceRoles, medicalLoadGateOptions, medicalGateOptions, playerProfileStatusOptions,
    isDateValue: value => /^\d{4}-\d\d-\d\d$/.test(value),
  };
  const helpers = createMedicalRuntimeHelpers(options);
  const selectors = createMedicalRuntimeActivitySelectors({
    ...options, getMedicalState: () => state,
    getMedicalEntityUpdatedMs: helpers.getMedicalEntityUpdatedMs,
    getMedicalPlayerAvailabilityStatusOption: helpers.getMedicalPlayerAvailabilityStatusOption,
    isPlayerBlockedBySquadAvailability: helpers.isMedicalPlayerBlockedBySquadAvailability,
    normalizeClearance: helpers.normalizeMedicalClearance,
    normalizeLoadGates: helpers.normalizeMedicalLoadGates,
  });
  const result = new Map();
  for (const { date, playerIds } of activities) {
    for (const { id } of players) {
      if (playerIds && !playerIds.includes(id)) continue;
      const key = date + "/" + id;
      const plan = selectors.getActiveMedicalInjuryPlan(id, date);
      if (ambiguous.has(id) || (plan && (!full(plan) || !selectors.isMedicalPlanCleared(plan)))) {
        result.set(key, "hold");
        continue;
      }
      const record = selectors.getLatestMedicalRecord(id, date);
      // A missing recommendation stays unconfirmed. A missing source (null)
      // instead puts every approval on hold in the training service.
      if (record) result.set(key, full(record) ? "full" : "hold");
    }
  }
  return result;
}

module.exports = { trainingParticipation };
