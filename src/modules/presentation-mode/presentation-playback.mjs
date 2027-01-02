import { createSlideThumbnails } from "./presentation-slide-thumbnails.mjs";
import { normalizeBuildUp } from "./presentation-build-up.mjs";
import { createPresentationSession } from "./presentation-session.mjs";
import {
  createReadonlyTacticalPlaybackController,
} from "../session-planner/session-planner-readonly-playback-controller.mjs";
import { markInfoSlideFieldsUpdatedAt } from "./presentation-deck-defaults.mjs";

export function createPresentationPlayback(editor) {
  const { dependencies, documentRef, win, renderer, state } = editor;

  const thumbnails = createSlideThumbnails({
    win,
    renderSlide: model => renderer.renderActiveSlide({ ...model, weekThumbnail: true }),
    refreshSlide: (slide, deck) => editor.model.applySlideStyle(deck, {
      ...slide, infoSlide: deck.infoSlides.find(info => info.id === slide.id) || slide.infoSlide,
    }, slide.style),
  });
  const playbackSession = createPresentationSession({
    weekSchedule: editor.weekSchedule,
    win, documentRef, getScope: dependencies.getDraftScope, read: editor.model.buildModel, render: editor.stage.render,
    renderSlide: model => renderer.renderActiveSlide(model),
    motion: editor.tools.motionPlayback, go: editor.navigation.goToSlide, start: editor.navigation.startFullscreen, saveBuildUp,
    onEditStep: step => thumbnails.changed(null, step),
  });

  function saveBuildUp(id, previous, data) {
    const slide = editor.model.buildModel().slides[state.slideIndex];
    if (state.presenting || slide?.id !== id || slide.readOnly || slide.infoSlide?.layout !== "build-up") return false;
    const next = normalizeBuildUp(data);
    editor.decks.writeDeckForDate(state.dateValue, deck => ({
      ...deck,
      infoSlides: deck.infoSlides.map(item => item.id === id && JSON.stringify(item.buildUp) === JSON.stringify(previous)
        ? markInfoSlideFieldsUpdatedAt({ ...item, buildUp: next }, ["buildUp"])
        : item),
    }));
    editor.selection.syncHistoryControls();
    return JSON.stringify(editor.decks.getDeckForDate().infoSlides.find(item => item.id === id)?.buildUp) === JSON.stringify(next);
  }

  const exercisePlayback = createReadonlyTacticalPlaybackController({
    win,
    getWorkspace: () => editor.stage.ensureRoot(),
    renderVisual: (...args) => renderer.renderExerciseVisual(...args),
  });

  return { thumbnails, playbackSession, exercisePlayback };
}
