import {
  getIdpPlayerBoardRuntimeUi,
  closeTransientTacticalState,
  getRoot,
  setLocalSelectedInterventionId,
  getDraftDetailForCurrentPlayer,
  persistBlockToDetail,
  exerciseSavePayload,
  getCurrentBlock,
  canEdit,
  resetIdpPlayerBoardRuntimeDraft,
  renderWorkspace,
  getVisualUploadHelpers,
  getController,
  setLocalState,
  getRuntimeLocalUi,
  setBoardOpen,
  selectFrame,
  addFrame,
  duplicateFrame,
  deleteFrame,
  createLocalState,
  getBoardHistory,
} from "./idp-board-session.mjs";
import {
  listIdpPlayerBoardInterventions,
  buildIdpPlayerBoardBlock,
  blockToInterventionPatch,
  idpPlayerBoardHelpers,
} from "./idp-player-board-helpers.mjs";
import { setIdpBoardToolGroup, syncIdpBoardToolbox, mountIdpBoardToolbox, handleToolTabKey } from "./idp-board-toolbox.mjs";
import { chooseExerciseStart } from "./idp-exercise-start.mjs";
import { exerciseEditorPatch, updateExerciseField } from "./idp-exercise-editor.mjs";

export { getIdpPlayerBoardRuntimeUi, resetIdpPlayerBoardRuntimeDraft } from "./idp-board-session.mjs";

function setPreviewOpen(activeRuntime = {}, isOpen = false) {
  if (Boolean(getIdpPlayerBoardRuntimeUi(activeRuntime).idpPlayerBoardPreviewOpen) === isOpen) return;
  closeTransientTacticalState(activeRuntime);
  activeRuntime.store?.setState?.({
    ui: {
      idpPlayerBoardPreviewOpen: Boolean(isOpen),
      idpPlayerBoardOpen: false,
    },
  });
  const target = isOpen ? "[data-session-close-visual-preview]" : "[data-idp-board-preview]";
  getRoot(activeRuntime)?.querySelector?.(target)?.focus({ preventScroll: true });
}

function selectExercise(activeRuntime = {}, interventionId = "", navigation = {}) {
  activeRuntime.idpExerciseEdit = null;
  activeRuntime.idpBoardHistory = null;
  closeTransientTacticalState(activeRuntime);
  setLocalSelectedInterventionId(activeRuntime, interventionId || "");
  activeRuntime.idpPlayerBoardActiveBlock = null;
  activeRuntime.idpPlayerBoardActivePlayerId = "";
  activeRuntime.store?.setState?.({
    ui: {
      ...navigation,
      idpPlayerBoardSelectedInterventionId: interventionId || "",
      idpPlayerBoardEditingInterventionId: "",
      idpPlayerBoardPreviewOpen: false,
      idpPlayerBoardOpen: false,
    },
  });
}

export function openIdpPlayerBoardExercise(activeRuntime, interventionId, navigation = {}) {
  const { playerDetail, ui } = activeRuntime.store.getState();
  const detail = getDraftDetailForCurrentPlayer(activeRuntime, playerDetail) || playerDetail;
  const index = listIdpPlayerBoardInterventions(detail).findIndex((item) => item.id === interventionId);
  if (index < 0) return;
  selectExercise(activeRuntime, interventionId, {
    linkedFocusId: "",
    ...navigation,
    profileView: "player-board",
    idpPlayerBoardExerciseSearchOpen: false,
    idpPlayerBoardExerciseSearchQuery: "",
    idpPlayerBoardExerciseVisibleCount: Math.max(ui.idpPlayerBoardExerciseVisibleCount, index + 1),
  });
  return getRoot(activeRuntime).querySelector('[data-idp-board-select][aria-pressed="true"]');
}

function startNewExercise(activeRuntime, suggestion) {
  activeRuntime.idpExerciseEdit = null;
  const { playerDetail } = activeRuntime.store.getState();
  const block = buildIdpPlayerBoardBlock(playerDetail, { intervention: suggestion, forceDraft: !suggestion });
  if (!suggestion && activeRuntime.context?.win?.matchMedia?.("(min-width: 860px)").matches) {
    block.tacticalPitchMode = "full-wide";
  }
  activeRuntime.idpBoardHistory = null;
  if (activeRuntime.training) activeRuntime.training.showBank = true;
  closeTransientTacticalState(activeRuntime);
  setLocalSelectedInterventionId(activeRuntime, block.id);
  persistBlockToDetail(activeRuntime, block);
  activeRuntime.store.setState({
    ui: {
      linkedFocusId: "",
      idpPlayerBoardEditingInterventionId: "",
      idpPlayerBoardSelectedInterventionId: block.id,
      idpPlayerBoardPreviewOpen: false,
      idpPlayerBoardOpen: true,
    },
  });
  getRoot(activeRuntime)?.querySelector(".session-tacticalboard-modal [data-idp-board-title]")?.focus({ preventScroll: true });
}

