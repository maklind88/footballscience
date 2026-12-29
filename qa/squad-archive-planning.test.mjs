import assert from "node:assert/strict";
import test from "node:test";
import { createArchivedPlayerVisibility } from "../src/modules/squad/archived-player-visibility.mjs";
import { createSessionPlannerMedicalAvailabilitySelectors } from "../src/modules/session-planner/session-planner-medical-availability-selectors.mjs";
import { createSessionPlannerRuntimeRenderers } from "../src/modules/session-planner/session-planner-runtime-renderers.mjs";
import { createTacticalRosterController } from "../src/modules/session-planner/session-planner-tactical-roster-controller.mjs";
import { createPresentationPlayerModels } from "../src/modules/presentation-mode/presentation-player-models.mjs";
import { createPresentationSlideModel } from "../src/modules/presentation-mode/presentation-slide-model.mjs";
import { createPresentationObjectsRenderer } from "../src/modules/presentation-mode/presentation-objects-renderer.mjs";
import { getSetPieceRosterPlayers } from "../src/modules/set-pieces-room/player-labels.mjs";
import { resolveSetPiecePhaseAssignments } from "../src/modules/set-pieces-room/assignments.mjs";
import { createDashboardHomeContextSelectors } from "../src/modules/home/dashboard-context-selectors.mjs";
import { resolveGameplanPresentationLineup } from "../src/modules/gameplan/gameplan-presentation-adapter.mjs";

const former = { id: "old", name: "Former Player", number: "7", photoUrl: "https://example.org/former.png" };
const current = { id: "new", name: "Current Player", number: "7" };
const archived = { players: [current], archivedPlayers: [{ ...former, archivedAt: "2026-11-01" }] };
const restored = { players: [current, former], archivedPlayers: [] };
const date = "2026-10-01";
const items = [former, current].map(player => ({ player, record: { participation: 100 }, participation: 100 }));
const deck = {
  infoSlides: [
    { id: "squad", layout: "match-squad", matchSquadPlayerIds: [current.id, former.id] },
    { id: "xi", layout: "starting-xi", lineup: { gk: former.id, lb: current.id } },
  ],
  textBoxes: { cover: [{ id: "photo", kind: "image", playerId: former.id, text: former.name }] },
};

test("Sessions excludes archived medical records before syncing by number and restores without touching the records", () => {
  let state = archived;
  const synced = [];
  const selectors = createSessionPlannerMedicalAvailabilitySelectors({
    getMedicalAvailabilityItems: () => items,
    getSessionPlannerPlayerBoardProfileState: () => state,
    getSessionPlannerPlayerBoardSyncedPlayer: player => { synced.push(player.id); return player; },
  });
  assert.deepEqual(selectors.getMedicalAvailability(date).available, [items[1]]);
  assert.deepEqual(synced, [current.id]);
  state = restored;
  assert.deepEqual(selectors.getAvailabilityItems(date), items);
});

test("saved markers retain their geometry but hide archived names, numbers, photos and saved-only dropdown choices", () => {
  let state = archived;
  const marker = {
    id: "token", type: "blue-player", x: 42, y: 55, playerNumber: former.number, playerDisplay: "photo",
    playerIdentity: { ...former, squadPlayerId: former.id, initials: "FP" },
  };
  const block = { id: "practice", tacticalElements: [marker] };
  const original = structuredClone(block);
  const { sessionPlannerVisualRenderer: renderer } = createSessionPlannerRuntimeRenderers({
    getSessionPlannerPlayerBoardProfileState: () => state,
  });
  const panel = { dataset: {} };
  const controls = createTacticalRosterController({
    getWorkspace: () => ({ querySelector: () => panel }), getSelectedIds: () => ["token"],
    getBlock: () => block, getPlayers: () => state.players, getPlayerProfilesState: () => state,
    getDate: () => date, canEdit: () => true,
  });
  controls.sync();
  assert.doesNotMatch(panel.innerHTML, /Former Player|value="7" data-tactical-player-label/);
  const html = renderer.renderExerciseVisual(block);
  assert.match(html, /left: 42%; top: 55%/);
  assert.doesNotMatch(html, /Former Player|former.png|>FP<|Blue player 7/);
  state = restored;
  controls.sync();
  assert.match(panel.innerHTML, /Former Player/);
  assert.match(renderer.renderExerciseVisual(block), /former.png/);
  assert.deepEqual(block, original);
});

