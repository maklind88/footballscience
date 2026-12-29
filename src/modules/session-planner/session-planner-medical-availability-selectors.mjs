import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { getAcademyPlanningDecision } from "../academy/academy-state.mjs";
const planningGuestStatus = { key: "planning-guest", label: "Planning guest", tone: "full", defaultParticipation: 100 };

const profileId = (player) => player.profileId || player.id;

// A linked Medical identity and the original profile may both be present.
// Keep the dated restriction rather than a duplicate planning-only row.
function uniqueScheduledGuests(items, decisions) {
  if (!decisions.size) return items;
  const seen = new Map();
  const result = [];
  for (const item of items) {
    const id = profileId(item.player);
    if (!decisions.get(id)) {
      result.push(item);
      continue;
    }
    // 100 is a placement weight for planning guests, not clinical clearance.
    const guest = { ...item, academyScheduled: true, planningLabel: item.planningOnly ? "Planning only" : "" };
    const index = seen.get(id);
    if (index !== undefined) {
      const first = result[index];
      if (guest.record && (!first.record || guest.participation < first.participation)) result[index] = guest;
      continue;
    }
    seen.set(id, result.length);
    result.push(guest);
  }
  return result;
}

export function createSessionPlannerMedicalAvailabilitySelectors({
  buildMedicalPlayerFromPlayerProfile = () => null,
  createMedicalRecordFromSquadAvailabilityBlock = () => null,
  getLatestMedicalRecord = () => null,
  getMedicalAvailabilityItems = () => [],
  getMedicalRecordStatus = () => planningGuestStatus,
  getSelectedDate = () => "",
  getScheduleSessionEventForDate,
  getSessionPlannerPlayerBoardProfileState = () => ({}),
  getSessionPlannerPlayerBoardSyncedPlayer = (player) => player,
  isMedicalPlayerBlockedBySquadAvailability = () => false,
  isPlayerProfileTemporaryActiveOnDate: isWithinTrainingWindow = () => true,
  isTemporaryPlayerProfile = () => false,
} = {}) {
  function getPlanningDay(dateValue) {
    const profileState = getSessionPlannerPlayerBoardProfileState();
    const profiles = Array.isArray(profileState?.players) ? profileState.players : [];
    const isArchived = createArchivedPlayerVisibility(profileState);
    const decisions = new Map();
    const hasTraining = !profileState?.academy?.members?.length || !getScheduleSessionEventForDate ||
      Boolean(getScheduleSessionEventForDate(dateValue));
    for (const profile of profiles) {
      if (!isTemporaryPlayerProfile(profile)) continue;
      const decision = getAcademyPlanningDecision(profileState, profile, dateValue, hasTraining);
      if (decision != null) decisions.set(profile.id, decision);
    }
    const isPlayerProfileTemporaryActiveOnDate = (player, date) =>
      decisions.get(profileId(player)) ?? isWithinTrainingWindow(player, date);
    return { profiles, isArchived, decisions, isPlayerProfileTemporaryActiveOnDate };
  }

  function getTemporaryProfileAvailabilityItems(dateValue = getSelectedDate(), existingItems = [], day = getPlanningDay(dateValue)) {
    const { profiles, isArchived, decisions, isPlayerProfileTemporaryActiveOnDate } = day;
    if (!profiles.length) {
      return [];
    }
    const existingIds = new Set(
      existingItems
        .map((item) => item?.player)
        .flatMap((player) => [player?.id, player?.playerId, player?.profileId, player?.medicalPlayerId])
        .map((value) => String(value ?? "").trim())
        .filter(Boolean)
    );
    return profiles
      .filter((profile) => isTemporaryPlayerProfile(profile))
      .filter((profile) => !profile.archivedAt && !profile.deletedAt && !isArchived(profile))
      .filter((profile) => isPlayerProfileTemporaryActiveOnDate(profile, dateValue))
      .filter((profile) => !existingIds.has(String(profile.id ?? "").trim()))
      .map((profile) => buildMedicalPlayerFromPlayerProfile(profile))
      .filter((player) => player && player.id && player.name)
      .filter((player) => !isMedicalPlayerBlockedBySquadAvailability(player, dateValue))
      .map((player) => {
        // Medical's roster is window-based. A new call-up can still have a
        // dated recommendation or active injury plan outside that window.
        if (decisions.get(player.id)) {
          const record = getLatestMedicalRecord(player.id, dateValue);
          if (record) return { player, record };
        }
        return { player, record: createMedicalRecordFromSquadAvailabilityBlock(player, dateValue) };
      })
      .map(({ player, record }) => ({
        player,
        record,
        status: record ? getMedicalRecordStatus(record) : planningGuestStatus,
        participation: record ? record.participation : 100,
        planningOnly: !record,
      }));
  }

  function getAvailabilityItems(dateValue = getSelectedDate()) {
    const day = getPlanningDay(dateValue);
    const { isArchived, isPlayerProfileTemporaryActiveOnDate } = day;
    // Check the original identity before legacy name or jersey-number matching.
    const medicalItems = getMedicalAvailabilityItems(dateValue)
      .filter((item) => !isArchived(item.player))
      .map((item) => ({
        ...item,
        player: getSessionPlannerPlayerBoardSyncedPlayer(item.player),
      }))
      .filter((item) => !isMedicalPlayerBlockedBySquadAvailability(item.player, dateValue))
      .filter((item) => !isTemporaryPlayerProfile(item.player) || isPlayerProfileTemporaryActiveOnDate(item.player, dateValue))
      .map((item) =>
        !isTemporaryPlayerProfile(item.player) || item.record
          ? item
          : {
              ...item,
              status: planningGuestStatus,
              participation: 100,
              planningOnly: true,
            }
      );
    const temporaryProfileItems = getTemporaryProfileAvailabilityItems(dateValue, medicalItems, day);
    return uniqueScheduledGuests([...medicalItems, ...temporaryProfileItems], day.decisions);
  }

  function getMedicalAvailability(dateValue = getSelectedDate()) {
    const items = getAvailabilityItems(dateValue);
    return {
      all: items,
      limited: items.filter((item) => item.record && item.participation < 100),
      available: items.filter((item) => item.participation === 100 && !(item.academyScheduled && item.planningOnly)),
      unconfirmed: items.filter((item) => !item.record && !item.planningOnly),
    };
  }

  return {
    getAvailabilityItems,
    getMedicalAvailability,
    getTemporaryProfileAvailabilityItems,
  };
}