export function persistIdpPlayerBoardDraft(activeRuntime = {}) {
  const block = persistBlockToDetail(activeRuntime, getCurrentBlock(activeRuntime), { syncStore: true }) || getCurrentBlock(activeRuntime);
  return blockToInterventionPatch(block);
}

function saveCurrentExercise(activeRuntime = {}, section) {
  if (activeRuntime.idpPlayerBoardSaving || !canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  const fields = section && exerciseEditorPatch(section, block, activeRuntime.idpExerciseEdit);
  if (section && !fields) return;
  const draft = section ? { ...blockToInterventionPatch(block), ...fields } : persistIdpPlayerBoardDraft(activeRuntime);
  const payload = exerciseSavePayload(activeRuntime, draft);
  activeRuntime.idpPlayerBoardSaving = true;
  activeRuntime.runAction?.(async () => {
    try {
      await activeRuntime.actions.savePlayerBoard(payload);
      resetIdpPlayerBoardRuntimeDraft(activeRuntime);
      activeRuntime.store?.setState?.({ ui: { idpPlayerBoardEditingInterventionId: "" } });
      renderWorkspace(activeRuntime);
    } finally {
      activeRuntime.idpPlayerBoardSaving = false;
    }
  });
}

async function handleVisualUpload(activeRuntime = {}, file = null) {
  if (!file || !canEdit(activeRuntime)) return;
  const block = getCurrentBlock(activeRuntime);
  if (!block) return;
  const previousVisualImage = block.visualImage || "";
  try {
    const visualImage = await getVisualUploadHelpers(activeRuntime).normalizeVisualUpload(file);
    const targetBlock = getCurrentBlock(activeRuntime);
    targetBlock.visualImage = visualImage;
    persistBlockToDetail(activeRuntime, targetBlock, { syncStore: true });
    renderWorkspace(activeRuntime);
    activeRuntime.store?.setState?.({ ui: { message: "Board image uploaded." } });
  } catch {
    const targetBlock = getCurrentBlock(activeRuntime);
    targetBlock.visualImage = previousVisualImage;
    persistBlockToDetail(activeRuntime, targetBlock, { syncStore: true });
    activeRuntime.store?.setState?.({ ui: { error: "The image could not be uploaded." } });
  }
}

function setExerciseBankSearchOpen(activeRuntime, open) {
  activeRuntime.store?.setState?.({
    ui: open
      ? { idpPlayerBoardExerciseSearchOpen: true }
      : { idpPlayerBoardExerciseSearchOpen: false, idpPlayerBoardExerciseSearchQuery: "" },
  });
  const root = getRoot(activeRuntime);
  if (open) {
    root?.querySelector("#idp-player-board-bank-search")?.classList.add("is-opening");
    root?.querySelector("[data-idp-board-exercise-search]")?.focus();
  } else {
    root?.querySelector("[data-idp-board-exercise-search-toggle]")?.focus();
  }
}

export function handleIdpPlayerBoardInput(event, activeRuntime = {}) {
  const target = event?.target;
  const exerciseSearch = target?.closest?.("[data-idp-board-exercise-search]");
  if (exerciseSearch) {
    activeRuntime.store?.setState?.({
      ui: {
        idpPlayerBoardExerciseSearchQuery: exerciseSearch.value || "",
        idpPlayerBoardExerciseVisibleCount: 3,
      },
    });
    return true;
  }
  const title = target?.closest?.("[data-idp-board-title]");
  const field = title || target?.closest?.("[data-idp-board-objective]") || target?.closest?.(".idp-exercise-link-details [data-edit-field]");
  if (field) {
    updateExerciseField(activeRuntime, field, title ? "title" : "objective");
    return true;
  }
  const controller = getController(activeRuntime);
  const colorField = target?.closest?.("[data-session-tactical-color]");
  if (colorField) {
    const nextColor = idpPlayerBoardHelpers.normalizeTacticalColor(colorField.value);
    setLocalState(activeRuntime, { sessionPlannerTacticalColor: nextColor });
    if (controller.getSessionPlannerTacticalSelectedElementIds().length) {
      controller.updateSelectedSessionPlannerTacticalElement({ color: nextColor });
    }
    return true;
  }
  const widthField = target?.closest?.("[data-session-tactical-width]");
  if (widthField) {
    const nextWidth = idpPlayerBoardHelpers.normalizeTacticalLineWidth(widthField.value);
    setLocalState(activeRuntime, { sessionPlannerTacticalLineWidth: nextWidth });
    if (controller.getSelectedSessionPlannerTacticalElements().some(controller.isSessionPlannerTacticalStrokeElement)) {
      controller.updateSelectedSessionPlannerTacticalElement({ lineWidth: nextWidth });
    }
    return true;
  }
  return updateBoardLineStyle(target, controller);
}

function updateBoardLineStyle(target, controller) {
  const styleField = target?.closest?.("[data-session-tactical-style]");
  if (styleField) {
    controller.updateSessionPlannerTacticalLineStyle(styleField.value);
    return true;
  }
  return false;
}

export function handleIdpPlayerBoardChange(event, activeRuntime = {}) {
  const target = event?.target;
  const playerNumber = target?.closest?.("[data-idp-board-player-number]");
  if (playerNumber) {
    const selected = getController(activeRuntime).getSessionPlannerTacticalSelectedElementIds();
    const value = Number(playerNumber.value);
    if (selected.length === 1 && Number.isInteger(value) && value >= 0 && value <= 99) {
      getController(activeRuntime).updateSessionPlannerTacticalPlayerNumber(selected[0], String(value));
    }
    return true;
  }
  const focusField = target?.closest?.("[data-idp-board-focus]");
  if (focusField) {
    updateExerciseField(activeRuntime, focusField, "focusId");
    // Keep the draft and retry controls visible when the exercise leaves the filtered list.
    const ui = activeRuntime.store?.getState?.()?.ui;
    if (ui?.linkedFocusId && ui.linkedFocusId !== focusField.value) {
      activeRuntime.store.setState({ ui: { linkedFocusId: "" } });
      getRoot(activeRuntime)?.querySelector("[data-idp-board-focus]")?.focus({ preventScroll: true });
    }
    return true;
  }
  const controller = getController(activeRuntime);
  const visualUploadField = target?.closest?.("[data-session-upload-visual]");
  if (visualUploadField) {
    const file = visualUploadField.files?.[0] || null;
    visualUploadField.value = "";
    if (file) {
      activeRuntime.runAction?.(() => handleVisualUpload(activeRuntime, file));
    }
    return true;
  }
  const pitchModeField = target?.closest?.("[data-session-tactical-pitch-mode]");
  if (pitchModeField) {
    controller.setSessionPlannerTacticalPitchMode(pitchModeField.value);
    return true;
  }
  return updateBoardLineStyle(target, controller);
}

function handleIdpPlayerBoardCanvasClick(event, activeRuntime = {}, canvas = null, controller = getController(activeRuntime)) {
  controller?.handleSessionPlannerTacticalCanvasClick?.(event, canvas);
}

export function handleIdpPlayerBoardClick(event, activeRuntime = {}) {
  const target = event?.target;
  const controller = getController(activeRuntime);
  const callIfClosest = (selector, callback) => {
    const element = target?.closest?.(selector);
    if (!element) return false;
    event?.preventDefault?.();
    callback(element);
    return true;
  };
  if (callIfClosest("[data-idp-board-snap]", () => {
    const current = getIdpPlayerBoardRuntimeUi(activeRuntime).idpPlayerBoardSnapEnabled;
    setLocalState(activeRuntime, { sessionPlannerTacticalSnapEnabled: !current });
    syncIdpBoardToolbox(getRoot(activeRuntime), getIdpPlayerBoardRuntimeUi(activeRuntime), getCurrentBlock(activeRuntime));
  })) return true;
  if (callIfClosest("[data-idp-board-tool-group]", (el) => {
    if (el.closest(".idp-drawing-studio") && el.getAttribute("aria-selected") !== "true") {
      // Never leave a hidden tool (especially Erase) armed after a tab switch.
      setLocalState(activeRuntime, {
        sessionPlannerTacticalTool: "", sessionPlannerTacticalPendingPoint: null,
        sessionPlannerTacticalDraftLineState: null, sessionPlannerTacticalFreehandState: null,
      });
      controller.refreshSessionPlannerTacticalboardCanvas();
    }
    getRuntimeLocalUi(activeRuntime).idpPlayerBoardToolGroup = el.dataset.idpBoardToolGroup;
    setIdpBoardToolGroup(getRoot(activeRuntime), el.dataset.idpBoardToolGroup);
  })) return true;
  if (callIfClosest("[data-idp-board-select-tool]", () => {
    if (!canEdit(activeRuntime)) return;
    closeTransientTacticalState(activeRuntime);
    setLocalState(activeRuntime, { sessionPlannerTacticalTool: "" });
    controller.refreshSessionPlannerTacticalboardCanvas();
  })) return true;
  if (target?.matches?.("[data-session-visual-preview-overlay]")) {
    setPreviewOpen(activeRuntime, false);
    return true;
  }
  if (target?.matches?.("[data-session-tacticalboard-overlay]")) {
    setBoardOpen(activeRuntime, false);
    return true;
  }
  if (callIfClosest("[data-idp-board-preview], [data-session-preview-visual]", () => setPreviewOpen(activeRuntime, true))) return true;
  if (callIfClosest("[data-session-close-visual-preview]", () => setPreviewOpen(activeRuntime, false))) return true;
  if (callIfClosest("[data-idp-board-new]", (button) =>
    chooseExerciseStart(activeRuntime, button, (draft) => startNewExercise(activeRuntime, draft)))) return true;
  if (callIfClosest("[data-idp-board-exercise-search-toggle]", (button) => {
    setExerciseBankSearchOpen(activeRuntime, button.getAttribute("aria-expanded") !== "true");
  })) return true;
  if (callIfClosest("[data-idp-board-cancel-edit]", () => {
    activeRuntime.idpExerciseEdit = null;
    activeRuntime.store.setState({ ui: { idpPlayerBoardEditingInterventionId: "" } });
    getRoot(activeRuntime)?.querySelector(".idp-exercise-entry.is-active [data-idp-board-edit-details]")?.focus();
  })) return true;
  if (callIfClosest("[data-idp-board-edit-details]", (el) => {
    if (!canEdit(activeRuntime)) return;
    const id = el.dataset.idpBoardEditDetails || "";
    if (getCurrentBlock(activeRuntime).interventionId !== id) selectExercise(activeRuntime, id);
    activeRuntime.store?.setState?.({ ui: { idpPlayerBoardEditingInterventionId: id, message: "" } });
    getRoot(activeRuntime)?.querySelector?.("[data-idp-board-title]")?.focus?.();
  })) return true;
  if (callIfClosest("[data-idp-board-select]", (el) => selectExercise(activeRuntime, el.dataset.idpBoardSelect || ""))) return true;
  if (callIfClosest("[data-idp-board-load-more]", () => {
    const current = Number(activeRuntime.store?.getState?.()?.ui?.idpPlayerBoardExerciseVisibleCount || 3);
    activeRuntime.store?.setState?.({ ui: { idpPlayerBoardExerciseVisibleCount: Math.max(3, current + 3) } });
  })) return true;
  if (callIfClosest("[data-idp-board-open], [data-session-open-tacticalboard]", () => setBoardOpen(activeRuntime, true))) return true;
  if (callIfClosest("[data-session-close-tacticalboard]", () => setBoardOpen(activeRuntime, false))) return true;
  if (callIfClosest("[data-idp-board-save]", el => saveCurrentExercise(activeRuntime, el.closest?.(".idp-exercise-link-details")))) return true;
  if (callIfClosest("[data-session-tactical-number]", (el) => controller.updateSessionPlannerTacticalPlayerNumber(el.dataset.sessionTacticalNumberElement, el.dataset.sessionTacticalNumber))) return true;
  if (callIfClosest("[data-session-tactical-frame]", (el) => selectFrame(activeRuntime, el.dataset.sessionTacticalFrame))) return true;
  if (callIfClosest("[data-session-add-tactical-frame]", () => addFrame(activeRuntime))) return true;
  if (callIfClosest("[data-session-duplicate-tactical-frame]", () => duplicateFrame(activeRuntime))) return true;
  if (callIfClosest("[data-session-delete-tactical-frame]", () => deleteFrame(activeRuntime))) return true;
  if (callIfClosest("[data-session-arrange-tactical]", (el) => controller.arrangeSelectedSessionPlannerTacticalElements(el.dataset.sessionArrangeTactical))) return true;
  if (callIfClosest("[data-session-tactical-color-choice]", (el) => {
    const nextColor = idpPlayerBoardHelpers.normalizeTacticalColor(el.dataset.sessionTacticalColorChoice, createLocalState(activeRuntime).sessionPlannerTacticalColor);
    setLocalState(activeRuntime, { sessionPlannerTacticalColor: nextColor });
    if (controller.getSessionPlannerTacticalSelectedElementIds().length) {
      controller.updateSelectedSessionPlannerTacticalElement({ color: nextColor });
    }
    renderWorkspace(activeRuntime);
  })) return true;
  if (callIfClosest("[data-session-tactical-tool]", (el) => controller.setSessionPlannerTacticalTool(el.dataset.sessionTacticalTool))) return true;
  if (callIfClosest("[data-session-clear-board]", () => controller.clearSelectedSessionPlannerTacticalBoard())) return true;
  if (callIfClosest("[data-session-undo-board]", () => controller.undoSelectedSessionPlannerTacticalBoardAction())) return true;
  if (callIfClosest("[data-session-redo-board]", () => getBoardHistory(activeRuntime).redo("tactical"))) return true;
  if (callIfClosest("[data-session-copy-tactical-selected]", () => {
    controller.copySelectedSessionPlannerTacticalElements();
    syncIdpBoardToolbox(getRoot(activeRuntime), getIdpPlayerBoardRuntimeUi(activeRuntime), getCurrentBlock(activeRuntime));
  })) return true;
  if (callIfClosest("[data-session-paste-tactical-clipboard]", () => controller.pasteSessionPlannerTacticalClipboard())) return true;
  if (callIfClosest("[data-session-delete-tactical-selected]", () => controller.removeSelectedSessionPlannerTacticalElement())) return true;
  if (callIfClosest("[data-session-tactical-canvas]", (el) => handleIdpPlayerBoardCanvasClick(event, activeRuntime, el, controller))) return true;
  return false;
}

export function handleIdpPlayerBoardKeydown(event, activeRuntime = {}) {
  const ui = getIdpPlayerBoardRuntimeUi(activeRuntime);
  if (event.key === "Escape" && event.target?.closest?.(
    '[data-idp-board-exercise-search], [data-idp-board-exercise-search-toggle][aria-expanded="true"]'
  )) {
    event.preventDefault();
    setExerciseBankSearchOpen(activeRuntime, false);
    return true;
  }
  if (ui.idpPlayerBoardPreviewOpen && event.key === "Escape"
    && event.target?.closest?.("[data-session-visual-preview-overlay]")) {
    event.preventDefault();
    setPreviewOpen(activeRuntime, false);
    return true;
  }
  if (!ui.idpPlayerBoardOpen) return false;
  if (activeRuntime.idpEditorTimeline?.isPreviewing() || event.target?.closest?.(".platform-confirm-dialog")) return false;
  if (handleToolTabKey(event)) return true;
  if (event?.target?.closest?.("input, textarea, select, [contenteditable='true']")) return false;
  const controller = getController(activeRuntime);
  const key = String(event?.key || "");
  const lowerKey = key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && lowerKey === "z") {
    event.preventDefault?.();
    getBoardHistory(activeRuntime)[event.shiftKey ? "redo" : "undo"]("tactical");
    return true;
  }
  if (event.target?.closest?.(".idp-board-timeline")) return false;
  if (key === "Escape") {
    event.preventDefault?.();
    closeTransientTacticalState(activeRuntime);
    controller.refreshSessionPlannerTacticalboardCanvas();
    return true;
  }
  if ((event.metaKey || event.ctrlKey) && lowerKey === "c" && controller.getSessionPlannerTacticalSelectedElementIds().length) {
    event.preventDefault?.();
    controller.copySelectedSessionPlannerTacticalElements();
    return true;
  }
  if ((event.metaKey || event.ctrlKey) && lowerKey === "v") {
    event.preventDefault?.();
    controller.pasteSessionPlannerTacticalClipboard();
    return true;
  }
  const badgeKey = idpPlayerBoardHelpers.getTacticalPlayerBadgeFromKeyboardEvent(event);
  if (badgeKey && controller.updateSelectedSessionPlannerTacticalPlayerBadges(badgeKey)) {
    event.preventDefault?.();
    return true;
  }
  if ((key === "Backspace" || key === "Delete") && (ui.idpPlayerBoardPendingPoint || controller.getSessionPlannerTacticalSelectedElementIds().length)) {
    event.preventDefault?.();
    if (ui.idpPlayerBoardPendingPoint) {
      setLocalState(activeRuntime, { sessionPlannerTacticalPendingPoint: null });
      controller.refreshSessionPlannerTacticalboardCanvas();
      return true;
    }
    controller.removeSelectedSessionPlannerTacticalElement();
    return true;
  }
  return false;
}

