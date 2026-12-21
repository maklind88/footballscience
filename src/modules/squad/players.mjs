import {
  squadRoleGroups, normalizeText, normalizeKey, parseTime, normalizeSquadRosterType,
  normalizeSquadDateValue, isSquadPlayerTemporaryActiveOnDate, normalizeSquadPlayer,
  compareSquadPlayers,
} from "./squad-player-normalization.mjs";

export {
  squadStorageKey, squadRoleOptions, squadRoleGroups, squadStatusKeys, squadAvailabilityKeys,
  squadIdpStatusKeys, squadRosterTypeKeys, normalizeSquadDateValue, isSquadPlayerTemporary,
  isSquadPlayerTemporaryActiveOnDate, parseSquadStatePayload, normalizeSquadRole,
  inferSquadRoleFromPosition, inferSquadRoleGroup, normalizeSquadRoleList, normalizeSquadPlayer,
  compareSquadPlayers, normalizeSquadState,
} from "./squad-player-normalization.mjs";

const defaultPageLimit = 50;
const maxPageLimit = 200;

export function getSquadPlayerSearchText(player = {}) {
  return [
    player.name,
    player.sortName,
    player.number,
    player.age,
    player.position,
    player.primaryRole,
    ...(Array.isArray(player.secondaryRoles) ? player.secondaryRoles : []),
    player.roleGroup,
    player.status,
    player.squadStatus,
    player.rosterType,
    player.temporaryGroup,
    player.idp?.status,
    player.idp?.primaryFocus,
  ]
    .join(" ")
    .toLowerCase();
}

export function filterSquadPlayers(players = [], filters = {}) {
  const query = normalizeKey(filters.query);
  const roleGroup = normalizeKey(filters.roleGroup || "all");
  const status = normalizeKey(filters.status || "all");
  const squadStatus = normalizeKey(filters.squadStatus || "all");
  const rosterTypeValue = normalizeKey(filters.rosterType || "all");
  const rosterType = ["all", "temporary"].includes(rosterTypeValue)
    ? rosterTypeValue
    : normalizeSquadRosterType(rosterTypeValue, rosterTypeValue);
  const activeOnDate = normalizeSquadDateValue(filters.activeOnDate || filters.date);

  return Object.freeze(
    players.filter((player) => {
      if (roleGroup !== "all" && player.roleGroup !== roleGroup) {
        return false;
      }
      if (status !== "all" && player.status !== status) {
        return false;
      }
      if (squadStatus !== "all" && player.squadStatus !== squadStatus) {
        return false;
      }
      if (rosterType === "squad" && player.countsInSquad === false) {
        return false;
      }
      if (rosterType === "temporary" && player.countsInSquad !== false) {
        return false;
      }
      if (!["all", "squad", "temporary"].includes(rosterType) && player.rosterType !== rosterType) {
        return false;
      }
      if (activeOnDate && !isSquadPlayerTemporaryActiveOnDate(player, activeOnDate)) {
        return false;
      }
      if (query && !getSquadPlayerSearchText(player).includes(query)) {
        return false;
      }
      return true;
    })
  );
}

export function selectSquadPlayerPage(players = [], options = {}) {
  const filteredPlayers = [...filterSquadPlayers(players, options)].sort(compareSquadPlayers);
  const requestedLimit = Number(options.limit);
  const limit = Math.max(1, Math.min(maxPageLimit, Number.isFinite(requestedLimit) ? requestedLimit : defaultPageLimit));
  const cursor = normalizeText(options.cursor || options.afterId);
  const cursorIndex = cursor ? filteredPlayers.findIndex((player) => player.id === cursor) : -1;
  const startIndex = cursorIndex >= 0 ? cursorIndex + 1 : 0;
  const items = filteredPlayers.slice(startIndex, startIndex + limit);
  const nextCursor = startIndex + limit < filteredPlayers.length ? items.at(-1)?.id || "" : "";

  return Object.freeze({
    items: Object.freeze(items),
    totalCount: filteredPlayers.length,
    nextCursor,
  });
}

export function findSquadPlayerById(players = [], playerId = "") {
  const id = normalizeText(playerId);
  return players.find((player) => player.id === id) || null;
}

export function getSquadPlayerCompleteness(player = {}) {
  const checks = [
    player.name,
    player.position,
    player.primaryRole,
    player.roleGroup,
    player.preferredSide,
    player.squadStatus,
    player.idp?.status !== "none" ? player.idp?.primaryFocus : "not-required",
    player.medicalSummary?.currentAvailability,
    player.coachNotes,
  ];
  const completeCount = checks.filter((value) => normalizeText(value)).length;
  return Math.round((completeCount / checks.length) * 100);
}

