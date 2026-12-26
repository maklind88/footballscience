import { test, expect } from "@playwright/test";
import { createSessionPlannerTacticalHelpers } from "../src/modules/session-planner/session-planner-tactical-helpers.mjs";
import { createSessionPlannerVisualRenderer } from "../src/modules/session-planner/session-planner-visual-renderer.mjs";
import { tacticalBoardPitchModeOptions } from "../src/modules/tactical-board/index.mjs";

const grid = {
  id: "area", type: "dashed-zone", label: "Training area",
  x: 50 - 300 / 65, x2: 50 + 300 / 65, y: 50 - 600 / 105, y2: 50 + 600 / 105,
};
const helpers = createSessionPlannerTacticalHelpers({
  tacticalPitchModeOptions: tacticalBoardPitchModeOptions,
  getSelectedBlock: () => ({ tacticalPitchMode: "full" }),
});
const renderer = createSessionPlannerVisualRenderer(helpers);
function preview(tacticalElements, options = {}) {
  return renderer.renderExerciseVisual({ tacticalElements, tacticalPitchMode: "full", ...options });
}

test("training grid uses the pitch measurement with a stable scale across frames", () => {
  const frames = [{ elements: [grid] }, { elements: [grid, { type: "ball", x: 30, y: 50 }] }];
  const [a, b] = frames.map(({ elements }) => preview(elements, { tacticalFrames: frames }));
  const measurement = renderer.getTacticalElementMeasurement(grid);
  expect(measurement.label).toBe("6.0 m x 12 m");
  for (const html of [a, b]) {
    expect(html).toContain("--training-scale:1.95;");
    expect(html).toContain(measurement.label);
    expect(html).toContain(`x="${grid.x}"`);
  }
  expect(preview([grid], { tacticalPitchMode: "attacking-half" })).toContain("6.0 m x 6.0 m");
});

test("ordinary shapes, text and uploaded boards keep their original pitch view", () => {
  expect(preview([{ ...grid, label: "" }])).not.toContain("session-training-view");
  expect(preview([{ ...grid, type: "text" }])).not.toContain("session-training-view");
  expect(preview([grid], { visualImage: "pitch.jpg" })).not.toContain("session-training-view");
  expect(preview([{ ...grid, type: "dashed-line" }])).toContain("session-training-view");
});

test("a measured half pitch keeps the half metre in the area readout", () => {
  const area = { ...grid, x: 0, y: 0, x2: 100, y2: 100 };
  expect(preview([area], { tacticalPitchMode: "attacking-half" })).toContain("65 m x 52.5 m");
});

test("one directional curve retains its own arrowhead without a second drawing", () => {
  const curve = { type: "curve", id: "run", x: 46, y: 45, controlX: 49, controlY: 44, x2: 53, y2: 52 };
  expect(preview([grid, curve])).not.toContain("marker-end:url(");
  const html = preview([grid, { ...curve, label: "Directional curve" }]);
  expect(html.match(/marker-end:url\(/g)).toHaveLength(1);
});

test("training frames keep the standard pitch with a single editable goal at the top line", () => {
  const goal = { id: "goal", type: "big-goal", x: 50, y: 0 };
  const frames = Array.from({ length: 4 }, (_, index) => ({
    id: String(index), elements: [grid, goal],
  }));
  const html = preview([grid, goal], { tacticalFrames: frames });
  expect(html).toContain("session-pitch-box-top");
  expect(html).toContain("session-tactical-big-goal");
  expect(html).not.toContain("session-pitch-goal-top");
  expect(html).not.toContain("session-training-caption");
  expect(preview([grid, { ...goal, y: 20 }])).toContain("session-pitch-goal-top");
});
