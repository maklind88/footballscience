import test from "node:test";
import assert from "node:assert/strict";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";
import { normalizeBoardState } from "../src/modules/idp/domain/idp-board-state.mjs";
import { exerciseBoardState } from "../src/modules/idp/idp-exercise-diagram.mjs";
import { normalizeIdpPlayerBoardState } from "../src/modules/idp/idp-player-board-helpers.mjs";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";

test("every exercise variation survives a Player Board round trip as editable objects", () => {
  for (const skill of gameModelTechnicalSkills) {
    const cards = idpTrainingExercises({ skillId: skill.id, position: "RB" });
    assert.ok(cards.length, skill.id);
    for (const { id, diagram } of cards) {
      const board = normalizeIdpPlayerBoardState(exerciseBoardState(diagram));
      const restored = normalizeIdpPlayerBoardState(normalizeBoardState(board));
      const elements = restored.tacticalElements;
      assert.equal(restored.tacticalPitchMode, "full-wide", id);
      assert.deepEqual(elements, board.tacticalElements, id);
      assert.deepEqual(restored.tacticalFrames[0].elements, elements, id);
      assert.equal(new Set(elements.map(item => item.id)).size, elements.length, id);
      assert.deepEqual(elements.filter(item => item.playerNumber).map(item => [item.type, item.playerNumber, item.x, item.y]),
        diagram.players.map(p => [{ player: "blue-player", coach: "coach", opponent: "red-player" }[p.role], p.label, p.x, p.y]), id);
      const positions = type => elements.filter(item => item.type === type).map(item => [item.x, item.y]);
      assert.deepEqual(positions("cone"), diagram.cones, id);
      assert.deepEqual(positions("mini-goal"), diagram.goals, id);
      const segments = elements.filter(item => item.x2 !== null);
      assert.deepEqual(segments.map(item => [item.x, item.y, item.x2, item.y2]),
        diagram.paths.flatMap(({ points }) => points.slice(1).map((end, i) => [...points[i], ...end])), id);
      assert.equal(segments.filter(item => item.type !== "line").length, diagram.paths.length, id);
    }
  }
});
