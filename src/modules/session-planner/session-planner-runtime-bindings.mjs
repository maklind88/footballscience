import { bindSessionPlannerTacticalShortcutController, bindSessionPlannerWorkspaceKeydownController } from "./session-planner-shortcuts-controller.mjs";
import { bindSessionPlannerWorkspaceClickController } from "./session-planner-workspace-click-controller.mjs";
import { bindSessionPlannerWorkspaceDragPointerController } from "./session-planner-workspace-drag-pointer-controller.mjs";
import { bindSessionPlannerWorkspaceFormController } from "./session-planner-workspace-form-controller.mjs";
import { bindSessionPlannerWorkspaceInputChangeController } from "./session-planner-workspace-input-change-controller.mjs";
import { createSessionPlannerTextDraftStore } from "./session-planner-text-drafts.mjs";
import { refreshSessionPlannerWarmUpOverview } from "./session-planner-workspace-renderer.mjs";
import { shareTacticalBoardFrame } from "./session-planner-chat-share.mjs";

function getLocalState(localUiState = {}) {
  return localUiState.state && typeof localUiState.state === "object" ? localUiState.state : localUiState;
}

function setLocalStateValue(localUiState, key, value) {
  getLocalState(localUiState)[key] = value;
}

function callOptional(target, methodName, ...args) {
  const method = target?.[methodName];
  return typeof method === "function" ? method(...args) : undefined;
}

