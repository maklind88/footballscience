import {
  maxUndoHistory, clonePlain, normalizeDateValue, normalizePresentationMeetingType,
} from "./presentation-deck-defaults.mjs";
import { isPresentationWriter, normalizeDeck, normalizeStore } from "./presentation-deck-normalization.mjs";

export function createPresentationDeckHistory(editor) {
  const { documentRef, storageKey, readJson, writeJson, onDeckChange, state } = editor;

  function readStore() {
    return normalizeStore(readJson(storageKey, {}), editor.dependencies.accessServices?.getUser()?.id || "");
  }

  function canWrite({ access }) {
    return !editor.access?.viewing() && (!access || (isPresentationWriter(access.mode)
      && access.userId === editor.dependencies.accessServices?.getUser()?.id));
  }

  function getSetPieceReferenceUsage(reference = {}) {
    const playId = String(reference.playId || "").trim();
    const variantId = String(reference.variantId || "").trim();
    if (!playId) return { count: 0, dates: [], slideIds: [] };
    const matches = [];
    Object.entries(readStore().decks || {}).forEach(([dateValue, deck]) => {
      (deck?.infoSlides || []).forEach((slide) => {
        if (
          slide.layout === "set-piece" &&
          slide.setPiecePlayId === playId &&
          (!variantId || slide.setPieceVariantId === variantId)
        ) {
          matches.push({ dateValue, slideId: slide.id });
        }
      });
    });
    return {
      count: matches.length,
      dates: [...new Set(matches.map((match) => match.dateValue))].sort(),
      slideIds: matches.map((match) => match.slideId),
    };
  }

  function writeStore(store) {
    writeJson(storageKey, normalizeStore(store));
    onDeckChange();
  }

  function getDeckFromStore(store = {}, dateValue = state.dateValue, meetingType = state.meetingType) {
    const safeMeetingType = normalizePresentationMeetingType(meetingType);
    if (safeMeetingType === "technical") {
      return normalizeDeck(store.meetingDecks?.technical?.[dateValue], dateValue, safeMeetingType);
    }
    return normalizeDeck(store.decks?.[dateValue], dateValue, safeMeetingType);
  }

  function writeDeckToStore(store = {}, dateValue = state.dateValue, deck = {}, meetingType = state.meetingType) {
    const previous = getDeckFromStore(store, dateValue, meetingType);
    if (!canWrite(previous)) throw new Error("You cannot edit this meeting.");
    // Undo, redo and copy transfer content only. Access is controlled by the server.
    const { access, ...content } = deck;
    deck = previous.access ? { ...content, access: previous.access } : content;
    const safeMeetingType = normalizePresentationMeetingType(meetingType);
    if (safeMeetingType === "technical") {
      return {
        ...store,
        meetingDecks: {
          ...(store.meetingDecks || {}),
          technical: {
            ...(store.meetingDecks?.technical || {}),
            [dateValue]: deck,
          },
        },
      };
    }
    return {
      ...store,
      decks: {
        ...store.decks,
        [dateValue]: deck,
      },
    };
  }

  function getDeckForDate(dateValue = state.dateValue, meetingType = state.meetingType) {
    return editor.access?.viewerDeck(dateValue, meetingType) || getDeckFromStore(readStore(), dateValue, meetingType);
  }

  function getHistoryDeckSnapshot(deck = {}, dateValue = "", meetingType = state.meetingType) {
    const { updatedAt, ...snapshot } = normalizeDeck(deck, dateValue, meetingType);
    return clonePlain(snapshot);
  }

  function getHistoryStateSnapshot() {
    return {
      activeShapeTarget: clonePlain(state.activeShapeTarget),
      activeTextTarget: clonePlain(state.activeTextTarget),
      slideIndex: state.slideIndex,
    };
  }

  function resetUndoHistory() {
    state.undoStack = [];
    state.redoStack = [];
  }

  function decksMatch(firstDeck = {}, secondDeck = {}, dateValue = "", meetingType = state.meetingType) {
    return (
      JSON.stringify(getHistoryDeckSnapshot(firstDeck, dateValue, meetingType)) ===
      JSON.stringify(getHistoryDeckSnapshot(secondDeck, dateValue, meetingType))
    );
  }

  function pushUndoSnapshot(dateValue = "", deck = {}, meetingType = state.meetingType) {
    if (!dateValue) {
      return;
    }
    const snapshotMeetingType = normalizePresentationMeetingType(meetingType);
    const snapshot = {
      dateValue,
      deck: getHistoryDeckSnapshot(deck, dateValue, snapshotMeetingType),
      meetingType: snapshotMeetingType,
      state: getHistoryStateSnapshot(),
    };
    const previousSnapshot = state.undoStack.at(-1);
    if (
      previousSnapshot?.dateValue === snapshot.dateValue &&
      previousSnapshot?.meetingType === snapshot.meetingType &&
      JSON.stringify(previousSnapshot.deck) === JSON.stringify(snapshot.deck)
    ) {
      return;
    }
    state.undoStack.push(snapshot);
    if (state.undoStack.length > maxUndoHistory) {
      state.undoStack.splice(0, state.undoStack.length - maxUndoHistory);
    }
    state.redoStack = [];
  }

  function resetEditorInteractions() {
    state.drawShape = null;
    state.dragSlideIndex = null;
    state.dragShape = null;
    state.dragTextField = null;
    state.dragTextBox = null;
    state.resizeShape = null;
    state.resizeInfoMedia = null;
    state.resizeTextField = null;
    state.resizeTextBox = null;
    state.shapeDrawTool = null;
    state.contextMenu = null;
  }

  function clearEditorInteractionClasses() {
    documentRef.body?.classList?.remove("is-presentation-shape-drawing");
    documentRef.body?.classList?.remove("is-presentation-text-field-dragging");
    documentRef.body?.classList?.remove("is-presentation-text-field-resizing");
    documentRef.body?.classList?.remove("is-presentation-text-box-dragging");
    documentRef.body?.classList?.remove("is-presentation-text-box-resizing");
    documentRef.body?.classList?.remove("is-presentation-shape-dragging");
    documentRef.body?.classList?.remove("is-presentation-shape-resizing");
    documentRef.body?.classList?.remove("is-presentation-info-media-resizing");
  }

  function restoreHistorySnapshot(snapshot = {}) {
    const dateValue = normalizeDateValue(snapshot.dateValue, state.dateValue);
    const meetingType = normalizePresentationMeetingType(snapshot.meetingType || state.meetingType);
    if (!dateValue) {
      return false;
    }
    const store = readStore();
    const nextDeck = normalizeDeck(snapshot.deck, dateValue, meetingType);
    const finishHistory = editor.text.textEditing.beforeHistory(dateValue, meetingType);
    writeStore(
      writeDeckToStore(
        store,
        dateValue,
        {
          ...nextDeck,
          updatedAt: new Date().toISOString(),
        },
        meetingType
      )
    );
    finishHistory();
    state.dateValue = dateValue;
    state.meetingType = meetingType;
    state.activeShapeTarget = clonePlain(snapshot.state?.activeShapeTarget);
    state.activeTextTarget = clonePlain(snapshot.state?.activeTextTarget);
    resetEditorInteractions();
    clearEditorInteractionClasses();
    const slideCount = editor.model.buildModel().slides.length;
    state.slideIndex = Math.min(Math.max(0, Number(snapshot.state?.slideIndex) || 0), Math.max(0, slideCount - 1));
    editor.stage.render();
    editor.selection.focusActiveTextElement();
    return true;
  }

  function moveHistory(source, destination) {
    if (state.presenting || documentRef.fullscreenElement || source.length === 0) {
      return false;
    }
    const snapshot = source.pop();
    destination.push({
      dateValue: state.dateValue,
      deck: getHistoryDeckSnapshot(getDeckForDate(), state.dateValue, state.meetingType),
      meetingType: state.meetingType,
      state: getHistoryStateSnapshot(),
    });
    restoreHistorySnapshot(snapshot);
    return true;
  }

  function undoDeckChange() {
    return moveHistory(state.undoStack, state.redoStack);
  }

  function redoDeckChange() {
    return moveHistory(state.redoStack, state.undoStack);
  }

  function isUndoShortcut(event) {
    return (event.metaKey || event.ctrlKey) && !event.shiftKey && String(event.key || "").toLowerCase() === "z";
  }

  function isRedoShortcut(event) {
    const key = String(event.key || "").toLowerCase();
    return ((event.metaKey || event.ctrlKey) && event.shiftKey && key === "z") || (event.ctrlKey && !event.metaKey && key === "y");
  }

  function writeDeckForDate(dateValue, updater, options = {}) {
    const store = readStore();
    const meetingType = normalizePresentationMeetingType(options.meetingType || state.meetingType);
    const currentDeck = getDeckFromStore(store, dateValue, meetingType);
    if (!canWrite(currentDeck)) throw new Error("You cannot edit this meeting.");
    const nextDeck = normalizeDeck(updater(currentDeck), dateValue, meetingType);
    if (decksMatch(currentDeck, nextDeck, dateValue, meetingType)) {
      return;
    }
    if (options.recordHistory !== false) {
      pushUndoSnapshot(dateValue, currentDeck, meetingType);
    }
    writeStore(
      writeDeckToStore(
        store,
        dateValue,
        {
          ...nextDeck,
          updatedAt: new Date().toISOString(),
        },
        meetingType
      )
    );
    if (dateValue === state.dateValue && meetingType === state.meetingType) editor.player.thumbnails.changed(nextDeck);
  }

  return {
    readStore, getSetPieceReferenceUsage, writeStore, getDeckFromStore, writeDeckToStore, canWrite,
    getDeckForDate, resetUndoHistory, decksMatch, pushUndoSnapshot, resetEditorInteractions,
    clearEditorInteractionClasses, undoDeckChange, redoDeckChange, isUndoShortcut, isRedoShortcut,
    writeDeckForDate,
  };
}
