import test from "node:test";
import assert from "node:assert/strict";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { individualTemplateEditor } from "../src/modules/exercise-library/individual-training-edit.mjs";
import { librarySaveKeys, applyLibraryChange, createLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";
import { templateFields } from "../src/modules/idp/training/template-fields.mjs";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";

function fixture() {
  const [key] = librarySaveKeys;
  const { exercises } = individualTrainingSeed();
  const state = { value: JSON.stringify(exercises), revision: 5, pending: false };
  const bridge = {
    getReadScope: () => "team-1/coach",
    canAutoSyncKey: name => name === key,
    usesLibraryStorage: name => name === key,
    getLibrarySaveState: () => state,
    hydrate: async options => {
      assert.deepEqual(options, { keys: [key], fresh: true });
      return true;
    },
    async saveLibrary(name, before, after) {
      assert.equal(name, key);
      const change = createLibraryChange(name, before, after, "one-record");
      assert.equal(change.records.length, 1);
      const result = applyLibraryChange(state.value, change);
      assert.ok(result.ok);
      state.value = result.value;
      return { saved: true, centrallySaved: true, value: state.value };
    },
  };
  const editor = individualTemplateEditor({ bridge, actorId: "coach", canEdit: () => true });
  const row = exercises.find(item => item.id === "idp-training-gk-hands-to-line");
  return { bridge, state, editor, exercises, row, next: { ...row, title: "Secure and roll" } };
}

test("All 20 native templates round-trip and all 48 skill variations stay linked after editing", async () => {
  const { editor, exercises, state } = fixture();
  let skills = 0;
  for (const row of exercises) {
    const form = templateFields(row);
    assert.ok(form.skills.length > 0);
    skills += form.skills.length;
    const values = form.combine({ ...row, ...form.values });
    assert.equal(await editor.save(row, values), row);
    const updated = await editor.save(row, { ...values, title: row.title + " revised", id: "other", tags: [], focus: "", versions: [] });
    assert.equal(updated.id, row.id);
    assert.equal(updated.focus, row.focus);
    assert.deepEqual(updated.tags, row.tags);
    assert.equal(updated.versions[0].title, row.title);
    assert.equal(updated.updatedBy, "coach");
    assert.deepEqual(updated.tacticalFrames, row.tacticalFrames);
  }
  assert.equal(skills, 48);
  const library = new Map(JSON.parse(state.value).map(row => [row.id, row]));
  assert.equal(library.size, 20);
  for (const skillId of ["low-catch", "high-catch", "scoop"]) {
    const [card] = idpTrainingExercises({ skillId, library });
    assert.equal(card.title, "Take the Ball Cleanly revised");
  }
});

test("A cue edit reaches both loads and leaves other techniques alone", async () => {
  const { row, editor } = fixture();
  const form = templateFields(row);
  const cue = form.skills.find(item => item.title === "Low Catch").cue;
  const next = await editor.save(row, form.combine({ ...row, ...form.values, [cue]: "Hands behind the ball." }));
  const cards = (record, skillId) => idpTrainingExercises({ skillId, library: new Map([[row.id,record]]) });
  assert.deepEqual(cards(row, "high-catch"), cards(next, "high-catch"));
  for (const card of cards(next, "low-catch")) assert.equal(card.cue, "Hands behind the ball.");
});

test("A stale template, missing access, invalid data or team change cannot start a shared write", async () => {
  for (const scenario of ["role", "scope", "collision", "offline", "pending", "invalid", "copy", "archived", "duplicate", "long"]) {
    const { row, next, editor, state, bridge, exercises } = fixture();
    let writes = 0;
    bridge.saveLibrary = async () => { writes++; };
    if (scenario === "scope") bridge.hydrate = async () => { bridge.getReadScope = () => "team-2/coach"; return true; };
    if (scenario === "role") bridge.canAutoSyncKey = () => false;
    if (scenario === "offline") bridge.hydrate = async () => false;
    if (scenario === "pending") state.pending = true;
    if (scenario === "collision") state.value = JSON.stringify([{ ...row, minutes: 9 }]);
    if (scenario === "copy") row.id = "staff-copy";
    if (scenario === "archived") row.archivedAt = new Date().toISOString();
    if (scenario === "invalid") next.minutes = 0;
    if (scenario === "duplicate") next.title = exercises[0].title.toLowerCase();
    if (scenario === "long") next.objective = "a".repeat(1200);
    await assert.rejects(editor.save(row, next), Error, scenario);
    assert.equal(writes, 0, scenario);
  }
});

test("Local-only or conflicting saves never claim team confirmation", async () => {
  const { row, next, editor, bridge } = fixture();
  bridge.saveLibrary = async () => ({ saved: true, locallySaved: true, centrallySaved: false });
  await assert.rejects(editor.save(row, next), /this device only/);
  bridge.saveLibrary = async () => ({ saved: false, conflict: true });
  await assert.rejects(editor.save(row, next), /changed during/);
  bridge.saveLibrary = async () => ({ saved: true, centrallySaved: true, value: JSON.stringify([row]) });
  await assert.rejects(editor.save(row, next), /changed this template/);
});
