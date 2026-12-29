import { getReadonlyTacticalView, renderReadonlyTacticalPlayback } from "./session-planner-readonly-playback-renderer.mjs";
import {
  createExerciseLibraryActions,
  createExerciseLibraryRenderer,
  createExerciseLibraryReviewHelpers,
  createExerciseLibraryRuntimeController,
  createExerciseLibraryRuntimeFacade,
  createExerciseLibrarySelectors,
  createExerciseLibraryStateAdapter,
  createExerciseLibraryUiStateBridge,
} from "../exercise-library/index.mjs";
import {
  configureSessionPlannerRuntimeAccessors,
} from "./session-planner-runtime-accessors.mjs";
import { createSessionPlannerBlockHelpers } from "./session-planner-block-helpers.mjs";
import { createSessionPlannerLocalUiState } from "./session-planner-local-ui-state.mjs";
import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { createSessionPlannerRuntimeDelegates } from "./session-planner-runtime-delegates.mjs";
import { createSessionPlannerRuntimeRenderers } from "./session-planner-runtime-renderers.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createSessionPlannerSessionFactory } from "./session-planner-session-factory.mjs";
import { createSessionPlannerTacticalHelpers } from "./session-planner-tactical-helpers.mjs";

export function createSessionPlannerAppRuntimeComposition(deps = {}) {
  let exerciseLibraryRuntime = null;
  let exerciseLibraryRenderer = null;
  let exerciseLibraryActions = null;
  let sessionPlannerMultiSelectOpenField = "";
  const sessionPlannerMultiSelectFields = new Set(["phase", "subPhase"]);
  const sessionPlannerLocalUiState = createSessionPlannerLocalUiState({
    printSectionOptions: deps.sessionPlannerPrintSectionOptions,
  });

  function getSessionPlannerMultiSelectOpenField() {
    return sessionPlannerMultiSelectOpenField;
  }

  function setSessionPlannerMultiSelectOpenField(field = "") {
    sessionPlannerMultiSelectOpenField = field;
  }

  const sessionPlannerRuntimeDelegates = createSessionPlannerRuntimeDelegates({
    getController: deps.getSessionPlannerWorkspaceController,
  });

  const sessionPlannerTacticalHelpers = createSessionPlannerTacticalHelpers({
    clamp: deps.clamp,
    getLineState: () => ({
      color: sessionPlannerLocalUiState.state.sessionPlannerTacticalColor,
      lineWidth: sessionPlannerLocalUiState.state.sessionPlannerTacticalLineWidth,
      lineStyle: sessionPlannerLocalUiState.state.sessionPlannerTacticalLineStyle,
    }),
    getSelectedBlock: deps.getSessionPlannerSelectedBlock,
    tacticalMaxFrames: deps.sessionPlannerTacticalMaxFrames,
    tacticalPitchModeKeys: deps.sessionPlannerTacticalPitchModeKeys,
    tacticalPitchModeOptions: deps.sessionPlannerTacticalPitchModeOptions,
  });

  const {
    cloneTacticalElement: cloneSessionPlannerTacticalElement,
    createLineElement: createSessionPlannerLineElement,
    createStableId: createSessionPlannerStableId,
    getDefaultTacticalColor,
    getDefaultTacticalLineStyle,
    getTacticalCurveControlPoint: getSessionPlannerTacticalCurveControlPoint,
    getTacticalDefaultCurveControlPoint: getSessionPlannerTacticalDefaultCurveControlPoint,
    getTacticalPitchDimensionsForBlock: getSessionPlannerTacticalPitchDimensionsForBlock,
    getTacticalPitchModeOption: getSessionPlannerTacticalPitchModeOption,
    getTacticalRenderStrokeWidth: getSessionPlannerTacticalRenderStrokeWidth,
    getTacticalStrokeDasharray,
    getTacticalPlayerBadgeFromKeyboardEvent: getSessionPlannerTacticalPlayerBadgeFromKeyboardEvent,
    isTacticalGoalType: isSessionPlannerTacticalGoalType,
    isTacticalPlayerType: isSessionPlannerTacticalPlayerType,
    normalizeTacticalActiveFrameId: normalizeSessionPlannerTacticalActiveFrameId,
    normalizeTacticalColor,
    normalizeTacticalFrames: normalizeSessionPlannerTacticalFrames,
    normalizeTacticalLineWidth,
    normalizeTacticalPitchMode: normalizeSessionPlannerTacticalPitchMode,
    normalizeTacticalPlayerBadge: normalizeSessionPlannerTacticalPlayerBadge,
    normalizeTacticalRotation,
  } = sessionPlannerTacticalHelpers;

  function normalizeSessionPlannerPlayerBoardPositions(source = {}) {
    return normalizeSessionPlannerPlayerBoardPositionsFromModule(source);
  }

  function normalizeSessionPlannerPlayerBoardColors(source = {}) {
    return normalizeSessionPlannerPlayerBoardColorsFromModule(source);
  }

  function normalizeSessionPlannerPlayerBoardCustomPeople(source = []) {
    return normalizeSessionPlannerPlayerBoardCustomPeopleFromModule(source);
  }

  const sessionPlannerBlockHelpers = createSessionPlannerBlockHelpers({
    blockFieldUpdatedAtKey: deps.sessionPlannerBlockFieldUpdatedAtKey,
    blockMergeFields: deps.sessionPlannerBlockMergeFields,
    blockMergeFieldSet: deps.sessionPlannerBlockMergeFieldSet,
    clamp: deps.clamp,
    cloneTacticalElement: cloneSessionPlannerTacticalElement,
    createStableId: createSessionPlannerStableId,
    formatMultiValue: (...args) => formatSessionPlannerMultiValue(...args),
    getCurrentUserId: () => (typeof deps.getCurrentPlatformUser === "function" ? deps.getCurrentPlatformUser()?.id || "" : ""),
    normalizePlayerBoardColors: normalizeSessionPlannerPlayerBoardColors,
    normalizePlayerBoardCustomPeople: normalizeSessionPlannerPlayerBoardCustomPeople,
    normalizePlayerBoardPositions: normalizeSessionPlannerPlayerBoardPositions,
    normalizeTacticalActiveFrameId: normalizeSessionPlannerTacticalActiveFrameId,
    normalizeTacticalFrames: normalizeSessionPlannerTacticalFrames,
    normalizeTacticalPitchMode: normalizeSessionPlannerTacticalPitchMode,
  });

  const {
    createBlock: createSessionPlannerBlock,
    createReviewNoteId: createSessionPlannerReviewNoteId,
    getLibraryNow: getSessionPlannerLibraryNow,
    getLibraryUserId: getSessionPlannerLibraryUserId,
    normalizeBlockFieldMeta: normalizeSessionPlannerBlockFieldMeta,
    normalizeReviewNote: normalizeSessionPlannerExerciseReviewNote,
    normalizeReviewNotes: normalizeSessionPlannerExerciseReviewNotes,
    normalizeTimestamp: normalizeSessionPlannerTimestamp,
    parseTimestampMs: parseSessionPlannerTimestampMs,
  } = sessionPlannerBlockHelpers;

  const exerciseLibrarySelectors = createExerciseLibrarySelectors({
    normalizeTimestamp: normalizeSessionPlannerTimestamp,
    sortOptions: deps.sessionPlannerLibrarySortOptions,
  });
  const exerciseLibraryStateAdapter = createExerciseLibraryStateAdapter({
    createBlock: (source) => {
      const exercise = createSessionPlannerBlock(source);
      delete exercise.goalkeeperRequirement;
      delete exercise[deps.sessionPlannerBlockFieldUpdatedAtKey || "fieldUpdatedAt"].goalkeeperRequirement;
      return exercise;
    },
    createStableId: createSessionPlannerStableId,
    normalizeTimestamp: normalizeSessionPlannerTimestamp,
    getNow: getSessionPlannerLibraryNow,
    getUserId: getSessionPlannerLibraryUserId,
    normalizeMultiValue: (...args) => normalizeSessionPlannerMultiValue(...args),
    formatMultiValue: (...args) => formatSessionPlannerMultiValue(...args),
    clamp: deps.clamp,
    normalizeTacticalPitchMode: normalizeSessionPlannerTacticalPitchMode,
    normalizeReviewNotes: normalizeSessionPlannerExerciseReviewNotes,
    cloneTacticalElement: cloneSessionPlannerTacticalElement,
    normalizeTacticalFrames: normalizeSessionPlannerTacticalFrames,
    normalizeTacticalActiveFrameId: normalizeSessionPlannerTacticalActiveFrameId,
    normalizePlayerBoardPositions: normalizeSessionPlannerPlayerBoardPositions,
    normalizePlayerBoardColors: normalizeSessionPlannerPlayerBoardColors,
    normalizePlayerBoardCustomPeople: normalizeSessionPlannerPlayerBoardCustomPeople,
    versionLimit: deps.sessionPlannerExerciseLibraryVersionLimit,
  });
  const exerciseLibraryUiStateBridge = createExerciseLibraryUiStateBridge({
    getLocalState: () => sessionPlannerLocalUiState.state,
    applyLocalPatch: (patch) => sessionPlannerLocalUiState.applyPatch(patch),
  });
  const { getUiState: getExerciseLibraryUiState, setUiState: setExerciseLibraryUiState } = exerciseLibraryUiStateBridge;

  exerciseLibraryRuntime = createExerciseLibraryRuntimeController({
    stateAdapter: exerciseLibraryStateAdapter,
    selectors: exerciseLibrarySelectors,
    getActions: () => exerciseLibraryActions,
    getRenderer: () => exerciseLibraryRenderer,
    getUi: () => deps.ui,
    getUiState: getExerciseLibraryUiState,
    setUiState: setExerciseLibraryUiState,
    getExerciseLibrary: deps.getSessionPlannerExerciseLibraryState,
    setExerciseLibrary: deps.setSessionPlannerExerciseLibrary,
    getExerciseFolders: deps.getSessionPlannerExerciseLibraryFoldersState,
    setExerciseFolders: deps.setSessionPlannerExerciseLibraryFolders,
    win: deps.win,
    logEvent: deps.logEvent,
    saveDataSafetySnapshot: deps.saveDataSafetySnapshot,
    openDataSafetyDatabase: deps.openDataSafetyDatabase,
    dataSafetySnapshotStoreName: deps.dataSafetySnapshotStoreName,
    exerciseLibraryStorageKey: deps.sessionPlannerExerciseLibraryStorageKey,
    exerciseLibraryBackupStorageKey: deps.sessionPlannerExerciseLibraryBackupStorageKey,
    exerciseLibraryFoldersStorageKey: deps.sessionPlannerExerciseLibraryFoldersStorageKey,
    exerciseLibraryFoldersBackupStorageKey: deps.sessionPlannerExerciseLibraryFoldersBackupStorageKey,
    defaultExerciseLibrary: deps.sessionPlannerDefaultExerciseLibrary,
    getActiveWorkspaceId: () => deps.getHubState()?.activeWorkspaceId,
    renderWorkspace: deps.renderSessionPlannerWorkspace,
    showToast: deps.showSessionPlannerToast,
    getLibraryUserId: getSessionPlannerLibraryUserId,
    periodizationOptionLibrary: deps.periodizationOptionLibrary,
    getSelectedBlock: deps.getSessionPlannerSelectedBlock,
    updateSelectedBlockField: deps.updateSelectedSessionPlannerBlockField,
    getReviewNotes: (...args) => getSessionPlannerExerciseReviewNotes(...args),
    canEdit: deps.canEditExerciseLibrary ?? deps.canEditSessionPlanner,
    canManageWarmUp: deps.canManageWarmUp,
    isWarmUpBlock: isSessionPlannerWarmUpBlock,
    sessionPlannerMultiSelectFields,
    setMultiSelectOpenField: setSessionPlannerMultiSelectOpenField,
    sessionPlannerRenderer: {
      renderMultiSelectField: (...args) => sessionPlannerRenderer.renderMultiSelectField(...args),
    },
  });

  const exerciseLibraryRuntimeFacade = createExerciseLibraryRuntimeFacade({ getRuntime: () => exerciseLibraryRuntime });
  const {
    createSessionPlannerLibraryExercise,
    cloneSessionPlannerLibraryExercise,
    normalizeSessionPlannerLibraryVersions,
    createSessionPlannerLibraryVersionSnapshot,
    appendSessionPlannerLibraryVersion,
    isSessionPlannerLibraryExerciseArchived,
    getSessionPlannerActiveExerciseLibrary,
    getSessionPlannerLibraryArchiveCounts,
    writeSessionPlannerExerciseLibraryToStorage,
    readSessionPlannerExerciseLibrary,
    getSessionPlannerExerciseLibrary,
    normalizeSessionPlannerLibraryFolderVisibility,
    normalizeSessionPlannerLibraryFolderExerciseIds,
    createSessionPlannerLibraryFolder,
    isSessionPlannerLibraryFolderArchived,
    writeSessionPlannerExerciseLibraryFoldersToStorage,
    readSessionPlannerExerciseLibraryFolders,
    getSessionPlannerExerciseLibraryFolders,
    normalizeSessionPlannerMultiValue,
    formatSessionPlannerMultiValue,
    normalizeSessionPlannerLibraryTags,
    getSessionPlannerMultiValueSummary,
    getSessionPlannerLibraryFilterValues,
    getSessionPlannerVisibleLibraryFolders,
    getSessionPlannerArchivedLibraryFolders,
    getSessionPlannerLibraryFolderById,
    getSessionPlannerLibraryFolderCount,
    getSessionPlannerLibraryFolderName,
    getUniqueSessionPlannerLibraryFolderName,
    getSessionPlannerLibraryOptionValues,
    normalizeSessionPlannerLibrarySortMode,
    getFilteredSessionPlannerExerciseLibrary,
    renderSessionPlannerLibraryResults,
    getSessionPlannerLibraryExerciseById,
    getSessionPlannerLibraryEditExercise,
    getSessionPlannerLibraryViewExercise,
    getSessionPlannerLibraryExerciseEditFields,
    normalizeSessionPlannerLibraryTitle,
  } = exerciseLibraryRuntimeFacade;

  const exerciseLibraryReviewHelpers = createExerciseLibraryReviewHelpers({
    cloneTacticalElement: cloneSessionPlannerTacticalElement,
    createLibraryExercise: createSessionPlannerLibraryExercise,
    createReviewNoteId: createSessionPlannerReviewNoteId,
    createStableId: createSessionPlannerStableId,
    getExerciseById: getSessionPlannerLibraryExerciseById,
    getLibraryUserId: getSessionPlannerLibraryUserId,
    getNow: getSessionPlannerLibraryNow,
    getSelectedDate: () => deps.getSessionPlannerState()?.selectedDate || "",
    normalizePlayerBoardColors: normalizeSessionPlannerPlayerBoardColors,
    normalizePlayerBoardCustomPeople: normalizeSessionPlannerPlayerBoardCustomPeople,
    normalizePlayerBoardPositions: normalizeSessionPlannerPlayerBoardPositions,
    normalizeReviewNote: normalizeSessionPlannerExerciseReviewNote,
    normalizeReviewNotes: normalizeSessionPlannerExerciseReviewNotes,
    normalizeTacticalActiveFrameId: normalizeSessionPlannerTacticalActiveFrameId,
    normalizeTacticalFrames: normalizeSessionPlannerTacticalFrames,
    normalizeTacticalPitchMode: normalizeSessionPlannerTacticalPitchMode,
  });
  const {
    buildLibraryExerciseFromBlock: buildSessionPlannerLibraryExerciseFromBlock,
    getExerciseReviewNotes: getSessionPlannerExerciseReviewNotes,
    getExerciseReviewNotesForBlock: getSessionPlannerExerciseReviewNotesForBlock,
  } = exerciseLibraryReviewHelpers;

  const sessionPlannerSessionFactory = createSessionPlannerSessionFactory({
    createBlock: createSessionPlannerBlock,
    defaultExerciseLibrary: deps.sessionPlannerDefaultExerciseLibrary,
    formatDateValue: deps.formatScheduleDateValue,
    getActiveExerciseLibrary: getSessionPlannerActiveExerciseLibrary,
    getPeriodizationOverride: (dateValue) => {
      if (!dateValue) return {};
      if (!deps.getPeriodizationState()) {
        deps.setPeriodizationState(deps.readPeriodizationState());
      }
      return deps.getPeriodizationState()?.days?.[dateValue] ?? {};
    },
    getScheduleEventsForDate: deps.getScheduleEventsForDate,
    getScheduleMainEvent: deps.getScheduleMainEvent,
    isScheduleSessionEvent: deps.isScheduleSessionEvent,
  });

  exerciseLibraryRenderer = createExerciseLibraryRenderer({
    renderPlayback(exercise) {
      if (!exercise.tacticalFrames?.some((frame) => frame.elements?.some((item) => item.label === "Training area"))) return "";
      return renderReadonlyTacticalPlayback(exercise, sessionPlannerRuntimeDelegates.renderSessionPlannerExerciseVisual);
    },
    renderThumbnail(exercise) {
      const view = getReadonlyTacticalView(exercise);
      if (view.visualImage || !view.tacticalElements.length) return "";
      return sessionPlannerRuntimeDelegates.renderSessionPlannerExerciseVisual({
        ...view, id: `library-${view.id}`,
      });
    },
    escapeHtml: deps.escapeHtml,
    normalizeTimestamp: normalizeSessionPlannerTimestamp,
    normalizeTags: normalizeSessionPlannerLibraryTags,
    normalizeFolderExerciseIds: normalizeSessionPlannerLibraryFolderExerciseIds,
    getReviewNotes: getSessionPlannerExerciseReviewNotes,
    getMultiValueSummary: getSessionPlannerMultiValueSummary,
    canEdit: deps.canEditExerciseLibrary ?? deps.canEditSessionPlanner,
    sortOptions: deps.sessionPlannerLibrarySortOptions,
    getState: () => ({
      isOpen: sessionPlannerLocalUiState.state.sessionPlannerLibraryOpen && deps.canViewExerciseLibrary?.() !== false,
      isWarmUpLibrary: sessionPlannerLocalUiState.state.sessionPlannerWarmUpLibraryOpen,
      canManageWarmUp: deps.canManageWarmUp?.() === true,
      archiveView: sessionPlannerLocalUiState.state.sessionPlannerLibraryArchiveView,
      editingFolderId: sessionPlannerLocalUiState.state.sessionPlannerLibraryEditingFolderId,
      filterOpen: sessionPlannerLocalUiState.state.sessionPlannerLibraryFilterOpen,
      searchQuery: sessionPlannerLocalUiState.state.sessionPlannerLibrarySearchQuery,
      selectedFolderId: sessionPlannerLocalUiState.state.sessionPlannerLibrarySelectedFolderId,
      sortMode: sessionPlannerLocalUiState.state.sessionPlannerLibrarySortMode,
      pendingSave: sessionPlannerLocalUiState.state.sessionPlannerPendingLibrarySave,
      getFilterValues: getSessionPlannerLibraryFilterValues,
      getArchiveCounts: getSessionPlannerLibraryArchiveCounts,
      normalizeSortMode: normalizeSessionPlannerLibrarySortMode,
      getFolderName: getSessionPlannerLibraryFolderName,
      getFolderCount: getSessionPlannerLibraryFolderCount,
      getVisibleFolders: getSessionPlannerVisibleLibraryFolders,
      getArchivedFolders: getSessionPlannerArchivedLibraryFolders,
      getCurrentUserId: getSessionPlannerLibraryUserId,
      isFolderArchived: isSessionPlannerLibraryFolderArchived,
      isExerciseArchived: isSessionPlannerLibraryExerciseArchived,
      canRemoveFromSelectedFolder: deps.canRemoveSessionPlannerLibraryExerciseFromSelectedFolder,
      getSelectedFolder: () => getSessionPlannerLibraryFolderById(sessionPlannerLocalUiState.state.sessionPlannerLibrarySelectedFolderId),
      getFilteredExercises: getFilteredSessionPlannerExerciseLibrary,
      getEditExercise: getSessionPlannerLibraryEditExercise,
      getViewExercise: getSessionPlannerLibraryViewExercise,
      getOptionValues: getSessionPlannerLibraryOptionValues,
    }),
  });

  exerciseLibraryActions = createExerciseLibraryActions({
    canEdit: deps.canEditExerciseLibrary ?? deps.canEditSessionPlanner,
    getScope: () => deps.win?.footballScienceCentralState?.getReadScope?.() || "",
    canManageWarmUp: deps.canManageWarmUp,
    isWarmUpBlock: isSessionPlannerWarmUpBlock,
    confirm: (config) => confirmPlatformAction({ win: deps.win, ...config }),
    showToast: deps.showSessionPlannerToast,
    renderWorkspace: deps.renderSessionPlannerWorkspace,
    renderResults: renderSessionPlannerLibraryResults,
    getNow: getSessionPlannerLibraryNow,
    getUserId: getSessionPlannerLibraryUserId,
    createStableId: createSessionPlannerStableId,
    createFolder: createSessionPlannerLibraryFolder,
    normalizeFolderVisibility: normalizeSessionPlannerLibraryFolderVisibility,
    normalizeFolderExerciseIds: normalizeSessionPlannerLibraryFolderExerciseIds,
    isFolderArchived: isSessionPlannerLibraryFolderArchived,
    isExerciseArchived: isSessionPlannerLibraryExerciseArchived,
    normalizeTitle: normalizeSessionPlannerLibraryTitle,
    normalizeMultiValue: normalizeSessionPlannerMultiValue,
    formatMultiValue: formatSessionPlannerMultiValue,
    normalizeTags: normalizeSessionPlannerLibraryTags,
    clamp: deps.clamp,
    cloneExercise: cloneSessionPlannerLibraryExercise,
    createVersionSnapshot: createSessionPlannerLibraryVersionSnapshot,
    appendVersion: appendSessionPlannerLibraryVersion,
    normalizeVersions: normalizeSessionPlannerLibraryVersions,
    getExercises: getSessionPlannerExerciseLibrary,
    setExercises: deps.setSessionPlannerExerciseLibrary,
    writeExercises: writeSessionPlannerExerciseLibraryToStorage,
    getFolders: getSessionPlannerExerciseLibraryFolders,
    setFolders: deps.setSessionPlannerExerciseLibraryFolders,
    writeFolders: writeSessionPlannerExerciseLibraryFoldersToStorage,
    getExerciseById: getSessionPlannerLibraryExerciseById,
    getFolderById: getSessionPlannerLibraryFolderById,
    getUniqueFolderName: getUniqueSessionPlannerLibraryFolderName,
    getEditFields: getSessionPlannerLibraryExerciseEditFields,
    syncSelectedBlockFields: deps.syncSelectedSessionPlannerBlockFieldsFromDom,
    getSelectedBlock: deps.getSessionPlannerSelectedBlock,
    buildExerciseFromBlock: buildSessionPlannerLibraryExerciseFromBlock,
    getUiState: getExerciseLibraryUiState,
    setUiState: setExerciseLibraryUiState,
  });

  const sessionPlannerRuntimeRenderers = createSessionPlannerRuntimeRenderers({
    ...deps.runtimeRendererDeps,
    getScheduleSessionEventForDate: sessionPlannerSessionFactory.getScheduleSessionEventForDate,
    getScheduledSessionTitleForDate: sessionPlannerSessionFactory.getScheduledSessionTitleForDate,
    clearSessionPlannerTacticalNumberPickerElementId: () => {
      sessionPlannerLocalUiState.state.sessionPlannerTacticalNumberPickerElementId = "";
    },
    cloneSessionPlannerTacticalElement,
    createSessionPlannerLineElement,
    createSessionPlannerStableId,
    exerciseLibraryRenderer,
    getDefaultTacticalColor,
    getDefaultTacticalLineStyle,
    getSessionPlannerExerciseReviewNotesForBlock,
    getSessionPlannerMultiSelectOpenField,
    getSessionPlannerPlayerBoardFormationInput: () => sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardFormationInput,
    getSessionPlannerPlayerBoardState: () => ({
      playerBoardOpen: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardOpen,
      selectedPlayerIds: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardSelectedPlayerIds,
      formationInput: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardFormationInput,
      teamCount: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardTeamCount,
      autoMode: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardAutoMode,
      assistantOpen: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardAssistantOpen,
      customPersonEditor: sessionPlannerLocalUiState.state.sessionPlannerPlayerBoardCustomPersonEditor,
      selectedDate: deps.getSessionPlannerState()?.selectedDate || "",
    }),
    getSessionPlannerPrintState: () => ({
      printOverlayOpen: sessionPlannerLocalUiState.state.sessionPlannerPrintOverlayOpen,
      printPaper: sessionPlannerLocalUiState.state.sessionPlannerPrintPaper,
      printSections: sessionPlannerLocalUiState.state.sessionPlannerPrintSections,
      selectedDate: deps.getSessionPlannerState()?.selectedDate || "",
    }),
    getSessionPlannerState: () => deps.getSessionPlannerState() || {},
    getSessionPlannerTacticalCurveControlPoint,
    getSessionPlannerTacticalDefaultCurveControlPoint,
    getSessionPlannerTacticalNumberPickerElementId: () => sessionPlannerLocalUiState.state.sessionPlannerTacticalNumberPickerElementId,
    getSessionPlannerTacticalPitchDimensionsForBlock,
    getSessionPlannerTacticalPitchModeOption,
    getSessionPlannerTacticalRenderStrokeWidth,
    getSessionPlannerVisualState: () => ({
      visualPreviewOpen: sessionPlannerLocalUiState.state.sessionPlannerVisualPreviewOpen,
      tacticalboardOpen: sessionPlannerLocalUiState.state.sessionPlannerTacticalboardOpen,
      tool: sessionPlannerLocalUiState.state.sessionPlannerTacticalTool,
      color: sessionPlannerLocalUiState.state.sessionPlannerTacticalColor,
      lineWidth: sessionPlannerLocalUiState.state.sessionPlannerTacticalLineWidth,
      lineStyle: sessionPlannerLocalUiState.state.sessionPlannerTacticalLineStyle,
      pendingPoint: sessionPlannerLocalUiState.state.sessionPlannerTacticalPendingPoint,
      selectedElementId: sessionPlannerLocalUiState.state.sessionPlannerTacticalSelectedElementId,
      draftLineState: sessionPlannerLocalUiState.state.sessionPlannerTacticalDraftLineState,
      freehandState: sessionPlannerLocalUiState.state.sessionPlannerTacticalFreehandState,
    }),
    getTacticalStrokeDasharray,
    isSessionPlannerTacticalGoalType,
    isSessionPlannerTacticalPlayerType,
    normalizeSessionPlannerMultiValue,
    normalizeSessionPlannerTacticalPitchMode,
    normalizeSessionPlannerTacticalPlayerBadge,
    normalizeSessionPlannerTimestamp,
    normalizeTacticalColor,
    normalizeTacticalRotation,
    sessionPlannerMultiSelectFields,
    sessionPlannerPlayerBoardAutoModeOptions: deps.sessionPlannerPlayerBoardAutoModeOptions,
    sessionPlannerPlayerBoardMaxTeamCount: deps.sessionPlannerPlayerBoardMaxTeamCount,
  });

  const {
    formatMedicalDateLabel,
    normalizeMedicalOperationsTab,
    normalizeMedicalPlayerModalTab,
    renderMedicalMetric,
    renderMedicalPlayerAvatar,
    renderMedicalSquadAvailabilityBadge,
    renderMedicalTemporaryPlayerBadge,
    normalizePlayerBoardColors: normalizeSessionPlannerPlayerBoardColorsFromModule,
    normalizePlayerBoardCustomPeople: normalizeSessionPlannerPlayerBoardCustomPeopleFromModule,
    normalizePlayerBoardPositions: normalizeSessionPlannerPlayerBoardPositionsFromModule,
    cleanFormationInput: cleanSessionPlannerPlayerBoardFormationInput,
    normalizeAutoMode: normalizeSessionPlannerPlayerBoardAutoMode,
    normalizeFormationValue: normalizeSessionPlannerPlayerBoardFormationValue,
    normalizeTeamCount: normalizeSessionPlannerPlayerBoardTeamCount,
    sessionPlannerRenderer,
  } = sessionPlannerRuntimeRenderers;

  function configureRuntimeAccessors(sources = {}) {
    configureSessionPlannerRuntimeAccessors(() => ({
      runtimeDelegates: sessionPlannerRuntimeDelegates,
      toastController: sources.getSessionPlannerToastController(),
      exerciseLibraryActions,
      sessionFactory: sessionPlannerSessionFactory,
      stateMergeHelpers: sources.getSessionPlannerStateMergeHelpers(),
      runtimeStateService: sources.getSessionPlannerRuntimeStateService(),
      getDefaultDateValue: () => deps.formatScheduleDateValue(new Date()),
    }));
  }

  return {
    cleanSessionPlannerPlayerBoardFormationInput,
    configureRuntimeAccessors,
    createSessionPlannerBlock,
    createSessionPlannerLibraryExercise,
    exerciseLibraryActions,
    exerciseLibraryReviewHelpers,
    exerciseLibraryRuntimeFacade,
    formatMedicalDateLabel,
    formatSessionPlannerMultiValue,
    getSessionPlannerMultiSelectOpenField,
    getSessionPlannerTacticalPlayerBadgeFromKeyboardEvent,
    normalizeMedicalOperationsTab,
    normalizeMedicalPlayerModalTab,
    normalizeSessionPlannerBlockFieldMeta,
    normalizeSessionPlannerPlayerBoardAutoMode,
    normalizeSessionPlannerPlayerBoardFormationValue,
    normalizeSessionPlannerPlayerBoardTeamCount,
    normalizeTacticalColor,
    normalizeTacticalLineWidth,
    parseSessionPlannerTimestampMs,
    readSessionPlannerExerciseLibrary,
    readSessionPlannerExerciseLibraryFolders,
    renderMedicalMetric,
    renderMedicalPlayerAvatar,
    renderMedicalSquadAvailabilityBadge,
    renderMedicalTemporaryPlayerBadge,
    sessionPlannerBlockHelpers,
    sessionPlannerLocalUiState,
    sessionPlannerMultiSelectFields,
    sessionPlannerRuntimeDelegates,
    sessionPlannerRuntimeRenderers,
    sessionPlannerSessionFactory,
    sessionPlannerTacticalHelpers,
    setSessionPlannerMultiSelectOpenField,
  };
}
