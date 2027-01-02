import { getDocument } from "./idp-view-helpers.mjs";
import { createSessionPlannerVisualUploadHelpers } from "../session-planner/session-planner-visual-upload.mjs";
import {
  getIdpPlayerBoardUiState,
  buildIdpPlayerBoardBlock,
  isPersistedIdpPlayerBoardInterventionId,
  createBoardStateFromBlock,
  normalizePositiveInteger,
  idpPlayerBoardHelpers,
  idpBoardPen,
} from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";
import { createSessionPlannerTacticalController } from "../session-planner/session-planner-tactical-controller.mjs";
import { getTacticalBoardElementEndpointCoordinates } from "../tactical-board/index.mjs";
import { syncIdpBoardToolbox } from "./idp-board-toolbox.mjs";
import {
  createSessionPlannerBoardHistoryController,
} from "../session-planner/session-planner-board-history-controller.mjs";

const SESSION_TO_IDP_UI_KEYS = Object.freeze({
  sessionPlannerTacticalboardOpen: "idpPlayerBoardOpen",
  sessionPlannerTacticalTool: "idpPlayerBoardTool",
  sessionPlannerTacticalColor: "idpPlayerBoardColor",
  sessionPlannerTacticalLineWidth: "idpPlayerBoardLineWidth",
  sessionPlannerTacticalLineStyle: "idpPlayerBoardLineStyle",
  sessionPlannerTacticalPendingPoint: "idpPlayerBoardPendingPoint",
  sessionPlannerTacticalSelectedElementId: "idpPlayerBoardSelectedElementId",
  sessionPlannerTacticalSelectedElementIds: "idpPlayerBoardSelectedElementIds",
  sessionPlannerTacticalNumberPickerElementId: "idpPlayerBoardNumberPickerElementId",
  sessionPlannerTacticalDraftLineState: "idpPlayerBoardDraftLineState",
  sessionPlannerTacticalFreehandState: "idpPlayerBoardFreehandState",
  sessionPlannerTacticalSelectionState: "idpPlayerBoardSelectionState",
  sessionPlannerTacticalDragState: "idpPlayerBoardDragState",
  sessionPlannerTacticalClipboard: "idpPlayerBoardClipboard",
  sessionPlannerTacticalClipboardPasteCount: "idpPlayerBoardClipboardPasteCount",
  sessionPlannerTacticalSuppressNextClick: "idpPlayerBoardSuppressNextClick",
  sessionPlannerTacticalSuppressNextClickAt: "idpPlayerBoardSuppressNextClickAt",
  sessionPlannerTacticalSnapEnabled: "idpPlayerBoardSnapEnabled",
  sessionPlannerTacticalLastPlacementClick: "idpPlayerBoardLastPlacementClick",
  sessionPlannerTacticalLastPlacement: "idpPlayerBoardLastPlacement",
});

const STORE_BACKED_IDP_PLAYER_BOARD_KEYS = new Set([
  "idpPlayerBoardOpen",
  "idpPlayerBoardPreviewOpen",
  "idpPlayerBoardTool",
  "idpPlayerBoardColor",
  "idpPlayerBoardLineWidth",
  "idpPlayerBoardLineStyle",
  "idpPlayerBoardSnapEnabled",
  "idpPlayerBoardSelectedInterventionId",
]);

function createTransientIdpPlayerBoardUi() {
  return {
    idpPlayerBoardPendingPoint: null,
    idpPlayerBoardDraftLineState: null,
    idpPlayerBoardFreehandState: null,
    idpPlayerBoardSelectionState: null,
    idpPlayerBoardDragState: null,
    idpPlayerBoardNumberPickerElementId: "",
    idpPlayerBoardSelectedElementId: "",
    idpPlayerBoardSelectedElementIds: [],
    idpPlayerBoardClipboard: [],
    idpPlayerBoardClipboardPasteCount: 0,
    idpPlayerBoardSuppressNextClick: false,
    idpPlayerBoardSuppressNextClickAt: 0,
    idpPlayerBoardLastPlacementClick: null,
    idpPlayerBoardLastPlacement: null,
  };
}

function clamp(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min;
}

export function canEdit(activeRuntime = {}) {
  try {
    return Boolean(activeRuntime.context?.canEdit?.());
  } catch {
    return false;
  }
}

