export function createMedicalRosterSync({
  compareMedicalPlayers, createMedicalLinkedPlayerProfileIndex, getCurrentMedicalActorId,
  getMedicalLinkedPlayerProfile, getMedicalState, normalizeMedicalDataSafety, normalizeMedicalPlayer,
  normalizeMedicalPlayerAvailabilityStatus, normalizePlayerProfileRosterType,
  playerProfileRosterTypeCountsInSquad, writeMedicalState, ensureMedicalState,
}) {
  function syncMedicalPlayerAvailabilityStatusesFromProfiles() {
    const medicalState = getMedicalState();
    if (!medicalState || !Array.isArray(medicalState.players)) {
      return false;
    }
    let changed = false;
    const linkedProfileIndex = createMedicalLinkedPlayerProfileIndex();
    const nextPlayers = medicalState.players.map((player) => {
      const profile = getMedicalLinkedPlayerProfile(player, linkedProfileIndex);
      const profileStatus = normalizeMedicalPlayerAvailabilityStatus(
        profile?.status || profile?.availabilityStatus || profile?.availability_status,
        ""
      );
      const playerStatus = normalizeMedicalPlayerAvailabilityStatus(
        player.status || player.availabilityStatus || player.availability_status,
        ""
      );
      if (!profileStatus || profileStatus === playerStatus) {
        return player;
      }
      changed = true;
      return {
        ...player,
        status: profileStatus,
        availabilityStatus: profileStatus,
        availability_status: profileStatus,
      };
    });
    if (changed) {
      medicalState.players = nextPlayers;
    }
    return changed;
  }

  function getProfileMedicalIdentity(profile = {}) {
    const id = String(profile?.id || profile?.playerId || profile?.profileId || "").trim();
    const name = String(profile?.name || profile?.displayName || "").trim();
    const number = String(profile?.number || profile?.shirtNumber || profile?.shirt_number || "").trim();
    return {
      id,
      name,
      number,
      signature: `${name.toLowerCase()}\u0000${number.toLowerCase()}`,
    };
  }

  function getPlayerProfileMedicalRosterMetadata(profile = {}) {
    const rosterType = normalizePlayerProfileRosterType(
      profile.rosterType || profile.playerType || profile.squadType,
      profile.countsInSquad === false ? "guest" : "squad"
    );
    const countsInSquad =
      typeof profile.countsInSquad === "boolean"
        ? profile.countsInSquad
        : playerProfileRosterTypeCountsInSquad(rosterType);
    return { rosterType, countsInSquad };
  }

  function isActivePlayerProfileForMedicalRoster(profile = {}) {
    if (!profile || profile.archivedAt || profile.deletedAt) {
      return false;
    }
    return Boolean(getProfileMedicalIdentity(profile).name);
  }

  function buildMedicalPlayerFromProfile(profile = {}, existingPlayer = null) {
    const now = new Date().toISOString();
    const { rosterType, countsInSquad } = getPlayerProfileMedicalRosterMetadata(profile);
    const isTemporaryPlayer = countsInSquad === false || rosterType !== "squad";
    const profileStatus = normalizeMedicalPlayerAvailabilityStatus(
      profile.status || profile.availabilityStatus || profile.availability_status,
      existingPlayer?.status || existingPlayer?.availabilityStatus || existingPlayer?.availability_status || ""
    );
    return normalizeMedicalPlayer({
      ...(existingPlayer || {}),
      id: existingPlayer?.id || profile.id,
      name: profile.name || profile.displayName,
      number: profile.number || profile.shirtNumber || profile.shirt_number,
      position: profile.position,
      status: profileStatus,
      availabilityStatus: profileStatus,
      availability_status: profileStatus,
      primaryRole: profile.primaryRole,
      secondaryRoles: profile.secondaryRoles,
      roleGroup: profile.roleGroup,
      photoUrl: profile.photoUrl,
      sourceUrl: profile.sourceUrl,
      rosterType,
      countsInSquad,
      temporaryGroup: isTemporaryPlayer ? profile.temporaryGroup || profile.subGroup || profile.trainingGroup : "",
      temporaryFrom: isTemporaryPlayer ? profile.temporaryFrom || profile.startDate : "",
      temporaryTo: isTemporaryPlayer ? profile.temporaryTo || profile.endDate : "",
      rosterOrder: profile.rosterOrder,
      createdAt: existingPlayer?.createdAt || profile.createdAt || now,
      updatedAt: profile.updatedAt || existingPlayer?.updatedAt || now,
      archivedAt: "",
      archivedBy: "",
      archiveReason: "",
    });
  }

  function hasMedicalRosterProfileFieldChanges(previousPlayer = {}, nextPlayer = {}) {
    const comparableFields = [
      "name",
      "number",
      "position",
      "photoUrl",
      "sourceUrl",
      "status",
      "availabilityStatus",
      "availability_status",
      "rosterType",
      "countsInSquad",
      "temporaryGroup",
      "temporaryFrom",
      "temporaryTo",
      "primaryRole",
      "roleGroup",
      "rosterOrder",
      "archivedAt",
      "archivedBy",
      "archiveReason",
    ];
    if (comparableFields.some((field) => previousPlayer[field] !== nextPlayer[field])) {
      return true;
    }
    return JSON.stringify(previousPlayer.secondaryRoles || []) !== JSON.stringify(nextPlayer.secondaryRoles || []);
  }

  function syncMedicalRosterFromPlayerProfiles() {
    const medicalState = getMedicalState();
    if (!medicalState || !Array.isArray(medicalState.players)) {
      return false;
    }
    const profileIndex = createMedicalLinkedPlayerProfileIndex();
    const profiles = (Array.isArray(profileIndex?.profiles) ? profileIndex.profiles : [])
      .filter(isActivePlayerProfileForMedicalRoster);
    if (!profiles.length) {
      return false;
    }
    let changed = false;
    const nextPlayers = [...medicalState.players];
    const existingById = new Map();
    const existingBySignature = new Map();
    nextPlayers.forEach((player, index) => {
      // A new signing with the same name and number must never inherit a
      // former player's Medical identity or the records linked to that ID.
      if (profileIndex?.isArchived?.(player)) return;
      const identity = getProfileMedicalIdentity(player);
      if (identity.id && !existingById.has(identity.id)) {
        existingById.set(identity.id, { index, player });
      }
      if (identity.name && !existingBySignature.has(identity.signature)) {
        existingBySignature.set(identity.signature, { index, player });
      }
    });
    profiles.forEach((profile) => {
      const identity = getProfileMedicalIdentity(profile);
      if (!identity.name) {
        return;
      }
      const existingEntry =
        (identity.id && existingById.get(identity.id)) ||
        existingBySignature.get(identity.signature) ||
        null;
      const nextPlayer = buildMedicalPlayerFromProfile(profile, existingEntry?.player || null);
      if (!nextPlayer) {
        return;
      }
      if (existingEntry) {
        if (!hasMedicalRosterProfileFieldChanges(existingEntry.player, nextPlayer)) {
          return;
        }
        nextPlayers[existingEntry.index] = nextPlayer;
        changed = true;
        return;
      }
      const index = nextPlayers.push(nextPlayer) - 1;
      const nextIdentity = getProfileMedicalIdentity(nextPlayer);
      if (nextIdentity.id) {
        existingById.set(nextIdentity.id, { index, player: nextPlayer });
      }
      if (nextIdentity.name) {
        existingBySignature.set(nextIdentity.signature, { index, player: nextPlayer });
      }
      changed = true;
    });
    if (changed) {
      medicalState.players = nextPlayers.sort(compareMedicalPlayers);
      if (!medicalState.selectedPlayerId) {
        medicalState.selectedPlayerId = medicalState.players.find((player) => !player.archivedAt)?.id || "";
      }
    }
    return changed;
  }

  function markMedicalClinicalChange(changeType, summary) {
    ensureMedicalState();
    const medicalState = getMedicalState();
    medicalState.dataSafety = normalizeMedicalDataSafety(
      {
        ...medicalState.dataSafety,
        lastClinicalChangeAt: new Date().toISOString(),
        lastClinicalChangeBy: getCurrentMedicalActorId(),
        lastClinicalChangeType: changeType,
        lastClinicalChangeSummary: summary,
        lastDatabaseSyncStatus: "pending",
        lastDatabaseSyncEvent: changeType,
      },
      medicalState
    );
  }

  function commitMedicalClinicalState(changeType, summary) {
    markMedicalClinicalChange(changeType, summary);
    writeMedicalState();
  }

  return {
    syncMedicalPlayerAvailabilityStatusesFromProfiles, isActivePlayerProfileForMedicalRoster,
    buildMedicalPlayerFromProfile, syncMedicalRosterFromPlayerProfiles, markMedicalClinicalChange,
    commitMedicalClinicalState,
  };
}
