import test from "node:test";
import assert from "node:assert/strict";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { stationDrawing, readStationDrawing } from "../src/modules/idp/training/library-diagram.mjs";
import { idpPlayerBoardHelpers as board } from "../src/modules/idp/idp-player-board-helpers.mjs";
import { createExerciseLibraryStateAdapter } from "../src/modules/exercise-library/exercise-library-state.mjs";
import { createSessionPlannerBlockHelpers } from "../src/modules/session-planner/session-planner-block-helpers.mjs";
import { createSessionPlannerTacticalFramesController } from "../src/modules/session-planner/session-planner-tactical-frames-controller.mjs";
import { compactTacticalBlock } from "../src/modules/session-planner/session-tactical-storage.mjs";

const stations = trainingStations.filter(s => s.variations && s.sourceType === "proposal");
const blocks = createSessionPlannerBlockHelpers(board);
const library = createExerciseLibraryStateAdapter({ ...board, ...blocks });
const stationById = id => stations.find(s => s.id === id);

test("20 individual stations retain all geometry through library, session storage and Player Board", () => {
  assert.equal(stations.length, 20);
  const exercises = stations.map(station => ({ id: station.id, title: station.title, ...stationDrawing(station) }));
  const saved = JSON.stringify(library.createExerciseBackupEnvelope(exercises));
  const restored = library.parseExercisePayload(saved);
  assert.equal(restored.length, 20);
  const ids = new Set();
  for (const exercise of restored) {
    const station = stationById(exercise.id);
    const seed = stationDrawing(station);
    assert.equal(exercise.tacticalPitchMode, "full-wide");
    assert.equal(exercise.tacticalActiveFrameId, seed.tacticalFrames[0].id);
    assert.deepEqual(exercise.tacticalFrames, seed.tacticalFrames);
    assert.deepEqual(exercise.tacticalElements, seed.tacticalFrames[0].elements);
    for (const item of exercise.tacticalElements) {
      assert.ok(item.id && !ids.has(item.id));
      ids.add(item.id);
      if (board.isTacticalGoalType(item.type)) {
        assert.equal(item.rotation, 90);
        const small = ["drop-and-connect", "close-shot-line"].includes(exercise.id);
        assert.equal(item.type, small ? "mini-goal" : "big-goal");
      }
    }
    const stored = JSON.parse(JSON.stringify(compactTacticalBlock(blocks.createBlock(exercise))));
    assert.deepEqual(readStationDrawing(stored), station.diagram, exercise.id);
    assert.deepEqual(readStationDrawing(blocks.createBlock(stored)), station.diagram, exercise.id);
  }
});

test("editing a training frame changes the active projection without changing the template or previous frame", () => {
  const station = stationById("corner-flight");
  const exercise = library.createExercise(stationDrawing(station));
  const controller = createSessionPlannerTacticalFramesController({
    getBlock: () => exercise, getKey: () => exercise.id, canEdit: () => true,
    cloneElement: board.cloneTacticalElement, cloneFrame: board.cloneTacticalFrame,
    normalizeFrames: board.normalizeTacticalFrames, clearInteraction() {}, render() {}, markFields() {},
    writeState() {}, showToast: assert.fail,
  });
  assert.equal(controller.next(), true);
  const draft = controller.getEditorBlock();
  const marker = type => draft.tacticalElements.find(element => element.type === type);
  marker("blue-player").playerNumber = "LW";
  marker("blue-player").x = 66;
  marker("mannequin").y = 28;
  marker("big-goal").x = 87;
  marker("pass").y2 = 69;
  marker("run").controlX = 30;
  assert.equal(controller.persist(draft), true);
  const restored = library.cloneExercise(exercise);
  restored.tacticalElements = restored.tacticalFrames[0].elements;
  const edited = readStationDrawing(restored);
  assert.deepEqual(edited.players[0], { role: "player", label: "LW", x: 66, y: 5 });
  assert.deepEqual(edited.cones[0], [76, 28]);
  assert.deepEqual(edited.goals, [[87, 74]]);
  assert.deepEqual(edited.paths[0].points, [[91,11], [79,22], [72,38], [70,54], [75,69]]);
  assert.deepEqual(edited.paths[1].points[4], [44, 68]);
  restored.tacticalActiveFrameId = restored.tacticalFrames[0].id;
  assert.deepEqual(readStationDrawing(restored), station.diagram);
  assert.deepEqual(readStationDrawing(stationDrawing(station)), station.diagram);
});

test("single-frame mirror, legacy drawings and empty projections follow planner semantics", () => {
  const drawing = stationDrawing(stationById("free-kick-window"));
  assert.equal(drawing.tacticalElements.filter(e => e.type === "mannequin").length, 3);
  drawing.tacticalElements.find(e => e.type === "pass").x = 79;
  assert.deepEqual(readStationDrawing(drawing).paths[1].points, [[79, 28], [94, 44]]);
  const legacy = { tacticalElements: drawing.tacticalElements };
  assert.deepEqual(readStationDrawing(legacy), readStationDrawing(drawing));
  assert.equal(readStationDrawing(null), null);
  assert.equal(readStationDrawing({ ...drawing, tacticalElements: [] }), null);
  assert.equal(readStationDrawing({ tacticalElements: [
    null, { type: "blue-player", x: -1, y: 22 }, { type: "pass", x: 1, y: 2, x2: null, y2: 3 },
    { type: "text", x: 10, y: 50, label: "Annotation" },
  ] }), null);
});