function handlePointerDown(event, activeRuntime = {}) {
  if (!ensurePointerEventHasOpenBoardContext(event, activeRuntime)) return;
  getController(activeRuntime).startSessionPlannerTacticalDrag(event);
}

function handlePointerMove(event, activeRuntime = {}) {
  if (!ensurePointerEventHasOpenBoardContext(event, activeRuntime)) return;
  getController(activeRuntime).updateSessionPlannerTacticalDrag(event);
}

function shouldHandlePointerUpEvent(event, activeRuntime = {}) {
  if (!event || typeof event !== "object") return true;
  if (activeRuntime.idpPlayerBoardLastPointerUpEvent === event) return false;
  activeRuntime.idpPlayerBoardLastPointerUpEvent = event;
  return true;
}

function ensurePointerEventHasOpenBoardContext(event, activeRuntime = {}) {
  const ui = getIdpPlayerBoardRuntimeUi(activeRuntime);
  if (ui.idpPlayerBoardOpen) return true;
  const modal = event?.target?.closest?.(".session-tacticalboard-modal");
  if (!modal) return false;

  // The tactical modal is the visible source of truth while the coach is
  // drawing. If an IDP store repaint races a pointer event, keep the shared
  // Tactical Board controller in edit mode long enough to finish the gesture.
  getRuntimeLocalUi(activeRuntime).idpPlayerBoardOpen = true;
  return true;
}

