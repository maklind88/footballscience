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

test("a training label uses the same pitch and symbols as a hand-drawn grid", () => {
  const ball = { id: "ball", type: "ball", x: 30, y: 50 };
  for (const { key: tacticalPitchMode } of tacticalBoardPitchModeOptions) {
    for (const type of ["dashed-zone", "dashed-line"]) {
      const draw = (label) => {
        const area = { ...grid, type, label };
        const tacticalFrames = [{ elements: [area] }, { elements: [area, ball] }];
        return preview([area, ball], { tacticalPitchMode, tacticalFrames });
      };
      expect(draw("Training area")).toBe(draw(""));
    }
  }
});

test("the ordinary measurement tool reads the selected pitch dimensions", () => {
  const half = { x: 65, y: 52.5 };
  expect(renderer.getTacticalElementMeasurement(grid).label).toBe("6.0 m x 12 m");
  expect(renderer.getTacticalElementMeasurement(grid, half).label).toBe("6.0 m x 6.0 m");
  const area = { ...grid, x: 0, y: 0, x2: 100, y2: 100 };
  expect(renderer.getTacticalElementMeasurement(area, half).label).toBe("65 m x 52.5 m");
  expect(preview([grid])).not.toContain("6.0 m x 12 m");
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