test("presentation portraits, recommendations, training groups and saved squads reappear from the same deck", () => {
  let state = archived;
  const original = structuredClone(deck);
  const getPlayerProfilesState = () => state;
  const models = createPresentationPlayerModels({ getPlayerProfilesState, getAvailabilityItems: () => items });
  const model = createPresentationSlideModel({
    ...models, getPlayerProfilesState, state: { meetingType: "technical" },
    getScheduleEventsForDate: () => [], getPeriodizationDay: () => ({}),
  });
  const objects = createPresentationObjectsRenderer({ escapeHtml: String, renderResizeHandles: () => "" });
  const slides = () => model.buildSlides(deck, { blocks: [{ id: "exercise" }] }, date);
  const snapshot = () => {
    const all = slides();
    return {
      recommendations: models.getMedicalRecommendationsForDate(date).length,
      groups: all.find(s => s.id === "exercise").playerSummary.plannedPlayers.length,
      keeper: all.find(s => s.id === "xi").lineup.slots.find(slot => slot.id === "gk").playerId,
      squad: all.find(s => s.id === "squad").matchSquad.selectedIds,
      photo: objects.renderSlideTextBoxes({}, all.find(s => s.id === "cover")),
    };
  };
  assert.deepEqual(snapshot(), { recommendations: 1, groups: 1, keeper: "", squad: [current.id], photo: "" });
  state = restored;
  const { photo, ...summary } = snapshot();
  assert.match(photo, /former.png/);
  assert.deepEqual(summary, { recommendations: 2, groups: 2, keeper: former.id, squad: [current.id, former.id] });
  assert.deepEqual(deck, original);
});

test("Gameplan and Home count only visible assignments and alerts, including past selections", () => {
  let state = archived;
  const match = { id: "match", type: "match", date, title: "Test" };
  const presentationState = { decks: { [date]: deck } };
  const home = createDashboardHomeContextSelectors({
    getPlayerProfilesState: () => state, getPresentationState: () => presentationState,
    getScheduleState: () => ({ events: [match] }),
    getMedicalRecords: () => [{ date, playerId: former.id, status: "modified" }],
  });
  const lineup = () => home.getUpcomingMatchLineup(date, match);
  assert.equal(lineup().startingXiCount, 1);
  assert.equal(lineup().matchSquadCount, 1);
  assert.equal(home.getMedicalAlert(date).detail, "Not logged today");
  const legacy = () => resolveGameplanPresentationLineup({
    players: state.players, isArchivedPlayer: createArchivedPlayerVisibility(state),
    plan: { date, lineup: { startingPlayerIds: [former.id], benchPlayerIds: [current.id] } },
  });
  assert.deepEqual(legacy().startingPlayerIds, []);
  assert.deepEqual(legacy().benchPlayerIds, [current.id]);
  state = restored;
  assert.equal(lineup().startingXiCount, 2);
  assert.equal(lineup().matchSquadCount, 2);
  assert.equal(home.getMedicalAlert(date).detail, "1 player limited today");
  assert.deepEqual(legacy().startingPlayerIds, [former.id]);
});

test("Set Pieces projects an archived assignment as an unnamed role and restores its original identity", () => {
  const phase = { elements: [{ id: "slot", kind: "home-player", label: "FP", playerName: former.name, photoUrl: former.photoUrl }] };
  const play = { assignments: [{ slotId: "slot", profileId: former.id, role: "Keeper" }] };
  const project = state => resolveSetPiecePhaseAssignments(phase, play, {}, getSetPieceRosterPlayers(state)).elements[0];
  assert.equal(project(archived).playerName, "");
  assert.equal(project(archived).photoUrl, "");
  assert.notEqual(project(archived).label, "FP");
  assert.equal(project(restored).playerName, former.name);
});

test("a saved local Player Brief link cannot display an archived player's note until restoration", async () => {
  const { render } = await import("../gameplan.js");
  const persisted = JSON.stringify({ gameplans: [{ id: "plan", title: "Fixture", date,
    playerBrief: { publishedAt: date, audiencePlayerIds: [former.id], individualNotes: { old: "Individual cue" } } }] });
  const root = {};
  const previousWindow = globalThis.window;
  globalThis.window = {
    location: { search: "?workspace=gameplan&playerBrief=1&gameplan=plan&player=old" },
    localStorage: { getItem: key => key === "football-gameplan-v1" ? persisted : null },
    sessionStorage: { getItem: () => "already opened" },
  };
  try {
    render({ root, getPlayerProfilesState: () => archived });
    assert.match(root.innerHTML, /Brief unavailable/);
    assert.doesNotMatch(root.innerHTML, /Former Player|Individual cue/);
    render({ root, getPlayerProfilesState: () => restored });
    assert.match(root.innerHTML, /Former Player/);
    assert.match(root.innerHTML, /Individual cue/);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
