import test from "node:test";
import assert from "node:assert/strict";
import { linkedFocusItems } from "../src/modules/idp/idp-focus-overview.mjs";
import { renderIdpWorkspace } from "../src/modules/idp/idp-renderer.mjs";

const profile = { playerId: "p1", playerName: "Player One" };
const focus = { id: "focus-1", playerId: "p1", focusLevel: "main", status: "Active", title: "Dribble 1v1" };
const exercise = {
  id: "e1", focusId: focus.id, playerId: profile.playerId, status: "active",
  title: "1v1 <drive>", updatedAt: "2026-12-17",
  boardState: { visualImage: "https://example.invalid/image" },
};

function renderProfile(focuses, interventions, canEdit) {
  return renderIdpWorkspace({
    playerDetail: { profile, focuses, interventions },
    ui: { selectedPlayerId: profile.playerId },
  }, { canEdit });
}

test("staff profile keeps only the exercise shortcut without rendering a suggested exercise", () => {
  const interventions = [
    { ...exercise, id: "old", updatedAt: "2026-10-01" },
    { ...exercise, id: "archived", status: "archived" },
    { ...exercise, id: "unrelated", focusId: "focus-2" },
    { ...exercise, id: "foreign", playerId: "p2" },
    exercise,
  ];
  const links = linkedFocusItems({ profile, focuses: [focus], interventions }, focus.id);
  assert.deepEqual(links.exercise.map((item) => item.id), ["old", "e1"]);
  for (const canEdit of [true, false]) {
    const html = renderProfile([focus], interventions, canEdit);
    assert.match(html, /2 Exercises/);
    assert.match(html, /data-idp-profile-view="player-board"/);
    assert.match(html, /idp-signal-stream-panel/);
    assert.doesNotMatch(html, /Next session|Suggested exercise|idp-focus-plan|1v1 &lt;drive&gt;|example.invalid/);
  }
});

test("empty exercise bank keeps its shortcut without adding a second panel", () => {
  const html = renderProfile([focus], [], true);
  assert.match(html, /0 Exercises/);
  assert.doesNotMatch(html, /Next session|Open Exercise Bank|idp-profile-goal-panel/);
});

test("profiles without a current main focus omit the empty goals panel", () => {
  for (const focuses of [[], [{ ...focus, status: "Completed" }], [{ ...focus, focusLevel: "secondary" }]]) {
    for (const canEdit of [true, false]) {
      const html = renderProfile(focuses, [exercise], canEdit);
      assert.match(html, /data-idp-profile-view="goals"/);
      assert.match(html, /idp-signal-stream-panel/);
      assert.doesNotMatch(html, /Next session|idp-focus-plan|idp-profile-goal-panel|data-idp-goal-slot/);
    }
  }
});
