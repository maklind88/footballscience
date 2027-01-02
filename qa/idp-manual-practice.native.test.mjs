import assert from "node:assert/strict";
import test from "node:test";
import { individualCopyDescription } from "../src/modules/exercise-library/individual-training-edit.mjs";
import { exerciseEditorPatch } from "../src/modules/idp/idp-exercise-editor.mjs";
import { practiceDetails, practiceFacts, renderExerciseEditor } from "../src/modules/idp/idp-exercise-details.mjs";
import { practiceNote, readPractice } from "../src/modules/idp/idp-practice-notes.mjs";
import { escapeHtml } from "../src/modules/idp/idp-view-helpers.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { measuredExercise } from "../src/modules/idp/training/measured-practice.mjs";

// Exercise the actual editor serializer, including its changed-field check.
function save(block, practice, changes) {
  const { objective, facts, setup } = practice;
  const values = { title: block.title, focusId: "", objective, facts, setup, ...changes };
  const section = {
    dataset: { editId: block.id, editPlayer: block.playerId, idpBoardRowVersion: String(block.rowVersion) },
    querySelectorAll: () => Object.entries(values).map(([editField, value]) => ({
      dataset: { editField }, value, reportValidity: () => true,
    })),
  };
  return exerciseEditorPatch(section, block, { fields: changes });
}

test("All 74 personal copies show compact facts and retain the complete template through editing", () => {
  const { exercises } = individualTrainingSeed();
  assert.equal(exercises.length, 74);
  for (const template of exercises) {
    const row = measuredExercise(template);
    const objective = individualCopyDescription(row);
    const block = { id: row.id, title: row.title, playerId: "p1", rowVersion: 1, objective, coachingCue: row.principles };
    const practice = readPractice(objective);
    assert.equal(practice?.objective, row.objective, row.id);
    assert.equal(practice.setup, row.organization, row.id);
    const [players, setup, timing] = row.organization.split("\n");
    const summary = practiceFacts(practice);
    for (const fact of [row.minutes + " min", row.pitchSize.split(" · ")[0], players.slice("Players · ".length)]) {
      assert.ok(summary.includes(escapeHtml(fact)), row.id);
    }
    assert.ok(!summary.includes(escapeHtml(setup)), row.id);
    const details = practiceDetails(block, practice);
    for (const text of [setup, timing.slice("Timing · ".length), row.material]) {
      assert.ok(details.includes(escapeHtml(text)), row.id);
    }
    const editor = renderExerciseEditor(block, {}, practice);
    assert.ok(editor.includes(">" + escapeHtml(row.objective) + "</textarea>"), row.id);
    assert.ok(editor.includes('value="' + escapeHtml(practice.facts) + '"'), row.id);
    assert.ok(editor.includes(">" + escapeHtml(row.organization) + "</textarea>"), row.id);
    assert.equal(save(block, practice, { title: "New title", focusId: "main" }).objective, objective, row.id);
    assert.equal(save(block, practice, { setup: practice.setup }).objective, objective, row.id);
    assert.equal(save(block, practice, { objective: "New aim" }).objective,
      individualCopyDescription({ ...row, objective: "New aim" }), row.id);
  }
});

test("Team-edited copy keeps line breaks and treats custom instruction labels as text", () => {
  const row = { objective: "Aim one\nAim two", minutes: 5, pitchSize: "20 × 40 m · Corner to far post",
    material: "Balls · 2 goals", organization: "Players · 2 players\nOne.\n\nTwo.\n<serve> · Go & reset." };
  for (const objective of [row.objective, ""]) {
    const note = individualCopyDescription({ ...row, objective });
    const practice = readPractice(note);
    assert.equal(practice.objective, objective);
    assert.equal(practice.setup, row.organization);
    assert.match(practiceDetails({}, practice), /&lt;serve&gt;<\/dt><dd>Go &amp; reset\./);
    const block = { id: "copy", title: "Copy", playerId: "p1", rowVersion: 1, objective: note };
    assert.equal(save(block, practice, { setup: practice.setup }).objective, note);
  }
});

test("Free text, legacy notes, single-line setups and skill suggestions keep their own formats", () => {
  assert.equal(readPractice("An idea\n8 min · half pitch\nOne\nTwo"), null);
  assert.deepEqual(readPractice("Aim\n8 min · half pitch\nTry again"), {
    objective: "Aim", facts: "8 min · half pitch", setup: "Try again",
  });
  const legacy = "Aim\n8 min · half pitch\nSetup\nTiming";
  assert.equal(readPractice(legacy, text => text === legacy && "original"), "original");
  const card = { objective: "Aim", minutes: "8", area: "12 × 16 m", players: "1 + coach",
    equipment: "2 cones", setup: "Turn.\nPlayers · switch roles.", timing: "Repeat for 1 minute." };
  assert.deepEqual(readPractice(practiceNote(card)), card);
});