export function getRoot(activeRuntime = {}) {
  const configuredRoot = activeRuntime?.context?.ui?.idpWorkspace || null;
  if (configuredRoot && configuredRoot.isConnected !== false) return configuredRoot;
  return activeRuntime?.context?.win?.document?.getElementById?.("idpWorkspace")
    || globalThis.document?.getElementById?.("idpWorkspace")
    || configuredRoot;
}

export function getRuntimeLocalUi(activeRuntime = {}) {
  if (!activeRuntime.idpPlayerBoardLocalUi) {
    activeRuntime.idpPlayerBoardLocalUi = {};
  }
  return activeRuntime.idpPlayerBoardLocalUi;
}

export function getIdpPlayerBoardRuntimeUi(activeRuntime = {}) {
  return {
    idpExerciseEdit: activeRuntime.idpExerciseEdit,
    ...(activeRuntime.store?.getState?.()?.ui || {}),
    ...getRuntimeLocalUi(activeRuntime),
  };
}

export function getVisualUploadHelpers(activeRuntime = {}) {
  if (activeRuntime.idpPlayerBoardVisualUploadHelpers) return activeRuntime.idpPlayerBoardVisualUploadHelpers;
  const win = activeRuntime.context?.win || globalThis;
  activeRuntime.idpPlayerBoardVisualUploadHelpers = createSessionPlannerVisualUploadHelpers({
    getDocument: () => getDocument(activeRuntime),
    getFileReader: () => new win.FileReader(),
    getImage: () => new win.Image(),
  });
  return activeRuntime.idpPlayerBoardVisualUploadHelpers;
}

export function createLocalState(activeRuntime = {}) {
  const uiState = getIdpPlayerBoardUiState(getIdpPlayerBoardRuntimeUi(activeRuntime));
  return Object.fromEntries(Object.entries(SESSION_TO_IDP_UI_KEYS).map(([sessionKey, idpKey]) => [
    sessionKey,
    uiState[idpKey],
  ]));
}

function shouldKeepStoreBackedUiLocalDuringEdit(activeRuntime = {}, idpKey = "") {
  if (!STORE_BACKED_IDP_PLAYER_BOARD_KEYS.has(idpKey)) return false;
  if (idpKey === "idpPlayerBoardOpen" || idpKey === "idpPlayerBoardPreviewOpen") return false;
  if (idpKey === "idpPlayerBoardSelectedInterventionId") return false;
  const storeUi = activeRuntime.store?.getState?.()?.ui || {};
  const localUi = getRuntimeLocalUi(activeRuntime);
  return Boolean(storeUi.idpPlayerBoardOpen || localUi.idpPlayerBoardOpen);
}

export function setLocalState(activeRuntime = {}, patch = {}) {
  const storePatch = {};
  const localPatch = {};
  Object.entries(patch || {}).forEach(([sessionKey, value]) => {
    const idpKey = SESSION_TO_IDP_UI_KEYS[sessionKey];
    if (!idpKey) return;
    if (
      STORE_BACKED_IDP_PLAYER_BOARD_KEYS.has(idpKey)
      && !shouldKeepStoreBackedUiLocalDuringEdit(activeRuntime, idpKey)
    ) {
      storePatch[idpKey] = value;
    } else {
      localPatch[idpKey] = value;
    }
  });
  if (Object.keys(localPatch).length) {
    Object.assign(getRuntimeLocalUi(activeRuntime), localPatch);
  }
  if (Object.keys(storePatch).length) {
    activeRuntime.store?.setState?.({ ui: storePatch });
  }
}

export function closeTransientTacticalState(activeRuntime = {}) {
  const localUi = getRuntimeLocalUi(activeRuntime);
  Object.assign(localUi, createTransientIdpPlayerBoardUi());
  delete localUi.idpPlayerBoardOpen;
}

export function setLocalSelectedInterventionId(activeRuntime = {}, interventionId = "") {
  const localUi = getRuntimeLocalUi(activeRuntime);
  const selectedInterventionId = String(interventionId || "").trim();
  if (selectedInterventionId) {
    localUi.idpPlayerBoardSelectedInterventionId = selectedInterventionId;
    return;
  }
  delete localUi.idpPlayerBoardSelectedInterventionId;
}

export function resetIdpPlayerBoardRuntimeDraft(activeRuntime = {}) {
  activeRuntime.idpExerciseEdit = null;
  activeRuntime.idpBoardHistory = null;
  activeRuntime.idpPlayerBoardActiveBlock = null;
  activeRuntime.idpPlayerBoardActivePlayerId = "";
  activeRuntime.idpPlayerBoardDraftDetail = null;
  activeRuntime.idpPlayerBoardOriginals = null;
  closeTransientTacticalState(activeRuntime);
  setLocalSelectedInterventionId(activeRuntime, "");
}