function handlePointerUp(event, activeRuntime = {}) {
  if (!shouldHandlePointerUpEvent(event, activeRuntime)) return;
  if (!ensurePointerEventHasOpenBoardContext(event, activeRuntime)) return;
  const controller = getController(activeRuntime);
  controller.finishSessionPlannerTacticalDrag();
}

function handleDoubleClick(event, activeRuntime = {}) {
  if (!ensurePointerEventHasOpenBoardContext(event, activeRuntime)) return;
  const canvas = event?.target?.closest?.("[data-session-tactical-canvas]");
  if (!canvas) return;
  getController(activeRuntime).handleSessionPlannerTacticalCanvasDoubleClick(event, canvas);
}

export function bindIdpPlayerBoardEvents(activeRuntime = {}) {
  const root = getRoot(activeRuntime);
  const win = activeRuntime.context?.win || globalThis;
  if (root?.querySelector?.(".session-tacticalboard-modal")) {
    const state = getIdpPlayerBoardRuntimeUi(activeRuntime);
    mountIdpBoardToolbox(root, state);
    getBoardHistory(activeRuntime);
    syncIdpBoardToolbox(root, state, getCurrentBlock(activeRuntime));
  }
  if (!root || root.__idpPlayerBoardEventsBound) return;
  const pointerDown = (event) => handlePointerDown(event, activeRuntime);
  const pointerMove = (event) => handlePointerMove(event, activeRuntime);
  const pointerUp = (event) => handlePointerUp(event, activeRuntime);
  const doubleClick = (event) => handleDoubleClick(event, activeRuntime);
  const keydown = (event) => handleIdpPlayerBoardKeydown(event, activeRuntime);
  root.addEventListener?.("pointerdown", pointerDown);
  root.addEventListener?.("pointerup", pointerUp);
  root.addEventListener?.("dblclick", doubleClick);
  win.addEventListener?.("pointermove", pointerMove);
  win.addEventListener?.("pointerup", pointerUp);
  win.addEventListener?.("keydown", keydown, true);
  root.__idpPlayerBoardEventsBound = true;
  root.__idpPlayerBoardUnbind = () => {
    root.removeEventListener?.("pointerdown", pointerDown);
    root.removeEventListener?.("pointerup", pointerUp);
    root.removeEventListener?.("dblclick", doubleClick);
    win.removeEventListener?.("pointermove", pointerMove);
    win.removeEventListener?.("pointerup", pointerUp);
    win.removeEventListener?.("keydown", keydown, true);
    root.__idpPlayerBoardEventsBound = false;
  };
}
