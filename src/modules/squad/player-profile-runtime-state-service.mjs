import { createPlayerProfileAgeHydration } from "./player-profile-age-hydration.mjs";

const defaultNow = () => new Date().toISOString();

export function createPlayerProfileRuntimeStateService(options = {}) {
  const win = options.win || globalThis;
  const getNow = typeof options.getNow === "function" ? options.getNow : defaultNow;
  const fetchFn = typeof options.fetchFn === "function" ? options.fetchFn : globalThis.fetch?.bind(globalThis);
  const getPlayerProfilesState = typeof options.getPlayerProfilesState === "function" ? options.getPlayerProfilesState : () => null;
  const setPlayerProfilesState = typeof options.setPlayerProfilesState === "function" ? options.setPlayerProfilesState : () => {};
  const getPlayerProfileAgeCacheState = typeof options.getPlayerProfileAgeCacheState === "function" ? options.getPlayerProfileAgeCacheState : () => null;
  const setPlayerProfileAgeCacheState = typeof options.setPlayerProfileAgeCacheState === "function" ? options.setPlayerProfileAgeCacheState : () => {};
  const getMedicalState = typeof options.getMedicalState === "function" ? options.getMedicalState : () => null;
  let activeSelectionId = "";
  let archivedSelectionId = "";
  let showMedicalGuests = false;
  let selectionScope;
  const isArchiveView = () => options.getPlayerProfilesRosterFilter?.() === "archived";

  // Only standalone storage owns its data. An empty central scope is still server-backed.
  function getRosterScope() {
    const bridge = win.footballScienceCentralState;
    if (!bridge?.isCentralKey?.(options.playerProfilesStorageKey) || bridge.getStatus?.()?.localDev === true) return null;
    return bridge.getReadScope?.() || "";
  }

  function currentSelectionScope() {
    const scope = getRosterScope();
    if (scope !== selectionScope) {
      activeSelectionId = archivedSelectionId = "";
      showMedicalGuests = false;
      selectionScope = scope;
    }
    return scope;
  }

  function getCurrentSquadActorLabel() {
    const user = options.getCurrentPlatformUser?.();
    const firstName = String(user?.firstName || user?.user_metadata?.firstName || "").trim();
    const lastName = String(user?.lastName || user?.user_metadata?.lastName || "").trim();
    const displayName = String(user?.name || user?.displayName || [firstName, lastName].filter(Boolean).join(" ")).trim();
    return displayName || String(user?.email || "Football Science").trim();
  }

  function recordPlayerProfileChange(type, player = {}, changes = [], recordOptions = {}) {
    const state = recordOptions.state || ensurePlayerProfilesState();
    const safeChanges = Array.isArray(changes) ? changes.filter(Boolean) : [];
    const summary = recordOptions.summary || options.getSquadChangeSummary(type, player, safeChanges);
    const entry = options.normalizePlayerProfileChangeLogEntry({
      id: options.createDashboardId("squad-change"),
      type,
      playerId: player?.id || recordOptions.playerId || "",
      playerName: player?.name || recordOptions.playerName || "",
      actor: recordOptions.actor || getCurrentSquadActorLabel(),
      summary,
      changes: safeChanges,
      createdAt: recordOptions.createdAt || getNow(),
    });
    state.changeLog = options.normalizePlayerProfileChangeLog([entry, ...(state.changeLog || [])]);
    if (!recordOptions.state) setPlayerProfilesState(state);
  }
  function getPlayerProfileChangeLog(playerId = "") {
    const state = ensurePlayerProfilesState();
    return options.normalizePlayerProfileChangeLog(state.changeLog).filter((entry) => entry.playerId === playerId);
  }
  function getRecentPlayerProfileChangeLog(limit = 5) {
    const state = ensurePlayerProfilesState();
    return options.normalizePlayerProfileChangeLog(state.changeLog).slice(0, limit);
  }

  function normalizePlayerProfileRemovalName(value = "") {
    return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  }

  function getPlayerProfileChangeTimestamp(entry = {}) {
    const timestamp = Date.parse(String(entry.createdAt || entry.updatedAt || ""));
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function getPlayerProfileRemovalIdentityKeys(state = {}) {
    const keys = new Set();
    options.normalizePlayerProfileRemovedIds(
      state.removedPlayerIds || state.deletedPlayerIds || state.removedIds
    ).forEach((id) => {
      keys.add(`id:${id}`);
    });

    const latestLifecycleByKey = new Map();
    options.normalizePlayerProfileChangeLog(state.changeLog || state.history || []).forEach((entry) => {
      const type = String(entry.type || "").trim();
      const isRemoval = ["player-removed", "player-deleted", "player-archived"].includes(type);
      const isRestore = ["player-added", "player-restored"].includes(type);
      if (!isRemoval && !isRestore) {
        return;
      }

      const identityKeys = [];
      const playerId = String(entry.playerId || "").trim();
      const playerName = normalizePlayerProfileRemovalName(entry.playerName);
      if (playerId) {
        identityKeys.push(`id:${playerId}`);
      }
      if (playerName) {
        identityKeys.push(`name:${playerName}`);
      }

      const timestamp = getPlayerProfileChangeTimestamp(entry);
      identityKeys.forEach((key) => {
        const current = latestLifecycleByKey.get(key);
        if (!current || timestamp >= current.timestamp) {
          latestLifecycleByKey.set(key, { type, timestamp });
        }
      });
    });

    latestLifecycleByKey.forEach((entry, key) => {
      if (["player-removed", "player-deleted", "player-archived"].includes(entry.type)) {
        keys.add(key);
      }
    });

    return keys;
  }

  function playerProfileMatchesRemovalIdentity(player = {}, identityKeys = new Set()) {
    const id = String(player.id || "").trim();
    const name = normalizePlayerProfileRemovalName(player.name || player.displayName);
    return Boolean((id && identityKeys.has(`id:${id}`)) || (name && identityKeys.has(`name:${name}`)));
  }

  function getPlayerProfileIdentityKeys(source = {}) {
    const keys = [];
    const id = String(source.id || source.playerId || "").trim();
    const name = normalizePlayerProfileRemovalName(source.name || source.playerName || source.displayName);
    if (id) {
      keys.push(`id:${id}`);
    }
    if (name) {
      keys.push(`name:${name}`);
    }
    return keys;
  }

  function getPlayerProfileRosterChangePath(change = {}) {
    const field = String(change.field || "").trim().toLowerCase();
    if (field === "roster type") {
      return "rosterType";
    }
    if (field === "temporary group") {
      return "temporaryGroup";
    }
    if (field === "temporary from") {
      return "temporaryFrom";
    }
    if (field === "temporary to") {
      return "temporaryTo";
    }
    return "";
  }

  function normalizePlayerProfileRosterChangeValue(path = "", value = "") {
    if (path === "rosterType") {
      return options.normalizePlayerProfileRosterType?.(value, "") || "";
    }
    const cleanValue = String(value || "").trim();
    return cleanValue === "-" ? "" : cleanValue;
  }

  function restorePlayerProfileRosterFieldsFromChangeLog(source = {}, player = {}) {
    const playerKeys = new Set(getPlayerProfileIdentityKeys(player));
    if (!playerKeys.size) {
      return player;
    }

    const latestRosterChanges = new Map();
    options.normalizePlayerProfileChangeLog(source.changeLog || source.history || []).forEach((entry) => {
      const entryKeys = getPlayerProfileIdentityKeys(entry);
      if (!entryKeys.some((key) => playerKeys.has(key))) {
        return;
      }

      const timestamp = getPlayerProfileChangeTimestamp(entry);
      (Array.isArray(entry.changes) ? entry.changes : []).forEach((change) => {
        const path = getPlayerProfileRosterChangePath(change);
        if (!path) {
          return;
        }
        const value = normalizePlayerProfileRosterChangeValue(path, change.to);
        if (path === "rosterType" && !value) {
          return;
        }
        const current = latestRosterChanges.get(path);
        if (!current || timestamp >= current.timestamp) {
          latestRosterChanges.set(path, { value, timestamp });
        }
      });
    });

    if (!latestRosterChanges.size) {
      return player;
    }

    const restoredPlayer = { ...player };
    latestRosterChanges.forEach((entry, path) => {
      restoredPlayer[path] = entry.value;
    });
    if (latestRosterChanges.has("rosterType")) {
      restoredPlayer.countsInSquad = options.playerProfileRosterTypeCountsInSquad?.(restoredPlayer.rosterType) !== false;
    }
    return restoredPlayer;
  }

  function clonePlayerProfilesState(source = {}) {
    const removedPlayerIds = options.normalizePlayerProfileRemovedIds(
      source.removedPlayerIds || source.deletedPlayerIds || source.removedIds
    );
    const removedPlayerIdSet = new Set(removedPlayerIds);
    const removedPlayerIdentityKeys = getPlayerProfileRemovalIdentityKeys(source);
    const archivedPlayersById = new Map();
    (Array.isArray(source.archivedPlayers) ? source.archivedPlayers : []).forEach((entry) => {
      const player = options.normalizePlayerProfile(entry);
      if (!player?.archivedAt || !Number.isSafeInteger(player.archiveVersion) || player.archiveVersion < 1) return;
      if ((archivedPlayersById.get(player.id)?.archiveVersion ?? 0) >= player.archiveVersion) return;
      archivedPlayersById.set(player.id, player);
    });
    const isInactive = (player) => archivedPlayersById.has(player.id)
      || removedPlayerIdSet.has(player.id)
      || (!player.archiveVersion && playerProfileMatchesRemovalIdentity(player, removedPlayerIdentityKeys));
    const seededPlayers = options.defaultMedicalPlayers.map((player) =>
      options.normalizePlayerProfile({
        ...player,
        primaryRole: options.getDefaultPlayerProfileRole(player),
        roleGroup: options.getPlayerProfileRoleGroupForRole(options.getDefaultPlayerProfileRole(player), player.position),
      })
    );
    const incomingPlayers = Array.isArray(source.players)
      ? source.players
        .map((player) => restorePlayerProfileRosterFieldsFromChangeLog(source, player))
        .map(options.normalizePlayerProfile)
        .filter(Boolean)
      : [];
    const playersById = new Map();
    seededPlayers.filter(Boolean).forEach((player) => {
      if (isInactive(player)) {
        return;
      }
      playersById.set(player.id, player);
    });
    incomingPlayers.forEach((player) => {
      if (player.archivedAt || isInactive(player)) {
        return;
      }
      const seededPlayer = playersById.get(player.id);
      playersById.set(player.id, seededPlayer ? { ...seededPlayer, ...player } : player);
    });
    const players = Array.from(playersById.values()).sort(options.comparePlayerProfiles);
    const selectedPlayerId = players.some((player) => player.id === source.selectedPlayerId)
      ? source.selectedPlayerId
      : players[0]?.id || "";
    return {
      selectedPlayerId,
      players,
      archivedPlayers: [...archivedPlayersById.values()].sort(options.comparePlayerProfiles),
      removedPlayerIds,
      rosterVersion: source.rosterVersion || options.playerProfilesDefaultRosterVersion,
      ...(source.academy && Array.isArray(source.academy.members) ? { academy: source.academy } : {}),
      ...(!source.academyRestricted && Array.isArray(source.academy?.members) && source.academyMeals
        ? { academyMeals: source.academyMeals } : {}),
      ...(source.academyRestricted === true ? { academyRestricted: true } : {}),
      changeLog: options.normalizePlayerProfileChangeLog(source.changeLog || source.history || []),
      schemaVersion: options.playerProfilesSchemaVersion,
      updatedAt: source.updatedAt || getNow(),
    };
  }

  function buildPlayerProfileFromMedicalTrainingGuest(medicalPlayer = {}) {
    const rosterType = options.getTemporaryRosterTypeFromPlayerSource(medicalPlayer);
    return options.normalizePlayerProfile({
      ...medicalPlayer,
      rosterType,
      countsInSquad: false,
      temporaryGroup: medicalPlayer.temporaryGroup || medicalPlayer.subGroup || medicalPlayer.trainingGroup || options.getPlayerProfileRosterTypeOption(rosterType).shortLabel,
      temporaryFrom: medicalPlayer.temporaryFrom || medicalPlayer.startDate,
      temporaryTo: medicalPlayer.temporaryTo || medicalPlayer.endDate,
    });
  }

  function withMedicalTrainingGuests(state) {
    const medicalState = getMedicalState();
    const medicalPlayers = Array.isArray(medicalState?.players) ? medicalState.players : [];
    const removedPlayerIdSet = new Set(options.normalizePlayerProfileRemovedIds(state.removedPlayerIds));
    const existingIdentityKeys = new Set();
    [...(state.players || []), ...(state.archivedPlayers || [])].forEach((player) => {
      options.getPlayerProfileSyncIdentityKeys(player).forEach((key) => existingIdentityKeys.add(key));
    });
    const importedProfiles = [];
    medicalPlayers
      .filter((player) => player && !options.isMedicalItemArchived(player))
      .filter(options.isTemporaryPlayerProfile)
      .forEach((medicalPlayer) => {
        const identityKeys = options.getPlayerProfileSyncIdentityKeys(medicalPlayer);
        const playerId = String(medicalPlayer.id || "").trim();
        if ((playerId && removedPlayerIdSet.has(playerId)) || identityKeys.some((key) => existingIdentityKeys.has(key))) {
          return;
        }
        const profile = buildPlayerProfileFromMedicalTrainingGuest(medicalPlayer);
        if (!profile || options.playerProfileCountsInSquad(profile)) {
          return;
        }
        importedProfiles.push(profile);
        options.getPlayerProfileSyncIdentityKeys(profile).forEach((key) => existingIdentityKeys.add(key));
      });
    if (!importedProfiles.length) return state;
    const players = [...state.players, ...importedProfiles].sort(options.comparePlayerProfiles);
    return { ...state, players, selectedPlayerId: state.selectedPlayerId || players[0]?.id || "" };
  }
  function syncPlayerProfilesFromMedicalTrainingGuests(syncOptions = {}) {
    const state = getPlayerProfilesState();
    if (!state) return false;
    if (syncOptions.medicalStateReady !== true) options.ensureMedicalState();
    const scope = currentSelectionScope();
    showMedicalGuests = Boolean(scope);
    const nextState = withMedicalTrainingGuests(state);
    if (nextState === state) return false;
    if (syncOptions.persist ?? (scope === null)) return writePlayerProfilesState(nextState);
    setPlayerProfilesState(nextState);
    return true;
  }
  function readPlayerProfilesState() {
    let state;
    let needsCacheWrite;
    try {
      const raw = win.localStorage.getItem(options.playerProfilesStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      state = clonePlayerProfilesState(parsed);
      needsCacheWrite = !raw || parsed?.schemaVersion !== options.playerProfilesSchemaVersion;
    } catch {
      state = clonePlayerProfilesState({});
      needsCacheWrite = true;
    }
    const scope = currentSelectionScope();
    // Background refreshes can replace the roster without another Squad render.
    if (showMedicalGuests && options.getHubState()?.activeWorkspaceId === "player-profiles") state = withMedicalTrainingGuests(state);
    if (scope && activeSelectionId && state.players.some(({ id }) => id === activeSelectionId)) state.selectedPlayerId = activeSelectionId;
    if (needsCacheWrite && scope === null) {
      try {
        options.rawDataSafetySetItem(options.playerProfilesStorageKey, JSON.stringify(state));
      } catch {
        options.logEvent("Player Profiles data could not be written to local storage.");
      }
    }
    return state;
  }
  function writePlayerProfilesState(state = getPlayerProfilesState()) {
    if (!state) return false;
    const removedPlayerIdSet = new Set(options.normalizePlayerProfileRemovedIds(state.removedPlayerIds));
    const removedPlayerIdentityKeys = getPlayerProfileRemovalIdentityKeys(state);
    const archivedIds = new Set((state.archivedPlayers || []).map(({ id }) => id));
    const nextState = {
      ...state,
      removedPlayerIds: Array.from(removedPlayerIdSet),
      players: (Array.isArray(state.players) ? state.players : [])
        .filter((player) => player && !player.archivedAt && !archivedIds.has(player.id) &&
          !removedPlayerIdSet.has(player.id) &&
          (player.archiveVersion > 0 || !playerProfileMatchesRemovalIdentity(player, removedPlayerIdentityKeys))),
      updatedAt: getNow(),
    };
    try {
      win.localStorage.setItem(options.playerProfilesStorageKey, JSON.stringify(nextState));
    } catch {
      options.logEvent("Player Profiles data could not be written to local storage.");
      return false;
    }
    if (currentSelectionScope()) activeSelectionId = nextState.selectedPlayerId;
    setPlayerProfilesState(nextState);
    return true;
  }

  function ensurePlayerProfilesState() {
    let state = getPlayerProfilesState();
    if (!state) {
      state = readPlayerProfilesState();
      setPlayerProfilesState(state);
    }
    return state;
  }

  function canEditPlayerProfiles() {
    return options.canCurrentUserEditWorkspace("player-profiles");
  }

  function getPlayerProfilesAccessLabel() {
    if (canEditPlayerProfiles()) {
      return options.isCurrentPlatformUserAdmin() ? "Admin edit access" : "Coach edit access";
    }
    return "Read only";
  }

  function getSelectedPlayerProfile() {
    const state = ensurePlayerProfilesState();
    if (isArchiveView()) {
      currentSelectionScope();
      return state.archivedPlayers?.find((player) => player.id === archivedSelectionId) || null;
    }
    return (
      state.players.find((player) => player.id === state.selectedPlayerId) ??
      state.players[0] ??
      null
    );
  }

  function openPlayerProfileModal(playerId) {
    const scope = currentSelectionScope();
    const state = ensurePlayerProfilesState();
    const archivedView = isArchiveView();
    const players = archivedView ? (state.archivedPlayers || []) : state.players;
    if (!players.some((player) => player.id === playerId)) return;
    if (options.getPlayerProfileModalOpen() && getSelectedPlayerProfile()?.id !== playerId &&
        options.flushPlayerProfileAutosave()?.saveFailed) return;
    if (scope !== currentSelectionScope()) return;
    if (archivedView) {
      archivedSelectionId = playerId;
    } else {
      const latest = ensurePlayerProfilesState(); // Autosave can replace the roster.
      if (latest !== state && !latest.players.some(({ id }) => id === playerId)) return;
      setPlayerProfilesState({ ...latest, selectedPlayerId: playerId });
      if (scope === null) writePlayerProfilesState();
      else activeSelectionId = playerId;
    }
    options.setPlayerProfileModalOpen(true);
    options.setPlayerProfileNewPlayerModalOpen(false);
    options.renderPlayerProfilesWorkspace();
    options.setPlayerProfileAutosaveLastSignature(
      options.getPlayerProfileFormSignature(options.getPlayerProfilesWorkspace()?.querySelector("#playerProfileEditForm"))
    );
  }

  function closePlayerProfileModal() {
    if (!options.getPlayerProfileModalOpen()) {
      return;
    }
    if (options.flushPlayerProfileAutosave()?.saveFailed) return false;
    options.setPlayerProfileModalOpen(false);
    options.renderPlayerProfilesWorkspace();
  }

  function openPlayerProfileNewPlayerModal() {
    if (!canEditPlayerProfiles()) {
      return;
    }
    if (options.getPlayerProfileModalOpen() && options.flushPlayerProfileAutosave()?.saveFailed) return;
    options.setPlayerProfileModalOpen(false);
    options.setPlayerProfileNewPlayerModalOpen(true);
    options.renderPlayerProfilesWorkspace("", { canEdit: true });
  }

  function closePlayerProfileNewPlayerModal() {
    if (!options.getPlayerProfileNewPlayerModalOpen()) {
      return;
    }
    options.setPlayerProfileNewPlayerModalOpen(false);
    options.renderPlayerProfilesWorkspace();
  }

  const {
    readPlayerProfileAgeCache, ensurePlayerProfileAgeCache, writePlayerProfileAgeCache,
    getPlayerProfileAgeCacheEntry, getPlayerProfileAgeHydrationCandidates,
    buildPlayerProfileAgeHydrationPayload, mergePlayerProfileAgeHydrationResult,
    hydratePlayerProfileAgesOnce, queuePlayerProfileAgeHydration,
  } = createPlayerProfileAgeHydration({
    options, win, getNow, fetchFn, getPlayerProfileAgeCacheState, setPlayerProfileAgeCacheState,
    ensurePlayerProfilesState, getRosterScope,
  });

  return {
    buildPlayerProfileAgeHydrationPayload,
    buildPlayerProfileFromMedicalTrainingGuest,
    canEditPlayerProfiles,
    clonePlayerProfilesState,
    closePlayerProfileModal,
    closePlayerProfileNewPlayerModal,
    ensurePlayerProfileAgeCache,
    ensurePlayerProfilesState,
    getCurrentSquadActorLabel,
    getPlayerProfileAgeCacheEntry,
    getPlayerProfileAgeHydrationCandidates,
    getPlayerProfileChangeLog,
    getPlayerProfilesAccessLabel,
    getRecentPlayerProfileChangeLog,
    getSelectedPlayerProfile,
    hydratePlayerProfileAgesOnce,
    mergePlayerProfileAgeHydrationResult,
    openPlayerProfileModal,
    openPlayerProfileNewPlayerModal,
    queuePlayerProfileAgeHydration,
    readPlayerProfileAgeCache,
    readPlayerProfilesState,
    recordPlayerProfileChange,
    syncPlayerProfilesFromMedicalTrainingGuests,
    writePlayerProfileAgeCache,
    writePlayerProfilesState,
  };
}
