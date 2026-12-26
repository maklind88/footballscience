import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createSessionPlannerPlayerBoardTidyHelpers } from "./session-planner-player-board-tidy-helpers.mjs";
import { createSessionPlannerDateNavigation } from "./session-planner-date-navigation.mjs";
import { createSessionPlannerPlayerInsights } from "./session-planner-player-insights.mjs";
import { createSessionPlannerGoalkeeperActions } from "./session-planner-goalkeeper-actions.mjs";
import { createSessionPlannerWorkspaceBoards } from "./session-planner-workspace-boards.mjs";
import { createSessionPlannerPlayerSelection } from "./session-planner-player-selection.mjs";
import { createSessionPlannerCustomPlayers } from "./session-planner-custom-players.mjs";
import { createSessionPlannerPlayerLineups } from "./session-planner-player-lineups.mjs";
import { createSessionPlannerPlayerDrag } from "./session-planner-player-drag.mjs";
import { createSessionPlannerPrintActions } from "./session-planner-print-actions.mjs";
import { createSessionPlannerLibraryPanels } from "./session-planner-library-panels.mjs";
import { createSessionPlannerBlockActions } from "./session-planner-block-actions.mjs";
import { createSessionPlannerExerciseEdits } from "./session-planner-exercise-edits.mjs";
import { createSessionPlannerHistoryActions } from "./session-planner-history-actions.mjs";
import { createSessionPlannerWorkspaceView } from "./session-planner-workspace-view.mjs";

export { createSessionPlannerLeaderboardAwardAction } from "./session-planner-leaderboard-award.mjs";

