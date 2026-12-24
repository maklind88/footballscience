import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { getDataObject } from "./presentation-deck-defaults.mjs";
import { normalizeHexColor } from "./presentation-style-values.mjs";
import {
  getPresentationLineupFormation,
  normalizePresentationLineupAssignments,
  normalizePresentationMatchSquadPlayerIds,
  presentationLineupFormationOptions,
} from "./presentation-lineup-contract.mjs";
import { getSessionPlannerMedicalBlockRule } from "../session-planner/session-planner-medical-block-rules.mjs";

function isPlayerVisibleForRule(participation, rule) {
  const value = Number(participation);
  return Number.isFinite(value) && value > 0 && value >= rule.min;
}

function normalizePlayerItem(item = {}, block = {}) {
  const player = item?.player || {};
  const playerId = String(player.id || player.playerId || player.profileId || player.name || "").trim();
  if (!playerId || !player.name) {
    return null;
  }
  const colors = getDataObject(block.playerBoardColors);
  return {
    ...item,
    player: {
      ...player,
      id: playerId,
      name: String(player.name || "Player").trim(),
    },
    participation: Number.isFinite(Number(item.participation)) ? Number(item.participation) : null,
    statusLabel: String(item.status?.label || item.statusLabel || "").trim(),
    color: normalizeHexColor(colors[playerId], ""),
  };
}

function sortPlannedPlayers(first, second) {
  const firstColor = first.color || "";
  const secondColor = second.color || "";
  if (firstColor !== secondColor) return firstColor.localeCompare(secondColor);
  const participationDelta = Number(second.participation || 0) - Number(first.participation || 0);
  if (participationDelta) return participationDelta;
  return String(first.player?.name || "").localeCompare(String(second.player?.name || ""));
}

function sortNonParticipants(first, second) {
  const participationDelta = Number(first.participation || 0) - Number(second.participation || 0);
  if (participationDelta) return participationDelta;
  return String(first.player?.name || "").localeCompare(String(second.player?.name || ""));
}

function getMedicalPositionRank(player = {}) {
  const position = String(
    player.position || player.role || player.playerBoardRoleLabel || player.playerBoardPosition || ""
  )
    .trim()
    .toLowerCase();
  if (!position) return 99;
  if (/\b(gk|goalkeeper|keeper|målvakt|malvakt)\b/.test(position)) return 1;
  if (/\b(def|defender|back|centre back|center back|cb|lb|rb|lwb|rwb)\b/.test(position)) return 2;
  if (/\b(mid|midfielder|mittfält|mittfalt|cm|dm|am|cdm|cam|lm|rm)\b/.test(position)) return 3;
  if (/\b(fwd|forward|striker|attacker|winger|fw|st|cf|lw|rw)\b/.test(position)) return 4;
  return 99;
}

function getMedicalParticipationSortValue(item = {}) {
  const participation = item.participation;
  if (participation === null || participation === undefined || participation === "") return 101;
  const value = Number(participation);
  return Number.isFinite(value) ? value : 101;
}

function isTemporaryMedicalRecommendation(item = {}) {
  const player = item.player || {};
  if (player.countsInSquad === false) return true;
  const rosterType = String(player.rosterType || "").trim().toLowerCase();
  return Boolean(rosterType && rosterType !== "squad");
}

function sortMedicalRecommendations(first, second) {
  const firstParticipation = getMedicalParticipationSortValue(first);
  const secondParticipation = getMedicalParticipationSortValue(second);
  if (firstParticipation !== secondParticipation) return firstParticipation - secondParticipation;
  const positionDelta = getMedicalPositionRank(first.player) - getMedicalPositionRank(second.player);
  if (positionDelta) return positionDelta;
  return String(first.player?.name || "").localeCompare(String(second.player?.name || ""));
}