export function getDraftDetailForCurrentPlayer(activeRuntime = {}, detail = {}) {
  const draftDetail = activeRuntime.idpPlayerBoardDraftDetail;
  const playerId = detail?.profile?.playerId || "";
  if (!draftDetail?.profile?.playerId || draftDetail.profile.playerId !== playerId) {
    if (draftDetail?.profile?.playerId && draftDetail.profile.playerId !== playerId) {
      activeRuntime.idpPlayerBoardDraftDetail = null;
      activeRuntime.idpPlayerBoardOriginals = null;
    }
    return null;
  }
  return draftDetail;
}

function getActiveBlockCacheKey(activeRuntime = {}, playerId = "") {
  const ui = getIdpPlayerBoardUiState(getIdpPlayerBoardRuntimeUi(activeRuntime));
  return `${playerId || ""}:${ui.idpPlayerBoardSelectedInterventionId || ""}`;
}

export function persistBlockToDetail(activeRuntime = {}, block = null, options = {}) {
  const state = activeRuntime.store?.getState?.() || {};
  const storeDetail = state.playerDetail || {};
  const detail = getDraftDetailForCurrentPlayer(activeRuntime, storeDetail) || storeDetail;
  const syncStore = Boolean(options?.syncStore);
  if (!detail?.profile?.playerId) return null;
  const sourceBlock = block || activeRuntime.idpPlayerBoardActiveBlock || buildIdpPlayerBoardBlock(detail);
  const persistedInterventionId = isPersistedIdpPlayerBoardInterventionId(sourceBlock.interventionId)
    ? sourceBlock.interventionId
    : "";
  const localDraftId = sourceBlock.id && !isPersistedIdpPlayerBoardInterventionId(sourceBlock.id)
    ? sourceBlock.id
    : "draft-idp-player-board";
  const nextInterventionId = persistedInterventionId || localDraftId;
  const boardState = createBoardStateFromBlock(sourceBlock);
  const nextIntervention = {
    id: nextInterventionId,
    rowVersion: normalizePositiveInteger(sourceBlock.rowVersion, persistedInterventionId ? 1 : 0),
    playerId: sourceBlock.playerId || detail.profile.playerId,
    focusId: sourceBlock.focusId || "",
    title: sourceBlock.title || "Individual exercise",
    objective: sourceBlock.objective || "",
    coachingCue: sourceBlock.coachingCue || "",
    successCriteria: Array.isArray(sourceBlock.successCriteria) ? sourceBlock.successCriteria : [],
    pitchMode: sourceBlock.tacticalPitchMode || boardState.tacticalPitchMode,
    boardState,
    status: sourceBlock.status || "active",
    updatedAt: new Date().toISOString(),
  };
  const interventions = Array.isArray(detail.interventions) ? detail.interventions : [];
  const index = interventions.findIndex((item) => item.id && item.id === nextIntervention.id);
  const nextInterventions = index >= 0
    ? interventions.map((item, itemIndex) => itemIndex === index ? { ...item, ...nextIntervention } : item)
    : [nextIntervention, ...interventions];
  const nextDetail = {
    ...detail,
    interventions: nextInterventions,
  };
  const nextBlock = buildIdpPlayerBoardBlock(nextDetail, { intervention: nextIntervention });
  Object.assign(sourceBlock, nextBlock);
  activeRuntime.idpPlayerBoardActiveBlock = sourceBlock;
  activeRuntime.idpPlayerBoardActivePlayerId = getActiveBlockCacheKey(
    activeRuntime,
    nextDetail.profile?.playerId || ""
  );
  activeRuntime.idpPlayerBoardDraftDetail = nextDetail;
  activeRuntime.idpBoardHistory?.captureFromState();
  if (!persistedInterventionId) {
    setLocalSelectedInterventionId(activeRuntime, nextInterventionId);
  }
  if (syncStore) {
    activeRuntime.store?.setState?.({
      playerDetail: nextDetail,
      ui: {
        idpPlayerBoardSelectedInterventionId: nextInterventionId,
      },
    });
  }
  return activeRuntime.idpPlayerBoardActiveBlock;
}

