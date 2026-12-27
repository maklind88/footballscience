import { createMedicalRuntimeActivitySelectors } from "../medical/medical-runtime-activity-selectors.mjs";
import { isReportingPlayer, selectPerformanceSquadPlayers } from "./performance-squad-roster.mjs";
import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { validSchedule } from "./performance-schedule-source.mjs";

export function createPerformancePlatformAdapter(context) {
  const {
    canRead, getSchedule, getUniqueEvents, getPeriodizationDay, getSessions,
    getSquad, getMedicalState, medicalRules, getDrillLibrary,
  } = context;

  function getAvailability(date, players) {
    const result = new Map();
    if (!players.length || !canRead("medical-team")) return result;
    const state = getMedicalState();
    if (!state) return result;

    // Reuse Medical's dated recommendation and clearance rules over its snapshot.
    // The workspace lifecycle can perform roster maintenance and is not invoked here.
    const medical = createMedicalRuntimeActivitySelectors({ ...medicalRules, getMedicalState: () => state });
    const rosterById = new Map();
    for (const player of state.players ?? []) {
      if (medicalRules.isItemArchived(player)) continue;
      for (const id of new Set([player.id, player.playerId, player.profileId].filter(Boolean))) {
        rosterById.set(id, rosterById.has(id) ? null : player);
      }
    }
    for (const player of players) {
      const medicalPlayer = rosterById.get(player.id);
      if (!medicalPlayer) continue;
      const record = medical.getLatestMedicalRecord(medicalPlayer.id, date);
      if (record) result.set(player.id, record.participation);
    }
    return result;
  }

  function read(date, { includeDrills = false } = {}) {
    const hasSchedule = canRead("schedule");
    const squad = canRead("player-profiles") ? getSquad() : null;
    const isArchived = createArchivedPlayerVisibility(squad);
    const players = selectPerformanceSquadPlayers(squad).filter(player => player.name && isReportingPlayer(player) && !isArchived(player))
      .map(({ id, name, number, position, roleGroup }) => ({ id, name, number, position, roleGroup }));

    return {
      events: hasSchedule ? getUniqueEvents(validSchedule(getSchedule()?.events ?? [])) : [],
      getPeriodization: canRead("periodization") ? (day) => getPeriodizationDay(day, hasSchedule) : () => ({}),
      sessions: canRead("session-planner") ? getSessions()?.sessions ?? {} : {},
      players,
      isArchived,
      getAvailability: (day, roster = players) => getAvailability(day, roster),
      drills: includeDrills && canRead("session-planner") ? getDrillLibrary() : [],
    };
  }

  return { read };
}
