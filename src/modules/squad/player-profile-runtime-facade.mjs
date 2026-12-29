import { createPlayerProfileRuntimeImportService } from "./player-profile-runtime-import-service.mjs";
import { createPlayerProfileRuntimeMedicalSyncService } from "./player-profile-runtime-medical-sync-service.mjs";
import { createPlayerProfileRuntimeStateService } from "./player-profile-runtime-state-service.mjs";
import { createPlayerProfileRuntimeWriteService } from "./player-profile-runtime-write-service.mjs";
import { createSquadMedicalStatusService } from "./squad-medical-status-service.mjs";
import { createSquadRosterRuntimeController } from "./squad-roster-runtime-controller.mjs";
import { createPlayerProfileEditor } from "./player-profile-editor.mjs";
import { createPlayerProfileFeeds } from "./player-profile-feeds.mjs";
import { createSquadAcademyHours } from "./squad-profile-academy-hours.mjs";
import { createSquadArchiveSeasons } from "./squad-archive-seasons.mjs";
import { getArchivedPlayerSeasonRange, selectArchivedPlayersForSeason } from "./squad-archive-season-membership.mjs";

export function createPlayerProfileRuntimeFacade(deps = {}) {
  const win = deps.win ?? globalThis;
  const ui = deps.ui ?? {};
  const call = (name, ...args) => deps[name]?.(...args);
  let ageCacheState = null;
  let ageHydrationTimer = 0;
  let ageHydrationPending = false;
  let ageHydrationLastFingerprint = "";
  let importUndoHistory = [];
  let lastImportSnapshot = null;
  let pendingImportPlan = null;
  let runtimeImportService = null;
  let runtimeMedicalSyncService = null;
  let runtimeStateService = null;
  let runtimeWriteService = null;
  let squadRosterRuntimeController = null;
  let squadMedicalStatusService = null;
  const getProfilesState = () => call("getPlayerProfilesState") || null;
  const setProfilesState = (nextState) => call("setPlayerProfilesState", nextState);
  const getMedicalState = () => call("getMedicalState") || null;
  const setMedicalState = (nextState) => call("setMedicalState", nextState);
  const getNow = () => new Date().toISOString();
  const isArchiveView = () => deps.getPlayerProfilesRosterFilter?.() === "archived";
  let lastRenderedArchiveView = false;

  function getEditScope() {
    const user = deps.getCurrentPlatformUser?.();
    const team = deps.getPlatformTeamDisplayTeam?.(user, deps.getPlatformStructureState?.());
    return JSON.stringify([user?.id, team?.clubId || user?.clubId, team?.id || user?.teamId]);
  }

  const mountAcademyHours = createSquadAcademyHours({
    win, getScope: getEditScope, canView: deps.canViewAcademy, readPlayerProfilesState, readScheduleState: deps.readScheduleState,
  });
  const archiveSeasons = createSquadArchiveSeasons({
    getScope: () => {
      const user = deps.getCurrentPlatformUser?.();
      return user?.id ? JSON.stringify([getEditScope(), user.role, user.status]) : "";
    },
    getTeamId: () => {
      const user = deps.getCurrentPlatformUser?.();
      return user?.teamId || deps.getPlatformTeamDisplayTeam?.(user, deps.getPlatformStructureState?.())?.id;
    },
    getAuthToken: deps.getPlatformApiAccessToken,
    fetchImpl: deps.fetchRef,
    onChange: (selectionChanged) => {
      syncArchiveSeasonControls();
      if (!selectionChanged || !isArchiveView()) return;
      if (deps.getPlayerProfileModalOpen?.()) renderPlayerProfilesWorkspace();
      else renderPlayerProfilesRosterListOnly();
    },
  });

  function syncArchiveSeasonControls() {
    const controls = ui.playerProfilesWorkspace?.querySelector("[data-player-profile-archive-season-controls]");
    if (!controls) return;
    const focused = controls.contains?.(win.document?.activeElement);
    controls.outerHTML = deps.squadWorkspaceRenderer.renderArchiveSeasonControls(archiveSeasons.snapshot());
    if (focused) {
      const workspace = ui.playerProfilesWorkspace;
      const target = workspace.querySelector("[data-player-profile-archive-season]:not(:disabled), [data-player-profile-archive-season-retry]")
        || workspace.querySelector("#squadRosterPanel");
      target?.focus({ preventScroll: true });
    }
  }

  function refreshArchivedPlayerSeasons() {
    if (!isArchiveView()) return;
    return archiveSeasons.refresh({ force: true });
  }

  function selectArchivedPlayerSeason(seasonId) {
    if (isArchiveView() && archiveSeasons.select(seasonId)) renderPlayerProfilesRosterListOnly();
  }

  function getSelectedArchiveSeason(player) {
    if (!player?.archivedAt || !isArchiveView()) return undefined;
    const season = archiveSeasons.selected();
    return season ? { ...season, range: getArchivedPlayerSeasonRange(player, season) } : undefined;
  }

  const {
    flushPlayerProfileAutosave,
    getPlayerProfileFormSignature,
    queuePlayerProfileAutosave,
    readPlayerProfileNewPlayerDraft,
    resetNewPlayerDraft,
    savePlayerProfileEditForm,
    setPlayerProfileAutosaveLastSignature,
    shouldKeepFailedEdit,
  } = createPlayerProfileEditor({
    deps, win, ui, call, getProfilesState, getEditScope, canEditPlayerProfiles, updatePlayerProfile,
  });
  const {
    historyFeed,
    idpStatusFeed,
    mountPlayerPerformance,
    mountPlayerWellness,
    trainingAvailabilityCard,
    wireActivityHistoryControls,
  } = createPlayerProfileFeeds({
    deps, win, ui, getProfilesState, getNow, getEditScope, getSelectedPlayerProfile,
    getSelectedArchiveSeason,
    getPlayerTrainingAvailability: (...args) => squadMedicalStatusService.getPlayerTrainingAvailability(...args),
  });

  runtimeStateService = createPlayerProfileRuntimeStateService({
    canCurrentUserEditWorkspace: deps.canCurrentUserEditWorkspace,
    comparePlayerProfiles: deps.comparePlayerProfiles,
    createDashboardId: deps.createDashboardId,
    defaultMedicalPlayers: deps.defaultMedicalPlayers,
    ensureMedicalState: deps.ensureMedicalState,
    fetchFn: (...args) => deps.fetchRef?.(...args),
    flushPlayerProfileAutosave,
    getCurrentPlatformUser: deps.getCurrentPlatformUser,
    getDefaultPlayerProfileRole: deps.getDefaultPlayerProfileRole,
    getHubState: deps.getHubState,
    getMedicalState,
    getNow,
    getPlatformApiAccessToken: deps.getPlatformApiAccessToken,
    getPlatformStructureState: deps.getPlatformStructureState,
    getPlatformTeamDisplayName: deps.getPlatformTeamDisplayName,
    getPlatformTeamDisplayTeam: deps.getPlatformTeamDisplayTeam,
    getPlayerProfileAgeCacheKey: deps.getPlayerProfileAgeCacheKey,
    getPlayerProfileAgeCacheState: () => ageCacheState,
    getPlayerProfileAgeHydrationLastFingerprint: () => ageHydrationLastFingerprint,
    getPlayerProfileAgeHydrationPending: () => ageHydrationPending,
    getPlayerProfileAgeHydrationTimer: () => ageHydrationTimer,
    getPlayerProfileAgeLookupSignature: deps.getPlayerProfileAgeLookupSignature,
    getPlayerProfileBirthDateValue: deps.getPlayerProfileBirthDateValue,
    getPlayerProfileFormSignature,
    getPlayerProfileModalOpen: deps.getPlayerProfileModalOpen,
    getPlayerProfileNewPlayerModalOpen: deps.getPlayerProfileNewPlayerModalOpen,
    getPlayerProfileRoleGroupForRole: deps.getPlayerProfileRoleGroupForRole,
    getPlayerProfileRosterTypeOption: deps.getPlayerProfileRosterTypeOption,
    getPlayerProfileSyncIdentityKeys: deps.getPlayerProfileSyncIdentityKeys,
    getPlayerProfilesState: getProfilesState,
    getPlayerProfilesRosterFilter: deps.getPlayerProfilesRosterFilter,
    getPlayerProfilesWorkspace: () => ui.playerProfilesWorkspace,
    getSquadChangeSummary: deps.getSquadChangeSummary,
    getTemporaryRosterTypeFromPlayerSource: deps.getTemporaryRosterTypeFromPlayerSource,
    isCurrentPlatformUserAdmin: deps.isCurrentPlatformUserAdmin,
    isMedicalItemArchived: deps.isMedicalItemArchived,
    isTemporaryPlayerProfile: deps.isTemporaryPlayerProfile,
    logEvent: deps.logEvent,
    normalizePlayerProfile: deps.normalizePlayerProfile,
    normalizePlayerProfileAgeCacheEntry: deps.normalizePlayerProfileAgeCacheEntry,
    normalizePlayerProfileAgeValue: deps.normalizePlayerProfileAgeValue,
    normalizePlayerProfileBirthDate: deps.normalizePlayerProfileBirthDate,
    normalizePlayerProfileChangeLog: deps.normalizePlayerProfileChangeLog,
    normalizePlayerProfileChangeLogEntry: deps.normalizePlayerProfileChangeLogEntry,
    normalizePlayerProfileRemovedIds: deps.normalizePlayerProfileRemovedIds,
    normalizePlayerProfileRosterType: deps.normalizePlayerProfileRosterType,
    playerProfileAgeCacheStorageKey: deps.playerProfileAgeCacheStorageKey,
    playerProfileCountsInSquad: deps.playerProfileCountsInSquad,
    playerProfileRosterTypeCountsInSquad: deps.playerProfileRosterTypeCountsInSquad,
    playerProfilesDefaultRosterVersion: deps.playerProfilesDefaultRosterVersion,
    playerProfilesSchemaVersion: deps.playerProfilesSchemaVersion,
    playerProfilesStorageKey: deps.playerProfilesStorageKey,
    rawDataSafetySetItem: deps.rawDataSafetySetItem,
    renderPlayerProfilesRosterListOnly,
    renderPlayerProfilesWorkspace,
    setPlayerProfileAgeCacheState: (nextState) => {
      ageCacheState = nextState;
    },
    setPlayerProfileAgeHydrationLastFingerprint: (nextFingerprint) => {
      ageHydrationLastFingerprint = nextFingerprint;
    },
    setPlayerProfileAgeHydrationPending: (nextPending) => {
      ageHydrationPending = Boolean(nextPending);
    },
    setPlayerProfileAgeHydrationTimer: (nextTimer) => {
      ageHydrationTimer = nextTimer;
    },
    setPlayerProfileAutosaveLastSignature,
    setPlayerProfileModalOpen: deps.setPlayerProfileModalOpen,
    setPlayerProfileNewPlayerModalOpen: deps.setPlayerProfileNewPlayerModalOpen,
    setPlayerProfilesState: setProfilesState,
    win,
  });

  squadMedicalStatusService = createSquadMedicalStatusService({
    ensureMedicalState: deps.ensureMedicalState,
    formatDateValue: deps.formatDateValue,
    formatMedicalDateLabel: deps.formatMedicalDateLabel,
    getActiveMedicalInjuryPlan: deps.getActiveMedicalInjuryPlan,
    getLatestMedicalRecord: deps.getLatestMedicalRecord,
    getMedicalRecommendationActivityContext: deps.getMedicalRecommendationActivityContext,
    getMedicalRecordStatus: deps.getMedicalRecordStatus,
    getMedicalRtpPhaseOption: deps.getMedicalRtpPhaseOption,
    getMedicalState,
    getPlayerAvailabilityStatusForDate: (playerId, dateValue) =>
      deps.getMedicalPlayerAvailabilityStatusForDate?.({ id: playerId }, dateValue) || "",
    getTeamTrainingDateValues: deps.getTeamTrainingDateValues,
    medicalActualParticipationFallback: deps.medicalActualParticipationFallback,
  });

  squadRosterRuntimeController = createSquadRosterRuntimeController({
    getCurrentUser: deps.getCurrentPlatformUser,
    getTeam: (user) => deps.getPlatformTeamDisplayTeam(user, deps.getPlatformStructureState()),
    createMedicalSnapshotContext: (options) => squadMedicalStatusService.createPlayerProfileMedicalSnapshotContext(options),
    ensureMedicalState: deps.ensureMedicalState,
    ensurePlayerProfilesState,
    getMedicalSnapshot: (...args) => squadMedicalStatusService.getPlayerProfileMedicalSnapshot(...args),
    getPlayers: () => getProfilesState()?.players || [],
    getTemporaryPlayerProfiles: getAllTemporaryPlayerProfiles,
    getVisiblePlayerProfiles,
    isArchiveView,
    getWorkspace: () => ui.playerProfilesWorkspace,
    queueAgeHydration: queuePlayerProfileAgeHydration,
    renderRosterSections: renderSquadRosterSections,
    renderWorkspace: renderPlayerProfilesWorkspace,
    win,
  });

  function getVisiblePlayerProfiles() {
    const state = ensurePlayerProfilesState();
    const players = isArchiveView() ? selectArchivedPlayersForSeason(state.archivedPlayers || [], archiveSeasons.selected(), {
      changeLog: state.changeLog,
      records: getMedicalState()?.records,
    }) : state.players;
    return deps.playerProfileRosterUiSelectors.getVisibleProfiles(players, {
      query: deps.getPlayerProfilesSearchQuery(),
      roleGroupFilter: deps.getPlayerProfilesRoleGroupFilter(),
    });
  }

  function getAllTemporaryPlayerProfiles() {
    ensurePlayerProfilesState();
    return deps.playerProfileRosterUiSelectors.getTemporaryProfiles(getProfilesState().players);
  }

  function renderPlayerProfileStatusChip(statusKey, medicalSnapshot = null) {
    return deps.squadRosterRenderer.renderStatusChip(statusKey, medicalSnapshot);
  }

  function renderSquadRosterSections(visiblePlayers = [], summaries = {}) {
    return deps.squadRosterRenderer.renderRosterSections(visiblePlayers, {
      ...summaries,
      archivedView: isArchiveView(),
      archiveSeasonSelected: isArchiveView() && Boolean(archiveSeasons.selected()),
      availabilityRange: squadRosterRuntimeController.getAvailabilityRange(),
      idpStatuses: idpStatusFeed.getStatuses(),
    });
  }

  function renderPlayerProfilesRosterListOnly(renderOptions = {}) {
    return squadRosterRuntimeController?.renderListOnly(renderOptions);
  }

  runtimeImportService = createPlayerProfileRuntimeImportService({
    buildPlayerProfileImportFeedbackMessage: deps.buildPlayerProfileImportFeedbackMessage,
    buildPlayerProfileImportPlan: deps.buildPlayerProfileImportPlan,
    buildPlayerProfileImportPreviewMessage: deps.buildPlayerProfileImportPreviewMessage,
    canEditPlayerProfiles,
    cloneMedicalState: deps.cloneMedicalState,
    clonePlayerProfilesState,
    comparePlayerProfiles: deps.comparePlayerProfiles,
    ensureMedicalState: deps.ensureMedicalState,
    ensurePlayerProfilesState,
    FileReaderCtor: win.FileReader || (typeof FileReader !== "undefined" ? FileReader : null),
    getCurrentSquadActorLabel,
    getMedicalState,
    getNow,
    getPendingPlayerProfileImportPlan: () => pendingImportPlan,
    getPlayerProfileImportUndoHistoryState: () => importUndoHistory,
    getPlayerProfileImportUndoRelativeTimeLabel: deps.getPlayerProfileImportUndoRelativeTimeLabel,
    getPlayerProfileLastImportSnapshot: () => lastImportSnapshot,
    getPlayerProfilesState: getProfilesState,
    getRecentPlayerProfileChangeLog,
    normalizePlayerProfileRemovedIds: deps.normalizePlayerProfileRemovedIds,
    playerProfileImportUndoHistoryLimit: deps.playerProfileImportUndoHistoryLimit,
    recordPlayerProfileChange,
    renderPendingPlayerProfileImport: (plan, preview, canEdit) => deps.squadWorkspaceRenderer.renderPendingImport(plan, preview, canEdit),
    renderPlayerProfilesWorkspace,
    setMedicalState,
    setPendingPlayerProfileImportPlan: (nextPlan) => {
      pendingImportPlan = nextPlan;
    },
    setPlayerProfileImportUndoHistoryState: (nextHistory) => {
      importUndoHistory = nextHistory;
    },
    setPlayerProfileLastImportSnapshot: (nextSnapshot) => {
      lastImportSnapshot = nextSnapshot;
    },
    syncMedicalPlayersFromPlayerProfiles,
    writeMedicalState: deps.writeMedicalState,
    writePlayerProfilesState,
  });

  function renderPlayerProfilesWorkspace(message = "", renderOptions = {}) {
    if (!ui.playerProfilesWorkspace) {
      return;
    }
    if (shouldKeepFailedEdit(renderOptions)) return;
    const archivedView = isArchiveView();
    if (archivedView) void archiveSeasons.refresh({ force: !lastRenderedArchiveView });
    lastRenderedArchiveView = archivedView;
    const { generation: hydrationGeneration } = squadRosterRuntimeController.beginWorkspaceRender();
    ensurePlayerProfilesState();
    deps.ensureMedicalState();
    syncPlayerProfilesFromMedicalTrainingGuests({ medicalStateReady: true });
    const visiblePlayers = getVisiblePlayerProfiles();
    const selectedPlayer = getSelectedPlayerProfile();
    const archiveSeason = getSelectedArchiveSeason(selectedPlayer);
    const platformStructure = deps.getPlatformStructureState();
    const currentPlatformUser = deps.getCurrentPlatformUser();
    const squadTeam = deps.getPlatformTeamDisplayTeam(currentPlatformUser, platformStructure);
    const squadTeamName = squadTeam?.name || deps.getPlatformTeamDisplayName(currentPlatformUser, platformStructure);
    const canEdit = renderOptions.canEdit === true || (renderOptions.canEdit !== false && canEditPlayerProfiles());
    const newPlayerModalMarkup = deps.squadProfileSupportRenderer.renderNewPlayerModal(readPlayerProfileNewPlayerDraft());
    const medicalSnapshotContext = squadMedicalStatusService.createPlayerProfileMedicalSnapshotContext({
      medicalStateReady: true,
      includeTrainingAvailability: false,
    });
    const rosterSectionsMarkup = renderSquadRosterSections(visiblePlayers, {
      medicalStateReady: true,
      includeTrainingAvailability: false,
      medicalSnapshotContext,
    });
    ui.playerProfilesWorkspace.innerHTML = deps.squadWorkspaceRenderer.renderWorkspace({
      archivedView,
      archiveSeasons: archiveSeasons.snapshot(),
      availabilityRange: squadRosterRuntimeController.getAvailabilityRange(),
      canEdit,
      messageMarkup: message ? deps.renderPlayerProfilesWorkspaceMessage(message) : "",
      newPlayerModalMarkup: archivedView ? "" : newPlayerModalMarkup,
      pendingImportMarkup: archivedView ? "" : renderPendingPlayerProfileImport(),
      playerModalMarkup: deps.squadProfileSelectedRenderer.renderModal(selectedPlayer, historyFeed.snapshot(selectedPlayer?.id), archiveSeason),
      roleGroupFilter: deps.getPlayerProfilesRoleGroupFilter(),
      roleGroupOptionsMarkup: deps.squadProfileSupportRenderer.renderOptionSet(deps.playerProfileRoleGroupOptions, deps.getPlayerProfilesRoleGroupFilter()),
      rosterSectionsMarkup,
      searchQuery: deps.getPlayerProfilesSearchQuery(),
      teamLogoMarkup: deps.renderPlatformTeamLogoMark(squadTeam || { name: squadTeamName }, { teamName: squadTeamName }),
      teamName: squadTeamName,
    });
    const accountAccess = archivedView
      ? ui.playerProfilesWorkspace.querySelector("[data-squad-archived-account-access]")
      : null;
    deps.mountArchivedPlayerAccountAccess?.(accountAccess, selectedPlayer?.id, selectedPlayer?.name);
    mountAcademyHours(ui.playerProfilesWorkspace.querySelector("[data-squad-academy-hours]"), selectedPlayer?.id, getProfilesState());
    const historyPanel = ui.playerProfilesWorkspace.querySelector(".squad-profile-history");
    wireActivityHistoryControls(historyPanel);
    historyFeed.open(historyPanel ? selectedPlayer?.id : "", !selectedPlayer || deps.playerProfileCountsInSquad?.(selectedPlayer) !== false,
      Boolean(selectedPlayer?.archivedAt));
    const trainingHistory = ui.playerProfilesWorkspace.querySelector("[data-squad-training-history]");
    const wellness = ui.playerProfilesWorkspace.querySelector("[data-squad-wellness]");
    mountPlayerWellness(wellness, selectedPlayer?.archivedAt ? "" : selectedPlayer?.id);
    const performance = ui.playerProfilesWorkspace.querySelector("[data-squad-performance]");
    mountPlayerPerformance(performance, selectedPlayer?.id, selectedPlayer?.archivedAt, archiveSeason);
    if (trainingHistory && selectedPlayer) {
      trainingAvailabilityCard.bind(trainingHistory, JSON.stringify([getEditScope(), selectedPlayer.id]), selectedPlayer.id, archiveSeason);
    }
    queuePlayerProfileAgeHydration();
    if (!archivedView) {
      squadRosterRuntimeController.queueAvailabilityHydration(hydrationGeneration);
      void idpStatusFeed.refresh();
    }
    deps.onWorkspaceRendered?.();
  }

  runtimeMedicalSyncService = createPlayerProfileRuntimeMedicalSyncService({
    canViewPrivateMedicalDetails: deps.canViewPrivateMedicalDetails,
    commitMedicalClinicalState: deps.commitMedicalClinicalState,
    createDashboardId: deps.createDashboardId,
    ensureMedicalState: deps.ensureMedicalState,
    ensurePlayerProfilesState,
    getActiveMedicalPlayers: deps.getActiveMedicalPlayers,
    getCurrentMedicalActorId: deps.getCurrentMedicalActorId,
    getMedicalState,
    getNow,
    isMedicalItemArchived: deps.isMedicalItemArchived,
    normalizeMedicalInjuryPlan: deps.normalizeMedicalInjuryPlan,
    normalizeMedicalPlayer: deps.normalizeMedicalPlayer,
    normalizeMedicalRecord: deps.normalizeMedicalRecord,
    normalizePlayerProfileName: deps.normalizePlayerProfileName,
    normalizePlayerProfileRemovedIds: deps.normalizePlayerProfileRemovedIds,
    setMedicalState,
    upsertMedicalPlayers: deps.upsertMedicalPlayers,
    writeMedicalState: deps.writeMedicalState,
  });

  runtimeWriteService = createPlayerProfileRuntimeWriteService({
    archiveMedicalPlayersForRemovedPlayerProfile,
    comparePlayerProfiles: deps.comparePlayerProfiles,
    ensurePlayerProfilesState,
    formatPlayerProfileChangeValue: deps.formatPlayerProfileChangeValue,
    getNow,
    getPlayerProfileChangeDiffs: deps.getPlayerProfileChangeDiffs,
    getPlayerProfileRoleGroupForRole: deps.getPlayerProfileRoleGroupForRole,
    getPlayerProfilesState: getProfilesState,
    isCurrentPlatformUserAdmin: deps.isCurrentPlatformUserAdmin,
    normalizePlayerProfile: deps.normalizePlayerProfile,
    normalizePlayerProfileRemovedIds: deps.normalizePlayerProfileRemovedIds,
    normalizePlayerProfileRole: deps.normalizePlayerProfileRole,
    normalizePlayerProfileRosterType: deps.normalizePlayerProfileRosterType,
    playerProfileRoleGroupOptions: deps.playerProfileRoleGroupOptions,
    playerProfileCountsInSquad: deps.playerProfileCountsInSquad,
    playerProfileRosterTypeCountsInSquad: deps.playerProfileRosterTypeCountsInSquad,
    playerProfileRosterTypeOptions: deps.playerProfileRosterTypeOptions,
    playerProfileSquadStatusOptions: deps.playerProfileSquadStatusOptions,
    recordPlayerProfileChange,
    syncMedicalPlayersFromPlayerProfiles,
    validatePlayerProfileFormValues: deps.validatePlayerProfileFormValues,
    writePlayerProfilesState,
  });

  if (win) {
    win.footballSciencePlayerProfiles = {
      getState: () => clonePlayerProfilesState(ensurePlayerProfilesState()),
      getPlayersForSessionPlanner: deps.getSessionPlannerPlayerProfileContracts,
      getPlayerForSessionPlanner: deps.getSessionPlannerPlayerProfileContract,
      getDataFoundationPayload: deps.buildSquadDataFoundationPayload,
      getDataQualityReport: deps.buildSquadDataQualityReport,
      getSessionPlannerContractsV2: deps.buildSquadSessionPlannerContracts,
    };
  }

  function method(serviceRef, methodName, ...args) {
    return serviceRef?.[methodName]?.(...args);
  }

  function readPlayerProfileAgeCache(...args) { return method(runtimeStateService, "readPlayerProfileAgeCache", ...args); }
  function ensurePlayerProfileAgeCache(...args) { return method(runtimeStateService, "ensurePlayerProfileAgeCache", ...args); }
  function writePlayerProfileAgeCache(...args) { return method(runtimeStateService, "writePlayerProfileAgeCache", ...args); }
  function getPlayerProfileAgeCacheEntry(...args) { return method(runtimeStateService, "getPlayerProfileAgeCacheEntry", ...args); }
  function getCurrentSquadActorLabel(...args) { return method(runtimeStateService, "getCurrentSquadActorLabel", ...args); }
  function recordPlayerProfileChange(...args) { return method(runtimeStateService, "recordPlayerProfileChange", ...args); }
  function getPlayerProfileChangeLog(...args) { return method(runtimeStateService, "getPlayerProfileChangeLog", ...args); }
  function getRecentPlayerProfileChangeLog(...args) { return method(runtimeStateService, "getRecentPlayerProfileChangeLog", ...args); }
  function clonePlayerProfilesState(...args) { return method(runtimeStateService, "clonePlayerProfilesState", ...args); }
  function buildPlayerProfileFromMedicalTrainingGuest(...args) { return method(runtimeStateService, "buildPlayerProfileFromMedicalTrainingGuest", ...args); }
  function syncPlayerProfilesFromMedicalTrainingGuests(...args) { return method(runtimeStateService, "syncPlayerProfilesFromMedicalTrainingGuests", ...args); }
  function readPlayerProfilesState(...args) { return method(runtimeStateService, "readPlayerProfilesState", ...args); }
  function writePlayerProfilesState(...args) { return method(runtimeStateService, "writePlayerProfilesState", ...args); }
  function getPlayerProfileAgeHydrationCandidates(...args) { return method(runtimeStateService, "getPlayerProfileAgeHydrationCandidates", ...args); }
  function buildPlayerProfileAgeHydrationPayload(...args) { return method(runtimeStateService, "buildPlayerProfileAgeHydrationPayload", ...args); }
  function mergePlayerProfileAgeHydrationResult(...args) { return method(runtimeStateService, "mergePlayerProfileAgeHydrationResult", ...args); }
  function hydratePlayerProfileAgesOnce(...args) { return method(runtimeStateService, "hydratePlayerProfileAgesOnce", ...args); }
  function queuePlayerProfileAgeHydration(...args) { return method(runtimeStateService, "queuePlayerProfileAgeHydration", ...args); }
  function ensurePlayerProfilesState(...args) { return method(runtimeStateService, "ensurePlayerProfilesState", ...args); }
  function canEditPlayerProfiles(...args) { return method(runtimeStateService, "canEditPlayerProfiles", ...args); }
  function getPlayerProfilesAccessLabel(...args) { return method(runtimeStateService, "getPlayerProfilesAccessLabel", ...args); }
  function getSelectedPlayerProfile(...args) { return method(runtimeStateService, "getSelectedPlayerProfile", ...args); }
  function openPlayerProfileModal(...args) { return method(runtimeStateService, "openPlayerProfileModal", ...args); }
  function closePlayerProfileModal(...args) { return method(runtimeStateService, "closePlayerProfileModal", ...args); }
  function openPlayerProfileNewPlayerModal(...args) {
    resetNewPlayerDraft();
    return method(runtimeStateService, "openPlayerProfileNewPlayerModal", ...args);
  }
  function closePlayerProfileNewPlayerModal(...args) {
    resetNewPlayerDraft();
    return method(runtimeStateService, "closePlayerProfileNewPlayerModal", ...args);
  }
  function buildPlayerProfileImportFeedback(...args) { return method(runtimeImportService, "buildPlayerProfileImportFeedback", ...args); }
  function createPlayerProfileImportUndoSnapshot(...args) { return method(runtimeImportService, "createPlayerProfileImportUndoSnapshot", ...args); }
  function clearPlayerProfileImportUndoSnapshots(...args) { return method(runtimeImportService, "clearPlayerProfileImportUndoSnapshots", ...args); }
  function registerPlayerProfileImportUndoSnapshot(...args) { return method(runtimeImportService, "registerPlayerProfileImportUndoSnapshot", ...args); }
  function getPlayerProfileImportUndoHistory(...args) { return method(runtimeImportService, "getPlayerProfileImportUndoHistory", ...args); }
  function getPlayerProfileImportUndoState(...args) { return method(runtimeImportService, "getPlayerProfileImportUndoState", ...args); }
  function applyPlayerProfileImportUndo(...args) { return method(runtimeImportService, "applyPlayerProfileImportUndo", ...args); }
  function importSquadDataFoundationPayload(...args) { return method(runtimeImportService, "importSquadDataFoundationPayload", ...args); }
  function importSquadDataFoundationFile(...args) { return method(runtimeImportService, "importSquadDataFoundationFile", ...args); }
  function renderPendingPlayerProfileImport(...args) { return method(runtimeImportService, "renderPendingPlayerProfileImport", ...args); }
  function buildMedicalPlayerFromPlayerProfile(...args) { return method(runtimeMedicalSyncService, "buildMedicalPlayerFromPlayerProfile", ...args); }
  function syncMedicalPlayersFromPlayerProfiles(...args) { return method(runtimeMedicalSyncService, "syncMedicalPlayersFromPlayerProfiles", ...args); }
  function getMedicalPlayersMatchingPlayerProfile(...args) { return method(runtimeMedicalSyncService, "getMedicalPlayersMatchingPlayerProfile", ...args); }
  function getMedicalRemovedSquadPlayerIdSet(...args) { return method(runtimeMedicalSyncService, "getMedicalRemovedSquadPlayerIdSet", ...args); }
  function isMedicalPlayerRemovedFromSquad(...args) { return method(runtimeMedicalSyncService, "isMedicalPlayerRemovedFromSquad", ...args); }
  function archiveMedicalPlayersRemovedFromSquad(...args) { return method(runtimeMedicalSyncService, "archiveMedicalPlayersRemovedFromSquad", ...args); }
  function archiveMedicalPlayersForRemovedPlayerProfile(...args) { return method(runtimeMedicalSyncService, "archiveMedicalPlayersForRemovedPlayerProfile", ...args); }
  function addPlayerProfile(...args) { return method(runtimeWriteService, "addPlayerProfile", ...args); }
  function updatePlayerProfile(...args) { return method(runtimeWriteService, "updatePlayerProfile", ...args); }
  function removePlayerProfile(...args) { return method(runtimeWriteService, "removePlayerProfile", ...args); }
  function changePlayerArchive(...args) { return method(runtimeWriteService, "changePlayerArchive", ...args); }
  function getLatestManualMedicalLog(...args) { return method(squadMedicalStatusService, "getLatestManualMedicalLog", ...args); }
  function getPlayerProfileMedicalStatusOverride(...args) { return method(squadMedicalStatusService, "getPlayerProfileMedicalStatusOverride", ...args); }
  function getPlayerProfileEffectiveStatusFromSnapshot(...args) { return method(squadMedicalStatusService, "getPlayerProfileEffectiveStatusFromSnapshot", ...args); }
  function getPlayerProfileEffectiveStatus(...args) { return method(squadMedicalStatusService, "getPlayerProfileEffectiveStatus", ...args); }
  function getPlayerProfileMedicalSnapshot(...args) { return method(squadMedicalStatusService, "getPlayerProfileMedicalSnapshot", ...args); }

  return {
    addPlayerProfile,
    applyPlayerProfileImportUndo,
    archiveMedicalPlayersForRemovedPlayerProfile,
    archiveMedicalPlayersRemovedFromSquad,
    buildMedicalPlayerFromPlayerProfile,
    buildPlayerProfileFromMedicalTrainingGuest,
    buildPlayerProfileImportFeedback,
    buildPlayerProfileAgeHydrationPayload,
    canEditPlayerProfiles,
    clearPlayerProfileImportUndoSnapshots,
    clonePlayerProfilesState,
    closePlayerProfileModal,
    closePlayerProfileNewPlayerModal,
    createPlayerProfileImportUndoSnapshot,
    ensurePlayerProfileAgeCache,
    ensurePlayerProfilesState,
    flushPlayerProfileAutosave,
    getAllTemporaryPlayerProfiles,
    getCurrentSquadActorLabel,
    getLatestManualMedicalLog,
    getMedicalPlayersMatchingPlayerProfile,
    getMedicalRemovedSquadPlayerIdSet,
    getPendingPlayerProfileImportPlan: () => pendingImportPlan,
    getPlayerProfileAgeCacheEntry,
    getPlayerProfileAgeHydrationCandidates,
    getPlayerProfileChangeLog,
    getPlayerProfileEffectiveStatus,
    getPlayerProfileEffectiveStatusFromSnapshot,
    getPlayerProfileImportUndoHistory,
    getPlayerProfileImportUndoState,
    getPlayerProfileMedicalSnapshot,
    getPlayerProfileMedicalStatusOverride,
    getPlayerProfilesAccessLabel,
    getRecentPlayerProfileChangeLog,
    getSelectedPlayerProfile,
    getVisiblePlayerProfiles,
    getPlayerProfileFormSignature,
    hydratePlayerProfileAgesOnce,
    importSquadDataFoundationFile,
    importSquadDataFoundationPayload,
    isMedicalPlayerRemovedFromSquad,
    mergePlayerProfileAgeHydrationResult,
    openPlayerProfileModal,
    openPlayerProfileNewPlayerModal,
    queuePlayerProfileAgeHydration,
    queuePlayerProfileAutosave,
    readPlayerProfileAgeCache,
    readPlayerProfilesState,
    recordPlayerProfileChange,
    registerPlayerProfileImportUndoSnapshot,
    removePlayerProfile,
    changePlayerArchive,
    refreshArchivedPlayerSeasons,
    selectArchivedPlayerSeason,
    renderPendingPlayerProfileImport,
    renderPlayerProfileStatusChip,
    renderPlayerProfilesRosterListOnly,
    renderPlayerProfilesWorkspace,
    renderSquadRosterSections,
    savePlayerProfileEditForm,
    setPendingPlayerProfileImportPlan: (nextPlan) => { pendingImportPlan = nextPlan; },
    setPlayerProfileAutosaveLastSignature,
    syncMedicalPlayersFromPlayerProfiles,
    syncPlayerProfilesFromMedicalTrainingGuests,
    updatePlayerProfile,
    writePlayerProfileAgeCache,
    writePlayerProfilesState,
  };
}
