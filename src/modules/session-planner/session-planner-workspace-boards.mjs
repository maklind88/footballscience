import { createSessionPlannerTacticalFramesController } from "./session-planner-tactical-frames-controller.mjs";
import { createSessionPlannerTacticalPlaybackController } from "./session-planner-tactical-playback-controller.mjs";
import { createReadonlyTacticalPlaybackController } from "./session-planner-readonly-playback-controller.mjs";
import { createTacticalRosterController } from "./session-planner-tactical-roster-controller.mjs";

export function createSessionPlannerWorkspaceBoards({
  confirmSessionPlannerAction, deps, getSessionPlannerPlayerBoardProfileState, getSessionPlannerSelectedBlock,
  getSessionPlannerTacticalEndpointCoordinates, local, renderSessionPlannerExerciseVisual,
  renderSessionPlannerWorkspace,
}) {
  const {
    canEditSessionPlanner, clamp, cloneSessionPlannerTacticalElement, cloneSessionPlannerTacticalFrame,
    createSessionPlannerLineElement, createSessionPlannerStableId, createSessionPlannerTacticalController,
    getDefaultTacticalColor, getDefaultTacticalLineStyle, isSessionPlannerTacticalGoalType,
    isSessionPlannerTacticalPlayerType, markSessionPlannerBlockFieldsUpdated,
    normalizeSessionPlannerTacticalFrames, normalizeSessionPlannerTacticalPitchMode,
    normalizeSessionPlannerTacticalPlayerBadge, normalizeTacticalColor, normalizeTacticalLineStyle,
    normalizeTacticalLineWidth, normalizeTacticalRotation, sessionPlannerTacticalMaxFrames,
    sessionPlannerTacticalSnapStep, showSessionPlannerToast, ui, undoSessionPlannerBoardHistory, win,
    writeSessionPlannerState,
  } = deps;

  function clearSessionPlannerTacticalFrameInteraction() {
    local.sessionPlannerTacticalPendingPoint = null;
    local.sessionPlannerTacticalDraftLineState = null;
    local.sessionPlannerTacticalFreehandState = null;
    local.sessionPlannerTacticalDragState = null;
    local.sessionPlannerTacticalSelectionState = null;
    local.sessionPlannerTacticalNumberPickerElementId = "";
    local.sessionPlannerTacticalSelectedElementIds = [];
    local.sessionPlannerTacticalSelectedElementId = "";
  }
  const tacticalFramesController = createSessionPlannerTacticalFramesController({
    getBlock: getSessionPlannerSelectedBlock,
    getKey: () => `${local.sessionPlannerState?.selectedDate}::${getSessionPlannerSelectedBlock()?.id}`,
    canEdit: canEditSessionPlanner,
    cloneElement: cloneSessionPlannerTacticalElement,
    cloneFrame: cloneSessionPlannerTacticalFrame,
    normalizeFrames: normalizeSessionPlannerTacticalFrames,
    markFields: markSessionPlannerBlockFieldsUpdated,
    writeState: writeSessionPlannerState,
    clearInteraction: clearSessionPlannerTacticalFrameInteraction,
    render: () => renderSessionPlannerWorkspace({ preserveDateStripScroll: true }),
    showToast: showSessionPlannerToast,
    maxFrames: sessionPlannerTacticalMaxFrames,
    confirmDelete: (numbers) => confirmSessionPlannerAction({
      title: numbers.length === 1 ? `Delete frame ${numbers[0]}?` : `Delete ${numbers.length} selected frames?`,
      message: numbers.length === 1 ? "You can undo this while editing."
        : `Remove frames ${numbers.join(", ")} from the animation? You can undo this in one step.`,
      confirmLabel: "Delete", tone: "danger",
    }),
    confirmReset: (count) => confirmSessionPlannerAction({
      title: "Reset animation?",
      message: `Keep frame 1 and its setup. Delete ${count === 1 ? "the other frame" : `the other ${count} frames`}? You can undo this while editing.`,
      confirmLabel: "Reset animation", tone: "danger",
    }),
  });
  const tacticalPlaybackController = createSessionPlannerTacticalPlaybackController({
    win,
    getWorkspace: () => ui.sessionPlannerWorkspace,
    getEditorBlock: () => tacticalFramesController.getEditorBlock(),
    getMarkedFrameIds: tacticalFramesController.getMarkedIds,
    markFrames: tacticalFramesController.markFrames,
    canEdit: canEditSessionPlanner,
    renderVisual: (...args) => renderSessionPlannerExerciseVisual(...args),
  });
  const readonlyPlaybackController = createReadonlyTacticalPlaybackController({
    win,
    getWorkspace: () => ui.sessionPlannerWorkspace,
    renderVisual: (...args) => renderSessionPlannerExerciseVisual(...args),
    workspaceId: "session-planner",
  });
  const tacticalRosterController = createTacticalRosterController({
    getWorkspace: () => ui.sessionPlannerWorkspace,
    getBlock: () => tacticalFramesController.getEditorBlock(),
    getSelectedIds: () => sessionPlannerTacticalController.getSessionPlannerTacticalSelectedElementIds(),
    getPlayers: () => getSessionPlannerPlayerBoardProfileState()?.players || [],
    getPlayerProfilesState: getSessionPlannerPlayerBoardProfileState,
    getScheduleSessionEventForDate: deps.getScheduleSessionEventForDate,
    getDate: () => local.sessionPlannerState?.selectedDate,
    canEdit: () => canEditSessionPlanner() && !tacticalPlaybackController.isPreviewing(),
    persist: (block) => tacticalFramesController.persist(block),
    refreshCanvas: () => {
      local.sessionPlannerTacticalNumberPickerElementId = "";
      sessionPlannerTacticalController.refreshSessionPlannerTacticalboardCanvas();
    },
  });
  function getSessionPlannerTacticalFrames() {
    return tacticalFramesController.getFrames();
  }
  function getSessionPlannerTacticalActiveFrameId() {
    return tacticalFramesController.getActiveId();
  }
  function ensureSessionPlannerTacticalFrames() {
    return tacticalFramesController.getFrames();
  }
  function syncSessionPlannerTacticalActiveFrame() {
    return tacticalFramesController.getFrames();
  }
  function persistSessionPlannerTacticalElements(block) {
    return tacticalFramesController.persist(block);
  }
  function commitSessionPlannerTacticalFrames(block, frames, activeFrameId) {
    return tacticalFramesController.replace(block, frames, activeFrameId);
  }
  function addSessionPlannerTacticalFrame() {
    return tacticalFramesController.next();
  }
  function selectSessionPlannerTacticalFrame(frameId, toggleMark) {
    const changed = tacticalFramesController.select(frameId, toggleMark);
    if (changed) tacticalPlaybackController.syncFrameSelection();
    return changed;
  }
  function duplicateSessionPlannerTacticalFrame() {
    return tacticalFramesController.next();
  }
  function resetSessionPlannerTacticalAnimation() {
    return tacticalFramesController.resetAnimation();
  }
  function deleteSessionPlannerTacticalFrame() {
    return tacticalFramesController.remove();
  }
  const sessionPlannerTacticalController = createSessionPlannerTacticalController({
    onSelectionChange: () => tacticalRosterController.sync(),
    canEditSessionPlanner: () => canEditSessionPlanner() && !tacticalPlaybackController.isPreviewing(),
    clamp,
    cloneSessionPlannerTacticalElement,
    createSessionPlannerLineElement,
    createSessionPlannerStableId,
    getDefaultTacticalColor,
    getDefaultTacticalLineStyle,
    getSessionPlannerSelectedBlock: () => tacticalFramesController.getEditorBlock(),
    getSessionPlannerTacticalEndpointCoordinates,
    isSessionPlannerTacticalGoalType,
    isSessionPlannerTacticalPlayerType,
    markSessionPlannerBlockFieldsUpdated: (...args) => markSessionPlannerBlockFieldsUpdated(...args),
    normalizeSessionPlannerTacticalPitchMode,
    normalizeSessionPlannerTacticalPlayerBadge,
    normalizeTacticalColor,
    normalizeTacticalLineStyle,
    normalizeTacticalLineWidth,
    normalizeTacticalRotation,
    persistSessionPlannerTacticalElements: (...args) => persistSessionPlannerTacticalElements(...args),
    renderSessionPlannerExerciseVisual: (...args) => renderSessionPlannerExerciseVisual(...args),
    renderSessionPlannerWorkspace: (...args) => renderSessionPlannerWorkspace(...args),
    sessionPlannerTacticalSnapStep,
    showSessionPlannerToast: (...args) => showSessionPlannerToast(...args),
    ui,
    undoSessionPlannerBoardHistory: (...args) => undoSessionPlannerBoardHistory(...args),
    win,
    writeSessionPlannerState: (...args) => writeSessionPlannerState(...args),
    getLocalState: () => ({
      sessionPlannerTacticalboardOpen: local.sessionPlannerTacticalboardOpen,
      sessionPlannerTacticalTool: local.sessionPlannerTacticalTool,
      sessionPlannerTacticalColor: local.sessionPlannerTacticalColor,
      sessionPlannerTacticalLineWidth: local.sessionPlannerTacticalLineWidth,
      sessionPlannerTacticalLineStyle: local.sessionPlannerTacticalLineStyle,
      sessionPlannerTacticalSnapEnabled: local.sessionPlannerTacticalSnapEnabled,
      sessionPlannerTacticalPendingPoint: local.sessionPlannerTacticalPendingPoint,
      sessionPlannerTacticalSelectedElementId: local.sessionPlannerTacticalSelectedElementId,
      sessionPlannerTacticalSelectedElementIds: local.sessionPlannerTacticalSelectedElementIds,
      sessionPlannerTacticalDragState: local.sessionPlannerTacticalDragState,
      sessionPlannerTacticalDraftLineState: local.sessionPlannerTacticalDraftLineState,
      sessionPlannerTacticalFreehandState: local.sessionPlannerTacticalFreehandState,
      sessionPlannerTacticalSelectionState: local.sessionPlannerTacticalSelectionState,
      sessionPlannerTacticalSuppressNextClick: local.sessionPlannerTacticalSuppressNextClick,
      sessionPlannerTacticalSuppressNextClickAt: local.sessionPlannerTacticalSuppressNextClickAt,
      sessionPlannerTacticalLastPlacementClick: local.sessionPlannerTacticalLastPlacementClick,
      sessionPlannerTacticalLastPlacement: local.sessionPlannerTacticalLastPlacement,
      sessionPlannerTacticalClipboard: local.sessionPlannerTacticalClipboard,
      sessionPlannerTacticalClipboardPasteCount: local.sessionPlannerTacticalClipboardPasteCount,
      sessionPlannerTacticalNumberPickerElementId: local.sessionPlannerTacticalNumberPickerElementId,
    }),
    setLocalState: (patch = {}) => {
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalboardOpen")) local.sessionPlannerTacticalboardOpen = patch.sessionPlannerTacticalboardOpen;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalTool")) local.sessionPlannerTacticalTool = patch.sessionPlannerTacticalTool;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalColor")) local.sessionPlannerTacticalColor = patch.sessionPlannerTacticalColor;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalLineWidth")) local.sessionPlannerTacticalLineWidth = patch.sessionPlannerTacticalLineWidth;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalLineStyle")) local.sessionPlannerTacticalLineStyle = patch.sessionPlannerTacticalLineStyle;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSnapEnabled")) local.sessionPlannerTacticalSnapEnabled = patch.sessionPlannerTacticalSnapEnabled;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalPendingPoint")) local.sessionPlannerTacticalPendingPoint = patch.sessionPlannerTacticalPendingPoint;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSelectedElementId")) local.sessionPlannerTacticalSelectedElementId = patch.sessionPlannerTacticalSelectedElementId;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSelectedElementIds")) local.sessionPlannerTacticalSelectedElementIds = patch.sessionPlannerTacticalSelectedElementIds;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalDragState")) local.sessionPlannerTacticalDragState = patch.sessionPlannerTacticalDragState;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalDraftLineState")) local.sessionPlannerTacticalDraftLineState = patch.sessionPlannerTacticalDraftLineState;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalFreehandState")) local.sessionPlannerTacticalFreehandState = patch.sessionPlannerTacticalFreehandState;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSelectionState")) local.sessionPlannerTacticalSelectionState = patch.sessionPlannerTacticalSelectionState;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSuppressNextClick")) local.sessionPlannerTacticalSuppressNextClick = patch.sessionPlannerTacticalSuppressNextClick;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalSuppressNextClickAt")) local.sessionPlannerTacticalSuppressNextClickAt = patch.sessionPlannerTacticalSuppressNextClickAt;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalLastPlacementClick")) local.sessionPlannerTacticalLastPlacementClick = patch.sessionPlannerTacticalLastPlacementClick;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalLastPlacement")) local.sessionPlannerTacticalLastPlacement = patch.sessionPlannerTacticalLastPlacement;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalClipboard")) local.sessionPlannerTacticalClipboard = patch.sessionPlannerTacticalClipboard;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalClipboardPasteCount")) local.sessionPlannerTacticalClipboardPasteCount = patch.sessionPlannerTacticalClipboardPasteCount;
      if (Object.prototype.hasOwnProperty.call(patch, "sessionPlannerTacticalNumberPickerElementId")) local.sessionPlannerTacticalNumberPickerElementId = patch.sessionPlannerTacticalNumberPickerElementId;
    },
  });

  return {
    addSessionPlannerTacticalFrame, commitSessionPlannerTacticalFrames, deleteSessionPlannerTacticalFrame,
    duplicateSessionPlannerTacticalFrame, ensureSessionPlannerTacticalFrames,
    getSessionPlannerTacticalActiveFrameId, getSessionPlannerTacticalFrames,
    persistSessionPlannerTacticalElements, readonlyPlaybackController, resetSessionPlannerTacticalAnimation,
    selectSessionPlannerTacticalFrame, sessionPlannerTacticalController,
    syncSessionPlannerTacticalActiveFrame, tacticalFramesController, tacticalPlaybackController,
    tacticalRosterController,
  };
}
