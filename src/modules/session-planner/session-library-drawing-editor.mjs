import { defaultClamp } from "./session-planner-defaults.mjs";
import { trainingArea } from "../tactical-board/training-area.mjs";
import { createSessionPlannerLocalUiState } from "./session-planner-local-ui-state.mjs";
import { sessionPlannerTacticalMaxFrames, sessionPlannerTacticalPitchModeOptions, sessionPlannerTacticalSnapStep } from "./session-planner-options.mjs";
import { createSessionPlannerTacticalController } from "./session-planner-tactical-controller.mjs";
import { createSessionPlannerTacticalHelpers } from "./session-planner-tactical-helpers.mjs";
import { prepareTacticalViewport } from "./session-planner-tactical-viewport.mjs";
import { createSessionPlannerVisualRenderer } from "./session-planner-visual-renderer.mjs";
import { createSessionPlannerVisualUploadHelpers } from "./session-planner-visual-upload.mjs";
import { createSessionPlannerWorkspaceBoards } from "./session-planner-workspace-boards.mjs";

function snapshot({ tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode, visualImage }) {
  return structuredClone({ tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode, visualImage });
}

// Include background changes in the same undo stack as drawings. No session history is involved.
function createDrawingHistory(draft, restore) {
  const initial = snapshot(draft);
  const states = [initial];
  let index = 0;
  function move(delta) {
    if (!states[index + delta]) return false;
    index += delta;
    Object.assign(draft, snapshot(states[index]));
    restore();
    return true;
  }
  return {
    undo: () => move(-1),
    redo: () => move(1),
    record() {
      states.splice(index + 1, Infinity, snapshot(draft));
      if (states.length > 80) states.shift();
      index = states.length - 1;
    },
    changes() {
      const patch = snapshot(draft);
      if (JSON.stringify(patch) === JSON.stringify(initial)) return null;
      if (patch.visualImage === initial.visualImage) delete patch.visualImage;
      return patch;
    },
  };
}

function createDraftRenderer(helpers, boards, local, getPlayerProfilesState) {
  const tactical = boards.sessionPlannerTacticalController;
  return createSessionPlannerVisualRenderer({
    ...helpers, getPlayerProfilesState, libraryDrawing: true,
    showPitchDimensionsInSelect: true, compactHeader: true, plannerToolbox: true,
    getPitchModeOptions: () => sessionPlannerTacticalPitchModeOptions,
    isTacticalElementSelected: tactical.isSessionPlannerTacticalElementSelected,
    isTacticalEndpointElement: tactical.isSessionPlannerTacticalEndpointElement,
    renderSelectionBox: tactical.renderSessionPlannerTacticalSelectionBox,
    ensureTacticalFrames: boards.ensureSessionPlannerTacticalFrames,
    getTacticalActiveFrameId: boards.getSessionPlannerTacticalActiveFrameId,
    getTacticalSelectedElementIds: tactical.getSessionPlannerTacticalSelectedElementIds,
    getTacticalNumberPickerElementId: () => local.sessionPlannerTacticalNumberPickerElementId,
    clearTacticalNumberPickerElementId: () => { local.sessionPlannerTacticalNumberPickerElementId = ""; },
    getState: () => ({
      tacticalboardOpen: local.sessionPlannerTacticalboardOpen,
      tool: local.sessionPlannerTacticalTool,
      color: local.sessionPlannerTacticalColor,
      lineWidth: local.sessionPlannerTacticalLineWidth,
      lineStyle: local.sessionPlannerTacticalLineStyle,
      pendingPoint: local.sessionPlannerTacticalPendingPoint,
      selectedElementId: local.sessionPlannerTacticalSelectedElementId,
      draftLineState: local.sessionPlannerTacticalDraftLineState,
      freehandState: local.sessionPlannerTacticalFreehandState,
    }),
  });
}

