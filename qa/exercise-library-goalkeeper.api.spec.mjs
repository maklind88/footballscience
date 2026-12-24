import { expect, test } from "@playwright/test";
import {
  createExerciseLibraryActions, createExerciseLibraryRuntimeController, createExerciseLibrarySelectors,
  createExerciseLibraryStateAdapter, goalkeeperExerciseKind, isGoalkeeperLibraryExercise,
  isSpecializedLibraryExercise, isWarmUpLibraryExercise, sessionPlannerExerciseLibraryStorageKey as key,
} from "../src/modules/exercise-library/index.mjs";
import { applyLibraryChange, createLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";

const now = "2026-11-04T10:00:00.000Z";
const stateAdapter = createExerciseLibraryStateAdapter({ getNow: () => now });
const warmUp = { id: "warm", exerciseKind: "warm-up", title: "Footwork", minutes: 10 };
const team = { id: "team", title: "Finishing", minutes: 15 };
const template = {
  id: "keeper", exerciseKind: "goalkeeper", title: "Footwork", minutes: 12,
  objective: "Move before the shot", setup: "Two servers", equipment: "Balls",
  diagram: { pitch: "box", marks: [{ type: "keeper", x: 50, y: 30 }, { type: "shot", x: 80, y: 75, x2: 50, y2: 30 }] },
  createdAt: now, updatedAt: now, createdBy: "coach", updatedBy: "coach",
};

test("GK templates retain reusable exercise details and independent, validated drawings through backup and restore", () => {
  expect(goalkeeperExerciseKind).toBe(template.exerciseKind);
  const saved = stateAdapter.cloneExercise({
    ...template, date: "2026-11-04", phase: "Defending the Goal", possessionFocus: "Playing Over", principles: "Session context",
    postSessionNotes: "Private", joinBlockId: team.id, playerBoardPositions: { person: {} },
    goalkeeperRequirement: { count: 2, inherit: true }, reviewNotes: [{ notes: "Private" }],
  });
  expect(saved).toEqual(template);
  const backup = stateAdapter.createExerciseBackupEnvelope([saved, warmUp, team]);
  const restored = stateAdapter.parseExercisePayload(JSON.stringify(backup));
  expect(restored.filter(isGoalkeeperLibraryExercise)).toEqual([template]);
  expect(restored.filter(isWarmUpLibraryExercise).map(row => row.id)).toEqual([warmUp.id]);
  expect(restored.filter(isSpecializedLibraryExercise).map(row => row.id)).toEqual([template.id, warmUp.id]);
  saved.diagram.marks[0].y = 88;
  expect(template.diagram.marks[0].y).toBe(30);
  expect(backup.exercises[0].diagram.marks[0].y).toBe(30);
});

test("GK templates retain drill selections and coaching points independently from session focus", () => {
  const drill = {
    ...template, phase: ["Defending the Area"], subPhase: ["Crossing", "Recoveries"],
    possessionFocus: ["Playing Around", "Playing Through"], why: "Protect the near post", coachingPoints: "Set early",
  };
  const saved = stateAdapter.cloneExercise({ ...drill, principles: "Whole session", postSessionNotes: "Private" });
  expect(saved).toEqual(drill);
  const restored = stateAdapter.parseExercisePayload(JSON.stringify(stateAdapter.createExerciseBackupEnvelope([saved])));
  expect(restored).toEqual([drill]);
  saved.subPhase.pop();
  saved.possessionFocus.pop();
  expect(drill.subPhase).toEqual(["Crossing", "Recoveries"]);
  expect(drill.possessionFocus).toEqual(["Playing Around", "Playing Through"]);
});

test("GK template normalization applies the goalkeeper plan limits and omits unsafe diagrams", () => {
  const saved = stateAdapter.createExercise({
    ...template, minutes: 300, setup: "x".repeat(4500), title: "  ", objective: undefined,
    diagram: { pitch: "box", marks: [{ type: "ball", x: -1, y: 10 }] },
  });
  expect(saved.minutes).toBe(180);
  expect(saved.setup).toHaveLength(4000);
  expect(saved.title).toBe("New GK exercise");
  expect(saved).not.toHaveProperty("diagram");
  expect(saved).not.toHaveProperty("objective");
});

test("GK drills are excluded from Team and Warm Up views and archive counts", () => {
  const ui = {};
  const runtime = createExerciseLibraryRuntimeController({
    stateAdapter, selectors: createExerciseLibrarySelectors(), canEdit: () => true,
    getExerciseLibrary: () => [team, warmUp, template],
    getUiState: () => ui, setUiState: patch => Object.assign(ui, patch),
  });
  expect(runtime.getFilteredSessionPlannerExerciseLibrary().map(row => row.id)).toEqual([team.id]);
  expect(runtime.getSessionPlannerLibraryArchiveCounts()).toEqual({ active: 1, archived: 0 });
  runtime.startSessionPlannerLibraryExerciseView(template.id);
  runtime.startSessionPlannerLibraryExerciseEdit(template.id);
  expect(ui).toEqual({});
  ui.isWarmUpLibrary = true;
  expect(runtime.getFilteredSessionPlannerExerciseLibrary()).toEqual([warmUp]);
});

test("Team actions cannot replace, archive, edit or move GK templates, even with matching titles", async () => {
  const writes = [];
  const actions = createExerciseLibraryActions({
    canEdit: () => true, getExercises: () => [warmUp, template],
    getExerciseById: () => template, getFolderById: () => ({ id: "all", exerciseIds: [] }),
    writeExercises: rows => writes.push(rows), writeFolders: rows => writes.push(rows),
  });
  expect(actions.getUniqueTitle(template.title)).toBe(template.title);
  expect(actions.findExerciseIndexByTitle(template.title)).toBe(-1);
  expect(actions.commitExercise(template)).toBe(false);
  expect(actions.commitExercise(team, "replace", template.id)).toBe(false);
  expect(actions.commitExercise({ ...team, id: template.id })).toBe(false);
  actions.duplicateExercise(template.id);
  actions.updateExerciseFromEdit(template.id);
  actions.saveExerciseEditAsCopy(template.id);
  actions.addExerciseToFolder(template.id, "all");
  await actions.archiveExercise(template.id);
  expect(writes).toEqual([]);
});

test("a GK library save appends only its record to the observed team journal and respects pending local saves and scope", async () => {
  let scope = "team-a";
  let journal = true;
  let library = null;
  const observed = JSON.stringify([team, warmUp]);
  const writes = [];
  const runtime = createExerciseLibraryRuntimeController({
    stateAdapter, exerciseLibraryStorageKey: key,
    getExerciseLibrary: () => library, setExerciseLibrary: rows => { library = rows; },
    win: { footballScienceCentralState: {
      usesLibraryStorage: () => journal, getReadScope: () => scope, getCachedValue: () => observed,
      saveLibrary: async (storageKey, before, after) => {
        const change = createLibraryChange(storageKey, before, after, "gk-save");
        writes.push(change);
        const concurrent = JSON.stringify([{ ...team, minutes: 22 }, warmUp]);
        const result = applyLibraryChange(concurrent, change);
        return { saved: result.ok, centrallySaved: result.ok, value: result.value };
      },
    } },
  });
  const rows = [template, ...runtime.getSessionPlannerExerciseLibrary()];
  const save = () => runtime.writeSessionPlannerExerciseLibraryToStorage(rows, { goalkeeperTemplate: true });
  const saved = await save();
  expect(saved.saved).toBe(true);
  expect(writes[0].records).toEqual([{ id: template.id, before: null, after: template }]);
  expect(saved.exercises.find(row => row.id === team.id).minutes).toBe(22);
  expect(saved.exercises.find(isGoalkeeperLibraryExercise)).toEqual(template);
  scope = "team-b";
  expect((await save()).saved).toBe(false);
  journal = false;
  expect((await save()).error.message).toContain("pending");
  expect(writes).toHaveLength(1);
});
