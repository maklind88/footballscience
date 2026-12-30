import test from "node:test";
import assert from "node:assert/strict";
import { individualTrainingSeed, individualTrainingLibrary, isDefaultTemplate } from "../src/modules/idp/training/library-seed.mjs";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { individualExerciseId } from "../src/modules/idp/training/library-content.mjs";
import { individualTemplateEditor } from "../src/modules/exercise-library/individual-training-edit.mjs";
import { librarySaveKeys, applyLibraryChange, createLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";
import { templateFields } from "../src/modules/idp/training/template-fields.mjs";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";

function fixture(importedOnly = false) {
  const [key] = librarySaveKeys;
  const { exercises } = individualTrainingSeed({ importedOnly });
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
  const editor = individualTemplateEditor({ bridge, actorId: "coach", canEdit: () => true,
    resolveTemplates: individualTrainingLibrary, isDefault: isDefaultTemplate });
  const row = exercises.find(item => item.id === "idp-training-gk-hands-to-line");
  return { bridge, state, editor, exercises, row, next: { ...row, title: "Secure and roll" } };
}

test("All 74 native templates round-trip and all 187 skill variations stay linked after editing", async () => {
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
  assert.equal(skills, 187);
  const library = new Map(JSON.parse(state.value).map(row => [row.id, row]));
  assert.equal(library.size, 74);
  for (const skillId of ["low-catch", "high-catch", "scoop"]) {
    const [card] = idpTrainingExercises({ skillId, library });
    assert.equal(card.title, "Take the Ball Cleanly revised");
  }
});

test("Opening 54 defaults is read-only. Their first saves retain all existing rows and reach both flanks", async () => {
  const { editor, state, exercises } = fixture(true);
  const initial = individualTrainingLibrary(state.value);
  const defaults = [...initial.values()].filter(isDefaultTemplate);
  assert.equal(initial.size, 74);
  assert.equal(defaults.length, 54);
  assert.equal(exercises.length, 20);
  for (const row of defaults) {
    assert.equal(await editor.save(row, row), row);
  }
  assert.deepEqual(JSON.parse(state.value), exercises);
  for (const row of defaults) {
    const edited = await editor.save(row, { ...row, title: row.title + " revised" });
    assert.equal(edited.createdBy, "coach");
    assert.equal(edited.versions[0].title, row.title);
    assert.equal(edited.id, row.id);
  }
  const saved = JSON.parse(state.value);
  assert.deepEqual(saved.slice(0, 20), exercises);
  assert.equal(saved.length, 74);
  const library = individualTrainingLibrary(saved);
  assert.equal(library.size, 74);
  for (const station of trainingStations) {
    const original = initial.get(individualExerciseId(station));
    if (!isDefaultTemplate(original)) continue;
    for (const skillId of Object.keys(station.skills)) for (const position of ["LB", "RW"]) {
      const suggestions = source => idpTrainingExercises({ skillId, position, library: source });
      const previous = suggestions(initial);
      const current = suggestions(library);
      assert.equal(current.length, 2);
      for (const [i, card] of current.entries()) {
        assert.equal(card.libraryExerciseId, original.id);
        assert.equal(card.title, original.title + " revised" + (i ? " · Less pressure" : ""));
        for (const key of ["diagram", "setup", "area", "cue", "measure", "equipment", "players", "transfer"]) {
          assert.deepEqual(card[key], previous[i][key], skillId + " " + key);
        }
      }
    }
  }
});

test("Stale first edits, duplicate titles and archived or deleted templates cannot overwrite shared work", async () => {
  const { editor, state, exercises } = fixture(true);
  const initial = individualTrainingLibrary(state.value);
  const [a, b] = [...initial.values()].filter(isDefaultTemplate);
  await assert.rejects(editor.save(a, { ...a, title: b.title }), /already has/);
  const saved = await editor.save(a, { ...a, title: "Coach one" });
  await assert.rejects(editor.save(a, { ...a, title: "Coach two" }), /Another coach/);
  assert.equal((await editor.save(saved, { ...saved, title: "Second edit" })).versions.length, 2);
  assert.equal(JSON.parse(state.value).length, 21);
  for (const tombstone of [{ ...a, archivedAt: "2026-12-28" }, { id: a.id, exerciseKind: "deleted-exercise" }]) {
    state.value = JSON.stringify([...exercises, tombstone]);
    assert.equal(individualTrainingLibrary(state.value).has(a.id), false);
    await assert.rejects(editor.save(a, { ...a, title: "Restore" }), /Another coach/);
  }
  state.value = JSON.stringify(exercises);
  await assert.rejects(editor.save(saved, { ...saved, title: "Recreate" }), /Another coach/);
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