// The store may already contain unsaved edits when reopening a board or retrying a save.
// Compare the editor's own representation with the first one for this saved version.
function rememberSavedExercise(activeRuntime, block) {
  if (block.isDraft) return;
  const originals = activeRuntime.idpPlayerBoardOriginals ??= new Map();
  const saved = originals.get(block.interventionId);
  if (saved?.playerId === block.playerId && saved.rowVersion === block.rowVersion) return;
  const { playerId, rowVersion, title, objective, focusId, coachingCue } = block;
  originals.set(block.interventionId, {
    playerId, rowVersion, title, objective, focusId, coachingCue,
    drawing: JSON.stringify(createBoardStateFromBlock(block)),
  });
}

export function exerciseSavePayload(activeRuntime, draft) {
  const { id, playerId, rowVersion } = draft;
  const original = activeRuntime.idpPlayerBoardOriginals?.get(id);
  if (!original || original.playerId !== playerId || original.rowVersion !== rowVersion) return draft;
  const patch = { id, playerId, rowVersion };
  for (const key of ["title", "objective", "focusId", "coachingCue"]) {
    if (draft[key] !== original[key]) patch[key] = draft[key];
  }
  if (JSON.stringify(draft.boardState) !== original.drawing) {
    patch.boardState = draft.boardState;
    patch.pitchMode = draft.pitchMode;
  }
  return patch;
}

export function getCurrentBlock(activeRuntime = {}) {
  const storeDetail = activeRuntime.store?.getState?.()?.playerDetail || {};
  const detail = getDraftDetailForCurrentPlayer(activeRuntime, storeDetail) || storeDetail;
  const ui = getIdpPlayerBoardUiState(getIdpPlayerBoardRuntimeUi(activeRuntime));
  const selectedInterventionId = ui.idpPlayerBoardSelectedInterventionId || "";
  const cacheKey = getActiveBlockCacheKey(activeRuntime, detail.profile?.playerId || "");
  if (!activeRuntime.idpPlayerBoardActiveBlock || activeRuntime.idpPlayerBoardActivePlayerId !== cacheKey) {
    activeRuntime.idpPlayerBoardActiveBlock = buildIdpPlayerBoardBlock(detail, { selectedInterventionId });
    rememberSavedExercise(activeRuntime, activeRuntime.idpPlayerBoardActiveBlock);
    activeRuntime.idpPlayerBoardActivePlayerId = cacheKey;
  }
  return activeRuntime.idpPlayerBoardActiveBlock;
}

export function renderWorkspace(activeRuntime = {}) {
  const ui = getIdpPlayerBoardRuntimeUi(activeRuntime);
  if (ui.idpPlayerBoardOpen && activeRuntime.idpPlayerBoardActiveBlock?.playerId) {
    const block = persistBlockToDetail(activeRuntime, activeRuntime.idpPlayerBoardActiveBlock, { syncStore: false });
    const canvasWrap = getRoot(activeRuntime)?.querySelector?.("[data-session-tactical-canvas-wrap]");
    if (canvasWrap && block) {
      canvasWrap.innerHTML = renderIdpPlayerBoardExerciseVisual(block, getIdpPlayerBoardRuntimeUi(activeRuntime), {
        large: true,
        editor: true,
        staffEditor: Boolean(canvasWrap.closest?.(".idp-drawing-studio")),
      });
      activeRuntime.idpPlayerBoardController?.syncSessionPlannerTacticalboardInspector?.();
    }
    return;
  }
  activeRuntime.paint?.(activeRuntime);
}

