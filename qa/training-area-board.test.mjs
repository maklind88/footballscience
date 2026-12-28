import test from "node:test";
import assert from "node:assert/strict";
import { createSessionPlannerTacticalHelpers } from "../src/modules/session-planner/session-planner-tactical-helpers.mjs";
import { createSessionPlannerVisualRenderer } from "../src/modules/session-planner/session-planner-visual-renderer.mjs";
import { getReadonlyTacticalView, renderReadonlyTacticalPlayback } from "../src/modules/session-planner/session-planner-readonly-playback-renderer.mjs";
import { tacticalBoardPitchModeOptions } from "../src/modules/tactical-board/tactical-board-pitch.mjs";

const full = { id: "exercise", tacticalPitchMode: "full-wide", tacticalElements: [
  { id: "goal", type: "big-goal", rotation: 90, x: 100, y: 50 },
  { id: "tape", type: "line", label: "Distance measure", x: 0, y: 50, x2: 50, y2: 50 },
] };
const practice = { ...full, trainingArea: { x: 12, y: 10 } };

function board(selected = full) {
  const helpers = createSessionPlannerTacticalHelpers({
    getSelectedBlock: () => selected,
    tacticalPitchModeOptions: tacticalBoardPitchModeOptions,
  });
  return createSessionPlannerVisualRenderer({
    ...helpers,
    getPitchModeOptions: () => tacticalBoardPitchModeOptions,
    getState: () => ({ tacticalboardOpen: true, tool: "measure", color: "#111827" }),
    showPitchDimensionsInSelect: true, plannerToolbox: true,
  });
}

test("the shared drawing and still show only the training area and the marked goal", () => {
  const renderer = board();
  const html = renderer.renderTacticalboardOverlay(practice);
  assert.match(html, /data-training-area-label/);
  assert.doesNotMatch(html, /data-session-tactical-pitch-mode|Pitch view|Full pitch/);
  for (const visual of [html, renderer.renderExerciseVisual(practice)]) {
    assert.match(visual, /12 × 10 m/);
    assert.match(visual, /session-training-pitch/);
    assert.match(visual, /session-training-goal/);
    assert.match(visual, />6 m<\/span>/);
    assert.doesNotMatch(visual, /session-pitch-goal|session-pitch-circle|session-pitch-box|session-pitch-diagram/);
  }
});

test("straight, curved, freehand and rectangular measurements use the rendered board's axes", () => {
  const renderer = board();
  const area = practice.trainingArea;
  const label = element => renderer.getTacticalElementMeasurement(element, area).label;
  const line = { type: "line", label: "Distance measure", x: 0, y: 0, x2: 25, y2: 40 };
  assert.equal(label(line), "5 m");
  assert.equal(label({ ...line, type: "zone" }), "3.0 m x 4.0 m");
  assert.equal(label({ ...line, type: "curve", controlX: 12.5, controlY: 20 }), "5.0 m");
  assert.equal(label({ type: "freehand", points: [{ x: 0, y: 0 }, { x: 25, y: 0 }, { x: 25, y: 40 }] }), "7.0 m");
  assert.equal(board(practice).getTacticalPointDistanceMeters({ x: 0, y: 0 }, { x: 25, y: 40 }), 5);
});

test("portrait areas retain their proportions and measurements during playback", () => {
  const source = { ...full, trainingArea: { x: 20, y: 40 } };
  const view = getReadonlyTacticalView(source);
  assert.deepEqual(view.trainingArea, source.trainingArea);
  const html = renderReadonlyTacticalPlayback(source, board().renderExerciseVisual);
  assert.match(html, /--readonly-board-width:420px;--readonly-board-height:840px/);
  assert.match(html, /20 × 40 m/);
  assert.match(html, />10 m<\/span>/);
});

test("lofted passes bend in metres on the selected training area", () => {
  const tools = createSessionPlannerTacticalHelpers({
    getSelectedBlock: () => practice,
    tacticalPitchModeOptions: tacticalBoardPitchModeOptions,
  });
  const pass = tools.createLineElement("lofted", { x: 25, y: 50 }, { x: 75, y: 50 });
  assert.equal(pass.controlX, 50);
  const rise = (50 - pass.controlY) * practice.trainingArea.y / 100;
  assert.ok(Math.abs(rise - .38 * 6) < 1e-8);
});

test("missing or invalid areas preserve the original pitch, fixed goals, selector and distance", () => {
  const renderer = board();
  for (const trainingArea of [undefined, { x: 0, y: 4 }, { x: 12, y: Infinity }, { x: '4" id="fake', y: 15 }]) {
    const block = { ...full, trainingArea };
    const html = renderer.renderTacticalboardOverlay(block);
    assert.doesNotMatch(html, /data-training-|session-training-|fake/);
    assert.match(html, /data-session-tactical-pitch-mode/);
    assert.match(html, /Full pitch wide · 105 × 65 m/);
    assert.match(html, /session-pitch-goal-photo/);
    assert.match(html, />52.5 m<\/span>/);
    assert.ok(!Object.hasOwn(getReadonlyTacticalView(block), "trainingArea"));
  }
});