function createDraftBoards({ draft, host, local, helpers, history, canEdit, confirmSessionPlannerAction,
  getPlayerProfilesState, render, showToast, win, maxFrames }) {
  const boards = createSessionPlannerWorkspaceBoards({
    local, confirmSessionPlannerAction,
    getSessionPlannerSelectedBlock: () => draft,
    getSessionPlannerPlayerBoardProfileState: getPlayerProfilesState,
    getSessionPlannerTacticalEndpointCoordinates: (...args) => renderer.getTacticalEndpointCoordinates(...args),
    renderSessionPlannerExerciseVisual: (...args) => renderer.renderExerciseVisual(...args),
    renderSessionPlannerWorkspace: render,
    deps: {
      ...helpers, win, ui: { sessionPlannerWorkspace: host },
      canEditSessionPlanner: canEdit, clamp: defaultClamp,
      createSessionPlannerTacticalController, sessionPlannerTacticalMaxFrames: maxFrames, sessionPlannerTacticalSnapStep,
      cloneSessionPlannerTacticalElement: helpers.cloneTacticalElement,
      cloneSessionPlannerTacticalFrame: helpers.cloneTacticalFrame,
      createSessionPlannerLineElement: helpers.createLineElement,
      createSessionPlannerStableId: helpers.createStableId,
      isSessionPlannerTacticalGoalType: helpers.isTacticalGoalType,
      isSessionPlannerTacticalPlayerType: helpers.isTacticalPlayerType,
      normalizeSessionPlannerTacticalFrames: helpers.normalizeTacticalFrames,
      normalizeSessionPlannerTacticalPitchMode: helpers.normalizeTacticalPitchMode,
      normalizeSessionPlannerTacticalPlayerBadge: helpers.normalizeTacticalPlayerBadge,
      showSessionPlannerToast: showToast,
      undoSessionPlannerBoardHistory: history.undo,
      markSessionPlannerBlockFieldsUpdated: () => {},
      writeSessionPlannerState: history.record,
    },
  });
  const renderer = createDraftRenderer(helpers, boards, local, getPlayerProfilesState);
  return { boards, renderer };
}

// Keep window-level pointer events while limiting keyboard shortcuts to this editor.
// All listeners, including global clipboard handlers, expire when this draft closes.
function bindingWindow(win, host, signal) {
  return {
    getSelection: () => win.getSelection(),
    addEventListener(type, callback, capture = false) {
      const target = ["keydown", "keyup", "copy", "paste"].includes(type) ? host : win;
      target.addEventListener(type, callback, { capture, signal });
    },
  };
}

