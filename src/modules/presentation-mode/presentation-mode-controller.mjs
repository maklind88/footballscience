import { revealActiveSlide } from "./presentation-slide-navigator.mjs";
import { createPresentationLocalMediaStore } from "./presentation-local-media-store.mjs";
import { createPresentationSharedMedia } from "./presentation-shared-media.mjs";
import { presentationTextDraftStorageKey } from "./presentation-text-editing.mjs";
import { createPresentationPlayerModels } from "./presentation-player-models.mjs";
import {
  noop, defaultReadJson, defaultWriteJson, defaultFormatDateLabel,
} from "./presentation-deck-defaults.mjs";
import { createPresentationLeaderboardRefresh } from "./presentation-leaderboard-refresh.mjs";
import { createWeekFeed } from "./presentation-week-feed.mjs";
import { createPresentationDeckHistory } from "./presentation-deck-history.mjs";
import { createPresentationSlideModel } from "./presentation-slide-model.mjs";
import { createPresentationStageRendering } from "./presentation-stage-rendering.mjs";
import { createPresentationNavigation } from "./presentation-navigation.mjs";
import { createPresentationFieldUpdates } from "./presentation-field-updates.mjs";
import { createPresentationObjectSelection } from "./presentation-object-selection.mjs";
import { createPresentationTextBoxActions } from "./presentation-text-box-actions.mjs";
import { createPresentationShapeActions } from "./presentation-shape-actions.mjs";
import { createPresentationSlideEditing } from "./presentation-slide-editing.mjs";
import { createSlideContextMenu } from "./presentation-slide-context.mjs";
import { createPresentationContextActions } from "./presentation-context-actions.mjs";
import { createPresentationClicks } from "./presentation-clicks.mjs";
import { createPresentationKeyboard } from "./presentation-keyboard.mjs";
import { createPresentationPaste } from "./presentation-paste.mjs";
import { createPresentationSlideDrag } from "./presentation-slide-drag.mjs";
import { createPresentationEditorTools } from "./presentation-editor-tools.mjs";
import { createPresentationPlayback } from "./presentation-playback.mjs";
import { createPresentationSetPiecePlayback } from "./presentation-set-piece-playback.mjs";
import { createPresentationLocalMediaActions } from "./presentation-local-media-actions.mjs";
import { createPresentationSlideOrder } from "./presentation-slide-order.mjs";
import { createPresentationTextInput } from "./presentation-text-input.mjs";
import { createPresentationAccess } from "./presentation-access.mjs";
import { createPresentationPointerInput } from "./presentation-pointer-input.mjs";
export { presentationTextDraftStorageKey };
export { mergeDashboardPresentationStatePreservingLocalEdits } from "./presentation-deck-merge.mjs";

export const dashboardPresentationStorageKey = "football-dashboard-presentation-mode-v1";

