import assert from "node:assert/strict";
import test from "node:test";
import { renderArchiveDetails } from "../src/modules/idp/idp-archive-details.mjs";

const archivedAt = "2026-12-26T12:00:00Z";
const profile = { playerId: "p1" };
const focus = { id: "f", kind: "focus", title: "Dribble", description: "Attack <space>", archivedAt };
const goal = { id: "g", kind: "goal", focusId: focus.id, title: "Take ons", currentValue: 0, targetValue: 10, archivedAt };
const exercise = { id: "e", kind: "exercise", focusId: focus.id, title: "Angles", objective: "Go", coachingCue: "A & B", archivedAt };
const archived = [focus, goal, exercise];

test("History uses linked records, keeps archived children, and excludes other players, drafts and hidden clips", () => {
  const detail = {
    profile,
    goals: [{ ...goal, status: "archived" }, { id: "g2", title: "Second", focusId: "f" }],
    interventions: [
      { id: "e2", focusId: "f", title: "Third" },
      { id: "draft-idp-player-board", focusId: "f", title: "Excluded" },
    ],
    evidence: [
      { id: "1", focusId: "f", note: "Turn", evidenceType: "Video Clip", clipBankItemId: "clip1" },
      { id: "2", focusId: "f", note: "Excluded", playerId: "p2" },
      { id: "3", focusId: "f", note: "Excluded", deletedAt: archivedAt },
    ],
    clipBank: [
      { id: "clip1", eventType: "match", matchTitle: "Denver", startMs: 366000 },
      { id: "clip2", linkedFocusId: "f", eventType: "match", matchTitle: "Boston" },
      { id: "clip3", linkedFocusId: "f", eventType: "match", matchTitle: "Excluded", status: "Hidden" },
    ],
    reviews: [{ id: "r", focusId: "f", decision: "continue", progressSummary: "Good", nextAction: "Keep going" }],
  };
  const html = renderArchiveDetails(focus, detail, [...archived, { ...goal, id: "g3", playerId: "p2", title: "Excluded" }]);
  for (const label of ["Attack &lt;space&gt;", "Take ons · Archived", "Goals <span>2", "Current 0", "Target 10", "Second",
    "Angles · Archived", "Third", "Turn", "Denver", "6:06", "Boston", "Continue", "Good", "Keep going"]) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /Excluded|<button|<space>|Dribble/);
  assert.equal(renderArchiveDetails({ ...focus, playerId: "p2" }, detail, archived), "");
});

test("Only authorized reflections with an available, linked goal or video context appear", () => {
  const detail = { profile, clipBank: [{ id: "clip1", linkedFocusId: "f", clipInstanceId: "v" }] };
  const row = (id, context) => ({ id, message: id, createdAt: archivedAt, context: { available: true, ...context } });
  const entries = [
    row("Goal response", { kind: "goal", goalId: "g" }),
    row("Video response", { kind: "video", clipInstanceId: "v" }),
    row("Excluded1", { kind: "video", clipId: "v" }),
    row("Excluded2", { kind: "goal", goalId: "g", available: false }),
    row("Excluded3", { kind: "goal", goalId: "other" }),
  ];
  const options = { currentUser: { role: "coach" }, canEdit: true, teamName: "North Carolina Courage",
    playerFeedback: { status: "ready", entries } };
  const html = renderArchiveDetails(focus, detail, archived, options);
  assert.match(html, /Goal response/);
  assert.match(html, /Video response/);
  assert.doesNotMatch(html, /Excluded/);
  for (const extra of [{ canEdit: false }, { currentUser: { role: "analyst" } }, { playerFeedback: { status: "unavailable", entries } }]) {
    assert.doesNotMatch(renderArchiveDetails(focus, detail, archived, { ...options, ...extra }), /response/);
  }
});

test("Goal details separate staff check-ins and exercise details use the archived focus title", () => {
  const detail = { profile, goalCheckins: [
    { id: "a", goalId: "g", value: 0, note: "First attempt" },
    { id: "b", goalId: "g", entrySource: "player_attempts", note: "Excluded" },
    { id: "c", goalId: "g2", note: "Excluded" },
  ] };
  const html = renderArchiveDetails(goal, detail, archived);
  assert.match(html, /First attempt/);
  assert.doesNotMatch(html, /Excluded|Take ons/);
  const practice = renderArchiveDetails(exercise, detail, archived);
  assert.match(practice, /Focus · Dribble/);
  assert.match(practice, /Go/);
  assert.match(practice, /A &amp; B/);
  assert.doesNotMatch(practice, /Angles/);
});
