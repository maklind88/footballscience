import { nameDuplicate } from "./presentation-slide-names.mjs";
import { availableSlideTemplates, getSlideTemplateDefaults } from "./presentation-slide-templates.mjs";
import { openPresentationSlideDialog } from "./presentation-slide-dialog.mjs";
import { createLineupBoardPair } from "./presentation-lineup-board.mjs";
import { getSetPiecePresentationCatalog } from "../set-pieces-room/presentation-adapter.mjs";
import {
  copyPresentationSlideToDeck, removePresentationSlides,
} from "./presentation-slide-transfer.mjs";
import { normalizeDateValue } from "./presentation-deck-defaults.mjs";
import { normalizeSlideOrder, normalizeInfoSlide } from "./presentation-deck-normalization.mjs";

export function createPresentationSlideEditing(editor) {
  const {
    documentRef, renderer, getTodayValue, getSetPiecesState, getPlayerProfilesState, state, view,
  } = editor;

  function getNewSlideDefaultTitle(template = "bullets", templateDefaults = {}) {
    const matchContext = editor.model.getNextMatchContext(state.dateValue);
    const opponentLabel = String(matchContext?.opponentLabel || "").trim();
    if (opponentLabel && template === "match-squad") {
      return `Roster vs ${opponentLabel}`;
    }
    if (opponentLabel && template === "starting-xi") {
      return `Starting XI vs ${opponentLabel}`;
    }
    return templateDefaults.title || "New Slide";
  }

  function openSlideChooser(initialLayout = "bullets") {
    editor.text.textEditing.leave();
    const model = editor.model.buildModel();
    const dateValue = state.dateValue, meetingType = state.meetingType;
    const inheritedStyle = { ...model.slides[state.slideIndex]?.style };
    delete inheritedStyle.titleFirst;
    view.cancelSlideDialog?.();
    view.cancelSlideDialog = openPresentationSlideDialog({
      documentRef,
      templates: availableSlideTemplates({ meetingType, canViewLeaderboard: editor.leaderboard.mayViewLeaderboard() }),
      initialLayout,
      getDefaultTitle: layout => getNewSlideDefaultTitle(layout, getSlideTemplateDefaults(layout)),
      catalog: getSetPiecePresentationCatalog(getSetPiecesState(), getPlayerProfilesState()),
      renderPreview: ({ layout, title, playId, variantId, precisionCanvas }) => {
        if (layout === 'set-piece' && (!playId || !variantId)) return '';
        const id = 'layout-preview';
        const infoSlide = normalizeInfoSlide({ ...getSlideTemplateDefaults(layout), id, title, precisionCanvas,
          setPiecePlayId: playId, setPieceVariantId: variantId }, 0, dateValue, meetingType);
        const previewDeck = { ...editor.decks.getDeckForDate(), infoSlides: [infoSlide], slideOrder: [],
          slideStyles: { [id]: inheritedStyle }, shapes: {}, textFieldStyles: {}, textOverrides: {},
          textBoxes: layout === "lineups" ? { [id]: createLineupBoardPair(id) } : {} };
        const slide = editor.model.buildSlides(previewDeck, {}, dateValue, model.matchContext).find(item => item.id === id);
        return renderer.renderActiveSlide({ ...model, presenting: true, activeTextTarget: null,
          slides: [slide], slideIndex: 0, pageNumber: model.slides.length + 1 });
      },
      onSubmit: ({ layout, title, playId, variantId, precisionCanvas }) => {
        if (!state.isOpen || state.dateValue !== dateValue || state.meetingType !== meetingType) {
          throw new Error("The presentation changed. Reopen New Slide to continue.");
        }
        addInfoSlide(null, layout, title, { playId, variantId, precisionCanvas, style: inheritedStyle });
      },
      onDone: editor.selection.focusActiveTextElement,
    });
  }

  function addInfoSlide(sourceSlide = null, template = "bullets", requestedTitle = "", options = {}) {
    const templateDefaults = getSlideTemplateDefaults(template);
    if (templateDefaults.layout === "set-piece" && state.meetingType !== "team") {
      return;
    }
    if (templateDefaults.layout === "leaderboard" && !editor.leaderboard.mayViewLeaderboard()) {
      throw new Error("Leaderboard access is no longer available.");
    }
    const setPieceCatalog = templateDefaults.layout === "set-piece"
      ? getSetPiecePresentationCatalog(getSetPiecesState(), getPlayerProfilesState())
      : [];
    const defaultSetPiecePlay = setPieceCatalog.find(play => play.id === options.playId) || null;
    const defaultSetPieceVariant = defaultSetPiecePlay?.variants?.find(variant => variant.id === options.variantId) || null;
    if (templateDefaults.layout === "set-piece" && !defaultSetPieceVariant) {
      throw new Error("That routine or variant is no longer available. Reopen New Slide to choose another.");
    }
    const nextId = `info-${state.dateValue}-${Date.now()}`;
    const title = sourceSlide
      ? `${sourceSlide.title || "Information"} Copy`
      : requestedTitle;
    if (!title) {
      return;
    }
    const currentSlideIds = editor.model.buildModel().slides.map((slide) => slide.id).filter(Boolean);
    const nextSlideOrder = [...currentSlideIds, nextId];
    editor.decks.writeDeckForDate(state.dateValue, (deck) => {
      const nextSlide = normalizeInfoSlide(
        sourceSlide
          ? {
              ...sourceSlide,
              id: nextId,
              title,
            }
          : {
              ...templateDefaults,
              precisionCanvas: options.precisionCanvas,
              id: nextId,
              title: defaultSetPiecePlay && defaultSetPieceVariant
                ? `${defaultSetPiecePlay.title} · ${defaultSetPieceVariant.title}`
                : title,
              setPiecePlayId: defaultSetPiecePlay?.id || "",
              setPieceVariantId: defaultSetPieceVariant?.id || "",
            },
        0,
        state.dateValue,
        state.meetingType
      );
      return {
        ...deck,
        infoSlides: [...deck.infoSlides, nextSlide],
        ...(nextSlide.layout === "lineups" ? { textBoxes: { ...deck.textBoxes, [nextId]: createLineupBoardPair(nextId) } } : {}),
        slideStyles: options.style ? { ...deck.slideStyles, [nextId]: options.style } : deck.slideStyles,
        slideOrder: normalizeSlideOrder(nextSlideOrder),
      };
    });
    const model = editor.model.buildModel();
    state.slideIndex = model.slides.findIndex((slide) => slide.id === nextId);
    const nextSlide = model.slides.find((slide) => slide.id === nextId);
    const activeField =
      nextSlide?.type === "lineup"
        ? "lineup.title"
        : nextSlide?.type === "match-squad"
          ? "matchSquad.title"
          : nextSlide?.type === "leaderboard"
            ? "leaderboard.title"
            : "info.title";
    state.activeTextTarget = nextId && !["lineups", "build-up"].includes(templateDefaults.layout)
      ? { field: activeField, infoId: nextId, slideId: nextId } : null;
    state.editorOpen = false;
    editor.stage.render();
    editor.selection.focusActiveTextElement();
  }

  function addSetPieceVariantToTeamMeeting(reference = {}) {
    const dateValue = normalizeDateValue(reference.dateValue, getTodayValue());
    const catalog = getSetPiecePresentationCatalog(getSetPiecesState(), getPlayerProfilesState());
    const play = catalog.find((item) => item.id === String(reference.playId || "").trim()) || null;
    const variant = play?.variants.find((item) => item.id === String(reference.variantId || "").trim()) || null;
    if (!dateValue || !play || !variant) return null;
    const currentDeck = editor.decks.getDeckFromStore(editor.decks.readStore(), dateValue, "team");
    if (!editor.decks.canWrite(currentDeck)) return null;
    const existing = currentDeck.infoSlides.find((slide) => (
      slide.layout === "set-piece" &&
      slide.setPiecePlayId === play.id &&
      slide.setPieceVariantId === variant.id
    ));
    const slideId = existing?.id || `info-${dateValue}-${Date.now()}`;
    if (!existing) {
      editor.decks.writeDeckForDate(dateValue, (deck) => ({
        ...deck,
        infoSlides: [...deck.infoSlides, normalizeInfoSlide({
          id: slideId,
          layout: "set-piece",
          title: `${play.title} · ${variant.title}`,
          body: "",
          fontSize: "56",
          accentColor: "#22c55e",
          textColor: "#f8fafc",
          setPiecePlayId: play.id,
          setPieceVariantId: variant.id,
        }, 0, dateValue, "team")],
        slideOrder: normalizeSlideOrder([...(deck.slideOrder || []), slideId]),
      }), { meetingType: "team", recordHistory: false });
    }
    editor.navigation.open(dateValue, "team", { slideId });
    return { dateValue, slideId };
  }

  function duplicateInfoSlide(slideId) {
    editor.text.textEditing.leave();
    const deck = editor.decks.getDeckForDate();
    const copied = copyPresentationSlideToDeck({
      sourceDeck: deck, targetDeck: deck, sourceSlideId: slideId,
      targetDateValue: state.dateValue, targetSlideOrder: editor.model.buildModel().slides.map(slide => slide.id),
    });
    if (!copied.copiedSlideId) return;
    nameDuplicate(copied.deck, copied.deck.infoSlides.find(slide => slide.id === copied.copiedSlideId));
    const order = copied.deck.slideOrder.filter(id => id !== copied.copiedSlideId);
    order.splice(order.indexOf(slideId) + 1, 0, copied.copiedSlideId);
    copied.deck.slideOrder = order;
    editor.decks.writeDeckForDate(state.dateValue, () => copied.deck);
    editor.navigation.goToSlide(editor.model.buildModel().slides.findIndex(slide => slide.id === copied.copiedSlideId));
  }

  function deleteInfoSlide(slideId) {
    const deck = editor.decks.getDeckForDate();
    if (!slideId || !deck.infoSlides.some((slide) => slide.id === slideId)) {
      return;
    }
    const deletedIndex = state.slideIndex;
    editor.decks.writeDeckForDate(state.dateValue, current => removePresentationSlides(current, new Set([slideId])));
    if (!editor.decks.getDeckForDate().infoSlides.some((slide) => slide.id === slideId)) {
      editor.text.textEditing.discardDeletedRecord(`${state.dateValue}:${state.meetingType}:${slideId}`);
    }
    const nextModel = editor.model.buildModel();
    const nextInfoIndexes = nextModel.slides.map((slide, index) => (slide.infoSlide?.id ? index : -1)).filter((index) => index >= 0);
    const nextInfoIndex = nextInfoIndexes.find((index) => index >= deletedIndex) ?? nextInfoIndexes.at(-1);
    if (Number.isFinite(nextInfoIndex)) {
      state.slideIndex = nextInfoIndex;
    } else {
      state.slideIndex = Math.min(deletedIndex, Math.max(0, nextModel.slides.length - 1));
      state.editorOpen = false;
    }
    state.activeTextTarget = null;
    editor.stage.render();
  }

  function deleteCurrentSlide() {
    const currentSlide = view.renderedModel?.slides[state.slideIndex];
    if (currentSlide?.removableOverview) {
      const request = editor.order.prepareSlideBatch("delete", new Set([currentSlide.id]));
      return request.error ? request : request.commit();
    }
    if (!currentSlide?.infoSlide?.id || currentSlide.readOnly) {
      return;
    }
    deleteInfoSlide(currentSlide.infoSlide.id);
  }

  function restoreOverview() {
    const { dateValue, meetingType } = state;
    const model = view.renderedModel;
    if (!state.isOpen || state.presenting || !model?.overviewHidden ||
      model.dateValue !== dateValue || model.meetingType !== meetingType) return;
    let previous;
    editor.decks.writeDeckForDate(dateValue, deck => {
      if (!deck.overviewHidden) return deck;
      previous = deck;
      return { ...deck, overviewHidden: false };
    }, { recordHistory: false });
    if (editor.decks.getDeckForDate().overviewHidden) return { error: "Could not restore Overview. Please try again." };
    if (previous) editor.decks.pushUndoSnapshot(dateValue, previous, meetingType);
    editor.navigation.goToSlide(editor.model.buildModel().slides.findIndex(slide => slide.type === "overview"));
  }

  return {
    getNewSlideDefaultTitle, openSlideChooser, addSetPieceVariantToTeamMeeting, duplicateInfoSlide,
    deleteInfoSlide, deleteCurrentSlide, restoreOverview,
  };
}
