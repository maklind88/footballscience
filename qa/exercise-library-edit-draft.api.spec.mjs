import { expect, test } from "@playwright/test";
import {
  createExerciseLibraryActions, createExerciseLibraryRuntimeController,
  createExerciseLibraryStateAdapter, sessionPlannerExerciseLibraryStorageKey as key,
} from "../src/modules/exercise-library/index.mjs";
import { getLibraryEditDrawing, setLibraryEditDrawing } from "../src/modules/exercise-library/exercise-library-edit-draft.mjs";
import { applyLibraryChange, createLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";

const exercise = { id: "drill", title: "Passing", tacticalPitchMode: "full", visualImage: "existing" };

test("a drawing is isolated to one live edit dialog and cannot overwrite record metadata", () => {
  const dialog = {};
  const patch = { tacticalFrames: [{ id: "first", elements: [] }], visualImage: "" };
  setLibraryEditDrawing(dialog, { ...patch, id: "other", title: "ignored", versions: [] });
  const read = getLibraryEditDrawing(dialog);
  expect(read).toEqual(patch);
  read.tacticalFrames[0].id = "mutated";
  expect(getLibraryEditDrawing(dialog)).toEqual(patch);
  expect(getLibraryEditDrawing({})).toBeUndefined();
  setLibraryEditDrawing(dialog, undefined);
  expect(getLibraryEditDrawing(dialog)).toBeUndefined();
});

test("drawing-only save, text-only save and combined copy keep untouched data and versions", () => {
  const dialog = { querySelectorAll: () => [{ dataset: { sessionLibraryEditField: "title" }, value: title }] };
  let title = exercise.title;
  const runtime = createExerciseLibraryRuntimeController({
    getUi: () => ({ sessionPlannerWorkspace: { querySelector: () => dialog } }),
  });
  const writes = [];
  const actions = createExerciseLibraryActions({
    canEdit: () => true, getExerciseById: () => exercise, getExercises: () => [exercise],
    getEditFields: runtime.getSessionPlannerLibraryExerciseEditFields,
    appendVersion: (row, reason) => [{ title: row.title, reason }],
    createVersionSnapshot: (row, reason) => ({ title: row.title, reason }),
    setExercises: rows => writes.push(rows), createStableId: () => "copy",
  });
  setLibraryEditDrawing(dialog, { tacticalPitchMode: "full" });
  expect(actions.hasExerciseEditChanges(exercise)).toBe(false);
  const patch = { tacticalPitchMode: "full-wide", tacticalFrames: [{ id: "one", elements: [] }],
    tacticalElements: [], tacticalActiveFrameId: "one" };
  setLibraryEditDrawing(dialog, patch);
  expect(actions.hasExerciseEditChanges(exercise)).toBe(true);
  actions.updateExerciseFromEdit(exercise.id);
  expect(writes[0][0]).toMatchObject({ ...exercise, ...patch, versions: [{ title, reason: "Edited" }] });
  title = "Two-touch passing";
  setLibraryEditDrawing(dialog, { ...patch, visualImage: "" });
  actions.saveExerciseEditAsCopy(exercise.id);
  expect(writes[1][0]).toMatchObject({ ...patch, title, id: "copy", visualImage: "", versions: [{ title: exercise.title }] });
  expect(writes[1][1]).toEqual(exercise);
  setLibraryEditDrawing(dialog, undefined);
  actions.updateExerciseFromEdit(exercise.id);
  expect(writes[2][0]).toMatchObject({ ...exercise, title });
});

test("a refresh keeps the paired text and drawing, rejects a concurrent edit, and stops on scope change", async () => {
  let scope = "team-a";
  let observed = JSON.stringify([exercise]);
  let library = null;
  const ui = {};
  const runtime = createExerciseLibraryRuntimeController({
    stateAdapter: createExerciseLibraryStateAdapter({ createBlock: row => ({ ...row }) }),
    exerciseLibraryStorageKey: key, canEdit: () => true,
    getUiState: () => ui, setUiState: patch => Object.assign(ui, patch),
    getExerciseLibrary: () => library, setExerciseLibrary: rows => { library = rows; },
    win: { footballScienceCentralState: {
      usesLibraryStorage: () => true, getReadScope: () => scope, getCachedValue: () => observed,
      saveLibrary: async (storageKey, before, after) => {
        const result = applyLibraryChange(observed, createLibraryChange(storageKey, before, after, "edit"));
        return { saved: result.ok, conflicts: result.conflicts };
      },
    } },
  });
  runtime.startSessionPlannerLibraryExerciseEdit(exercise.id);
  observed = JSON.stringify([{ ...exercise, title: "Other coach", tacticalPitchMode: "full-wide" }]);
  library = runtime.readSessionPlannerExerciseLibrary();
  const original = runtime.getSessionPlannerLibraryEditExercise();
  expect(original).toMatchObject(exercise);
  const saved = await runtime.writeSessionPlannerExerciseLibraryToStorage([{ ...original, visualImage: "" }]);
  expect(saved).toMatchObject({ saved: false, conflicts: [exercise.id] });
  expect(ui.editExerciseId).toBe(exercise.id);
  scope = "team-b";
  expect(runtime.getSessionPlannerLibraryEditExercise()).toBeNull();
  expect(ui.editExerciseId).toBe("");
});