export function openLibraryDrawingEditor({
  exercise, dialog, onApply, canEditSessionPlanner, confirmSessionPlannerAction, bindRuntime,
  getPlayerProfilesState = () => ({}),
  maxFrames = sessionPlannerTacticalMaxFrames, allowImageUpload = true,
}) {
  if (!dialog?.isConnected || !exercise || !canEditSessionPlanner()) return;
  const doc = dialog.ownerDocument;
  if (doc.querySelector(".session-library-board-host")) return;
  const win = doc.defaultView;
  // A native modal makes the rest of the document inert. Open the drawing
  // above it without closing the caller or losing the unsaved form fields.
  const parent = dialog.closest("dialog[open]");
  const host = doc.createElement(parent ? "dialog" : "div");
  host.className = "session-library-board-host";
  const previousFocus = doc.activeElement;
  const scope = new AbortController();
  const { signal } = scope;
  const local = createSessionPlannerLocalUiState().state;
  local.sessionPlannerTacticalboardOpen = true;
  const draft = { id: "library-" + exercise.id, title: exercise.title, diagram: exercise.diagram, ...snapshot(exercise) };
  const area = trainingArea(exercise.trainingArea);
  if (area) draft.trainingArea = area;
  const canEdit = () => !signal.aborted && dialog.isConnected && host.isConnected && canEditSessionPlanner();
  const helpers = createSessionPlannerTacticalHelpers({
    tacticalPitchModeOptions: sessionPlannerTacticalPitchModeOptions,
    tacticalMaxFrames: maxFrames,
    getSelectedBlock: () => draft,
    getLineState: () => ({
      color: local.sessionPlannerTacticalColor,
      lineWidth: local.sessionPlannerTacticalLineWidth,
      lineStyle: local.sessionPlannerTacticalLineStyle,
    }),
  });
  const history = createDrawingHistory(draft, () => {
    boards.tacticalFramesController.reset();
    render();
  });
  const { boards, renderer } = createDraftBoards({
    draft, host, local, helpers, history, canEdit, confirmSessionPlannerAction, getPlayerProfilesState,
    render, showToast, win, maxFrames,
  });
  let bindings = {};
  let uploadPending = false;
  let toastTimer;
  function showToast(message) {
    const status = host.querySelector("[data-drawing-status]");
    if (!status) return;
    status.textContent = message;
    win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(() => { status.textContent = ""; }, 4500);
  }
  function render() {
    if (!canEdit()) return;
    const restore = prepareTacticalViewport(host);
    host.innerHTML = renderer.renderTacticalboardOverlay(boards.tacticalFramesController.getEditorBlock());
    if (!allowImageUpload) host.querySelector(".session-tacticalboard-upload")?.remove();
    host.querySelector("[data-session-close-tacticalboard]").disabled = uploadPending;
    boards.tacticalPlaybackController.mount();
    boards.tacticalRosterController.mount();
    restore();
    host.querySelector("[data-session-tactical-canvas]")?.focus({ preventScroll: true });
  }
  async function upload(file) {
    if (!allowImageUpload || !canEdit() || uploadPending || !file?.type.startsWith("image/")) return;
    uploadPending = true;
    host.querySelector("[data-session-close-tacticalboard]").disabled = true;
    try {
      const image = await createSessionPlannerVisualUploadHelpers().normalizeVisualUpload(file);
      if (!canEdit() || !image || image === draft.visualImage) return;
      draft.visualImage = image;
      history.record();
      render();
    } catch {
      showToast("Could not read this image.");
    } finally {
      uploadPending = false;
      if (canEdit()) host.querySelector("[data-session-close-tacticalboard]").disabled = false;
    }
  }

  function close() {
    if (signal.aborted) return;
    local.sessionPlannerTacticalboardOpen = false;
    scope.abort();
    observer.disconnect();
    win.clearTimeout(toastTimer);
    boards.tacticalPlaybackController.destroy();
    boards.tacticalFramesController.reset();
    Object.values(bindings).forEach(controller => controller?.unbind?.());
    if (parent) host.close();
    host.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }
  async function cancel() {
    if (history.changes() && !(await confirmSessionPlannerAction({
      title: "Discard drawing changes?", message: "Your text edits will stay in the library draft.",
      confirmLabel: "Discard", tone: "warning", signal, parentDialog: parent ? host : undefined,
    }))) return;
    close();
  }
  function apply() {
    if (!canEdit()) return close();
    if (uploadPending) return;
    const patch = history.changes();
    close();
    if (patch && dialog.isConnected) onApply(patch);
  }

  doc.body.append(host);
  if (parent) {
    host.setAttribute("role", "presentation");
    host.addEventListener("cancel", event => { event.preventDefault(); cancel(); }, { signal });
    parent.addEventListener("close", close, { signal });
    host.showModal();
  }
  const observer = new win.MutationObserver(() => {
    if (!dialog.isConnected || !host.isConnected) return close();
    // Selection changes replace the focused canvas. Keep shortcuts local to the new one.
    if (doc.activeElement === doc.body && !doc.querySelector("[data-platform-confirm-layer]")) {
      host.querySelector("[data-session-tactical-canvas]")?.focus({ preventScroll: true });
    }
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  win.addEventListener("platform:open-workspace", close, { signal });
  host.addEventListener("click", event => {
    if (event.target.closest("[data-library-cancel-drawing]") || event.target.matches("[data-session-tacticalboard-overlay]")) {
      event.stopImmediatePropagation();
      cancel();
    }
  }, { signal });
  host.addEventListener("keydown", event => {
    if (event.key === "Tab") {
      const controls = Array.from(host.querySelectorAll("button:enabled,input:enabled,select:enabled,[tabindex='0']"))
        .filter(node => node.tabIndex >= 0 && node.getClientRects().length);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (event.key !== "Escape" || local.sessionPlannerTacticalPendingPoint || local.sessionPlannerTacticalSelectedElementIds.length) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    cancel();
  }, { signal, capture: true });
  try {
    bindings = bindRuntime({
      workspaceElement: host, localUiState: local, win: bindingWindow(win, host, signal),
      canEditSessionPlanner: canEdit, normalizers: helpers, boardHistory: history,
      getPlayerBadgeFromKeyboardEvent: helpers.getTacticalPlayerBadgeFromKeyboardEvent,
      runtimeDelegates: {
        ...boards, ...boards.sessionPlannerTacticalController,
        getSessionPlannerSelectedBlock: () => draft,
        renderSessionPlannerWorkspace: render,
        setSessionPlannerTacticalboardOpen: apply,
        handleSessionPlannerVisualUpload: upload,
      },
    });
    render();
  } catch (error) {
    close();
    throw error;
  }
  return close;
}