export function createSquadCounts(players = []) {
  const squadPlayers = players.filter((player) => player.countsInSquad !== false);
  const temporaryPlayers = players.filter((player) => player.countsInSquad === false);
  const roleBalance = Object.fromEntries(squadRoleGroups.map((group) => [group, 0]));
  squadPlayers.forEach((player) => {
    if (roleBalance[player.roleGroup] !== undefined) {
      roleBalance[player.roleGroup] += 1;
    }
  });

  return Object.freeze({
    players: squadPlayers.length,
    temporaryPlayers: temporaryPlayers.length,
    totalPlayers: players.length,
    available: squadPlayers.filter((player) => player.status === "available").length,
    activeIdps: squadPlayers.filter((player) => player.idp?.status && player.idp.status !== "none").length,
    completeProfiles: squadPlayers.filter((player) => getSquadPlayerCompleteness(player) >= 70).length,
    roleBalance: Object.freeze(roleBalance),
  });
}

export function createSquadRosterDraft(player = {}, context = {}) {
  const normalizedPlayer = normalizeSquadPlayer(player);
  if (!normalizedPlayer) {
    return null;
  }

  const metadata = {
    legacyId: normalizedPlayer.id,
    photoUrl: normalizedPlayer.photoUrl,
    sourceUrl: normalizedPlayer.sourceUrl,
    rosterType: normalizedPlayer.rosterType,
    countsInSquad: normalizedPlayer.countsInSquad,
    temporaryGroup: normalizedPlayer.temporaryGroup,
    temporaryFrom: normalizedPlayer.temporaryFrom,
    temporaryTo: normalizedPlayer.temporaryTo,
  };

  return Object.freeze({
    player: Object.freeze({
      organization_id: normalizeText(context.organizationId || context.organization_id),
      display_name: normalizedPlayer.name,
      sort_name: normalizedPlayer.sortName,
      status: normalizedPlayer.status === "loan" ? "inactive" : "active",
      metadata,
    }),
    roster_membership: Object.freeze({
      organization_id: normalizeText(context.organizationId || context.organization_id),
      club_id: normalizeText(context.clubId || context.club_id),
      team_id: normalizeText(context.teamId || context.team_id),
      season_id: normalizeText(context.seasonId || context.season_id),
      shirt_number: normalizedPlayer.number,
      position_label: normalizedPlayer.position,
      primary_role: normalizedPlayer.primaryRole,
      secondary_roles: normalizedPlayer.secondaryRoles,
      role_group: normalizedPlayer.roleGroup,
      preferred_side: normalizedPlayer.preferredSide,
      squad_status: normalizedPlayer.squadStatus,
      availability_status: normalizedPlayer.status,
      status: "active",
      metadata,
    }),
  });
}

export function createSquadModulePlacementDraft(player = {}, options = {}) {
  const normalizedPlayer = normalizeSquadPlayer(player);
  if (!normalizedPlayer) {
    return null;
  }

  const activeDate = normalizeSquadDateValue(options.date || options.activeOnDate);
  const isSquadPlayer = normalizedPlayer.countsInSquad !== false;
  const temporaryActive = isSquadPlayerTemporaryActiveOnDate(normalizedPlayer, activeDate);

  return Object.freeze({
    profileId: normalizedPlayer.id,
    module: "squad",
    medicalRosterSlot: Object.freeze({
      id: normalizedPlayer.id,
      profileId: normalizedPlayer.id,
      sourceModule: "player-profiles",
      name: normalizedPlayer.name,
      number: normalizedPlayer.number,
      position: normalizedPlayer.position,
      photoUrl: normalizedPlayer.photoUrl,
      sourceUrl: normalizedPlayer.sourceUrl,
      rosterType: normalizedPlayer.rosterType,
      countsInSquad: normalizedPlayer.countsInSquad,
      temporaryGroup: normalizedPlayer.temporaryGroup,
      temporaryFrom: normalizedPlayer.temporaryFrom,
      temporaryTo: normalizedPlayer.temporaryTo,
      rosterOrder: normalizedPlayer.rosterOrder,
    }),
    sessionPlanner: Object.freeze({
      visible: isSquadPlayer || temporaryActive,
      countsInSquad: isSquadPlayer,
      medicalClearanceRequired: isSquadPlayer,
      requiresMedicalAvailabilityBeforeTemporaryUse: false,
    }),
  });
}

export function selectRecentlyUpdatedSquadPlayers(players = [], limit = 10) {
  return Object.freeze(
    [...players]
      .sort((first, second) => parseTime(second.updatedAt) - parseTime(first.updatedAt) || compareSquadPlayers(first, second))
      .slice(0, Math.max(1, Math.min(maxPageLimit, Number(limit) || 10)))
  );
}
