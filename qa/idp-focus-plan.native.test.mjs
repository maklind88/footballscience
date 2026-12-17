import test from "node:test";
import assert from "node:assert/strict";
import { linkedFocusItems } from "../src/modules/idp/idp-focus-overview.mjs";
import { renderFocusPlan } from "../src/modules/idp/idp-focus-plan.mjs";

const focus = { id: "focus-1", playerId: "p1", status: "Active", reviewDate: "2026-12-21" };
const profile = { playerId: "p1", nextReviewOn: "2026-12-25" };
const exercise = {
  id: "e1", focusId: focus.id, playerId: profile.playerId, status: "active",
  title: "1v1 <drive>", objective: "Change pace & attack", updatedAt: "2026-12-17",
  boardState: {
    tacticalPitchMode: "full-wide",
    tacticalElements: [{ id: "m", type: "blue-player", x: 25, y: 40 }],
  },
};

test("Next session suggests the latest linked exercise with its saved diagram and focus review", () => {
  const detail = {
    profile, focuses: [focus], interventions: [
      { ...exercise, id: "old", updatedAt: "2026-10-01" },
      { ...exercise, id: "archived", status: "archived", updatedAt: "2026-12-30" },
      { ...exercise, id: "unrelated", focusId: "focus-2", updatedAt: "2026-12-31" },
      { ...exercise, id: "foreign", playerId: "p2", updatedAt: "2026-12-31" },
      exercise,
    ],
  };
  const links = linkedFocusItems(detail, focus.id);
  const html = renderFocusPlan(detail, focus, links.exercise, { canEdit: true });
  assert.deepEqual(html.match(/data-idp-profile-exercise="[^"]+"/g), ['data-idp-profile-exercise="e1"']);
  assert.match(html, /Suggested exercise/);
  assert.match(html, /1v1 &lt;drive&gt;/);
  assert.match(html, /Change pace &amp; attack/);
  assert.match(html, /class="idp-plan-pitch" inert/);
  assert.match(html, /session-visual-board-landscape/);
  assert.match(html, /data-idp-board-rendered-object-count="1"/);
  assert.match(html, /data-idp-action="review" data-focus-id="focus-1"/);
  assert.match(html, /<time datetime="2026-12-21">21 Dec 2026<\/time>/);
  assert.doesNotMatch(html, /2026-12-25|2026-12-17/);
});

test("read-only, inactive and empty states cannot launch a review or load an uploaded image", () => {
  const detail = { profile, focuses: [focus] };
  const html = renderFocusPlan(detail, focus, [{ ...exercise, boardState: { ...exercise.boardState, visualImage: "https://example.invalid/image" } }]);
  assert.match(html, /data-idp-profile-exercise="e1"/);
  assert.doesNotMatch(html, /example.invalid|data-idp-action="review"/);
  const legacy = { ...exercise, boardState: { player: { x: 50, y: 70 }, tacticalFrames: [], tacticalElements: [] } };
  assert.doesNotMatch(renderFocusPlan(detail, focus, [legacy]), /idp-plan-pitch/);
  for (const inactive of [null, { ...focus, status: "Completed" }, { ...focus, id: "legacy-id" }]) {
    const empty = renderFocusPlan(detail, inactive, [exercise], { canEdit: true });
    assert.doesNotMatch(empty, /data-idp-action="review"|data-idp-profile-exercise/);
    assert.match(empty, /data-idp-profile-view="player-board"/);
  }
});

test("a review date at player level is only used for a single focus before its first review", () => {
  const undated = { ...focus, reviewDate: "" };
  const detail = { profile, focuses: [undated] };
  assert.match(renderFocusPlan(detail, undated, []), /25 Dec 2026/);
  assert.match(renderFocusPlan({ ...detail, focuses: [undated, { id: "other" }] }, undated, []), /Not set/);
  assert.match(renderFocusPlan({ ...detail, reviews: [{ focusId: undated.id }] }, undated, []), /Not set/);
});
