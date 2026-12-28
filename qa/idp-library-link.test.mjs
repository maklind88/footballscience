import assert from "node:assert/strict";
import test from "node:test";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { applyLibraryChange, createLibraryChange, librarySaveKeys } from "../src/modules/exercise-library/library-save-protocol.mjs";

const seed = () => individualTrainingSeed({ now: "2026-12-12T10:00:00Z" });
const index = rows => new Map(rows.map(r => [r.id, r]));
const cards = (skillId, library) => idpTrainingExercises({ focus: { status: "Active" }, skillId, library });

test("One shared folder adds 20 native exercises with stable IDs, including all GK practices", () => {
  const { exercises, folder } = seed();
  assert.deepEqual(seed(), { exercises, folder });
  assert.equal(folder.visibility, "team");
  assert.equal(folder.name, "Individual Technical Training");
  assert.equal(new Set(folder.exerciseIds).size, 20);
  assert.deepEqual(folder.exerciseIds, exercises.map(e => e.id));
  assert.equal(new Set(exercises.map(e => e.title)).size, 20);
  for (const row of exercises) {
    assert.ok(!row.exerciseKind && !row.archivedAt && row.tacticalElements.length && row.tacticalFrames.length === 1);
    assert.ok(row.tags.includes(folder.name) && row.organization && row.principles && row.objective && row.why);
    assert.doesNotMatch(JSON.stringify(row), /undefined/);
  }
  for (const [i, additions] of [exercises,[folder]].entries()) {
    const existing = { id: "other", title: "Retain this", versions: [{ id: "v1" }] };
    const change = createLibraryChange(librarySaveKeys[i], [], additions, "team-training");
    const merged = applyLibraryChange([existing], change);
    assert.deepEqual(JSON.parse(merged.value), [existing, ...additions]);
    assert.equal(applyLibraryChange(merged.value, change).unchanged, true);
    assert.equal(applyLibraryChange([{ ...additions[0], title: "Coach edit" }], change).ok, false);
  }
});

test("187 skills retain their practices. 48 use the exact 20 team records, with both loads preserved", () => {
  const library = index(seed().exercises);
  const used = new Set();
  let linked = 0;
  assert.equal(gameModelTechnicalSkills.length, 187);
  for (const { id, title } of gameModelTechnicalSkills) {
    const preview = cards(id);
    const current = cards(id, library);
    assert.equal(current.length, 2, id);
    if (!current[0].libraryExerciseId) {
      assert.deepEqual(current, preview);
      continue;
    }
    linked++;
    const record = library.get(current[0].libraryExerciseId);
    used.add(record.id);
    assert.ok(record.tags.includes(title));
    for (const [n, card] of current.entries()) {
      assert.deepEqual(card, { ...preview[n], sourceId: record.id, sourceTitle: record.title,
        sourceType: n ? "adaptation" : "station" }, id);
    }
  }
  assert.equal(linked, 48);
  assert.equal(used.size, 20);
});

test("Edited staff content and active drawing flow only to the linked drill, with no reviews, versions or private metadata", () => {
  const library = index(seed().exercises);
  const row = library.get("idp-training-gk-hands-to-line");
  const other = cards("high-catch", library);
  row.principles = row.principles.replace(/^Low Catch · .+$/m, "Low Catch · Hands behind the ball.");
  assert.deepEqual(cards("high-catch", library), other);
  assert.equal(cards("low-catch", library)[0].cue, "Hands behind the ball.");
  Object.assign(row, {
    title: "Gather in line", pitchSize: "6 m", material: "2 balls", minutes: 9, organization: "Serve to the right.",
    why: "Secure the first shot.", objective: "Hold it.", principles: "Lead with both hands.",
    versions: [{ title: "private" }], reviewNotes: [{ note: "private" }], updatedBy: "private",
  });
  row.tacticalElements[0].x = 27;
  for (const card of cards("low-catch", library)) {
    assert.match(card.title, /^Gather in line/);
    assert.equal(card.diagram.players[0].x, 27);
    assert.equal(card.area, row.pitchSize);
    assert.equal(card.equipment, row.material);
    assert.equal(card.cue, row.principles);
    assert.equal(card.setup, row.organization);
    assert.equal(card.transfer, row.why);
    assert.equal(card.objective, row.objective);
    assert.doesNotMatch(JSON.stringify(card), /private/);
  }
  assert.equal(cards("low-catch", library)[0].minutes, 9);
  assert.equal(cards("low-catch", library)[0].timing, "");
  assert.equal(cards("low-catch", library)[1].minutes, 4);
  assert.equal(cards("low-catch", index([{ ...row, minutes: 2 }])).length, 1);
  for (const fields of [{ archivedAt: "2026-12-12" }, { exerciseKind: "deleted-exercise" }, { id: "copy" },
    { minutes: 0 }, { minutes: 121 }, { minutes: 1.5 }, { title: "" }]) {
    assert.deepEqual(cards("low-catch", index([{ ...row, ...fields }])), []);
  }
});

test("Only the 20 original IDs are excluded from Sessions, even via stale Use buttons", async () => {
  const { isSpecializedLibraryExercise } = await import("../src/modules/exercise-library/exercise-library-state.mjs");
  const { isPlannerFolder } = await import("../src/modules/exercise-library/individual-training.mjs");
  const { createSessionPlannerExerciseEdits } = await import("../src/modules/session-planner/session-planner-exercise-edits.mjs");
  const { exercises, folder } = seed();
  assert.equal(isPlannerFolder(folder), false);
  assert.equal(isPlannerFolder({ ...folder, id: "staff" }), true);
  assert.equal(isPlannerFolder({ ...folder, exerciseIds: [...folder.exerciseIds, "extra"] }), true);
  const edits = createSessionPlannerExerciseEdits({
    deps: { createSessionPlannerVisualUploadHelpers: () => ({}), getSessionPlannerExerciseLibrary: () => exercises },
    getSessionPlannerSelectedBlock: () => assert.fail("IDP template reached a planned block"),
  });
  for (const exercise of exercises) {
    assert.equal(isSpecializedLibraryExercise({ ...exercise, title: "Coach edit" }), true);
    assert.equal(isSpecializedLibraryExercise({ ...exercise, id: "idp-training-staff-copy" }), false);
    await edits.applySessionPlannerExercise(exercise.id);
  }
});
