const defaultNow = () => new Date().toISOString();

function buildSaveFailure() {
  return {
    ok: false,
    status: "error",
    saveFailed: true,
    errors: ["Could not confirm the local save. Try again."],
    warnings: [],
    duplicates: [],
    player: null,
  };
}

export function createPlayerProfileRuntimeWriteService(options = {}) {
  const getNow = typeof options.getNow === "function" ? options.getNow : defaultNow;
  const getPlayerProfilesState = typeof options.getPlayerProfilesState === "function" ? options.getPlayerProfilesState : () => null;

  function addPlayerProfile(values = {}) {
    const state = options.ensurePlayerProfilesState();
    const roleGroup = options.getPlayerProfileRoleGroupForRole(values.primaryRole, values.position);
    const result = options.validatePlayerProfileFormValues(
      { ...values, roleGroup },
      { existingPlayers: state.players }
    );
    if (!result.ok) {
      return {
        ok: false,
        status: result.status || "error",
        errors: result.errors,
        warnings: result.warnings,
        duplicates: result.duplicates,
        player: null,
      };
    }
    const player = result.player;
    if (!player) {
      return {
        ok: false,
        status: "error",
        errors: ["Player could not be normalized."],
        warnings: [],
        duplicates: [],
        player: null,
      };
    }
    const nextState = {
      ...state,
      removedPlayerIds: options.normalizePlayerProfileRemovedIds(state.removedPlayerIds)
        .filter((removedPlayerId) => removedPlayerId !== player.id),
      players: [...state.players, player].sort(options.comparePlayerProfiles),
      selectedPlayerId: player.id,
    };
    options.recordPlayerProfileChange("player-added", player, [
      { field: "Primary role", from: "-", to: player.primaryRole },
      { field: "Role group", from: "-", to: options.formatPlayerProfileChangeValue(player.roleGroup, { options: options.playerProfileRoleGroupOptions }) },
      { field: "Squad status", from: "-", to: options.formatPlayerProfileChangeValue(player.squadStatus, { options: options.playerProfileSquadStatusOptions }) },
      { field: "Roster type", from: "-", to: options.formatPlayerProfileChangeValue(player.rosterType, { options: options.playerProfileRosterTypeOptions }) },
    ], { state: nextState });
    if (!options.writePlayerProfilesState(nextState)) return buildSaveFailure();
    options.syncMedicalPlayersFromPlayerProfiles([player]);
    return {
      ok: true,
      status: result.status || "success",
      errors: [],
      warnings: result.warnings,
      duplicates: result.duplicates,
      player,
    };
  }

  function updatePlayerProfile(values = {}) {
    const state = options.ensurePlayerProfilesState();
    const playerIndex = state.players.findIndex((player) => player.id === values.playerId);
    if (playerIndex < 0) {
      return {
        ok: false,
        status: "error",
        errors: ["Player profile could not be found."],
        warnings: [],
        duplicates: [],
        player: null,
      };
    }
    const currentPlayer = state.players[playerIndex];
    const currentNaturalRoleGroup = options.getPlayerProfileRoleGroupForRole(currentPlayer.primaryRole, currentPlayer.position);
    const nextPrimaryRole = options.normalizePlayerProfileRole(values.primaryRole, currentPlayer.primaryRole);
    const nextPosition = values.position || currentPlayer.position;
    const nextNaturalRoleGroup = options.getPlayerProfileRoleGroupForRole(nextPrimaryRole, nextPosition);
    const submittedRoleGroup = String(values.roleGroup || "").trim();
    const shouldAutoAlignRoleGroup =
      (!submittedRoleGroup || submittedRoleGroup === currentPlayer.roleGroup) &&
      currentPlayer.roleGroup === currentNaturalRoleGroup &&
      nextNaturalRoleGroup !== currentPlayer.roleGroup;
    const hasSubmittedValue = (key) => Object.prototype.hasOwnProperty.call(values, key);
    const currentRosterType = options.normalizePlayerProfileRosterType(currentPlayer.rosterType, "squad");
    const submittedRosterType = hasSubmittedValue("rosterType")
      ? options.normalizePlayerProfileRosterType(values.rosterType, currentRosterType)
      : currentRosterType;
    const nextRosterType = submittedRosterType;
    const nextCountsInSquad = options.playerProfileRosterTypeCountsInSquad(nextRosterType);
    const nextTemporaryGroup = nextCountsInSquad
      ? ""
      : hasSubmittedValue("temporaryGroup")
        ? values.temporaryGroup
        : currentPlayer.temporaryGroup;
    const nextTemporaryFrom = nextCountsInSquad
      ? ""
      : hasSubmittedValue("temporaryFrom")
        ? values.temporaryFrom
        : currentPlayer.temporaryFrom;
    const nextTemporaryTo = nextCountsInSquad
      ? ""
      : hasSubmittedValue("temporaryTo")
        ? values.temporaryTo
        : currentPlayer.temporaryTo;
    const nextPhotoUrl = hasSubmittedValue("photoUrl") ? values.photoUrl : currentPlayer.photoUrl;
    const nextPlayer = options.normalizePlayerProfile({
      ...currentPlayer,
      ...values,
      archiveVersion: currentPlayer.archiveVersion,
      archivedAt: undefined,
      primaryRole: nextPrimaryRole,
      roleGroup: shouldAutoAlignRoleGroup ? nextNaturalRoleGroup : submittedRoleGroup || nextNaturalRoleGroup,
      rosterType: nextRosterType,
      countsInSquad: nextCountsInSquad,
      temporaryGroup: nextTemporaryGroup,
      temporaryFrom: nextTemporaryFrom,
      temporaryTo: nextTemporaryTo,
      photoUrl: nextPhotoUrl,
      attributeRatings: {
        ...currentPlayer.attributeRatings,
        ...values.attributeRatings,
      },
      idp: {
        ...currentPlayer.idp,
        ...values.idp,
      },
      futureData: {
        ...currentPlayer.futureData,
        ...values.futureData,
      },
      updatedAt: getNow(),
    });
    const validation = options.validatePlayerProfileFormValues(nextPlayer, {
      existingPlayers: state.players,
      ignorePlayerId: currentPlayer.id,
    });
    if (!validation.ok) {
      return {
        ok: false,
        status: validation.status || "error",
        errors: validation.errors,
        warnings: validation.warnings,
        duplicates: validation.duplicates,
        player: null,
      };
    }
    if (!validation.player) {
      return {
        ok: false,
        status: "error",
        errors: ["Player could not be normalized."],
        warnings: [],
        duplicates: [],
        player: null,
      };
    }
    const normalizedNextPlayer = validation.player;
    const changes = options.getPlayerProfileChangeDiffs(currentPlayer, normalizedNextPlayer);
    const nextPlayers = [...state.players];
    nextPlayers[playerIndex] = normalizedNextPlayer;
    const nextState = {
      ...state,
      players: nextPlayers.sort(options.comparePlayerProfiles),
      selectedPlayerId: normalizedNextPlayer.id,
    };
    if (changes.length) {
      options.recordPlayerProfileChange("profile-updated", normalizedNextPlayer, changes, { state: nextState });
    }
    if (!options.writePlayerProfilesState(nextState)) return buildSaveFailure();
    options.syncMedicalPlayersFromPlayerProfiles([normalizedNextPlayer]);
    return {
      ok: true,
      status: validation.status || "success",
      errors: [],
      warnings: validation.warnings,
      duplicates: validation.duplicates,
      player: normalizedNextPlayer,
    };
  }

  function changePlayerArchive(playerId, toArchived) {
    if (!options.isCurrentPlatformUserAdmin() || typeof toArchived !== "boolean") return false;
    const state = options.ensurePlayerProfilesState();
    const archivedPlayers = state.archivedPlayers || [];
    const source = toArchived ? state.players : archivedPlayers;
    const destination = toArchived ? archivedPlayers : state.players;
    const player = source.find(({ id }) => id === playerId);
    if (!player || !options.playerProfileCountsInSquad(player) || destination.some(({ id }) => id === playerId)) {
      return false;
    }

    const timestamp = getNow();
    const nextPlayer = { ...player, archiveVersion: (player.archiveVersion || 0) + 1, updatedAt: timestamp };
    if (toArchived) nextPlayer.archivedAt = timestamp;
    else delete nextPlayer.archivedAt;
    const remaining = source.filter(({ id }) => id !== playerId);
    const moved = [...destination, nextPlayer].sort(options.comparePlayerProfiles);
    const players = toArchived ? remaining : moved;
    const nextState = {
      ...state,
      players,
      archivedPlayers: toArchived ? moved : remaining,
      selectedPlayerId: players.some(({ id }) => id === state.selectedPlayerId)
        ? state.selectedPlayerId : players[0]?.id || "",
    };
    options.recordPlayerProfileChange(toArchived ? "roster-archived" : "roster-restored", nextPlayer, [
      { field: "Squad membership", from: toArchived ? "Active" : "Archived", to: toArchived ? "Archived" : "Active" },
    ], { state: nextState, summary: toArchived ? `${player.name} archived` : `${player.name} restored to the squad` });
    return options.writePlayerProfilesState(nextState);
  }

  function removePlayerProfile(playerId) {
    if (!options.isCurrentPlatformUserAdmin()) return false;
    const state = options.ensurePlayerProfilesState();
    const removedPlayer = state.players.find((player) => player.id === playerId) ?? null;
    if (removedPlayer?.archiveVersion > 0 || state.archivedPlayers?.some(({ id }) => id === playerId)) return false;
    const removedPlayerIds = [...options.normalizePlayerProfileRemovedIds(state.removedPlayerIds)];
    if (playerId && !removedPlayerIds.includes(playerId)) {
      removedPlayerIds.push(playerId);
    }
    const nextPlayers = state.players.filter((player) => player.id !== playerId);
    const nextState = {
      ...state,
      removedPlayerIds,
      players: nextPlayers,
      selectedPlayerId: nextPlayers[0]?.id || "",
    };
    if (removedPlayer) {
      options.recordPlayerProfileChange("player-removed", removedPlayer, [
        {
          field: "Squad status",
          from: options.formatPlayerProfileChangeValue(removedPlayer.squadStatus, { options: options.playerProfileSquadStatusOptions }),
          to: "Removed",
        },
      ], { state: nextState });
    }
    if (!options.writePlayerProfilesState(nextState)) return false;
    options.archiveMedicalPlayersForRemovedPlayerProfile(removedPlayer || { id: playerId });
    return true;
  }

  return {
    addPlayerProfile,
    changePlayerArchive,
    getPlayerProfilesState,
    removePlayerProfile,
    updatePlayerProfile,
  };
}