export function getController(activeRuntime = {}) {
  if (activeRuntime.idpPlayerBoardController) return activeRuntime.idpPlayerBoardController;
  activeRuntime.idpPlayerBoardController = createSessionPlannerTacticalController({
    canEditSessionPlanner: () => canEdit(activeRuntime),
    clamp,
    cloneSessionPlannerTacticalElement: idpPlayerBoardHelpers.cloneTacticalElement,
    createSessionPlannerLineElement: (...args) => {
      if (!getRoot(activeRuntime)?.querySelector?.(".idp-drawing-studio")) return idpPlayerBoardHelpers.createLineElement(...args);
      return idpBoardPen(getCurrentBlock(activeRuntime), getIdpPlayerBoardRuntimeUi(activeRuntime))(...args);
    },
    createSessionPlannerStableId: idpPlayerBoardHelpers.createStableId,
    getDefaultTacticalColor: idpPlayerBoardHelpers.getDefaultTacticalColor,
    getDefaultTacticalLineStyle: idpPlayerBoardHelpers.getDefaultTacticalLineStyle,
    getSessionPlannerSelectedBlock: () => getCurrentBlock(activeRuntime),
    getSessionPlannerTacticalEndpointCoordinates: (element = {}) =>
      getTacticalBoardElementEndpointCoordinates(element, {
        clamp,
        getCurveControlPoint: idpPlayerBoardHelpers.getTacticalCurveControlPoint,
      }),
    isSessionPlannerTacticalGoalType: idpPlayerBoardHelpers.isTacticalGoalType,
    isSessionPlannerTacticalPlayerType: idpPlayerBoardHelpers.isTacticalPlayerType,
    markSessionPlannerBlockFieldsUpdated: () => {},
    normalizeSessionPlannerTacticalPitchMode: idpPlayerBoardHelpers.normalizeTacticalPitchMode,
    normalizeSessionPlannerTacticalPlayerBadge: idpPlayerBoardHelpers.normalizeTacticalPlayerBadge,
    normalizeTacticalColor: idpPlayerBoardHelpers.normalizeTacticalColor,
    normalizeTacticalLineStyle: idpPlayerBoardHelpers.normalizeTacticalLineStyle,
    normalizeTacticalLineWidth: idpPlayerBoardHelpers.normalizeTacticalLineWidth,
    normalizeTacticalRotation: idpPlayerBoardHelpers.normalizeTacticalRotation,
    persistSessionPlannerTacticalElements: (block) =>
      persistBlockToDetail(activeRuntime, block, { syncStore: false }),
    renderSessionPlannerExerciseVisual: (block, options = {}) =>
      renderIdpPlayerBoardExerciseVisual(block, getIdpPlayerBoardRuntimeUi(activeRuntime), {
        ...options, staffEditor: Boolean(getRoot(activeRuntime)?.querySelector?.(".idp-drawing-studio")),
      }),
    renderSessionPlannerWorkspace: () => renderWorkspace(activeRuntime),
    sessionPlannerTacticalSnapStep: 2.5,
    showSessionPlannerToast: (message = "") => {
      if (message) activeRuntime.store?.setState?.({ ui: { message } });
    },
    ui: {
      get sessionPlannerWorkspace() {
        return getRoot(activeRuntime);
      },
    },
    undoSessionPlannerBoardHistory: () => getBoardHistory(activeRuntime).undo("tactical"),
    onSelectionChange: () => {
      syncIdpBoardToolbox(getRoot(activeRuntime), getIdpPlayerBoardRuntimeUi(activeRuntime), getCurrentBlock(activeRuntime));
      activeRuntime.idpEditorTimeline?.refresh();
    },
    win: activeRuntime.context?.win || globalThis,
    writeSessionPlannerState: () => persistBlockToDetail(activeRuntime),
    getLocalState: () => createLocalState(activeRuntime),
    setLocalState: (patch) => setLocalState(activeRuntime, patch),
  });
  return activeRuntime.idpPlayerBoardController;
}

export function getBoardHistory(activeRuntime) {
  if (activeRuntime.idpBoardHistory) return activeRuntime.idpBoardHistory;
  const history = createSessionPlannerBoardHistoryController({
    canEdit: () => canEdit(activeRuntime),
    getSelectedBlock: () => getCurrentBlock(activeRuntime),
    getSelectedDate: () => getCurrentBlock(activeRuntime).playerId,
    cloneTacticalElement: idpPlayerBoardHelpers.cloneTacticalElement,
    normalizeTacticalFrames: idpPlayerBoardHelpers.normalizeTacticalFrames,
    normalizeTacticalActiveFrameId: idpPlayerBoardHelpers.normalizeTacticalActiveFrameId,
    normalizeTacticalPitchMode: idpPlayerBoardHelpers.normalizeTacticalPitchMode,
    resetTacticalDraftState: () => closeTransientTacticalState(activeRuntime),
    writeState: () => persistBlockToDetail(activeRuntime, getCurrentBlock(activeRuntime)),
    renderWorkspace: () => getController(activeRuntime).refreshSessionPlannerTacticalboardCanvas(),
  });
  activeRuntime.idpBoardHistory = history;
  history.syncBaselines();
  return history;
}