function getLineupPlayerNumber(player = {}) {
  const number = [
    player.number,
    player.jerseyNumber,
    player.shirtNumber,
    player.shirt_number,
    player.squadNumber,
    player.rosterNumber,
    player.uniformNumber,
  ]
    .map((value) => String(value ?? "").trim().replace(/^#/, ""))
    .find(Boolean);
  return number || "";
}

function getLineupPlayerPhotoUrl(player = {}) {
  return String(player.photoUrl || player.avatarUrl || player.imageUrl || player.headshotUrl || player.profileImageUrl || "").trim();
}

function getLineupPlayerPosition(player = {}) {
  return String(player.position || player.role || player.primaryRole || player.playerBoardRoleLabel || player.playerBoardPosition || "").trim();
}

function sortLineupPlayerOptions(first, second) {
  const positionDelta = getMedicalPositionRank(first) - getMedicalPositionRank(second);
  if (positionDelta) return positionDelta;
  const firstNumber = Number(first.number);
  const secondNumber = Number(second.number);
  if (Number.isFinite(firstNumber) && Number.isFinite(secondNumber) && firstNumber !== secondNumber) {
    return firstNumber - secondNumber;
  }
  return String(first.name || "").localeCompare(String(second.name || ""));
}

export function createPresentationPlayerModels({
  getAvailabilityItems = () => [],
  getPlayerProfilesState = () => ({}),
  getCustomPeople = () => [],
  createCustomPersonItem = () => null,
}) {
  function visibleAvailabilityItems(dateValue) {
    const isArchived = createArchivedPlayerVisibility(getPlayerProfilesState());
    return getAvailabilityItems(dateValue).filter((item) => !isArchived(item?.player));
  }
  function getPlayerSummaryForBlock(dateValue, block = {}, blockIndex = 0) {
    const rule = getSessionPlannerMedicalBlockRule(block, blockIndex + 1);
    const availabilityItems = visibleAvailabilityItems(dateValue)
      .map((item) => normalizePlayerItem(item, block))
      .filter(Boolean);
    const customItems = getCustomPeople(block)
      .map((person) => normalizePlayerItem(createCustomPersonItem(person), block))
      .filter(Boolean);
    const plannedFromAvailability = availabilityItems.filter(
      (item) => (item.record || item.planningOnly) && isPlayerVisibleForRule(item.participation, rule)
    );
    const plannedIds = new Set(plannedFromAvailability.map((item) => item.player.id));
    const nonParticipants = availabilityItems.filter(
      (item) =>
        !isTemporaryMedicalRecommendation(item) &&
        item.record &&
        !plannedIds.has(item.player.id) &&
        Number.isFinite(Number(item.participation)) &&
        !isPlayerVisibleForRule(item.participation, rule)
    );
    return {
      rule,
      plannedPlayers: [...plannedFromAvailability, ...customItems].sort(sortPlannedPlayers),
      nonParticipants: nonParticipants.sort(sortNonParticipants),
    };
  }

  function getMedicalRecommendationsForDate(dateValue) {
    const seenPlayerIds = new Set();
    return visibleAvailabilityItems(dateValue)
      .map((item) => normalizePlayerItem(item))
      .filter(Boolean)
      .filter(
        (item) =>
          !isTemporaryMedicalRecommendation(item) ||
          (Boolean(item.record) && Number(item.participation) > 0)
      )
      .filter((item) => {
        const playerId = String(item.player?.id || "").trim();
        if (!playerId || seenPlayerIds.has(playerId)) {
          return false;
        }
        seenPlayerIds.add(playerId);
        return true;
      })
      .sort(sortMedicalRecommendations);
  }

  function getLineupPlayerOptions(dateValue) {
    const seenPlayerIds = new Set();
    return visibleAvailabilityItems(dateValue)
      .map((item) => normalizePlayerItem(item))
      .filter(Boolean)
      .filter((item) => !item.planningOnly)
      .map((item) => {
        const player = item.player || {};
        return {
          id: String(player.id || "").trim(),
          name: String(player.name || "Player").trim(),
          number: getLineupPlayerNumber(player),
          position: getLineupPlayerPosition(player),
          photoUrl: getLineupPlayerPhotoUrl(player),
        };
      })
      .filter((player) => {
        if (!player.id || !player.name || seenPlayerIds.has(player.id)) {
          return false;
        }
        seenPlayerIds.add(player.id);
        return true;
      })
      .sort(sortLineupPlayerOptions);
  }

  return { getPlayerSummaryForBlock, getMedicalRecommendationsForDate, getLineupPlayerOptions };
}

function getDeckMatchSquadPlayerIds(deck = {}) {
  const ids = (Array.isArray(deck.infoSlides) ? deck.infoSlides : [])
    .filter((slide) => slide.layout === "match-squad")
    .flatMap((slide) => normalizePresentationMatchSquadPlayerIds(slide.matchSquadPlayerIds));
  return [...new Set(ids)];
}

export function buildMatchSquadModel(infoSlide = {}, playerOptions = [], matchContext = null, isArchived) {
  const selectedIds = normalizePresentationMatchSquadPlayerIds(infoSlide.matchSquadPlayerIds).filter(id => !isArchived?.(id));
  const playerById = new Map(playerOptions.map((player) => [player.id, player]));
  return {
    matchContext,
    playerOptions,
    selectedIds,
    selectedPlayers: selectedIds
      .map((playerId) => playerById.get(playerId))
      .filter(Boolean)
      .sort(sortLineupPlayerOptions),
  };
}

export function buildLineupModel(infoSlide = {}, playerOptions = [], deck = {}, matchContext = null, isArchived) {
  const formation = getPresentationLineupFormation(infoSlide.formation);
  const assignments = normalizePresentationLineupAssignments(infoSlide.lineup);
  const playerById = new Map(playerOptions.map((player) => [player.id, player]));
  const matchSquadIds = getDeckMatchSquadPlayerIds(deck).filter(id => !isArchived?.(id));
  const matchSquadIdSet = new Set(matchSquadIds);
  const assignedIds = new Set(Object.values(assignments).filter(Boolean));
  const filteredPlayerOptions = matchSquadIds.length
    ? playerOptions.filter((player) => matchSquadIdSet.has(player.id) || assignedIds.has(player.id))
    : playerOptions;
  return {
    formationId: formation.id,
    formationLabel: formation.label,
    formationOptions: presentationLineupFormationOptions.map((option) => ({ id: option.id, label: option.label })),
    matchContext,
    playerOptions: filteredPlayerOptions,
    sourceLabel: matchSquadIds.length ? "Match Squad" : "Full squad",
    slots: formation.slots.map((slot) => {
      const assigned = assignments[slot.id] || "";
      const playerId = isArchived?.(assigned) ? "" : assigned;
      // Preserve assignment IDs while showing the team's one-6 / two-8s triangle.
      const midfield = formation.id === '4-3-3' ? {
        cm: { label: '6', x: 50, y: 55 },
        lcm: { label: 'L8', x: 30, y: 41 },
        rcm: { label: 'R8', x: 70, y: 41 },
      }[slot.id] : null;
      return {
        ...slot,
        ...midfield,
        playerId,
        player: playerById.get(playerId) || null,
      };
    }),
  };
}
