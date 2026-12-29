import {
  isSessionPlannerWarmUpBlock,
  getSessionPlannerMedicalBlockRule,
} from "./session-planner-medical-block-rules.mjs";

// An Academy guest may be called up before a coach has assigned a position.
const hasUnassignedRole = (profile) => profile?.rosterType === "academy" &&
  !profile.primaryRole && !profile.roleGroup && !profile.secondaryRoles?.length;

export function createSessionPlannerPlayerInsights({
  deps, getSessionPlannerAvailabilityItems, getSessionPlannerSelectedBlock, getSessionPlannerSelectedSession,
  local,
}) {
  const {
    getPlayerProfilesState = () => null, clamp, compareMedicalPlayers,
    createSessionPlannerPlayerProfileContract, ensurePlayerProfilesState, getPlayerProfileRoleFitScore,
    getPlayerRoleDnaDefinition, getSessionPlannerPlayerBoardCareerPhasePriority,
    getSessionPlannerPlayerBoardDefaultPosition, getSessionPlannerPlayerBoardNumericPriorityValue,
    getSessionPlannerPlayerBoardPositionGroup, getSessionPlannerPlayerBoardSquadStatusPriority,
    isMedicalPlayerBlockedBySquadAvailability, isTemporaryPlayerProfile, normalizePlayerProfileRole,
    normalizeSessionPlannerPlayerBoardCustomPeople, normalizeSessionPlannerPlayerBoardProfileKey,
    playerProfileRoleOptions,
  } = deps;

  function getSessionPlannerBlockNumber(block = getSessionPlannerSelectedBlock(), session = getSessionPlannerSelectedSession()) {
    const index = session?.blocks?.findIndex((candidate) => candidate.id === block?.id) ?? -1;
    if (index < 0 || isSessionPlannerWarmUpBlock(block)) {
      return 1;
    }
    return Math.max(
      1,
      session.blocks.slice(0, index + 1).filter((candidate) => !isSessionPlannerWarmUpBlock(candidate)).length
    );
  }
  function getSessionPlannerPlayerBoardRule(block = getSessionPlannerSelectedBlock(), session) {
    const blockNumber = getSessionPlannerBlockNumber(block, session);
    return getSessionPlannerMedicalBlockRule(block, blockNumber);
  }
  function getSessionPlannerPlayerBoardProfileState() {
    try {
      return ensurePlayerProfilesState();
    } catch {
      return getPlayerProfilesState();
    }
  }
  function getSessionPlannerPlayerBoardProfileForPlayer(player = {}) {
    const profileState = getSessionPlannerPlayerBoardProfileState();
    const profiles = Array.isArray(profileState?.players) ? profileState.players : [];
    if (!profiles.length) {
      return null;
    }
    const playerIds = [player.id, player.playerId, player.profileId, player.medicalPlayerId]
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);
    const idMatch = profiles.find((profile) =>
      [profile.id, profile.playerId, profile.medicalPlayerId, profile.sourceId]
        .map((value) => String(value ?? "").trim())
        .filter(Boolean)
        .some((value) => playerIds.includes(value))
    );
    if (idMatch) {
      return idMatch;
    }
    const nameKey = normalizeSessionPlannerPlayerBoardProfileKey(player.name);
    if (nameKey) {
      const nameMatch = profiles.find((profile) => normalizeSessionPlannerPlayerBoardProfileKey(profile.name) === nameKey);
      if (nameMatch) {
        return nameMatch;
      }
    }
    const numberKey = String(player.number ?? "").trim();
    if (numberKey) {
      const numberMatches = profiles.filter((profile) => String(profile.number ?? "").trim() === numberKey);
      if (numberMatches.length === 1) {
        return numberMatches[0];
      }
    }
    return null;
  }
  function getSessionPlannerPlayerBoardProfileRoleFitMap(profile = {}) {
    if (!profile || hasUnassignedRole(profile)) {
      return {};
    }
    if (profile.roleFit && typeof profile.roleFit === "object" && !Array.isArray(profile.roleFit)) {
      return profile.roleFit;
    }
    try {
      return Object.fromEntries(playerProfileRoleOptions.map((role) => [role, getPlayerProfileRoleFitScore(profile, role)]));
    } catch {
      return {};
    }
  }
  function getSessionPlannerPlayerBoardFutureMinutesValue(source) {
    if (!source) {
      return null;
    }
    if (typeof source === "number") {
      return Number.isFinite(source) ? source : null;
    }
    if (Array.isArray(source)) {
      const total = source.reduce((sum, item) => {
        const value =
  getSessionPlannerPlayerBoardNumericPriorityValue(item?.minutes) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(item?.played) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(item?.value) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(item?.total) ??
  0;
        return sum + value;
      }, 0);
      return total > 0 ? total : null;
    }
    if (typeof source === "object") {
      const directValue =
  getSessionPlannerPlayerBoardNumericPriorityValue(source.minutes) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(source.played) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(source.value) ??
  getSessionPlannerPlayerBoardNumericPriorityValue(source.total);
      if (directValue !== null) {
        return directValue;
      }
    }
    return null;
  }
  function getSessionPlannerPlayerBoardSyncedPlayer(player = {}) {
    const profile = getSessionPlannerPlayerBoardProfileForPlayer(player);
    if (!profile) {
      return player;
    }
    const roleFit = getSessionPlannerPlayerBoardProfileRoleFitMap(profile);
    const futureMinutes = getSessionPlannerPlayerBoardFutureMinutesValue(profile.futureData?.minutes);
    const squadStatusPriority = getSessionPlannerPlayerBoardSquadStatusPriority(profile.squadStatus);
    const careerPhasePriority = getSessionPlannerPlayerBoardCareerPhasePriority(profile.careerPhase);
    return {
      ...player,
      status: profile.status || player.status,
      availabilityStatus: profile.status || player.availabilityStatus,
      availability_status: profile.status || player.availability_status,
      number: profile.number || player.number,
      name: profile.name || player.name,
      position: profile.position || (hasUnassignedRole(profile) ? "" : player.position),
      photoUrl: profile.photoUrl || player.photoUrl,
      sourceUrl: profile.sourceUrl || player.sourceUrl,
      rosterOrder: Number.isFinite(Number(profile.rosterOrder)) ? Number(profile.rosterOrder) : player.rosterOrder,
      profileId: profile.id,
      medicalPlayerId: player.id,
      squadStatus: profile.squadStatus,
      careerPhase: profile.careerPhase,
      rosterType: profile.rosterType,
      countsInSquad: profile.countsInSquad,
      temporaryGroup: profile.temporaryGroup,
      temporaryFrom: profile.temporaryFrom,
      temporaryTo: profile.temporaryTo,
      primaryRole: profile.primaryRole,
      secondaryRoles: Array.isArray(profile.secondaryRoles) ? [...profile.secondaryRoles] : [],
      preferredSide: profile.preferredSide,
      roleGroup: profile.roleGroup,
      attributeRatings: profile.attributeRatings,
      idp: profile.idp,
      futureData: profile.futureData,
      coachNotes: profile.coachNotes,
      roleFit,
      rolePriority: roleFit,
      positionPriority: roleFit,
      squadImportance: squadStatusPriority,
      careerPhasePriority,
      seasonMinutes: futureMinutes ?? player.seasonMinutes,
    };
  }
  function getSessionPlannerPlayerBoardBridgeContract(player = {}) {
    const profile = getSessionPlannerPlayerBoardProfileForPlayer(player);
    if (!profile) {
      return null;
    }
    const contract = createSessionPlannerPlayerProfileContract(profile, local.sessionPlannerState?.selectedDate);
    return contract && hasUnassignedRole(profile) ? { ...contract, roleFit: {} } : contract;
  }
  function getSessionPlannerPlayerBoardBridgeRoleLabel(player = {}) {
    const primaryRole = normalizePlayerProfileRole(player.primaryRole, "");
    if (primaryRole) {
      return primaryRole;
    }
    const roleFit = player.roleFit && typeof player.roleFit === "object" && !Array.isArray(player.roleFit)
      ? player.roleFit
      : {};
    const bestRole = Object.entries(roleFit)
      .filter(([role, score]) => playerProfileRoleOptions.includes(role) && Number.isFinite(Number(score)))
      .sort((first, second) => Number(second[1]) - Number(first[1]))[0]?.[0];
    return bestRole || "";
  }
  function getSessionPlannerPlayerBoardBridgeBestMatches(player = {}, limit = 3) {
    const roleFit = player.roleFit && typeof player.roleFit === "object" && !Array.isArray(player.roleFit)
      ? player.roleFit
      : {};
    return Object.entries(roleFit)
      .filter(([role, score]) => playerProfileRoleOptions.includes(role) && Number.isFinite(Number(score)))
      .sort((first, second) => Number(second[1]) - Number(first[1]))
      .slice(0, limit)
      .map(([role, score]) => ({
        role,
        score: Math.round(Number(score)),
        definition: getPlayerRoleDnaDefinition(role),
      }));
  }
  function getSessionPlannerPlayerBoardBridgeSummary(boardPlayers = []) {
    const linkedItems = boardPlayers.filter((item) => item.player?.profileId);
    const roleDnaItems = linkedItems.filter((item) => Object.keys(item.player?.roleFit || {}).length > 0);
    const temporaryItems = boardPlayers.filter((item) => isTemporaryPlayerProfile(item.player));
    const roleCounts = linkedItems.reduce((counts, item) => {
      const role = getSessionPlannerPlayerBoardBridgeRoleLabel(item.player) || "Unset";
      counts[role] = (counts[role] || 0) + 1;
      return counts;
    }, {});
    const roleSummary = Object.entries(roleCounts)
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
      .slice(0, 4)
      .map(([role, count]) => `${role} ${count}`)
      .join(" / ");
    return {
      linkedCount: linkedItems.length,
      roleDnaCount: roleDnaItems.length,
      totalCount: boardPlayers.length,
      temporaryCount: temporaryItems.length,
      roleSummary,
      linkedItems,
    };
  }

  function compareSessionPlannerPlayerBoardItems(first, second) {
    const firstGroup = getSessionPlannerPlayerBoardPositionGroup(first?.player);
    const secondGroup = getSessionPlannerPlayerBoardPositionGroup(second?.player);
    const groupComparison = firstGroup.order - secondGroup.order;
    if (groupComparison !== 0) {
      return groupComparison;
    }
    return compareMedicalPlayers(first.player, second.player);
  }
  function isSessionPlannerPlayerVisibleForBoard(participation, rule) {
    if (participation === null || participation === undefined || participation <= 0) {
      return false;
    }
    return participation >= rule.min;
  }
  function isSessionPlannerPlayerBoardCustomPersonId(playerId = "") {
    return String(playerId || "").startsWith("player-board-person-");
  }
  function getSessionPlannerPlayerBoardCustomPeople(block = getSessionPlannerSelectedBlock()) {
    return normalizeSessionPlannerPlayerBoardCustomPeople(block?.playerBoardCustomPeople);
  }
  function getSessionPlannerPlayerBoardCustomPerson(block, personId) {
    return getSessionPlannerPlayerBoardCustomPeople(block).find((person) => person.id === personId) || null;
  }
  function createSessionPlannerPlayerBoardCustomItem(person = {}) {
    const kind = person.kind === "staff" ? "staff" : "player";
    const roleLabel = person.role || (kind === "staff" ? "Staff" : "Guest");
    return {
      player: {
        id: person.id,
        name: person.name,
        position: roleLabel,
        role: roleLabel,
        roleGroup: kind === "staff" ? "midfielder" : "",
        rosterType: "guest",
        countsInSquad: false,
        temporaryGroup: kind === "staff" ? "Staff" : "Manual board",
        playerBoardCustom: true,
        playerBoardKind: kind,
        playerBoardRoleLabel: roleLabel,
      },
      record: null,
      planningOnly: true,
      participation: 100,
      status: { label: kind === "staff" ? "Staff added" : "Added manually" },
    };
  }
  function visibleBoardItems(items, date, rule) {
    return items
      .filter((item) => !isMedicalPlayerBlockedBySquadAvailability(item.player, date))
      .filter((item) => (item.record || item.planningOnly) && isSessionPlannerPlayerVisibleForBoard(item.participation, rule));
  }

  // Stored colours outlive roster changes. Export only this day's visible squad,
  // without navigating the planner or exposing the records behind the board.
  function getSessionPlannerVideoBlocks(date) {
    const session = local.sessionPlannerState?.sessions?.[date];
    if (!session?.blocks?.length) return [];
    const items = getSessionPlannerAvailabilityItems(date).filter(({player}) => !isTemporaryPlayerProfile(player));
    return session.blocks.map(block => {
      const rule = getSessionPlannerPlayerBoardRule(block, session);
      const ids = new Set(visibleBoardItems(items, date, rule).map(({player}) => String(player.id)));
      const colors = Object.entries(block.playerBoardColors || {}).filter(([id]) => ids.has(id));
      return { title: block.title, label: block.label, minutes: block.minutes, playerBoardColors: Object.fromEntries(colors) };
    });
  }

  function getSessionPlannerPlayerBoardPlayers(block = getSessionPlannerSelectedBlock()) {
    const date = local.sessionPlannerState?.selectedDate;
    const availabilityItems = visibleBoardItems(getSessionPlannerAvailabilityItems(date), date, getSessionPlannerPlayerBoardRule(block))
      .map((item) => ({
        ...item,
        player: getSessionPlannerPlayerBoardSyncedPlayer(item.player),
      }));
    const customItems = getSessionPlannerPlayerBoardCustomPeople(block).map(createSessionPlannerPlayerBoardCustomItem);
    return [...availabilityItems, ...customItems].sort(compareSessionPlannerPlayerBoardItems);
  }
  function getSessionPlannerPlayerBoardSummary(block = getSessionPlannerSelectedBlock()) {
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const availabilityItems = getSessionPlannerAvailabilityItems(local.sessionPlannerState?.selectedDate);
    const rule = getSessionPlannerPlayerBoardRule(block);
    const temporaryBoardCount = boardPlayers.filter((item) => isTemporaryPlayerProfile(item.player)).length;
    return {
      boardPlayers,
      rule,
      temporaryBoardCount,
      belowLimitCount: availabilityItems.filter(
        (item) => item.record && item.participation > 0 && item.participation < rule.min
      ).length,
      hiddenZeroCount: availabilityItems.filter((item) => item.record && item.participation === 0).length,
      unconfirmedCount: availabilityItems.filter((item) => !item.record && !item.planningOnly).length,
    };
  }
  function getSessionPlannerPlayerBoardWarnings(block = getSessionPlannerSelectedBlock(), dateValue = local.sessionPlannerState?.selectedDate) {
    const rule = getSessionPlannerPlayerBoardRule(block);
    const availabilityItems = getSessionPlannerAvailabilityItems(dateValue);
    const available = availabilityItems.filter((item) =>
      (item.record || item.planningOnly) && isSessionPlannerPlayerVisibleForBoard(item.participation, rule)
    );
    const belowLimit = availabilityItems.filter((item) => item.record && item.participation > 0 && item.participation < rule.min);
    const unavailable = availabilityItems.filter((item) => item.record && item.participation === 0);
    const unconfirmed = availabilityItems.filter((item) => !item.record && !item.planningOnly);
    return {
      rule,
      available,
      belowLimit,
      unavailable,
      unconfirmed,
      hasWarnings: Boolean(belowLimit.length || unavailable.length || unconfirmed.length),
    };
  }

  function getSessionPlannerPlayerBoardPosition(block, item, index, boardPlayers = []) {
    const playerId = typeof item === "string" ? item : item?.player?.id;
    const savedPosition = block.playerBoardPositions?.[playerId];
    if (block.playerBoardLayoutMode === "manual" && savedPosition) {
      return {
        x: Number.isFinite(Number(savedPosition.x)) ? clamp(Number(savedPosition.x), 0, 100) : 50,
        y: Number.isFinite(Number(savedPosition.y)) ? clamp(Number(savedPosition.y), 0, 100) : 50,
      };
    }
    return getSessionPlannerPlayerBoardDefaultPosition(item, index, boardPlayers);
  }
  function getSessionPlannerPlayerBoardPositionById(block, playerId, boardPlayers = getSessionPlannerPlayerBoardPlayers(block)) {
    const index = boardPlayers.findIndex((item) => item.player.id === playerId);
    const item = boardPlayers[index] ?? { player: { id: playerId, position: "" } };
    return getSessionPlannerPlayerBoardPosition(block, item, Math.max(index, 0), boardPlayers);
  }
  function getSessionPlannerPlayerBoardReadableSpacing(playerCount, mode = "preview") {
    const count = Math.max(0, Number(playerCount) || 0);
    const compact = count > 28;
    const dense = count > 20;
    if (mode === "print") {
      return {
        minX: compact ? 6.4 : dense ? 7.2 : 8,
        minY: compact ? 5.7 : dense ? 6.35 : 7,
      };
    }
    return {
      minX: compact ? 7 : dense ? 7.8 : 8.8,
      minY: compact ? 6.05 : dense ? 6.7 : 7.4,
    };
  }
  function getSessionPlannerReadablePlayerBoardPositions(block, boardPlayers = [], options = {}) {
    const items = Array.isArray(boardPlayers) ? boardPlayers : [];
    const minX = Number.isFinite(Number(options.minX)) ? Number(options.minX) : 8;
    const minY = Number.isFinite(Number(options.minY)) ? Number(options.minY) : 6.5;
    const minBoundsX = Number.isFinite(Number(options.minBoundsX)) ? Number(options.minBoundsX) : 5;
    const maxBoundsX = Number.isFinite(Number(options.maxBoundsX)) ? Number(options.maxBoundsX) : 95;
    const minBoundsY = Number.isFinite(Number(options.minBoundsY)) ? Number(options.minBoundsY) : 8;
    const maxBoundsY = Number.isFinite(Number(options.maxBoundsY)) ? Number(options.maxBoundsY) : 92;
    const entries = items
      .map((item, index) => {
        const playerId = item?.player?.id;
        if (!playerId) {
          return null;
        }
        const position = getSessionPlannerPlayerBoardPosition(block, item, index, items);
        return {
          id: playerId,
          index,
          x: clamp(Number(position.x) || 50, minBoundsX, maxBoundsX),
          y: clamp(Number(position.y) || 50, minBoundsY, maxBoundsY),
        };
      })
      .filter(Boolean);
    for (let iteration = 0; iteration < 72; iteration += 1) {
      let moved = false;
      for (let firstIndex = 0; firstIndex < entries.length; firstIndex += 1) {
        for (let secondIndex = firstIndex + 1; secondIndex < entries.length; secondIndex += 1) {
          const first = entries[firstIndex];
          const second = entries[secondIndex];
          const dx = second.x - first.x;
          const dy = second.y - first.y;
          const overlapX = minX - Math.abs(dx);
          const overlapY = minY - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) {
            continue;
          }
          const separateOnX = Math.abs(dx) > 0.01 && (overlapX < overlapY || Math.abs(dy) <= 0.01);
          if (separateOnX) {
            const direction = Math.sign(dx) || (first.index < second.index ? 1 : -1);
            const correction = (overlapX + 0.12) / 2;
            first.x = clamp(first.x - direction * correction, minBoundsX, maxBoundsX);
            second.x = clamp(second.x + direction * correction, minBoundsX, maxBoundsX);
          } else {
            const direction = Math.sign(dy) || (first.index < second.index ? 1 : -1);
            const correction = (overlapY + 0.12) / 2;
            first.y = clamp(first.y - direction * correction, minBoundsY, maxBoundsY);
            second.y = clamp(second.y + direction * correction, minBoundsY, maxBoundsY);
          }
          moved = true;
        }
      }
      if (!moved) {
        break;
      }
    }
    return new Map(entries.map((entry) => [entry.id, { x: entry.x, y: entry.y }]));
  }

  return {
    getSessionPlannerVideoBlocks,
    compareSessionPlannerPlayerBoardItems, createSessionPlannerPlayerBoardCustomItem,
    getSessionPlannerBlockNumber, getSessionPlannerPlayerBoardBridgeBestMatches,
    getSessionPlannerPlayerBoardBridgeContract, getSessionPlannerPlayerBoardBridgeRoleLabel,
    getSessionPlannerPlayerBoardBridgeSummary, getSessionPlannerPlayerBoardCustomPeople,
    getSessionPlannerPlayerBoardCustomPerson, getSessionPlannerPlayerBoardFutureMinutesValue,
    getSessionPlannerPlayerBoardPlayers, getSessionPlannerPlayerBoardPosition,
    getSessionPlannerPlayerBoardPositionById, getSessionPlannerPlayerBoardProfileForPlayer,
    getSessionPlannerPlayerBoardProfileRoleFitMap, getSessionPlannerPlayerBoardProfileState,
    getSessionPlannerPlayerBoardReadableSpacing, getSessionPlannerPlayerBoardRule,
    getSessionPlannerPlayerBoardSummary, getSessionPlannerPlayerBoardSyncedPlayer,
    getSessionPlannerPlayerBoardWarnings, getSessionPlannerReadablePlayerBoardPositions,
    isSessionPlannerPlayerBoardCustomPersonId, isSessionPlannerPlayerVisibleForBoard,
  };
}