function syncActiveFrame(block = null) {
  if (!block) return [];
  const frames = idpPlayerBoardHelpers.normalizeTacticalFrames(block.tacticalFrames);
  const activeFrameId = idpPlayerBoardHelpers.normalizeTacticalActiveFrameId(block.tacticalActiveFrameId, frames);
  const activeFrame = frames.find((frame) => frame.id === activeFrameId);
  if (activeFrame) {
    activeFrame.elements = Array.isArray(block.tacticalElements)
      ? block.tacticalElements.map(idpPlayerBoardHelpers.cloneTacticalElement)
      : [];
  }
  block.tacticalFrames = frames;
  block.tacticalActiveFrameId = activeFrame?.id || frames[0]?.id || "";
  return frames;
}

function commitFrames(activeRuntime = {}, frames = [], activeFrameId = "") {
  const block = getCurrentBlock(activeRuntime);
  const normalizedFrames = idpPlayerBoardHelpers.normalizeTacticalFrames(frames);
  if (!block || !normalizedFrames.length) return;
  const nextActiveFrameId = idpPlayerBoardHelpers.normalizeTacticalActiveFrameId(activeFrameId, normalizedFrames);
  const activeFrame = normalizedFrames.find((frame) => frame.id === nextActiveFrameId) || normalizedFrames[0];
  block.tacticalFrames = normalizedFrames;
  block.tacticalActiveFrameId = activeFrame.id;
  block.tacticalElements = activeFrame.elements.map(idpPlayerBoardHelpers.cloneTacticalElement);
  closeTransientTacticalState(activeRuntime);
  persistBlockToDetail(activeRuntime, block);
  getController(activeRuntime).refreshSessionPlannerTacticalboardCanvas();
}

export function addFrame(activeRuntime = {}) {
  if (!canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  const frames = syncActiveFrame(block);
  if (frames.length >= 8) return;
  const nextFrame = idpPlayerBoardHelpers.cloneTacticalFrame({
    label: `Frame ${frames.length + 1}`,
    elements: block.tacticalElements,
  }, frames.length);
  commitFrames(activeRuntime, [...frames, nextFrame], nextFrame.id);
}

export function selectFrame(activeRuntime = {}, frameId = "") {
  if (!canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  const frames = syncActiveFrame(block);
  const targetFrame = frames.find((frame) => frame.id === frameId);
  if (!targetFrame || targetFrame.id === block.tacticalActiveFrameId) return;
  commitFrames(activeRuntime, frames, targetFrame.id);
}

export function duplicateFrame(activeRuntime = {}) {
  if (!canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  const frames = syncActiveFrame(block);
  if (frames.length >= 8) return;
  const activeIndex = Math.max(0, frames.findIndex((frame) => frame.id === block.tacticalActiveFrameId));
  const sourceFrame = frames[activeIndex] || frames[0];
  const duplicate = idpPlayerBoardHelpers.cloneTacticalFrame({
    label: `Frame ${frames.length + 1}`,
    elements: sourceFrame.elements,
  }, frames.length);
  const nextFrames = [...frames];
  nextFrames.splice(activeIndex + 1, 0, duplicate);
  commitFrames(activeRuntime, nextFrames, duplicate.id);
}

export function deleteFrame(activeRuntime = {}) {
  if (!canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  const frames = syncActiveFrame(block);
  if (frames.length <= 1) return;
  const activeIndex = Math.max(0, frames.findIndex((frame) => frame.id === block.tacticalActiveFrameId));
  const nextFrames = frames.filter((frame) => frame.id !== block.tacticalActiveFrameId);
  const nextFrame = nextFrames[Math.min(activeIndex, nextFrames.length - 1)] || nextFrames[0];
  commitFrames(activeRuntime, nextFrames, nextFrame.id);
}

export function resetAnimation(runtime) {
  if (!canEdit(runtime)) return;
  const frames = syncActiveFrame(getCurrentBlock(runtime));
  if (frames.length > 1) commitFrames(runtime, [frames[0]], frames[0].id);
}

export function setBoardOpen(activeRuntime = {}, isOpen = false) {
  if (isOpen) {
    activeRuntime.idpPlayerBoardActiveBlock = getCurrentBlock(activeRuntime);
  } else if (activeRuntime.idpPlayerBoardActiveBlock?.playerId) {
    persistBlockToDetail(activeRuntime, activeRuntime.idpPlayerBoardActiveBlock, { syncStore: true });
  }
  closeTransientTacticalState(activeRuntime);
  activeRuntime.store?.setState?.({
    ui: {
      idpPlayerBoardOpen: Boolean(isOpen),
      idpPlayerBoardPreviewOpen: false,
    },
  });
}
