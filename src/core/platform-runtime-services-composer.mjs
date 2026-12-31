import { createWorkspaceAccessRuntimeService } from "./workspace-access-runtime-service.mjs";
import { createWorkspaceDataRuntimeService } from "./workspace-data-runtime-service.mjs";
import { createWorkspaceModuleRuntimeController } from "./workspace-module-runtime-controller.mjs";
import { createScheduleWorkspaceController } from "../modules/schedule/schedule-controller.mjs";
import { createScheduleRuntimeSelectors } from "../modules/schedule/schedule-runtime-selectors.mjs";
import { configurePlatformConfirmIdentity } from "./platform-confirm-dialog.mjs";
import { createPlatformStructureRuntimeService } from "../modules/platform/platform-structure-runtime-service.mjs";
import { createNutritionRuntime } from "../modules/platform/nutrition-runtime.mjs";
import { createPerformanceSurfaceRuntime } from "../modules/performance/performance-surface-runtime.mjs";
import { createTransferRoomRuntime } from "../../transfer-room-runtime.js";
import { platformModules } from "./platform-contracts.mjs";

const leaderboardModuleContract = platformModules.find((moduleContract) => moduleContract.id === "leaderboard");

export function createPlatformRuntimeServices(deps = {}) {
  const {
    canCurrentUserEditWorkspace,
    canEditPeriodizationWorkspace,
    canEditScheduleWorkspace,
    canEditScoutingWorkspace,
    canEditSessionPlanner,
    canUserAccessTransferRoom,
    canUserEditTransferRoom,
    clonePeriodizationState,
    cloneScheduleState,
    cloneScoutingState,
    defaultHubState,
    defaultPeriodizationState,
    defaultScheduleState,
    defaultScoutingState,
    defaultWorkspaceAccess,
    defaultWorkspaceEditAccess,
    documentRef,
    ensurePeriodizationState,
    ensureScoutingState,
    escapeHtml,
    formatUserName,
    formatScheduleBlockSummary,
    formatScheduleBlockSummaryFromModule,
    formatScheduleDateValue,
    getCurrentPlatformUser,
    getHubState,
    getPeriodizationDay,
    getPeriodizationDayFromState,
    getPeriodizationDayScheduleLabel,
    getPeriodizationMatchDayLabel,
    getPlatformApiAccessToken,
    getPlatformAuthStore,
    getPlatformTeamLogoUrl,
    getPlatformUsers,
    getPlayerProfilesStateForGameplan,
    getScheduleDayWarningsFromModule,
    getScheduleMainEventFromModule,
    getScheduleStateForGameplan,
    getScoutingTeamName,
    getSessionPlannerState,
    getTransferRoomState,
    getUniqueScheduleEvents,
    getWorkspaceViewId,
    getSafeWorkspaceId,
    importedNccScheduleEvents,
    importedNccScheduleVersion,
    isDateValueInYear,
    isEditableKeyboardTarget,
    isPlatformAdminUser,
    isPlatformManagementUser,
    isPlatformStaffUser,
    isScheduleSessionEvent,
    isScheduleSessionEventFromModule,
    logEvent,
    mergeImportedScheduleEvents,
    normalizePeriodizationDay,
    normalizePlatformImageUrl,
    normalizePlatformRole,
    openPresentationMode,
    parseScheduleDateValue,
    periodizationFieldUpdatedAtKey,
    periodizationStorageKey,
    periodizationTrackedFields,
    periodizationYear,
    platformAssetVersion,
    platformDefaultClubId,
    platformDefaultClubShortName,
    platformDefaultTeamId,
    platformDefaultTeamName,
    platformDefaultRoles,
    platformDefaultTeamLevel,
    platformModuleLoader,
    platformStructureStorageKey,
    platformDefaultClubName,
    preserveScoutingTransientUiState,
    queueGameSimulatorControllersLoad,
    rawDataSafetySetItem,
    readPlayerProfilesState,
    readScheduleState,
    readSessionPlannerExerciseLibrary,
    readSessionPlannerExerciseLibraryFolders,
    readSessionPlannerState,
    renderPeriodizationWorkspace,
    renderSessionPlannerWorkspace,
    renderTransferRoomWorkspace,
    requiredWorkspaceAccess,
    scheduleStorageKey,
    scoutingCoreMetricOptions,
    scoutingPriorityOptions,
    scoutingShadowSlots,
    scoutingStatusOptions,
    scoutingStorageKey,
    scoutingTabs,
    selectPeriodizationDate,
    setActiveWorkspace,
    setPeriodizationState,
    setPlayerProfilesState,
    setScheduleState,
    setScoutingState,
    setSessionPlannerExerciseLibrary,
    setSessionPlannerState,
    setTransferRoomState,
    shouldDeferCentralizedAppStateReload,
    suppressCentralWrites,
    transferRoomStorageKey,
    ui,
    unsuppressCentralWrites,
    win,
    workspaceHubDefaultActiveWorkspaceId,
    workspaceHubStorageKey,
    workspaceLastActiveStorageKey,
    writeScheduleState,
    writeScoutingState,
    writeSessionPlannerState,
  } = deps;

  let transferRoomRuntime = null;

  const platformStructureRuntimeService = createPlatformStructureRuntimeService({
    window: win,
    storageKey: platformStructureStorageKey,
    defaultRoles: platformDefaultRoles,
    managementRoleSet: deps.platformManagementRoleSet,
    defaultClubId: platformDefaultClubId,
    defaultTeamId: platformDefaultTeamId,
    defaultClubName: platformDefaultClubName,
    defaultClubShortName: platformDefaultClubShortName,
    defaultTeamName: platformDefaultTeamName,
    defaultTeamLevel: platformDefaultTeamLevel,
    legacyValues: deps.legacyPlatformStructureValues,
    canonicalClubValues: deps.canonicalPlatformClubValues,
    canonicalTeamValues: deps.canonicalPlatformTeamValues,
    getPlatformTeamLogoUrl,
    getPlatformUsers,
    getCurrentPlatformUser,
    getPlatformAuthStore,
    normalizePlatformRole,
    getAssignableRolesForUser: deps.getAssignableRolesForUser,
    isPlatformAdminUser,
    isPlatformManagementUser,
    normalizePlatformImageUrl,
    logEvent,
  });

  function getCurrentClubIdentity() {
    const user = getCurrentPlatformUser?.();
    if (!user) return { teamName: "Football Science" };
    const structure = platformStructureRuntimeService.getPlatformStructureState();
    const team = platformStructureRuntimeService.getPlatformTeamDisplayTeam(user, structure);
    const club = structure.clubs.find((candidate) => candidate.id === team?.clubId);
    const teamLogoUrl = getPlatformTeamLogoUrl?.(team);
    const identity = teamLogoUrl ? team : club || team;
    const name = identity?.name || "";
    return {
      teamName: club?.name || team?.name || "Football Science",
      logoUrl: teamLogoUrl || getPlatformTeamLogoUrl?.(club),
      logoInitials: identity?.shortName || name.split(/\s+/).slice(0, 3).map((part) => part[0]).join(""),
      logoLabel: name ? `${name} logo` : "",
    };
  }

  configurePlatformConfirmIdentity(win, getCurrentClubIdentity);

  const nutritionRuntime = createNutritionRuntime({
    openWorkspace: () => setActiveWorkspace("nutrition"),
    root: ui.nutritionWorkspace, win, loader: platformModuleLoader, assetVersion: platformAssetVersion,
    getCurrentUser: getCurrentPlatformUser, getActiveTeam: platformStructureRuntimeService.getActivePlatformTeam,
    defaultTeamId: platformDefaultTeamId, getAuthToken: getPlatformApiAccessToken, getHubState,
    getSources() {
      const bridge = win.footballScienceCentralState;
      const scope = bridge?.getReadScope?.();
      const status = bridge?.getStatus?.();
      if (!scope || !bridge.isHydrated?.() || status?.lastFetchedScope !== scope) return {};
      // Use the server-backed rows. Schedule's editing clone drops participant,
      // cancellation and privacy flags, and can also synthesize missing dates.
      function read(id, key) {
        if (!status.metadata?.[key] || workspaceAccessRuntimeService.getSafeWorkspaceId(id) !== id) return null;
        const cached = bridge.getCachedValueInfo?.(key);
        if (!cached?.serverBacked || (cached.readScope && cached.readScope !== scope)) return null;
        try { return JSON.parse(cached.value); } catch { return null; }
      }
      return {
        schedule: read("schedule", scheduleStorageKey),
        periodization: read("periodization", periodizationStorageKey),
      };
    },
  });
  const workspaceAccessRuntimeService = createWorkspaceAccessRuntimeService({
    canAccessNutrition: nutritionRuntime.allowed,
    window: win,
    isAcademyRestricted: () => deps.getPlayerProfilesState?.()?.academyRestricted === true,
    defaultHubState,
    defaultWorkspaceAccess,
    defaultWorkspaceEditAccess,
    requiredWorkspaceAccess,
    defaultRoles: platformDefaultRoles,
    workspaceHubStorageKey,
    workspaceLastActiveStorageKey,
    defaultActiveWorkspaceId: workspaceHubDefaultActiveWorkspaceId,
    getHubState,
    getCurrentPlatformUser,
    normalizePlatformRole,
    isPlatformManagementUser,
    isPlatformStaffUser,
    canUserAccessTransferRoom,
    canUserEditTransferRoom,
    logEvent,
  });

  const workspaceDataRuntimeService = createWorkspaceDataRuntimeService({
    win,
    ui,
    periodizationFieldUpdatedAtKey,
    periodizationStorageKey,
    periodizationTrackedFields,
    periodizationYear,
    scheduleStorageKey,
    scoutingStorageKey,
    defaultPeriodizationState,
    defaultScheduleState,
    defaultScoutingState,
    importedNccScheduleEvents,
    importedNccScheduleVersion,
    canEditPeriodizationWorkspace,
    clonePeriodizationState,
    cloneScheduleState,
    cloneScoutingState,
    formatScheduleDateValue,
    getActiveWorkspaceId: () => getHubState()?.activeWorkspaceId,
    getCurrentPlatformUser,
    getPeriodizationDayFromState,
    getPeriodizationState: deps.getPeriodizationState,
    getPlayerProfilesState: deps.getPlayerProfilesState,
    getScheduleState: deps.getScheduleState,
    getScoutingState: deps.getScoutingState,
    getTransferRoomRuntime: () => transferRoomRuntime,
    getTransferRoomState,
    isDateValueInYear,
    logEvent,
    mergeImportedScheduleEvents,
    normalizePeriodizationDay,
    parseScheduleDateValue,
    preserveScoutingTransientUiState,
    rawDataSafetySetItem,
    readPlayerProfilesState,
    renderPeriodizationWorkspace,
    renderTransferRoomWorkspace,
    setPeriodizationState,
    setPlayerProfilesState,
    setScheduleState,
    setScoutingState,
    setTransferRoomState,
    shouldDeferCentralizedAppStateReload,
  });

  transferRoomRuntime = createTransferRoomRuntime({
    getRoomAccess: () => workspaceAccessRuntimeService.getExplicitWorkspaceLevel("transfer-room"),
    storageKey: transferRoomStorageKey,
    getCachedState: getTransferRoomState,
    setCachedState: setTransferRoomState,
    getPlatformStructureState: platformStructureRuntimeService.getPlatformStructureState,
    getPlatformTeamById: platformStructureRuntimeService.getPlatformTeamById,
    getUserTeamId: platformStructureRuntimeService.getUserTeamId,
    defaultTeam: {
      id: platformDefaultTeamId,
      clubId: platformDefaultClubId,
      name: platformDefaultTeamName,
      shortName: platformDefaultClubShortName,
    },
    getPlayerProfilesState: deps.getPlayerProfilesStateForTransferRoom,
    getScoutingState: deps.getScoutingStateForTransferRoom,
    ensureScoutingState,
    getCurrentUser: getCurrentPlatformUser,
    getUsers: getPlatformUsers,
    normalizeRole: normalizePlatformRole,
    getDefaultTeamAliases: () => [platformDefaultTeamId, platformDefaultTeamName, "team-ncc-first"],
    getActiveWorkspaceId: () => getHubState()?.activeWorkspaceId,
    getRoot: () => ui.transferRoomWorkspace,
    platformModuleLoader,
    getAssetVersion: () => platformAssetVersion,
    escapeHtml,
    rawDataSafetySetItem,
    suppressCentralWrites,
    unsuppressCentralWrites,
    setActiveWorkspace,
    loadScoutingWorkspaceModule: () => workspaceModuleRuntimeController.loadScoutingWorkspaceModule(),
    getScoutingWorkspaceContext: () => workspaceModuleRuntimeController.getScoutingWorkspaceContext(),
    logEvent,
  });

  function getExerciseLibraryForIdp() {
    if (!workspaceAccessRuntimeService.canCurrentUserAccessWorkspace({ id: "exercise-library" }) ||
        !workspaceAccessRuntimeService.canCurrentUserAccessWorkspace({ id: "session-planner" })) return [];
    let exerciseLibrary = deps.getSessionPlannerExerciseLibrary?.();
    if (!Array.isArray(exerciseLibrary)) {
      exerciseLibrary = readSessionPlannerExerciseLibrary();
      setSessionPlannerExerciseLibrary(exerciseLibrary);
    }
    return Array.isArray(exerciseLibrary)
      ? exerciseLibrary.filter((exercise) => !exercise?.archivedAt)
      : [];
  }

  function currentUserHasLeaderboardRole(roleListKey) {
    const role = normalizePlatformRole(getCurrentPlatformUser()?.role, "guest");
    return leaderboardModuleContract?.[roleListKey]?.includes(role) === true;
  }

  const hydrateSquadProfiles = () => {
    if (!deps.getPlayerProfilesState()) setPlayerProfilesState(readPlayerProfilesState());
  };
  const workspaceModuleRuntimeController = createWorkspaceModuleRuntimeController({
    setActiveWorkspace,
    ui,
    win,
    platformModuleLoader,
    getAssetVersion: () => platformAssetVersion,
    getUsers: getPlatformUsers,
    getCurrentUser: getCurrentPlatformUser,
    getActivePlatformTeam: platformStructureRuntimeService.getActivePlatformTeam,
    formatUserName,
    getPlatformTeamDisplayTeam: platformStructureRuntimeService.getPlatformTeamDisplayTeam,
    getPlatformTeamDisplayName: platformStructureRuntimeService.getPlatformTeamDisplayName,
    getPlatformTeamLogoUrl,
    getScheduleStateForGameplan,
    getScheduleStateForVideoAnalysis: () => deps.getScheduleState?.() || readScheduleState(),
    getTrainingPlanForVideo: deps.getTrainingPlanForVideo,
    getStartingXiForVideo: deps.getStartingXiForVideo,
    getPlayerProfilesStateForGameplan,
    openPresentationMode,
    getPlayerProfilesStateForVideoAnalysis: () => deps.getPlayerProfilesState?.() || readPlayerProfilesState(),
    getPlayerProfilesStateForIdp: () => deps.getPlayerProfilesState?.() || readPlayerProfilesState(),
    getPlayerProfilesStateForLeaderboard: () => deps.getPlayerProfilesState?.() || readPlayerProfilesState(),
    getExerciseLibraryForIdp,
    renderPlayerProfileScoutingSpider: deps.renderPlayerProfileScoutingSpider,
    canEditGameplan: () => canCurrentUserEditWorkspace("gameplan"),
    canDeleteGameplan: () => {
      if (!canCurrentUserEditWorkspace("gameplan")) return false;
      const user = getCurrentPlatformUser();
      return isPlatformManagementUser(user) || normalizePlatformRole(user?.role, "") === "coach";
    },
    canEditVideoAnalysis: () => canCurrentUserEditWorkspace("analysis-room"),
    canEditIdp: () => canCurrentUserEditWorkspace("idp"),
    canEditExerciseLibrary: () => canEditSessionPlanner() &&
      !["view", "none"].includes(workspaceAccessRuntimeService.getExplicitWorkspaceLevel("exercise-library")),
    canViewGameModel: () => workspaceAccessRuntimeService.canCurrentUserAccessWorkspace(
      workspaceAccessRuntimeService.getWorkspaceByIdFromPool("game-model"),
    ),
    canEditGameModel: () => canCurrentUserEditWorkspace("game-model"),
    canViewLeaderboard: () => Boolean(getCurrentPlatformUser()?.id) &&
      workspaceAccessRuntimeService.getExplicitWorkspaceLevel("leaderboard") !== "none",
    canEditLeaderboard: () => currentUserHasLeaderboardRole("editRoles") &&
      !["none", "view"].includes(workspaceAccessRuntimeService.getExplicitWorkspaceLevel("leaderboard")),
    getAuthToken: getPlatformApiAccessToken,
    getUserTeamId: platformStructureRuntimeService.getUserTeamId,
    suppressCentralWrites,
    unsuppressCentralWrites,
    escapeHtml,
    getScoutingTeamName,
    ensureScoutingState,
    writeScoutingState,
    canEditScouting: canEditScoutingWorkspace,
    canSendToTransferRoom: (...args) => !["view", "none"].includes(workspaceAccessRuntimeService.getExplicitWorkspaceLevel("transfer-room"))
      && canUserEditTransferRoom(...args),
    sendToTransferRoom: workspaceDataRuntimeService.addTransferRoomTargetFromScoutingSnapshot,
    scoutingTabs,
    scoutingShadowSlots,
    scoutingCoreMetricOptions,
    scoutingStatusOptions,
    scoutingPriorityOptions,
    transferRoomRuntime,
    getWorkspaceViewId,
    getSafeWorkspaceId,
    getHubState,
    workspaceHubDefaultActiveWorkspaceId,
    shouldDeferCentralizedAppStateReload,
    hydrateState: {
      schedule: () => {
        if (!deps.getScheduleState()) {
          setScheduleState(readScheduleState());
        }
      },
      periodization: () => {
        if (!deps.getPeriodizationState()) {
          setPeriodizationState(workspaceDataRuntimeService.readPeriodizationState());
        }
        if (!deps.getScheduleState()) {
          setScheduleState(readScheduleState());
        }
      },
      sessionPlanner: () => {
        if (!getSessionPlannerState()) {
          setSessionPlannerState(readSessionPlannerState());
        }
        if (!deps.getSessionPlannerExerciseLibrary()) {
          setSessionPlannerExerciseLibrary(readSessionPlannerExerciseLibrary());
        }
        if (!deps.getSessionPlannerExerciseLibraryFolders()) {
          deps.setSessionPlannerExerciseLibraryFolders(readSessionPlannerExerciseLibraryFolders());
        }
        if (!deps.getPeriodizationState()) {
          setPeriodizationState(workspaceDataRuntimeService.readPeriodizationState());
        }
        if (!deps.getMedicalState()) {
          deps.setMedicalState(deps.readMedicalState());
        }
      },
      medical: () => {
        if (!deps.getMedicalState()) {
          deps.setMedicalState(deps.readMedicalState());
        }
        if (!deps.getPlayerProfilesState()) {
          setPlayerProfilesState(readPlayerProfilesState());
        }
      },
      playerProfiles: () => {
        if (!deps.getPlayerProfilesState()) {
          setPlayerProfilesState(readPlayerProfilesState());
        }
        if (!deps.getMedicalState()) {
          deps.setMedicalState(deps.readMedicalState());
        }
      },
      academy: hydrateSquadProfiles,
      idp: hydrateSquadProfiles,
      transferRoom: () => {
        workspaceDataRuntimeService.syncTransferRoomLinkedState();
      },
      gameSimulator: () => {
        queueGameSimulatorControllersLoad();
      },
    },
  });

  const scheduleRuntimeSelectors = createScheduleRuntimeSelectors({
    ensurePeriodizationState,
    ensureScheduleState: () => {
      if (!deps.getScheduleState()) {
        setScheduleState(readScheduleState());
      }
      return deps.getScheduleState();
    },
    ensureSessionPlannerState: () => {
      if (!getSessionPlannerState()) {
        setSessionPlannerState(readSessionPlannerState());
      }
      return getSessionPlannerState();
    },
    formatBlockSummary: formatScheduleBlockSummaryFromModule,
    getDayWarnings: getScheduleDayWarningsFromModule,
    getMainEvent: getScheduleMainEventFromModule,
    getPeriodizationDay,
    getPeriodizationDayScheduleLabel,
    getPeriodizationMatchDayLabel,
    getScheduleState: deps.getScheduleState,
    getUniqueEvents: getUniqueScheduleEvents,
    isSessionEvent: isScheduleSessionEventFromModule,
    parseDateValue: parseScheduleDateValue,
  });

  const scheduleWorkspaceController = createScheduleWorkspaceController({
    getAuthToken: getPlatformApiAccessToken,
    getCurrentUser: getCurrentPlatformUser,
    ui,
    window: win,
    document: documentRef,
    rendererOptions: {
      escapeHtml,
      getPeriodizationDay,
      getPeriodizationDayScheduleLabel,
    },
    getState: deps.getScheduleState,
    ensureState: () => {
      if (!deps.getScheduleState()) {
        setScheduleState(readScheduleState());
      }
      return deps.getScheduleState();
    },
    writeState: writeScheduleState,
    canEdit: canEditScheduleWorkspace,
    canCreateSession: canEditSessionPlanner,
    getTeamIdentity: getCurrentClubIdentity,
    isActive: () => getHubState()?.activeWorkspaceId === "schedule",
    isEditableKeyboardTarget,
    prepareRender: () => {
      platformModuleLoader?.loadStylesheet?.("schedule", "src/modules/schedule/schedule.css", {
        id: "scheduleStylesheet",
        required: true,
      })?.catch?.(() => {
        logEvent?.("Schedule stylesheet could not load.");
      });
      ensurePeriodizationState();
      if (!getSessionPlannerState()) {
        setSessionPlannerState(readSessionPlannerState());
      }
    },
    formatBlockSummary: formatScheduleBlockSummary,
    getEventsForDate: scheduleRuntimeSelectors.getEventsForDate,
    getWeekSources: () => ({
      getSessionSnapshot: workspaceAccessRuntimeService.getWorkspaceById("session-planner")
        ? scheduleRuntimeSelectors.getSessionSnapshot : null,
      getMatchDay: workspaceAccessRuntimeService.getWorkspaceById("periodization")
        ? date => getPeriodizationMatchDayLabel(getPeriodizationDay(date)?.matchDay) : null,
    }),
    getSelectedDayContext: scheduleRuntimeSelectors.getSelectedDayContext,
    getSessionForDate: (dateValue) => getSessionPlannerState()?.sessions?.[dateValue] || null,
    getVisibleEvents: scheduleRuntimeSelectors.getVisibleEvents,
    getVisibleMonthEvents: scheduleRuntimeSelectors.getVisibleMonthEvents,
    isSessionEvent: isScheduleSessionEvent,
    getFormValues: deps.getPlatformFormValues,
    onOpenSessionDate: (dateValue, options = {}) => {
      if (!getSessionPlannerState()) {
        setSessionPlannerState(readSessionPlannerState());
      }
      const sessionPlannerState = getSessionPlannerState();
      if (!sessionPlannerState.sessions) {
        sessionPlannerState.sessions = {};
      }
      sessionPlannerState.selectedDate = dateValue;
      if (!sessionPlannerState.sessions[dateValue] && options.createSession && canEditSessionPlanner()) {
        sessionPlannerState.sessions[dateValue] = deps.createSessionPlannerEmptySession(dateValue);
      }
      writeSessionPlannerState();
      setActiveWorkspace("session-planner");
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    },
    onOpenPeriodizationDate: (dateValue) => {
      ensurePeriodizationState();
      selectPeriodizationDate(dateValue, true, "view");
      setActiveWorkspace("periodization");
      renderPeriodizationWorkspace();
    },
  });

  const performance = createPerformanceSurfaceRuntime({
    root: ui.performanceWorkspace, win, loader: platformModuleLoader, assetVersion: platformAssetVersion, escapeHtml,
    getAuth: getPlatformAuthStore, getUser: getCurrentPlatformUser, defaultTeamId: platformDefaultTeamId,
    getAuthToken: getPlatformApiAccessToken,
    getActiveWorkspace: () => getHubState()?.activeWorkspaceId,
    getWorkspace: workspaceAccessRuntimeService.getWorkspaceById,
    openSource: setActiveWorkspace,
    onOpenSourceDate: (id, date) => {
      if (id === "schedule") scheduleWorkspaceController.selectDate(date, { scrollIntoView: true });
      if (id === "periodization") selectPeriodizationDate(date, true, "view");
      if (id === "session-planner") deps.selectSessionPlannerDate(date);
      if (id === "medical-team") deps.setMedicalSelectedDate(date);
    },
    getToday: () => formatScheduleDateValue(new Date()),
    getTeam: platformStructureRuntimeService.getPlatformTeamDisplayTeam,
    getTeamName: platformStructureRuntimeService.getPlatformTeamDisplayName,
    getLogo: getPlatformTeamLogoUrl,
    getSchedule: () => deps.getScheduleState() || readScheduleState(),
    getUniqueEvents: getUniqueScheduleEvents,
    getPeriodizationDay: (date, hasSchedule) => {
      const saved = ensurePeriodizationState()?.days?.[date];
      const day = hasSchedule ? getPeriodizationDay(date) : saved || {};
      return {
        matchDay: getPeriodizationMatchDayLabel(day.matchDay),
        sessionType: day.sessionType,
        physicalLoad: saved?.physicalLoad || "",
        gpsReport: day.sessionGpsReportLink,
      };
    },
    getSessions: () => getSessionPlannerState() || readSessionPlannerState(),
    getSquad: () => deps.getPlayerProfilesState() || readPlayerProfilesState(),
    isTemporaryPlayer: deps.isTemporaryPlayerProfile,
    isTemporaryPlayerActive: deps.isPlayerProfileTemporaryActiveOnDate,
    getMedicalState: () => deps.getMedicalState() || deps.readMedicalState(),
    medicalRules: deps.performanceMedicalRules,
    getDrillLibrary: getExerciseLibraryForIdp,
  });

  return {
    platformStructureRuntimeService,
    scheduleRuntimeSelectors,
    scheduleWorkspaceController,
    transferRoomRuntime,
    workspaceAccessRuntimeService,
    workspaceDataRuntimeService,
    workspaceModuleRuntimeController,
    renderScheduleWorkspace: () => scheduleWorkspaceController.render(),
    renderPerformanceWorkspace: performance.render,
    nutritionRuntime,
  };
}
