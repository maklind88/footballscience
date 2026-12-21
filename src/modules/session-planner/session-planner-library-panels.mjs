import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";

export function createSessionPlannerLibraryPanels({
  canEditWarmUp, confirmSessionPlannerAction, deps, getSessionPlannerSelectedBlock, local,
  readonlyPlaybackController, renderSessionPlannerWorkspace, sessionPlannerTacticalController,
  tacticalFramesController, tacticalPlaybackController, writeWarmUpBlock,
}) {
  const {
    hasSessionPlannerLibraryExerciseEditChanges, canEditSessionPlanner, syncWarmUpFieldsFromDom = () => {},
    getSessionPlannerLibraryEditExercise, getSessionPlannerLibraryFolderById,
    isSessionPlannerLibraryExerciseArchived, isSessionPlannerLibraryFolderArchived,
    normalizeSessionPlannerLibraryFolderExerciseIds, syncSessionPlannerBoardHistoryBaseline,
  } = deps;

  function setSessionPlannerLibraryOpen(isOpen, { warmUp = false, render = true } = {}) {
    local.sessionPlannerLibraryOpen = Boolean(isOpen);
    local.sessionPlannerWarmUpLibraryOpen = Boolean(isOpen && warmUp);
    if (local.sessionPlannerLibraryOpen) {
      local.sessionPlannerAddMenuOpen = false;
      local.sessionPlannerPlayerBoardOpen = false;
      local.sessionPlannerPrintOverlayOpen = false;
    } else {
      local.sessionPlannerLibraryFilterOpen = "";
      local.sessionPlannerLibraryEditExerciseId = "";
      local.sessionPlannerLibraryViewExerciseId = "";
    }
    if (render) renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function openSessionPlannerWarmUpLibrary() {
    if (!canEditWarmUp()) return;
    local.sessionPlannerLibrarySearchQuery = "";
    local.sessionPlannerLibraryFilterOpen = "";
    setSessionPlannerLibraryOpen(true, { warmUp: true });
  }
  function saveSessionPlannerWarmUp() {
    if (!canEditWarmUp() || !isSessionPlannerWarmUpBlock(getSessionPlannerSelectedBlock())) return;
    syncWarmUpFieldsFromDom();
    const block = getSessionPlannerSelectedBlock();
    return writeWarmUpBlock(block);
  }
  async function closeSessionPlannerLibrary() {
    const editExercise = getSessionPlannerLibraryEditExercise();
    if (
      editExercise &&
  hasSessionPlannerLibraryExerciseEditChanges(editExercise) &&
  !(await confirmSessionPlannerAction({
    title: "Discard edits?",
    message: "Discard unsaved exercise edits?",
    confirmLabel: "Discard",
    tone: "warning",
  }))
    ) {
      return;
    }
    setSessionPlannerLibraryOpen(false);
  }
  function setSessionPlannerAddMenuOpen(isOpen) {
    local.sessionPlannerAddMenuOpen = Boolean(isOpen);
    if (local.sessionPlannerAddMenuOpen) {
      local.sessionPlannerLibraryOpen = false;
      local.sessionPlannerPrintOverlayOpen = false;
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function setSessionPlannerVisualPreviewOpen(isOpen) {
    readonlyPlaybackController.reset();
    local.sessionPlannerVisualPreviewOpen = Boolean(isOpen);
    if (local.sessionPlannerVisualPreviewOpen) {
      local.sessionPlannerAddMenuOpen = false;
      local.sessionPlannerTacticalboardOpen = false;
      local.sessionPlannerPlayerBoardOpen = false;
      local.sessionPlannerPrintOverlayOpen = false;
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }

  function setSessionPlannerTacticalboardOpen(isOpen) {
    tacticalPlaybackController.stop();
    tacticalFramesController.reset();
    local.sessionPlannerTacticalboardOpen = Boolean(isOpen);
    if (local.sessionPlannerTacticalboardOpen) {
      local.sessionPlannerAddMenuOpen = false;
      local.sessionPlannerVisualPreviewOpen = false;
      local.sessionPlannerPlayerBoardOpen = false;
      local.sessionPlannerPlayerBoardAssistantOpen = false;
      local.sessionPlannerPrintOverlayOpen = false;
      syncSessionPlannerBoardHistoryBaseline("tactical", getSessionPlannerSelectedBlock());
    }
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalSelectionState = null;
    local.sessionPlannerTacticalNumberPickerElementId = "";
    sessionPlannerTacticalController.setSessionPlannerTacticalClickSuppression(false);
    sessionPlannerTacticalController.clearSessionPlannerTacticalSelection();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }

  function canRemoveSessionPlannerLibraryExerciseFromSelectedFolder(exercise = {}) {
    const selectedFolder = getSessionPlannerLibraryFolderById(local.sessionPlannerLibrarySelectedFolderId);
    return Boolean(
      canEditSessionPlanner() &&
  exercise.id &&
  !isSessionPlannerLibraryExerciseArchived(exercise) &&
  selectedFolder &&
  !isSessionPlannerLibraryFolderArchived(selectedFolder) &&
  normalizeSessionPlannerLibraryFolderExerciseIds(selectedFolder.exerciseIds).includes(exercise.id)
    );
  }

  return {
    canRemoveSessionPlannerLibraryExerciseFromSelectedFolder, closeSessionPlannerLibrary,
    openSessionPlannerWarmUpLibrary, saveSessionPlannerWarmUp, setSessionPlannerAddMenuOpen,
    setSessionPlannerLibraryOpen, setSessionPlannerTacticalboardOpen, setSessionPlannerVisualPreviewOpen,
  };
}
