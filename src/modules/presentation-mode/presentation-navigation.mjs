import { withPresentationStyles } from "./presentation-styles.mjs";
import { getSlideTemplateDefaults } from "./presentation-slide-templates.mjs";
import { copyPresentationSlideToDeck } from "./presentation-slide-transfer.mjs";
import { copySlideMedia, remapSlideMedia, shareOnOpen } from "./presentation-media-transfer.mjs";
import {
  noop, normalizeDateValue, normalizePresentationMeetingType,
} from "./presentation-deck-defaults.mjs";
import {
  normalizeSlideOrder, normalizeInfoSlide, normalizeDeck,
} from "./presentation-deck-normalization.mjs";

export function createPresentationNavigation(editor) {
  const { documentRef, getTodayValue, getSessionForDate, state, view } = editor;

  function normalizeOpenSlideType(value = "") {
    const slideType = String(value || "").trim().toLowerCase();
    return ["match-squad", "starting-xi"].includes(slideType) ? slideType : "";
  }

  function findOpenSlideIndex(model = {}, slideType = "") {
    const targetType = slideType === "starting-xi" ? "lineup" : slideType;
    return model.slides.findIndex((slide) => slide.type === targetType);
  }

  function createOpenTargetSlide(slideType = "") {
    const templateDefaults = getSlideTemplateDefaults(slideType);
    const nextId = `info-${state.dateValue}-${slideType}-${Date.now()}`;
    const currentSlideIds = editor.model.buildModel().slides.map((slide) => slide.id).filter(Boolean);
    editor.decks.writeDeckForDate(state.dateValue, (deck) => {
      const nextSlide = normalizeInfoSlide(
        {
          ...templateDefaults,
          id: nextId,
          title: editor.slides.getNewSlideDefaultTitle(templateDefaults.layout, templateDefaults),
        },
        0,
        state.dateValue,
        state.meetingType
      );
      return {
        ...deck,
        infoSlides: [...deck.infoSlides, nextSlide],
        slideOrder: normalizeSlideOrder([...currentSlideIds.filter((slideId) => slideId !== nextId), nextId]),
      };
    });
  }

  function getResolvedSlideOrderForDate(deck = {}, dateValue = "") {
    const session = getSessionForDate(dateValue) || { blocks: [] };
    const blocks = Array.isArray(session.blocks) ? session.blocks : [];
    const naturalSlideIds = [
      "cover",
      ...deck.infoSlides.map((slide) => slide.id).filter(Boolean),
      ...(!deck.overviewHidden || editor.model.hasTraining(dateValue, session) ? ["overview"] : []),
      ...blocks.map((block, index) => block.id || `block-${index + 1}`),
    ];
    const naturalSlideIdSet = new Set(naturalSlideIds);
    const orderedSlideIds = normalizeSlideOrder(deck.slideOrder).filter((slideId) => naturalSlideIdSet.has(slideId));
    const orderedSlideIdSet = new Set(orderedSlideIds);
    naturalSlideIds.forEach((slideId) => {
      if (!orderedSlideIdSet.has(slideId)) {
        orderedSlideIds.push(slideId);
      }
    });
    return orderedSlideIds;
  }

  const slideCopyDates = new Map();
  function slideActionKey(slideId) {
    return `${state.meetingType}:${state.dateValue}:${slideId}`;
  }

  function runSlideAction(action) {
    const showError = (message) => {
      const alert = view.root?.querySelector("[data-presentation-slide-action-error]");
      if (alert) { alert.textContent = message; alert.hidden = false; }
    };
    try {
      editor.text.textEditing.leave();
      if (editor.text.textEditing.hasPendingChanges()) {
        showError("Your text could not be saved. It remains as a recoverable draft. Try again before changing this slide.");
        return;
      }
      const result = action();
      if (result?.error) showError(result.error);
    } catch {
      showError("The slide could not be saved. Please try again. Your original slide is still available.");
    }
  }

  function copyActiveSlideToDate(targetDateValue = "") {
    editor.text.textEditing.leave();
    const targetDate = normalizeDateValue(targetDateValue, "");
    const sourceDate = state.dateValue;
    const meetingType = state.meetingType;
    const activeSlide = editor.model.buildModel().slides[state.slideIndex] || null;
    const sourceSlideId = String(activeSlide?.infoSlide?.id || "").trim();
    if (!targetDate || targetDate === sourceDate || !sourceSlideId) {
      return { copiedSlideId: "", dateValue: targetDate, ok: false };
    }

    const saveCopy = media => saveSlideCopy(sourceDate, meetingType, sourceSlideId, targetDate, media);
    if (editor.sharedMedia) {
      return copySlideMedia(editor, sourceSlideId, targetDate, saveCopy, open);
    }
    return saveCopy();
  }

  function saveSlideCopy(sourceDate, meetingType, sourceSlideId, targetDate, media) {
    // An asynchronous media copy must not overwrite unrelated edits made while it ran.
    const store = editor.decks.readStore();
    const sourceDeck = editor.decks.getDeckFromStore(store, sourceDate, meetingType);
    const targetDeck = editor.decks.getDeckFromStore(store, targetDate, meetingType);
    if (!editor.decks.canWrite(targetDeck)) return { error: "You cannot edit that meeting." };
    const timestamp = Date.now();
    const copied = copyPresentationSlideToDeck({
      sourceDeck,
      targetDeck,
      sourceSlideId,
      targetDateValue: targetDate,
      targetSlideOrder: getResolvedSlideOrderForDate(targetDeck, targetDate),
      timestamp,
    });
    if (!copied.copiedSlideId) {
      return { copiedSlideId: "", dateValue: targetDate, ok: false };
    }
    if (media) copied.deck = remapSlideMedia(copied.deck, copied.copiedSlideId, media);

    editor.decks.writeStore(
      editor.decks.writeDeckToStore(
        store,
        targetDate,
        normalizeDeck(
          {
            ...copied.deck,
            updatedAt: new Date(timestamp).toISOString(),
          },
          targetDate,
          meetingType
        ),
        meetingType
      )
    );
    if (!media) open(targetDate, meetingType, { slideId: copied.copiedSlideId });
    return { copiedSlideId: copied.copiedSlideId, dateValue: targetDate, ok: true };
  }

  let cancelOpening;
  function open(dateValue = "", meetingType = "team", options = {}) {
    cancelOpening?.();
    const target = {
      dateValue: normalizeDateValue(dateValue, getTodayValue()),
      meetingType: normalizePresentationMeetingType(meetingType),
    };
    const ready = () => openVerified(target, options);
    return editor.access ? editor.access.authorize(target, ready) : ready();
  }

  function openVerified({ dateValue, meetingType }, options) {
    editor.drag.clearSelection();
    view.automaticMedia?.abort();
    view.automaticMedia = null;
    view.root?.querySelector("[data-presentation-media-status]")?.remove();
    view.cancelMediaTransfer?.();
    editor.sharedMedia?.reset?.();
    view.meetingSession = Symbol();
    view.slideFinder?.close();
    view.cancelDatePicker?.();
    editor.player.playbackSession.reset();
    view.cancelSlideDialog?.();
    view.cancelSlideDialog = null;
    editor.tools.objectTools.cancel(); editor.tools.motionPlayback.stop();
    editor.text.textEditing.leave();
    editor.setPieces.setPiecePlayback.stop({ resetFrame: false });
    view.fullscreenIntent = false;
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    editor.decks.resetEditorInteractions();
    state.dateValue = dateValue;
    state.meetingType = meetingType;
    state.presenting = Boolean(editor.access?.viewing());
    state.slideIndex = 0;
    state.editorOpen = false;
    editor.leaderboard.clearLeaderboardRefresh();
    view.leaderboardRefreshAttempts = 0;
    editor.decks.resetUndoHistory();
    const slideType = normalizeOpenSlideType(options.slideType);
    if (options.slideId) {
      state.slideIndex = Math.max(0, editor.model.buildModel().slides.findIndex(slide => slide.id === options.slideId));
    } else if (slideType) {
      let slideIndex = findOpenSlideIndex(editor.model.buildModel(), slideType);
      if (slideIndex < 0 && options.createIfMissing === true && !state.presenting) {
        createOpenTargetSlide(slideType);
        slideIndex = findOpenSlideIndex(editor.model.buildModel(), slideType);
      }
      state.slideIndex = slideIndex >= 0 ? slideIndex : 0;
    }
    cancelOpening = withPresentationStyles(documentRef, () => {
      state.isOpen = true;
      editor.stage.render();
      editor.stage.ensureRoot().querySelector("[data-presentation-stage]")?.focus?.();
      shareOnOpen(editor);
    });
  }

  function close() {
    editor.drag.clearSelection();
    editor.selection.marquee.clear();
    cancelOpening?.();
    view.automaticMedia?.abort();
    view.cancelMediaTransfer?.();
    editor.sharedMedia?.reset?.();
    view.slideFinder?.close();
    view.cancelDatePicker?.();
    editor.player.playbackSession.reset();
    editor.tools.inlineText.clear();
    view.cancelSlideDialog?.();
    view.cancelSlideDialog = null;
    editor.tools.lineupEditor.close();
    editor.tools.objectTools.cancel(); editor.tools.motionPlayback.stop();
    editor.text.textEditing.leave();
    editor.player.exercisePlayback.reset();
    editor.setPieces.setPiecePlayback.stop({ resetFrame: false });
    view.fullscreenIntent = false;
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    editor.decks.resetEditorInteractions();
    state.isOpen = false;
    editor.weekSchedule.clear();
    editor.access?.reset();
    editor.player.thumbnails.reset();
    view.renderedModel = null;
    state.dragSlideModel = null;
    view.pendingDragRender = false;
    state.editorOpen = false;
    state.presenting = false;
    editor.leaderboard.clearLeaderboardRefresh();
    view.leaderboardRefreshAttempts = 0;
    editor.decks.resetUndoHistory();
    if (documentRef.fullscreenElement && view.root?.contains(documentRef.fullscreenElement)) {
      documentRef.exitFullscreen?.().catch?.(noop);
    }
    if (view.root) {
      view.root.hidden = true;
      view.root.innerHTML = "";
    }
    editor.stage.disconnectStageMetrics();
    documentRef.body.classList.remove("is-presentation-mode-open");
    editor.decks.clearEditorInteractionClasses();
  }

  function goToSlide(index) {
    editor.drag.clearSelection();
    if (state.presenting && (Number(index) < 0 || Number(index) >= editor.model.buildModel().slides.length)) return;
    editor.tools.objectTools.cancel(); editor.tools.motionPlayback.stop();
    editor.text.textEditing.leave();
    editor.setPieces.setPiecePlayback.stop({ resetFrame: false });
    const slideCount = editor.model.buildModel().slides.length;
    state.slideIndex = Math.min(Math.max(0, Number(index) || 0), Math.max(0, slideCount - 1));
    state.editorOpen = false;
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    editor.decks.resetEditorInteractions();
    editor.decks.clearEditorInteractionClasses();
    editor.stage.render();
  }

  function startFullscreen(dualDisplay = false) {
    editor.drag.clearSelection();
    editor.tools.objectTools.cancel(); editor.tools.motionPlayback.stop();
    editor.text.textEditing.leave();
    const currentRoot = editor.stage.ensureRoot();
    view.fullscreenIntent = !dualDisplay;
    if (view.fullscreenIntent) currentRoot.requestFullscreen?.().catch?.(noop);
    state.activeShapeTarget = null;
    state.activeTextTarget = null;
    editor.decks.resetEditorInteractions();
    state.presenting = true;
    state.editorOpen = false;
    editor.decks.clearEditorInteractionClasses();
    editor.stage.render();
  }

  function exitFullscreen() {
    if (editor.access?.viewing()) return close();
    view.fullscreenIntent = false;
    documentRef.exitFullscreen?.().catch?.(noop);
    state.presenting = false;
    editor.stage.render();
  }

  return {
    getResolvedSlideOrderForDate, slideCopyDates, slideActionKey, runSlideAction,
    copyActiveSlideToDate, open, close, goToSlide, startFullscreen, exitFullscreen,
  };
}