export function createSessionPlannerWorkspaceController(deps = {}) {
  const {
    getMedicalSelectedDate = () => local.sessionPlannerState?.selectedDate, canEditSessionPlanner,
    canManageWarmUp = () => false, clamp, createSessionPlannerDefaultState, createSessionPlannerEmptySession,
    formatScheduleDateValue, getScheduleSessionEventForDate, medicalAvailabilitySelectors,
    parseScheduleDateValue, sessionPlannerMedicalAvailabilitySelectors, sessionPlannerVisualRenderer,
    sessionPlannerWorkspaceRenderer, syncSessionPlannerBoardHistoryBaseline, ui, win,
    writeSessionPlannerState, getLocalState, setLocalState,
  } = deps;
  const local = new Proxy({}, {
    get(_target, property) {
      return getLocalState?.()?.[property];
    },
    set(_target, property, value) {
      setLocalState?.({ [property]: value });
      return true;
    },
  });

  function confirmSessionPlannerAction(config = {}) {
    return confirmPlatformAction({
      eyebrow: "Session Planner",
      win,
      ...config,
    });
  }
  const { getTidiedPlayerBoardPositions } = createSessionPlannerPlayerBoardTidyHelpers({ clamp });

  function getSessionPlannerSelectedSession() {
    if (!local.sessionPlannerState) {
      local.sessionPlannerState = createSessionPlannerDefaultState();
    }
    return local.sessionPlannerState.sessions?.[local.sessionPlannerState.selectedDate] ??
      createSessionPlannerEmptySession(local.sessionPlannerState.selectedDate);
  }
  function ensureSessionPlannerSelectedSession() {
    if (!local.sessionPlannerState) {
      local.sessionPlannerState = createSessionPlannerDefaultState();
    }
    if (!local.sessionPlannerState.sessions) {
      local.sessionPlannerState.sessions = {};
    }
    if (!local.sessionPlannerState.sessions[local.sessionPlannerState.selectedDate]) {
      local.sessionPlannerState.sessions[local.sessionPlannerState.selectedDate] = createSessionPlannerEmptySession(
        local.sessionPlannerState.selectedDate
      );
    }
    return local.sessionPlannerState.sessions[local.sessionPlannerState.selectedDate];
  }
  function getSessionPlannerSelectedBlock() {
    const session = getSessionPlannerSelectedSession();
    return session.blocks.find((block) => block.id === session.selectedBlockId) ?? session.blocks[0] ?? null;
  }
  function syncSessionPlannerSelectedBlockHistoryBaselines() {
    const block = getSessionPlannerSelectedBlock();
    syncSessionPlannerBoardHistoryBaseline("tactical", block);
    syncSessionPlannerBoardHistoryBaseline("player", block);
  }
  function canEditWarmUp() {
    return canEditSessionPlanner() || canManageWarmUp();
  }
  function writeWarmUpBlock(block, fields = []) {
    return writeSessionPlannerState({ warmUp: { blockId: block.id, fields } });
  }

  function getSessionPlannerDateLabel(dateValue, options = {}) {
    return new Intl.DateTimeFormat("en-GB", options).format(parseScheduleDateValue(dateValue));
  }
  function syncSessionPlannerDateStripState(dateControls = ui.sessionPlannerWorkspace?.querySelector(".session-date-controls")) {
    const dateStrip = dateControls?.querySelector(".session-date-strip");
    if (!dateStrip || !local.sessionPlannerState) {
      return;
    }
    dateStrip.querySelectorAll("[data-session-date]").forEach((dateButton) => {
      const dateValue = dateButton.dataset.sessionDate;
      const isSelected = dateValue === local.sessionPlannerState.selectedDate;
      const hasSession =
        Boolean(local.sessionPlannerState.sessions?.[dateValue]?.blocks?.length) ||
        Boolean(getScheduleSessionEventForDate(dateValue));
      dateButton.classList.toggle("is-active", isSelected);
      dateButton.setAttribute("aria-pressed", String(isSelected));
      dateButton.classList.toggle("has-session", hasSession);
    });
  }
  function scrollSessionPlannerSelectedDateIntoView(options = {}) {
    const selectedDateButton = ui.sessionPlannerWorkspace?.querySelector(".session-date-pill.is-active");
    selectedDateButton?.scrollIntoView({
      behavior: options.behavior || "auto",
      block: "nearest",
      inline: "center",
    });
  }
  function getSessionPlannerTacticalEndpointCoordinates(element) {
    return sessionPlannerVisualRenderer.getTacticalEndpointCoordinates(element);
  }
  function renderSessionPlannerExerciseVisual(block, options = {}) {
    return sessionPlannerVisualRenderer.renderExerciseVisual(block, options);
  }
  function renderSessionPlannerActionIcon(name) {
    return sessionPlannerVisualRenderer.renderActionIcon(name);
  }
  function resizeSessionPlannerTextarea(textarea) {
    if (!textarea || textarea.tagName !== "TEXTAREA") {
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }
  function resizeSessionPlannerTextareas() {
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("textarea[data-session-field], textarea[data-session-gk-field]")
      .forEach((textarea) => resizeSessionPlannerTextarea(textarea));
  }
  const dateNavigation = createSessionPlannerDateNavigation({
    getStrip: () => ui.sessionPlannerWorkspace?.querySelector(".session-date-strip"),
    renderWeek: (weekDate) => sessionPlannerWorkspaceRenderer.renderDateStrip({
      weekDate,
      selectedDate: local.sessionPlannerState?.selectedDate,
      sessions: local.sessionPlannerState?.sessions,
      hasScheduledSession: getScheduleSessionEventForDate,
    }),
    parseDate: parseScheduleDateValue,
    formatDate: formatScheduleDateValue,
  });
  function scrollSessionPlannerDateStrip(direction) {
    dateNavigation.scroll(direction);
  }
  function jumpSessionPlannerToToday() {
    selectSessionPlannerDate(formatScheduleDateValue(new Date()));
  }
  function getMedicalAvailabilityItems(dateValue = getMedicalSelectedDate()) {
    return medicalAvailabilitySelectors.getMedicalAvailabilityItems(dateValue);
  }
  function getSessionPlannerAvailabilityItems(dateValue = getMedicalSelectedDate()) {
    return sessionPlannerMedicalAvailabilitySelectors.getAvailabilityItems(dateValue);
  }
  function getSessionPlannerMedicalAvailability(dateValue) {
    return sessionPlannerMedicalAvailabilitySelectors.getMedicalAvailability(dateValue);
  }
  const {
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
  } = createSessionPlannerPlayerInsights({
    deps, getSessionPlannerAvailabilityItems, getSessionPlannerSelectedBlock,
    getSessionPlannerSelectedSession, local,
  });
  const {
    changeSessionPlannerGoalkeeperRequirement, getGoalkeeperPlanningData, goalkeeperPlan, goalkeeperSelection,
    preselectSessionPlannerGoalkeepers, rememberSessionPlannerGoalkeeperSelection,
  } = createSessionPlannerGoalkeeperActions({
    confirmSessionPlannerAction, deps, ensureSessionPlannerSelectedSession,
    getSessionPlannerAvailabilityItems, getSessionPlannerPlayerBoardPlayers, getSessionPlannerSelectedBlock,
    getSessionPlannerSelectedSession, local,
    renderSessionPlannerWorkspace,
    resizeSessionPlannerTextarea,
  });
  const {
    addSessionPlannerTacticalFrame, commitSessionPlannerTacticalFrames, deleteSessionPlannerTacticalFrame,
    duplicateSessionPlannerTacticalFrame, ensureSessionPlannerTacticalFrames,
    getSessionPlannerTacticalActiveFrameId, getSessionPlannerTacticalFrames,
    persistSessionPlannerTacticalElements, readonlyPlaybackController, resetSessionPlannerTacticalAnimation,
    selectSessionPlannerTacticalFrame, sessionPlannerTacticalController,
    syncSessionPlannerTacticalActiveFrame, tacticalFramesController, tacticalPlaybackController,
    tacticalRosterController,
  } = createSessionPlannerWorkspaceBoards({
    confirmSessionPlannerAction, deps, getSessionPlannerPlayerBoardProfileState,
    getSessionPlannerSelectedBlock, getSessionPlannerTacticalEndpointCoordinates, local,
    renderSessionPlannerExerciseVisual,
    renderSessionPlannerWorkspace,
  });
  const {
    applySessionPlannerSelectionAssistant, clearSessionPlannerPlayerBoardSelectedColors,
    closeSessionPlannerPlayerBoardProfile, getSessionPlannerPlayerBoardSelectedColorIds,
    getSessionPlannerPlayerBoardVisiblePlayerIds, normalizeSessionPlannerPlayerBoardSelectedIds,
    openSessionPlannerPlayerBoardProfile, setSessionPlannerPlayerBoardOpen,
    setSessionPlannerPlayerBoardSelectedPlayers, syncSessionPlannerPlayerBoardSelection,
    syncSessionPlannerPlayerBoardSelectionUi, tidySelectedSessionPlannerPlayerBoardPlayers,
    toggleSessionPlannerPlayerBoardSelectedPlayer, updateSessionPlannerPlayerBoardSelectedColor,
  } = createSessionPlannerPlayerSelection({
    deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerPlayerBoardPosition,
    getSessionPlannerPlayerBoardReadableSpacing, getSessionPlannerSelectedBlock,
    getTidiedPlayerBoardPositions, goalkeeperSelection, local, preselectSessionPlannerGoalkeepers,
    renderSessionPlannerWorkspace,
  });
  const {
    closeSessionPlannerPlayerBoardCustomPersonEditor, getSessionPlannerPlayerBoardContextPosition,
    getSessionPlannerPlayerBoardCustomPersonKind, handleSessionPlannerPlayerBoardContextMenu,
    normalizeSessionPlannerPlayerBoardCustomPersonPromptValue,
    openSessionPlannerPlayerBoardCustomPersonEditor, removeSessionPlannerPlayerBoardCustomPerson,
    resetSessionPlannerPlayerBoardPositions, saveSessionPlannerPlayerBoardCustomPersonFromForm,
  } = createSessionPlannerCustomPlayers({
    confirmSessionPlannerAction, deps, getSessionPlannerPlayerBoardCustomPeople,
    getSessionPlannerSelectedBlock, isSessionPlannerPlayerBoardCustomPersonId, local,
    openSessionPlannerPlayerBoardProfile,
    renderSessionPlannerWorkspace,
    setSessionPlannerPlayerBoardSelectedPlayers,
  });
  const {
    applySessionPlannerPlayerBoardAutoSelect, applySessionPlannerPlayerBoardAutoTeamFormation,
    applySessionPlannerPlayerBoardFormation, copySessionPlannerPlayerBoardTeamsFromBlock,
    getSessionPlannerPlayerBoardAutoSelectFormation, getSessionPlannerPlayerBoardAutoTargetItems,
  } = createSessionPlannerPlayerLineups({
    deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerSelectedBlock,
    getSessionPlannerSelectedSession, goalkeeperSelection, local,
    normalizeSessionPlannerPlayerBoardSelectedIds,
    renderSessionPlannerWorkspace,
  });
  const {
    finishSessionPlannerPlayerBoardDrag, finishSessionPlannerPlayerBoardSelection,
    getSessionPlannerPlayerBoardEventPoint, getSessionPlannerPlayerBoardSelectionRect,
    startSessionPlannerPlayerBoardDrag, startSessionPlannerPlayerBoardSelection,
    syncSessionPlannerPlayerBoardSelectionBox, updateSessionPlannerPlayerBoardDrag,
    updateSessionPlannerPlayerBoardSelection,
  } = createSessionPlannerPlayerDrag({
    deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerPlayerBoardPositionById,
    getSessionPlannerSelectedBlock, local, normalizeSessionPlannerPlayerBoardSelectedIds,
    rememberSessionPlannerGoalkeeperSelection, setSessionPlannerPlayerBoardSelectedPlayers,
    toggleSessionPlannerPlayerBoardSelectedPlayer,
  });
  const {
    ensureSessionPlannerPrintPageStyle, prepareSessionPlannerPrintRoot, printSessionPlannerCurrentSession,
    removeSessionPlannerPrintRoot, setSessionPlannerPrintOverlayOpen, syncSessionPlannerPrintModeClass,
    updateSessionPlannerPrintPaper, updateSessionPlannerPrintSection,
  } = createSessionPlannerPrintActions({
    deps, goalkeeperPlan, local,
    renderSessionPlannerWorkspace,
  });
  const {
    canRemoveSessionPlannerLibraryExerciseFromSelectedFolder, closeSessionPlannerLibrary,
    openSessionPlannerWarmUpLibrary, saveSessionPlannerWarmUp, setSessionPlannerAddMenuOpen,
    setSessionPlannerLibraryOpen, setSessionPlannerTacticalboardOpen, setSessionPlannerVisualPreviewOpen,
  } = createSessionPlannerLibraryPanels({
    canEditWarmUp, confirmSessionPlannerAction, deps, getSessionPlannerSelectedBlock, local,
    readonlyPlaybackController,
    renderSessionPlannerWorkspace,
    sessionPlannerTacticalController, tacticalFramesController, tacticalPlaybackController, writeWarmUpBlock,
  });
  const {
    addSessionPlannerBlock, clearSessionPlannerBlockDragState, clearSessionPlannerLibraryDragState,
    deleteSessionPlannerBlock, finishSessionPlannerLibraryPointerDrag, getSessionPlannerBlockDropPlacement,
    moveSessionPlannerBlock, renumberSessionPlannerExerciseBlocks, reorderSessionPlannerBlock,
    selectSessionPlannerBlock, selectSessionPlannerDate, startSessionPlannerLibraryPointerDrag,
    updateSessionPlannerLibraryPointerDrag, updateSessionPlannerLibraryPointerDropTarget,
  } = createSessionPlannerBlockActions({
    canEditWarmUp, confirmSessionPlannerAction, deps, ensureSessionPlannerSelectedSession,
    getSessionPlannerSelectedBlock, getSessionPlannerSelectedSession, goalkeeperSelection, local,
    preselectSessionPlannerGoalkeepers,
    renderSessionPlannerWorkspace,
    setSessionPlannerLibraryOpen, syncSessionPlannerSelectedBlockHistoryBaselines, tacticalFramesController,
    tacticalPlaybackController, writeWarmUpBlock,
  });
  const {
    applySessionPlannerExercise, findSessionPlannerBlockById, handleSessionPlannerVisualUpload,
    normalizeSessionPlannerVisualUpload, syncSessionPlannerPostSessionNotesToLibrary,
    updateSelectedSessionPlannerBlockField,
  } = createSessionPlannerExerciseEdits({
    addSessionPlannerBlock, canEditWarmUp, confirmSessionPlannerAction, deps, getSessionPlannerSelectedBlock,
    getSessionPlannerSelectedSession, local,
    renderSessionPlannerWorkspace, writeWarmUpBlock,
  });
  const {
    formatSessionPlannerHistoryTime, getSessionPlannerHistoryActionLabel, getSessionPlannerHistoryActorLabel,
    getSessionPlannerHistoryPanelContext, loadSessionPlannerHistory,
    renderSessionPlannerCentralSyncConflictOverlay, resolveSessionPlannerCentralSyncConflict,
    restoreSessionPlannerHistoryEntry,
  } = createSessionPlannerHistoryActions({
    confirmSessionPlannerAction, deps, local,
    renderSessionPlannerWorkspace,
  });
  const view = createSessionPlannerWorkspaceView({
    confirmSessionPlannerAction, getSessionPlannerPlayerBoardProfileState, renderSessionPlannerExerciseVisual,
    canEditWarmUp, deps, getGoalkeeperPlanningData,
    getSessionPlannerDateLabel, getSessionPlannerHistoryPanelContext, getSessionPlannerSelectedBlock,
    getSessionPlannerSelectedSession, goalkeeperPlan, loadSessionPlannerHistory, local,
    readonlyPlaybackController, resizeSessionPlannerTextareas, syncSessionPlannerDateStripState,
    tacticalPlaybackController, tacticalRosterController,
  });

  function renderSessionPlannerWorkspace(options) {
    return view.renderSessionPlannerWorkspace(options);
  }

  return {
    getSessionPlannerSelectedSession,
    ensureSessionPlannerSelectedSession,
    getSessionPlannerSelectedBlock,
    selectSessionPlannerDate,
    selectSessionPlannerBlock,
    addSessionPlannerBlock,
    renumberSessionPlannerExerciseBlocks,
    changeSessionPlannerGoalkeeperRequirement,
    moveSessionPlannerBlock,
    reorderSessionPlannerBlock,
    getSessionPlannerBlockDropPlacement,
    clearSessionPlannerBlockDragState,
    clearSessionPlannerLibraryDragState,
    updateSessionPlannerLibraryPointerDropTarget,
    startSessionPlannerLibraryPointerDrag,
    updateSessionPlannerLibraryPointerDrag,
    finishSessionPlannerLibraryPointerDrag,
    deleteSessionPlannerBlock,
    setSessionPlannerLibraryOpen,
    openSessionPlannerWarmUpLibrary,
    saveSessionPlannerWarmUp,
    closeSessionPlannerLibrary,
    setSessionPlannerAddMenuOpen,
    setSessionPlannerVisualPreviewOpen,
    syncSessionPlannerPrintModeClass,
    setSessionPlannerPrintOverlayOpen,
    setSessionPlannerTacticalboardOpen,
    setSessionPlannerPlayerBoardOpen,
    openSessionPlannerPlayerBoardProfile,
    closeSessionPlannerPlayerBoardProfile,
    getSessionPlannerPlayerBoardVisiblePlayerIds,
    normalizeSessionPlannerPlayerBoardSelectedIds,
    setSessionPlannerPlayerBoardSelectedPlayers,
    toggleSessionPlannerPlayerBoardSelectedPlayer,
    syncSessionPlannerPlayerBoardSelectionUi,
    getSessionPlannerPlayerBoardSelectedColorIds,
    updateSessionPlannerPlayerBoardSelectedColor,
    clearSessionPlannerPlayerBoardSelectedColors,
    getSessionPlannerPlayerBoardContextPosition,
    normalizeSessionPlannerPlayerBoardCustomPersonPromptValue,
    getSessionPlannerPlayerBoardCustomPersonKind,
    removeSessionPlannerPlayerBoardCustomPerson,
    openSessionPlannerPlayerBoardCustomPersonEditor,
    closeSessionPlannerPlayerBoardCustomPersonEditor,
    saveSessionPlannerPlayerBoardCustomPersonFromForm,
    handleSessionPlannerPlayerBoardContextMenu,
    resetSessionPlannerPlayerBoardPositions,
    getSessionPlannerTacticalFrames,
    getSessionPlannerTacticalActiveFrameId,
    ensureSessionPlannerTacticalFrames,
    syncSessionPlannerTacticalActiveFrame,
    persistSessionPlannerTacticalElements,
    commitSessionPlannerTacticalFrames,
    addSessionPlannerTacticalFrame,
    selectSessionPlannerTacticalFrame,
    duplicateSessionPlannerTacticalFrame,
    deleteSessionPlannerTacticalFrame,
    resetSessionPlannerTacticalAnimation,
    ...sessionPlannerTacticalController,
    startSessionPlannerPlayerBoardDrag,
    updateSessionPlannerPlayerBoardDrag,
    finishSessionPlannerPlayerBoardDrag,
    getSessionPlannerPlayerBoardEventPoint,
    getSessionPlannerPlayerBoardSelectionRect,
    syncSessionPlannerPlayerBoardSelectionBox,
    startSessionPlannerPlayerBoardSelection,
    updateSessionPlannerPlayerBoardSelection,
    finishSessionPlannerPlayerBoardSelection,
    findSessionPlannerBlockById,
    normalizeSessionPlannerVisualUpload,
    handleSessionPlannerVisualUpload,
    syncSessionPlannerPostSessionNotesToLibrary,
    applySessionPlannerExercise,
    updateSelectedSessionPlannerBlockField,
    getSessionPlannerDateLabel,
    syncSessionPlannerDateStripState,
    scrollSessionPlannerSelectedDateIntoView,
    getSessionPlannerTacticalEndpointCoordinates,
    renderSessionPlannerExerciseVisual,
    renderSessionPlannerActionIcon,
    resizeSessionPlannerTextarea,
    resizeSessionPlannerTextareas,
    scrollSessionPlannerDateStrip,
    jumpSessionPlannerToToday,
    canRemoveSessionPlannerLibraryExerciseFromSelectedFolder,
    renderSessionPlannerCentralSyncConflictOverlay,
    resolveSessionPlannerCentralSyncConflict,
    getSessionPlannerBlockNumber,
    getSessionPlannerPlayerBoardRule,
    getSessionPlannerPlayerBoardProfileState,
    getSessionPlannerPlayerBoardProfileForPlayer,
    getSessionPlannerPlayerBoardProfileRoleFitMap,
    getSessionPlannerPlayerBoardFutureMinutesValue,
    getSessionPlannerPlayerBoardSyncedPlayer,
    getSessionPlannerPlayerBoardBridgeContract,
    getSessionPlannerPlayerBoardBridgeRoleLabel,
    getSessionPlannerPlayerBoardBridgeBestMatches,
    getSessionPlannerPlayerBoardBridgeSummary,
    applySessionPlannerSelectionAssistant,
    compareSessionPlannerPlayerBoardItems,
    isSessionPlannerPlayerVisibleForBoard,
    isSessionPlannerPlayerBoardCustomPersonId,
    getSessionPlannerPlayerBoardCustomPeople,
    getSessionPlannerPlayerBoardCustomPerson,
    createSessionPlannerPlayerBoardCustomItem,
    getSessionPlannerVideoBlocks,
    getSessionPlannerPlayerBoardPlayers,
    getSessionPlannerPlayerBoardSummary,
    getSessionPlannerPlayerBoardWarnings,
    syncSessionPlannerPlayerBoardSelection,
    getSessionPlannerPlayerBoardAutoTargetItems,
    getSessionPlannerPlayerBoardAutoSelectFormation,
    applySessionPlannerPlayerBoardAutoTeamFormation,
    applySessionPlannerPlayerBoardAutoSelect,
    applySessionPlannerPlayerBoardFormation,
    tidySelectedSessionPlannerPlayerBoardPlayers,
    getSessionPlannerPlayerBoardPosition,
    getSessionPlannerPlayerBoardPositionById,
    getSessionPlannerPlayerBoardReadableSpacing,
    getSessionPlannerReadablePlayerBoardPositions,
    copySessionPlannerPlayerBoardTeamsFromBlock,
    formatSessionPlannerHistoryTime,
    getSessionPlannerHistoryActorLabel,
    getSessionPlannerHistoryActionLabel,
    getSessionPlannerHistoryPanelContext,
    loadSessionPlannerHistory,
    restoreSessionPlannerHistoryEntry,
    getMedicalAvailabilityItems,
    getSessionPlannerAvailabilityItems,
    getSessionPlannerMedicalAvailability,
    updateSessionPlannerPrintPaper,
    updateSessionPlannerPrintSection,
    ensureSessionPlannerPrintPageStyle,
    removeSessionPlannerPrintRoot,
    prepareSessionPlannerPrintRoot,
    printSessionPlannerCurrentSession,
    renderSessionPlannerWorkspace,
  };
}
