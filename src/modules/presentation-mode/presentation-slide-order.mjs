import { movedSlideOrder } from "./presentation-slide-reorder.mjs";
import { revealActiveSlide } from "./presentation-slide-navigator.mjs";
import {
  duplicatePresentationSlides, removePresentationSlides,
} from "./presentation-slide-transfer.mjs";
import { normalizeSlideOrder } from "./presentation-deck-normalization.mjs";
import { openTransitionBatch } from "./presentation-transition-batch.mjs";

export function createPresentationSlideOrder(editor) {
  const { documentRef, renderer, state, view } = editor;

  function prepareSlideBatch(action, keys) {
    const model = view.renderedModel;
    const { dateValue, meetingType, slides, slideIndex } = model;
    const current = () => state.isOpen && !state.presenting && state.dragSlideIndex === null
      && dateValue === state.dateValue && meetingType === state.meetingType;
    const changed = { error: "Slides have changed. Review your selection and try again." };
    const deleting = action === "delete";
    const hideOverview = deleting && keys.has("overview") && slides.some(slide => slide.removableOverview);
    const ids = slides.filter(slide => !slide.readOnly && keys.has(slide.id)
      && (slide.infoSlide?.id || (hideOverview && slide.removableOverview))).map(slide => slide.id);
    if (!current() || !ids.length || ids.length !== keys.size || !["duplicate", "delete"].includes(action)) return changed;
    editor.text.textEditing.leave();
    const records = new Set(ids.map(id => `${dateValue}:${meetingType}:${id}`));
    if (editor.text.textEditing.hasPendingChanges() || editor.text.textEditing.hasUnresolvedDrafts(records)) {
      return { error: "Resolve unsaved text on the selected slides before continuing." };
    }
    const previous = editor.decks.getDeckForDate();
    const order = slides.filter(slide => !slide.readOnly).map(slide => slide.id);
    const inSync = deck => {
      if (hideOverview && editor.model.hasTraining(dateValue)) return false;
      const resolved = editor.navigation.getResolvedSlideOrderForDate(deck, dateValue);
      return resolved.length === order.length && resolved.every((id, index) => id === order[index]);
    };
    if (!inSync(previous)) {
      editor.decks.resetUndoHistory();
      editor.stage.render();
      return changed;
    }

    // Confirmation can stay open while another tab edits this meeting.
    return { commit() {
      if (!current() || editor.text.textEditing.hasPendingChanges() || editor.text.textEditing.hasUnresolvedDrafts(records)) return changed;
      const finishHistory = deleting && editor.text.textEditing.beforeHistory(dateValue, meetingType);
      let result;
      editor.decks.writeDeckForDate(dateValue, deck => {
        if (!inSync(deck) || !editor.decks.decksMatch(previous, deck, dateValue, meetingType)) return deck;
        if (deleting) {
          // Overview belongs to the meeting. Keep its content and position
          // available for a restore or a training that is scheduled later.
          const removed = new Set(keys);
          if (hideOverview) removed.delete("overview");
          const next = removePresentationSlides(deck, removed);
          if (hideOverview) next.overviewHidden = true;
          result = { deck: next, copies: [] };
        } else result = duplicatePresentationSlides(deck, order, keys, dateValue);
        return result?.deck || deck;
      }, { recordHistory: false });
      if (!result) {
        editor.decks.resetUndoHistory();
        editor.stage.render();
        return changed;
      }
      if (!editor.decks.decksMatch(result.deck, editor.decks.getDeckForDate(), dateValue, meetingType)) {
        return { error: "Could not save the slides. Please try again." };
      }
      editor.decks.pushUndoSnapshot(dateValue, previous, meetingType);
      if (deleting) finishHistory();
      const keep = slide => !deleting || !keys.has(slide.id);
      const active = slides.slice(slideIndex).find(keep) || slides.slice(0, slideIndex).reverse().find(keep);
      const index = editor.model.buildModel().slides.findIndex(slide => slide.id === active?.id);
      if (active === slides[slideIndex]) {
        state.slideIndex = Math.max(0, index);
        editor.stage.render();
      } else editor.navigation.goToSlide(index);
      revealActiveSlide(view.root);
      return { copies: result.copies };
    } };
  }

  // The strip and the filtered finder resolve keys against the entire deck.
  const drag = {
    begin(key) {
      if (!state.isOpen || state.presenting || editor.access?.viewing() || state.dragSlideIndex !== null) return false;
      const index = view.renderedModel?.slides.findIndex(slide => slide.id === key && !slide.readOnly) ?? -1;
      if (index < 0) return false;
      state.dragSlideModel = view.renderedModel;
      state.dragSlideIndex = index;
      editor.pointer.watchPressAfterSlideDrag();
      return true;
    },
    finish(targetKey, after, keys) {
      const model = state.dragSlideModel;
      try {
        if ((!targetKey && !view.pendingDragRender) || !model || !state.isOpen || state.presenting || editor.access?.viewing()) return;
        if (model.dateValue !== state.dateValue || model.meetingType !== state.meetingType) return;
        if (!orderIsCurrent(model)) {
          const activeId = model.slides[model.slideIndex]?.id;
          const nextIndex = editor.model.buildModel().slides.findIndex(slide => slide.id === activeId);
          if (nextIndex >= 0) state.slideIndex = nextIndex;
          // An undo snapshot contains the entire old deck, including any removed slides.
          editor.decks.resetUndoHistory();
          view.pendingDragRender = true;
          return "Slide order changed. Try moving the slide again.";
        }
        const target = model.slides.findIndex(slide => slide.id === targetKey);
        if (target < 0) return;
        if (reorderSlides(state.dragSlideIndex, target + Number(after), keys) && view.slideFinder) revealActiveSlide(view.root);
      } catch {
        return "Could not update the slide order. Please try again.";
      } finally {
        if (state.dragSlideIndex !== null) editor.drag.clearSlideDragState();
      }
    },
  };
  const finderOrder = {
    ...drag,
    prepareBatch: prepareSlideBatch,
    canTransition: () => state.isOpen && !state.presenting && !editor.access?.viewing(),
    transition: (keys, onApplied) => openTransitionBatch(editor, keys, onApplied),
    undo: editor.decks.undoDeckChange,
    redo: editor.decks.redoDeckChange,
  };

  function orderIsCurrent(model) {
    const expected = model.slides.filter(slide => !slide.readOnly);
    const current = editor.navigation.getResolvedSlideOrderForDate(editor.decks.getDeckForDate(), state.dateValue);
    return current.length === expected.length && current.every((id, index) => id === expected[index].id);
  }

  function reorderSlides(fromIndex, insertIndex, selectedKeys) {
    if (state.presenting) {
      return false;
    }
    const model = state.dragSlideModel;
    const slides = model?.slides || [];
    const source = slides[fromIndex];
    if (!source || source.readOnly) return false;
    const keys = selectedKeys ?? new Set([source.id]);
    if (!keys.has(source.id)) return false;
    const reordered = movedSlideOrder(slides, keys, insertIndex);
    if (!reordered) return false;
    const activeSlideId = slides[state.slideIndex]?.id || source.id;
    const slideOrder = normalizeSlideOrder(reordered);
    // Only add a history entry after the saved order has been read back.
    let previousDeck;
    editor.decks.writeDeckForDate(state.dateValue, deck => {
      previousDeck = deck;
      return { ...deck, slideOrder };
    }, { recordHistory: false });
    const nextModel = editor.model.buildModel();
    const saved = nextModel.slides.filter(slide => !slide.readOnly);
    if (saved.length !== slideOrder.length || saved.some((slide, i) => slide.id !== slideOrder[i])) {
      view.pendingDragRender = true;
      throw new Error("Slide order did not persist");
    }
    editor.decks.pushUndoSnapshot(state.dateValue, previousDeck);
    const nextActiveIndex = nextModel.slides.findIndex((slide) => slide.id === activeSlideId);
    state.slideIndex = nextActiveIndex >= 0 ? nextActiveIndex : Math.max(0, slideOrder.indexOf(source.id));
    nextModel.slideIndex = state.slideIndex;
    const footer = view.root?.querySelector(".presentation-footer-nav");
    if (footer && renderer.renderFooter && nextActiveIndex >= 0 && !view.pendingDragRender) {
      const scrollLeft = footer.querySelector(".presentation-slide-tabs")?.scrollLeft || 0;
      const focusedTab = documentRef.activeElement?.closest?.("[data-presentation-slide-tab]");
      const focusedId = slides[Number(focusedTab?.dataset.presentationSlideIndex)]?.id;
      // Keep the active canvas (including video/playback) mounted during an order-only edit.
      editor.weekSchedule.sync(nextModel);
      const page = view.root.querySelector("[data-presentation-stage] .presentation-slide-footer[data-page]");
      if (page) page.dataset.page = String(state.slideIndex + 1).padStart(2, "0");
      footer.outerHTML = renderer.renderFooter(nextModel);
      view.renderedModel = nextModel;
      editor.drag.refreshSelection();
      editor.player.playbackSession.syncOrder(nextModel);
      editor.player.thumbnails.mount(view.root, nextModel);
      editor.selection.syncHistoryControls();
      view.slideFinder?.refresh();
      const nav = view.root.querySelector(".presentation-slide-tabs");
      if (nav) nav.scrollLeft = scrollLeft;
      const focusIndex = nextModel.slides.findIndex((slide) => slide.id === focusedId);
      if (focusIndex >= 0) {
        nav?.querySelector(`[data-presentation-slide-index="${focusIndex}"]`)?.focus({ preventScroll: true });
      }
    } else {
      view.pendingDragRender = true;
    }
    editor.drag.clearSlideDragState();
    return true;
  }

  return { drag, finderOrder, prepareSlideBatch };
}