export function bindSessionPlannerRuntimeBindings(deps = {}) {
  const {
    canEditSessionPlanner = () => false,
    boardHistory = {},
    exerciseLibrary = {},
    exerciseLibraryActions = {},
    getMultiSelectOpenField = () => "",
    getDraftScope = () => "",
    getSelectedDate = () => "",
    localUiState = {},
    normalizers = {},
    openLeaderboardAward = () => false,
    periodizationBridge = {},
    runtimeDelegates = {},
    setMultiSelectOpenField = () => {},
    win = globalThis,
    workspaceElement = null,
  } = deps;
  const state = getLocalState(localUiState);
  const {
    cleanPlayerBoardFormationInput = (value) => value,
    normalizePlayerBoardAutoMode = (value) => value,
    normalizePlayerBoardFormationValue = (value) => value,
    normalizePlayerBoardTeamCount = (value) => value,
    normalizeTacticalColor = (value) => value,
    normalizeTacticalLineWidth = (value) => value,
  } = normalizers;

  const controllers = {};
  const textDraftStore = createSessionPlannerTextDraftStore({
    storage: win?.sessionStorage,
    getScope: getDraftScope,
    setTimeout: win?.setTimeout?.bind(win),
    clearTimeout: win?.clearTimeout?.bind(win),
  });

  controllers.click = bindSessionPlannerWorkspaceClickController({
    workspaceElement,
    getSuppressNextClick: () => state.sessionPlannerLibrarySuppressNextClick,
    setSuppressNextClick: (value) => setLocalStateValue(localUiState, "sessionPlannerLibrarySuppressNextClick", value),
    handlePeriodizationClick: (event) => callOptional(periodizationBridge, "handleClick", event),
    closeLibrary: runtimeDelegates.closeSessionPlannerLibrary,
    resolveLibrarySaveConflict: (action) => callOptional(exerciseLibraryActions, "resolveSaveConflict", action),
    resolveCentralSyncConflict: runtimeDelegates.resolveSessionPlannerCentralSyncConflict,
    setVisualPreviewOpen: runtimeDelegates.setSessionPlannerVisualPreviewOpen,
    setPrintOverlayOpen: runtimeDelegates.setSessionPlannerPrintOverlayOpen,
    openLeaderboardAward,
    printCurrentSession: runtimeDelegates.printSessionPlannerCurrentSession,
    setTacticalboardOpen: runtimeDelegates.setSessionPlannerTacticalboardOpen,
    shareTacticalBoard: (button) => shareTacticalBoardFrame(button, getDraftScope),
    updateTacticalPlayerNumber: runtimeDelegates.updateSessionPlannerTacticalPlayerNumber,
    closePlayerBoardProfile: runtimeDelegates.closeSessionPlannerPlayerBoardProfile,
    setPlayerBoardAssistantOpen: (open) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardAssistantOpen", open),
    setPlayerBoardSelectedPlayerId: (playerId) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardSelectedPlayerId", playerId),
    renderWorkspace: runtimeDelegates.renderSessionPlannerWorkspace,
    openPlayerBoardProfile: runtimeDelegates.openSessionPlannerPlayerBoardProfile,
    applySelectionAssistant: runtimeDelegates.applySessionPlannerSelectionAssistant,
    normalizePlayerBoardFormationValue,
    setPlayerBoardFormationInput: (formationInput) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardFormationInput", formationInput),
    applyPlayerBoardFormation: runtimeDelegates.applySessionPlannerPlayerBoardFormation,
    tidyPlayerBoardSelectedPlayers: runtimeDelegates.tidySelectedSessionPlannerPlayerBoardPlayers,
    updatePlayerBoardSelectedColor: runtimeDelegates.updateSessionPlannerPlayerBoardSelectedColor,
    resetPlayerBoardPositions: runtimeDelegates.resetSessionPlannerPlayerBoardPositions,
    clearPlayerBoardSelectedColors: runtimeDelegates.clearSessionPlannerPlayerBoardSelectedColors,
    closePlayerBoardCustomPersonEditor: runtimeDelegates.closeSessionPlannerPlayerBoardCustomPersonEditor,
    clearPlayerBoardCustomPersonEditor: () => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardCustomPersonEditor", null),
    removePlayerBoardCustomPerson: runtimeDelegates.removeSessionPlannerPlayerBoardCustomPerson,
    setPlayerBoardOpen: runtimeDelegates.setSessionPlannerPlayerBoardOpen,
    selectTacticalFrame: runtimeDelegates.selectSessionPlannerTacticalFrame,
    addTacticalFrame: runtimeDelegates.addSessionPlannerTacticalFrame,
    duplicateTacticalFrame: runtimeDelegates.duplicateSessionPlannerTacticalFrame,
    deleteTacticalFrame: runtimeDelegates.deleteSessionPlannerTacticalFrame,
    resetTacticalAnimation: runtimeDelegates.resetSessionPlannerTacticalAnimation,
    arrangeTacticalElements: runtimeDelegates.arrangeSelectedSessionPlannerTacticalElements,
    normalizeTacticalColor,
    getTacticalColor: () => state.sessionPlannerTacticalColor,
    setTacticalColor: (color) => setLocalStateValue(localUiState, "sessionPlannerTacticalColor", color),
    getSelectedTacticalElementIds: runtimeDelegates.getSessionPlannerTacticalSelectedElementIds,
    updateSelectedTacticalElement: runtimeDelegates.updateSelectedSessionPlannerTacticalElement,
    setTacticalTool: runtimeDelegates.setSessionPlannerTacticalTool,
    clearTacticalBoard: runtimeDelegates.clearSelectedSessionPlannerTacticalBoard,
    undoBoardHistory: boardHistory.undo,
    redoBoardHistory: boardHistory.redo,
    copySelectedTacticalElements: runtimeDelegates.copySelectedSessionPlannerTacticalElements,
    pasteTacticalClipboard: runtimeDelegates.pasteSessionPlannerTacticalClipboard,
    removeSelectedTacticalElement: runtimeDelegates.removeSelectedSessionPlannerTacticalElement,
    handleTacticalCanvasClick: runtimeDelegates.handleSessionPlannerTacticalCanvasClick,
    getHistoryOpen: () => state.sessionPlannerHistoryOpen,
    setHistoryOpen: (open) => setLocalStateValue(localUiState, "sessionPlannerHistoryOpen", open),
    getSelectedDate,
    loadHistory: runtimeDelegates.loadSessionPlannerHistory,
    restoreHistoryEntry: runtimeDelegates.restoreSessionPlannerHistoryEntry,
    setLibraryOpen: runtimeDelegates.setSessionPlannerLibraryOpen,
    openWarmUpLibrary: runtimeDelegates.openSessionPlannerWarmUpLibrary,
    saveWarmUp: () => {
      if (!runtimeDelegates.saveSessionPlannerWarmUp?.()) return;
      return callOptional(exerciseLibraryActions, "saveSelectedWarmUpTemplate");
    },
    selectLibraryFolder: exerciseLibrary.selectSessionPlannerLibraryFolder,
    archiveLibraryFolder: exerciseLibrary.archiveSessionPlannerExerciseLibraryFolder,
    startLibraryFolderEdit: exerciseLibrary.startSessionPlannerExerciseLibraryFolderEdit,
    cancelLibraryFolderEdit: exerciseLibrary.cancelSessionPlannerExerciseLibraryFolderEdit,
    restoreLibraryFolder: exerciseLibrary.restoreSessionPlannerExerciseLibraryFolder,
    saveSelectedExerciseToLibrary: () => callOptional(exerciseLibraryActions, "saveSelectedExercise"),
    getMultiSelectOpenField,
    setMultiSelectOpenField,
    refreshMultiSelectFields: exerciseLibrary.refreshSessionPlannerMultiSelectFields,
    toggleMultiSelectValue: exerciseLibrary.toggleSessionPlannerMultiSelectValue,
    clearMultiSelectValue: exerciseLibrary.clearSessionPlannerMultiSelectValue,
    jumpToToday: runtimeDelegates.jumpSessionPlannerToToday,
    scrollDateStrip: runtimeDelegates.scrollSessionPlannerDateStrip,
    selectDate: runtimeDelegates.selectSessionPlannerDate,
    changeGoalkeeperRequirement: runtimeDelegates.changeSessionPlannerGoalkeeperRequirement,
    moveBlock: runtimeDelegates.moveSessionPlannerBlock,
    deleteBlock: runtimeDelegates.deleteSessionPlannerBlock,
    selectBlock: runtimeDelegates.selectSessionPlannerBlock,
    getAddMenuOpen: () => state.sessionPlannerAddMenuOpen,
    setAddMenuOpen: runtimeDelegates.setSessionPlannerAddMenuOpen,
    addBlock: runtimeDelegates.addSessionPlannerBlock,
    applyExercise: runtimeDelegates.applySessionPlannerExercise,
    duplicateLibraryExercise: exerciseLibrary.duplicateSessionPlannerLibraryExercise,
    startLibraryExerciseView: exerciseLibrary.startSessionPlannerLibraryExerciseView,
    startLibraryExerciseEdit: exerciseLibrary.startSessionPlannerLibraryExerciseEdit,
    updateLibraryExerciseFromEdit: exerciseLibrary.updateSessionPlannerLibraryExerciseFromEdit,
    saveLibraryExerciseEditAsCopy: exerciseLibrary.saveSessionPlannerLibraryExerciseEditAsCopy,
    cancelLibraryExerciseEdit: exerciseLibrary.cancelSessionPlannerLibraryExerciseEdit,
    closeLibraryExerciseView: exerciseLibrary.closeSessionPlannerLibraryExerciseView,
    deleteLibraryExercise: (exerciseId) => callOptional(exerciseLibraryActions, "archiveExercise", exerciseId),
    restoreLibraryExercise: (exerciseId) => callOptional(exerciseLibraryActions, "restoreExercise", exerciseId),
    deleteArchivedExercise: (exerciseId) => callOptional(exerciseLibraryActions, "deleteArchivedExercise", exerciseId),
    removeExerciseFromLibraryFolder: exerciseLibrary.removeSessionPlannerExerciseFromLibraryFolder,
    toggleLibraryFilterOpen: exerciseLibrary.toggleSessionPlannerLibraryFilterOpen,
    toggleLibraryFilterValue: exerciseLibrary.toggleSessionPlannerLibraryFilterValue,
    clearLibraryFilter: exerciseLibrary.clearSessionPlannerLibraryFilter,
    resetLibrarySearchSettings: exerciseLibrary.resetSessionPlannerLibrarySearchSettings,
    updateLibraryArchiveView: exerciseLibrary.updateSessionPlannerLibraryArchiveView,
  });

  controllers.form = bindSessionPlannerWorkspaceFormController({
    workspaceElement,
    openPlayerBoardProfile: runtimeDelegates.openSessionPlannerPlayerBoardProfile,
    handleTacticalCanvasDoubleClick: runtimeDelegates.handleSessionPlannerTacticalCanvasDoubleClick,
    handlePlayerBoardContextMenu: runtimeDelegates.handleSessionPlannerPlayerBoardContextMenu,
    updateExerciseLibraryFolderFromForm: exerciseLibrary.updateSessionPlannerExerciseLibraryFolderFromForm,
    createExerciseLibraryFolderFromForm: exerciseLibrary.createSessionPlannerExerciseLibraryFolderFromForm,
    savePlayerBoardCustomPersonFromForm: runtimeDelegates.saveSessionPlannerPlayerBoardCustomPersonFromForm,
    normalizePlayerBoardTeamCount,
    normalizePlayerBoardAutoMode,
    normalizePlayerBoardFormationValue,
    setPlayerBoardTeamCount: (teamCount) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardTeamCount", teamCount),
    setPlayerBoardAutoMode: (autoMode) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardAutoMode", autoMode),
    setPlayerBoardFormationInput: (formationInput) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardFormationInput", formationInput),
    applyPlayerBoardAutoSelect: runtimeDelegates.applySessionPlannerPlayerBoardAutoSelect,
    copyPlayerBoardTeamsFromBlock: runtimeDelegates.copySessionPlannerPlayerBoardTeamsFromBlock,
    applyPlayerBoardFormation: runtimeDelegates.applySessionPlannerPlayerBoardFormation,
  });

  controllers.dragPointer = bindSessionPlannerWorkspaceDragPointerController({
    workspaceElement,
    win,
    canEditSessionPlanner,
    getDraggedLibraryExerciseId: () => state.sessionPlannerDraggedLibraryExerciseId,
    setDraggedLibraryExerciseId: (exerciseId) => setLocalStateValue(localUiState, "sessionPlannerDraggedLibraryExerciseId", exerciseId),
    getDraggedBlockId: () => state.sessionPlannerDraggedBlockId,
    setDraggedBlockId: (blockId) => setLocalStateValue(localUiState, "sessionPlannerDraggedBlockId", blockId),
    getBlockDropPlacement: runtimeDelegates.getSessionPlannerBlockDropPlacement,
    addExerciseToLibraryFolder: exerciseLibrary.addSessionPlannerExerciseToLibraryFolder,
    clearBlockDragState: runtimeDelegates.clearSessionPlannerBlockDragState,
    clearLibraryDragState: runtimeDelegates.clearSessionPlannerLibraryDragState,
    reorderBlock: runtimeDelegates.reorderSessionPlannerBlock,
    startLibraryPointerDrag: runtimeDelegates.startSessionPlannerLibraryPointerDrag,
    updateLibraryPointerDrag: runtimeDelegates.updateSessionPlannerLibraryPointerDrag,
    finishLibraryPointerDrag: runtimeDelegates.finishSessionPlannerLibraryPointerDrag,
    startPlayerBoardDrag: runtimeDelegates.startSessionPlannerPlayerBoardDrag,
    updatePlayerBoardDrag: runtimeDelegates.updateSessionPlannerPlayerBoardDrag,
    finishPlayerBoardDrag: runtimeDelegates.finishSessionPlannerPlayerBoardDrag,
    startPlayerBoardSelection: runtimeDelegates.startSessionPlannerPlayerBoardSelection,
    updatePlayerBoardSelection: runtimeDelegates.updateSessionPlannerPlayerBoardSelection,
    finishPlayerBoardSelection: runtimeDelegates.finishSessionPlannerPlayerBoardSelection,
    startTacticalDrag: runtimeDelegates.startSessionPlannerTacticalDrag,
    updateTacticalDrag: runtimeDelegates.updateSessionPlannerTacticalDrag,
    finishTacticalDrag: runtimeDelegates.finishSessionPlannerTacticalDrag,
  });

  controllers.inputChange = bindSessionPlannerWorkspaceInputChangeController({
    workspaceElement,
    selectTacticalFrame: runtimeDelegates.selectSessionPlannerTacticalFrame,
    cleanPlayerBoardFormationInput,
    setPlayerBoardFormationInput: (formationInput) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardFormationInput", formationInput),
    normalizeTacticalColor,
    getTacticalColor: () => state.sessionPlannerTacticalColor,
    setTacticalColor: (color) => setLocalStateValue(localUiState, "sessionPlannerTacticalColor", color),
    normalizeTacticalLineWidth,
    getTacticalLineWidth: () => state.sessionPlannerTacticalLineWidth,
    setTacticalLineWidth: (lineWidth) => setLocalStateValue(localUiState, "sessionPlannerTacticalLineWidth", lineWidth),
    getSelectedTacticalElementIds: runtimeDelegates.getSessionPlannerTacticalSelectedElementIds,
    getSelectedTacticalElements: runtimeDelegates.getSelectedSessionPlannerTacticalElements,
    isTacticalStrokeElement: runtimeDelegates.isSessionPlannerTacticalStrokeElement,
    updateSelectedTacticalElement: runtimeDelegates.updateSelectedSessionPlannerTacticalElement,
    updateTacticalLineStyle: runtimeDelegates.updateSessionPlannerTacticalLineStyle,
    handlePeriodizationInput: (event) => callOptional(periodizationBridge, "handleInput", event),
    handlePeriodizationChange: (event) => callOptional(periodizationBridge, "handleChange", event),
    handlePeriodizationFocusIn: (event) => callOptional(periodizationBridge, "handleFocusin", event),
    handlePeriodizationFocusOut: (event) => callOptional(periodizationBridge, "handleFocusout", event),
    updateLibrarySearch: exerciseLibrary.updateSessionPlannerLibrarySearch,
    updateSelectedBlockField: runtimeDelegates.updateSelectedSessionPlannerBlockField,
    refreshWarmUpOverview: () => refreshSessionPlannerWarmUpOverview(
      workspaceElement,
      runtimeDelegates.getSessionPlannerSelectedSession(),
      runtimeDelegates.getSessionPlannerSelectedBlock(),
    ),
    getSelectedBlock: runtimeDelegates.getSessionPlannerSelectedBlock,
    getSelectedDate,
    textDraftStore,
    win,
    resizeTextarea: runtimeDelegates.resizeSessionPlannerTextarea,
    updatePlayerBoardSelectedColor: runtimeDelegates.updateSessionPlannerPlayerBoardSelectedColor,
    normalizePlayerBoardTeamCount,
    setPlayerBoardTeamCount: (teamCount) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardTeamCount", teamCount),
    normalizePlayerBoardAutoMode,
    setPlayerBoardAutoMode: (autoMode) => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardAutoMode", autoMode),
    updatePrintPaper: runtimeDelegates.updateSessionPlannerPrintPaper,
    updatePrintSection: runtimeDelegates.updateSessionPlannerPrintSection,
    setTacticalPitchMode: runtimeDelegates.setSessionPlannerTacticalPitchMode,
    handleVisualUpload: runtimeDelegates.handleSessionPlannerVisualUpload,
    updateLibraryFilter: exerciseLibrary.updateSessionPlannerLibraryFilter,
    updateLibrarySortMode: exerciseLibrary.updateSessionPlannerLibrarySortMode,
    renderWorkspace: runtimeDelegates.renderSessionPlannerWorkspace,
  });

  controllers.tacticalShortcut = bindSessionPlannerTacticalShortcutController({
    clearPendingPoint: ({ clearSelection = false } = {}) => {
      state.sessionPlannerTacticalPendingPoint = null;
      state.sessionPlannerTacticalDraftLineState = null;
      if (clearSelection) {
        state.sessionPlannerTacticalSelectionState = null;
        callOptional(runtimeDelegates, "clearSessionPlannerTacticalSelection");
      }
      callOptional(runtimeDelegates, "refreshSessionPlannerTacticalboardCanvas");
    },
    copySelectedElements: runtimeDelegates.copySelectedSessionPlannerTacticalElements,
    getPendingPoint: () => state.sessionPlannerTacticalPendingPoint,
    getPlayerBadgeFromKeyboardEvent: deps.getPlayerBadgeFromKeyboardEvent || (() => ""),
    getSelectedElementIds: runtimeDelegates.getSessionPlannerTacticalSelectedElementIds,
    handleBoardKeyboardAction: runtimeDelegates.handleSessionPlannerTacticalKeyboardAction,
    hasClipboard: () => (state.sessionPlannerTacticalClipboard || []).length > 0,
    isTacticalboardOpen: () => state.sessionPlannerTacticalboardOpen,
    pasteClipboard: runtimeDelegates.pasteSessionPlannerTacticalClipboard,
    removeSelectedElement: runtimeDelegates.removeSelectedSessionPlannerTacticalElement,
    updateSelectedPlayerBadges: runtimeDelegates.updateSelectedSessionPlannerTacticalPlayerBadges,
    undoSelectedBoardAction: runtimeDelegates.undoSelectedSessionPlannerTacticalBoardAction,
    win,
  });

  win?.addEventListener?.("afterprint", runtimeDelegates.removeSessionPlannerPrintRoot || (() => {}));

  controllers.keydown = bindSessionPlannerWorkspaceKeydownController({
    workspaceElement,
    isPlayerBoardOpen: () => state.sessionPlannerPlayerBoardOpen,
    isPlayerBoardAssistantOpen: () => state.sessionPlannerPlayerBoardAssistantOpen,
    closePlayerBoardAssistant: () => setLocalStateValue(localUiState, "sessionPlannerPlayerBoardAssistantOpen", false),
    hasPlayerBoardProfile: () => Boolean(state.sessionPlannerPlayerBoardSelectedPlayerId),
    closePlayerBoardProfile: runtimeDelegates.closeSessionPlannerPlayerBoardProfile,
    selectAllPlayerBoardPlayers: () => {
      if (!canEditSessionPlanner() || state.sessionPlannerPlayerBoardCustomPersonEditor) return false;
      const playerIds = runtimeDelegates.getSessionPlannerPlayerBoardPlayers()
        .filter(({ player }) => player.playerBoardKind !== "staff")
        .map(({ player }) => player.id);
      runtimeDelegates.setSessionPlannerPlayerBoardSelectedPlayers(playerIds);
      return true;
    },
    setPlayerBoardOpen: runtimeDelegates.setSessionPlannerPlayerBoardOpen,
    isPrintOverlayOpen: () => state.sessionPlannerPrintOverlayOpen,
    setPrintOverlayOpen: runtimeDelegates.setSessionPlannerPrintOverlayOpen,
    isTacticalboardOpen: () => state.sessionPlannerTacticalboardOpen,
    redoBoardHistory: boardHistory.redo,
    undoBoardHistory: boardHistory.undo,
    hasTacticalPendingPoint: () => Boolean(state.sessionPlannerTacticalPendingPoint),
    clearTacticalPendingPoint: ({ clearSelectionState = false } = {}) => {
      state.sessionPlannerTacticalPendingPoint = null;
      state.sessionPlannerTacticalDraftLineState = null;
      if (clearSelectionState) {
        state.sessionPlannerTacticalSelectionState = null;
      }
    },
    clearTacticalSelection: runtimeDelegates.clearSessionPlannerTacticalSelection,
    refreshTacticalboardCanvas: runtimeDelegates.refreshSessionPlannerTacticalboardCanvas,
    getSelectedTacticalElementIds: runtimeDelegates.getSessionPlannerTacticalSelectedElementIds,
    removeSelectedTacticalElement: runtimeDelegates.removeSelectedSessionPlannerTacticalElement,
    handlePeriodizationKeydown: (event) => callOptional(periodizationBridge, "handleKeydown", event),
  });

  return controllers;
}
