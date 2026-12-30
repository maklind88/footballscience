import { expect, test } from "@playwright/test";
import { createPresentationDeckHistory } from "../src/modules/presentation-mode/presentation-deck-history.mjs";
import { mergeDashboardPresentationStatePreservingLocalEdits } from "../src/modules/presentation-mode/presentation-deck-merge.mjs";
import { normalizeDeck, normalizeStore } from "../src/modules/presentation-mode/presentation-deck-normalization.mjs";
import { createPresentationSlideModel } from "../src/modules/presentation-mode/presentation-slide-model.mjs";
import {
  copyPresentationSlideToDeck, duplicatePresentationSlides, removePresentationSlides,
} from "../src/modules/presentation-mode/presentation-slide-transfer.mjs";
import {
  normalizeTransition, withSlideTransition,
} from "../src/modules/presentation-mode/presentation-transition-settings.mjs";

const defaults = { effect: "none", duration: 600, trigger: "click", delay: 3000 };
const timed = { effect: "push-left", duration: 1250, trigger: "auto", delay: 4750 };
const manual = { ...defaults, effect: "dissolve" };
const date = "2027-01-03";

test("legacy slides require a click and invalid transition data cannot start a timer", () => {
  expect(normalizeDeck({}, date)).not.toHaveProperty("slideTransitions");
  for (const input of [undefined, null, [], { effect: "rotate", duration: null, trigger: "true", delay: Infinity }]) {
    expect(normalizeTransition(input)).toEqual(defaults);
  }
  for (const effect of ["none", "dissolve", "push-left", "push-right", "wipe", "zoom"]) {
    expect(normalizeTransition({ effect, duration: 0, trigger: "auto", delay: -90, extra: "discard" }))
      .toEqual({ effect, duration: 100, trigger: "auto", delay: 0 });
  }
  expect(normalizeTransition({ duration: 17000, delay: 65000 }))
    .toEqual({ ...defaults, duration: 10000, delay: 60000 });
  expect(normalizeDeck({ slideTransitions: { " ": timed, a: null, b: defaults } })).not.toHaveProperty("slideTransitions");
});

test("outgoing settings follow slide IDs through a reorder, with independent generated and authored slides", () => {
  const model = createPresentationSlideModel({
    state: { meetingType: "team" },
    getLineupPlayerOptions: () => [], getPlayerProfilesState: () => ({}), getPlayerSummaryForBlock: () => ({}),
  });
  const deck = normalizeDeck({
    infoSlides: [{ id: "a", title: "Intro" }],
    slideOrder: ["a", "cover", "block-1", "overview"],
    slideTransitions: { a: timed, cover: manual, "block-1": { effect: "zoom" } },
  }, date);
  const slides = model.buildSlides(deck, { blocks: [{}] }, date, null, {}, true);
  expect(slides.map(s => [s.id, s.transition])).toEqual([
    ["a", timed], ["cover", manual], ["block-1", { ...defaults, effect: "zoom" }], ["overview", defaults],
  ]);
  expect(model.applySlideStyle(deck, { id: "a", readOnly: true }).transition).toEqual(defaults);
});

test("copies preserve independent settings and deletion clears only the removed slide IDs", () => {
  const sourceDeck = normalizeDeck({
    infoSlides: [{ id: "a", title: "Intro" }, { id: "b", title: "Press" }],
    slideOrder: ["cover", "a", "b"], slideTransitions: { a: timed, b: manual },
  }, date);
  const { deck, copies } = duplicatePresentationSlides(sourceDeck, sourceDeck.slideOrder, new Set(["b", "a"]), date);
  expect(copies.map(id => deck.slideTransitions[id])).toEqual([timed, manual]);
  deck.slideTransitions[copies[0]].duration = 890;
  expect(deck.slideTransitions.a).toEqual(timed);
  expect(removePresentationSlides(deck, new Set(copies))).toEqual(sourceDeck);
  const sent = copyPresentationSlideToDeck({
    sourceDeck, sourceSlideId: "a", targetDateValue: "2027-01-04",
    targetDeck: { slideTransitions: { cover: manual } },
  });
  expect(sent.deck.slideTransitions).toEqual({ cover: manual, [sent.copiedSlideId]: timed });
  expect(withSlideTransition(sourceDeck, "a", defaults).slideTransitions).toEqual({ b: manual });
  expect(sourceDeck.slideTransitions).toEqual({ a: timed, b: manual });
});

test("changing a transition supports undo and redo without touching notes or other meetings", () => {
  const state = { dateValue: date, meetingType: "technical", slideIndex: 0, undoStack: [], redoStack: [] };
  const technical = { textOverrides: { cover: { "cover.title": "Kickoff" } } };
  let saved = {
    decks: { [date]: { slideTransitions: { cover: manual } } },
    meetingDecks: { technical: { [date]: technical } },
  };
  const history = createPresentationDeckHistory({
    state, dependencies: {}, documentRef: {}, readJson: () => saved, writeJson: (_, store) => { saved = store; },
    stage: { render() {} }, selection: { focusActiveTextElement() {} }, onDeckChange() {},
    text: { textEditing: { beforeHistory: () => () => {} } }, player: { thumbnails: { changed() {} } },
    model: { buildModel: () => ({ slides: [{}] }) },
  });
  history.writeDeckForDate(date, deck => withSlideTransition(deck, "cover", timed));
  expect(history.getDeckForDate().slideTransitions).toEqual({ cover: timed });
  expect(history.undoDeckChange()).toBe(true);
  expect(history.getDeckForDate()).not.toHaveProperty("slideTransitions");
  expect(history.redoDeckChange()).toBe(true);
  expect(history.getDeckForDate().slideTransitions).toEqual({ cover: timed });
  expect(history.getDeckForDate().textOverrides.cover["cover.title"]).toBe("Kickoff");
  expect(history.getDeckForDate(date, "team").slideTransitions).toEqual({ cover: manual });
});

test("central sync respects resets and user-specific access boundaries", () => {
  const old = { updatedAt: "2027-01-02T11:00:00Z", slideTransitions: { cover: manual } };
  const current = { updatedAt: "2027-01-02T11:05:00Z", slideTransitions: { cover: timed } };
  const merge = (a, b) => JSON.parse(mergeDashboardPresentationStatePreservingLocalEdits(
    { decks: { [date]: a } }, { decks: { [date]: b } },
  )).decks[date];
  expect(merge(old, current).slideTransitions).toEqual({ cover: timed });
  expect(merge(withSlideTransition(current, "cover", defaults), old)).not.toHaveProperty("slideTransitions");
  const access = { mode: "editor", userId: "member", version: 2 };
  const store = { decks: { [date]: { ...current, access } } };
  expect(normalizeStore(store, "member").decks[date].slideTransitions).toEqual({ cover: timed });
  expect(normalizeStore(store, "other").decks[date]).not.toHaveProperty("slideTransitions");
});