export function createPresentationModeController(dependencies = {}) {
  const {
    documentRef = globalThis.document,
    win = globalThis.window,
    renderer,
    storageKey = dashboardPresentationStorageKey,
    readJson = defaultReadJson,
    writeJson = defaultWriteJson,
    getTodayValue = () => new Date().toISOString().slice(0, 10),
    getPasses = () => [],
    getSessionForDate = () => ({ blocks: [] }),
    getScheduleEventsForDate = () => [],
    getScheduleMainEvent = (events = []) => events[0] || null,
    getScheduledSessionTitle = () => "",
    getPeriodizationDay = () => ({}),
    getTeam = () => ({}),
    getTeamName = () => "Football Science",
    getTeamLogoUrl = () => "",
    getSetPiecesState = () => ({ plays: [] }),
    getPlayerProfilesState = () => ({ players: [] }),
    getBirthdayCalendar = () => ({ items: [], todayCount: 0 }),
    canViewLeaderboard = () => false,
    getLeaderboardSnapshot = () => ({ status: "unavailable", standings: [] }),
    formatDateLabel = defaultFormatDateLabel,
    isEditableTarget = () => false,
    onDeckChange = noop,
  } = dependencies;
  const {
    getLineupPlayerOptions, getMedicalRecommendationsForDate, getPlayerSummaryForBlock,
  } = createPresentationPlayerModels(dependencies);
  const localMediaStore = dependencies.localMediaStore || createPresentationLocalMediaStore({ win });

  const state = {
    activeShapeTarget: null,
    activeTextTarget: null,
    bound: false,
    contextMenu: null,
    dateValue: "",
    drawShape: null,
    dragSlideIndex: null,
    dragSlideModel: null,
    dragShape: null,
    dragTextField: null,
    dragTextBox: null,
    editorOpen: false,
    isOpen: false,
    meetingType: "team",
    presenting: false,
    resizeShape: null,
    resizeInfoMedia: null,
    resizeTextField: null,
    resizeTextBox: null,
    slideDropTarget: null,
    setPiecePhaseBySlide: {},
    setPiecePlayback: {
      isPlaying: false,
      isPaused: false,
      loop: false,
      progress: 0,
      speed: 1,
    },
    shapeDrawTool: null,
    slideIndex: 0,
    redoStack: [],
    undoStack: [],
  };
  const localMediaAttachments = new Map();
  const localMediaFileIds = new WeakMap();
  const localMediaHydrationIds = new Set();

  const view = {
    root: null,
    cancelSlideDialog: null,
    cancelDatePicker: null,
    slideFinder: null,
    renderedModel: null,
    pendingDragRender: false,
    leaderboardRefreshAttempts: 0,
    fullscreenIntent: false,
  };

  // Each meeting controller owns its state and its collaborators. Cross-references
  // are resolved on user actions, after the editor is fully assembled.
  const editor = {
    dependencies, documentRef, win, renderer, state, view, getPlayerProfilesState, storageKey,
    readJson, writeJson, onDeckChange, isEditableTarget, getTodayValue, getSessionForDate,
    localMediaStore, localMediaAttachments, localMediaFileIds, getSetPiecesState,
    canViewLeaderboard, getLeaderboardSnapshot, getPasses, getScheduleEventsForDate,
    getScheduleMainEvent, getScheduledSessionTitle, getPeriodizationDay, getTeam, getTeamName,
    getTeamLogoUrl, getBirthdayCalendar, formatDateLabel, getLineupPlayerOptions,
    getMedicalRecommendationsForDate, getPlayerSummaryForBlock, localMediaHydrationIds,
  };

  editor.leaderboard = createPresentationLeaderboardRefresh(editor);
  editor.weekSchedule = createWeekFeed(editor);
  editor.decks = createPresentationDeckHistory(editor);
  editor.model = createPresentationSlideModel(editor);
  editor.stage = createPresentationStageRendering(editor);
  editor.navigation = createPresentationNavigation(editor);
  editor.fields = createPresentationFieldUpdates(editor);
  editor.selection = createPresentationObjectSelection(editor);
  editor.boxes = createPresentationTextBoxActions(editor);
  editor.shapes = createPresentationShapeActions(editor);
  editor.slides = createPresentationSlideEditing(editor);
  editor.menu = createPresentationContextActions(editor);
  editor.clicks = createPresentationClicks(editor);
  editor.keyboard = createPresentationKeyboard(editor);
  editor.drag = createPresentationSlideDrag(editor);
  editor.tools = createPresentationEditorTools(editor);
  editor.player = createPresentationPlayback(editor);
  editor.setPieces = createPresentationSetPiecePlayback(editor);
  editor.media = createPresentationLocalMediaActions(editor);
  editor.order = createPresentationSlideOrder(editor);
  editor.text = createPresentationTextInput(editor);
  editor.access = createPresentationAccess(editor);
  editor.sharedMedia = createPresentationSharedMedia(editor);
  editor.pointer = createPresentationPointerInput(editor);
  editor.slideContext = createSlideContextMenu(editor);

  function bindInteractions() {
    if (state.bound) {
      return;
    }
    state.bound = true;
    documentRef.addEventListener("pointerdown", editor.pointer.handleTextActivation, true);
    documentRef.addEventListener("pointermove", event => editor.tools.lineupEditor.move(event), { capture: true, passive: false });
    documentRef.addEventListener("pointerup", event => editor.tools.lineupEditor.up(event), true);
    documentRef.addEventListener("pointercancel", () => editor.tools.lineupEditor.cancel(), true);
    documentRef.addEventListener("pointermove", event => editor.tools.objectTools.move(event), true);
    documentRef.addEventListener("pointerup", event => editor.tools.objectTools.up(event), true);
    documentRef.addEventListener("pointercancel", event => editor.tools.objectTools.up(event), true);
    for (const [move, finish] of [
      ...editor.pointer.fieldGestures.gestures,
      ...editor.pointer.boxGestures.gestures,
      ...editor.pointer.shapeGestures.gestures,
    ]) {
      documentRef.addEventListener("pointermove", move, true);
      documentRef.addEventListener("pointerup", finish, true);
      documentRef.addEventListener("pointercancel", finish, true);
    }
    documentRef.addEventListener("click", editor.clicks.handleClick);
    documentRef.addEventListener("keydown", editor.slideContext.keyboard, true);
    documentRef.addEventListener("contextmenu", event => {
      if (!editor.slideContext.open(event)) editor.menu.openContextMenu(event);
    });
    documentRef.addEventListener("focus", editor.text.handleFocusin, true);
    documentRef.addEventListener("focusin", editor.text.handleFocusin, true);
    documentRef.addEventListener("focusout", editor.text.handleFocusout, true);
    documentRef.addEventListener("selectionchange", () => {
      if (state.isOpen && !state.presenting && documentRef.activeElement?.matches?.("[data-presentation-text-field]")) {
        editor.tools.inlineText.sync();
      }
    });
    win?.addEventListener?.("pagehide", editor.text.textEditing.flush);
    win?.addEventListener?.("beforeunload", editor.text.textEditing.beforeUnload);
    documentRef.addEventListener("input", editor.text.handleInput);
    documentRef.addEventListener("change", editor.text.handleChange);
    documentRef.addEventListener("keydown", editor.keyboard.handleKeydown);
    documentRef.addEventListener("paste", createPresentationPaste(editor));
    documentRef.addEventListener("dragstart", editor.drag.handleSlideDragStart);
    documentRef.addEventListener("dragenter", editor.drag.handleSlideDragOver);
    documentRef.addEventListener("dragleave", editor.drag.handleSlideDragLeave);
    documentRef.addEventListener("dragover", editor.drag.handleSlideDragOver);
    documentRef.addEventListener("drop", editor.drag.handleSlideDrop);
    documentRef.addEventListener("dragend", editor.drag.handleSlideDragEnd);
    documentRef.addEventListener("fullscreenchange", () => {
      if (!state.isOpen || editor.access?.viewing()) {
        return;
      }
      if (view.renderedModel?.dualDisplay) { editor.stage.scheduleStageMetrics(); return; }
      const rootIsFullscreen = Boolean(documentRef.fullscreenElement && view.root?.contains(documentRef.fullscreenElement));
      if (rootIsFullscreen && !view.fullscreenIntent) {
        documentRef.exitFullscreen?.().catch?.(noop);
      }
      if (!rootIsFullscreen) {
        view.fullscreenIntent = false;
      }
      const isPresenting = Boolean(view.fullscreenIntent && rootIsFullscreen);
      if (state.presenting !== isPresenting) {
        state.presenting = isPresenting;
        editor.stage.render();
      }
      editor.stage.scheduleStageMetrics();
    });
    win?.addEventListener?.("resize", () => {
      editor.stage.scheduleStageMetrics();
      if (state.isOpen && !state.presenting) revealActiveSlide(view.root);
    });
  }

  return {
    addSetPieceVariantToTeamMeeting: editor.slides.addSetPieceVariantToTeamMeeting,
    bindInteractions,
    buildModel: editor.model.buildModel,
    close: editor.navigation.close,
    copyActiveSlideToDate: editor.navigation.copyActiveSlideToDate,
    getDeckForDate: editor.decks.getDeckForDate,
    getSetPieceReferenceUsage: editor.decks.getSetPieceReferenceUsage,
    open: editor.navigation.open,
    readStore: editor.decks.readStore,
    render: editor.stage.render,
    writeDeckForDate: editor.decks.writeDeckForDate,
  };
}
