import { test, expect } from "@playwright/test";
import {
  createExerciseLibraryActions, createExerciseLibraryRuntimeController, createExerciseLibraryStateAdapter,
  sessionPlannerExerciseLibraryStorageKey as key,
} from "../src/modules/exercise-library/index.mjs";
import { applyLibraryChange, createLibraryChange, deletedExerciseMarker, librarySaveKeys } from "../src/modules/exercise-library/library-save-protocol.mjs";

const now = "2026-12-25T16:00:00.000Z";
const archived = { id: "one", title: "Pass and move", archivedAt: "2026-12-10", versions: [{ title: "Old" }],
  tacticalElements: [{ type: "ball" }], reviewNotes: [{ notes: "Private note" }], customField: "legacy" };
const active = { id: "two", title: "Pass and move" };
const deleted = deletedExerciseMarker(archived, now);
const adapter = createExerciseLibraryStateAdapter({ getNow: () => now });
const actionsFor = overrides => createExerciseLibraryActions({
  canEdit: () => true, getNow: () => now, confirm: () => true,
  isExerciseArchived: adapter.isExerciseArchived, getExercises: () => [archived, active], ...overrides,
});

test("deletion checks eligibility, permissions, account, team and the latest copy after confirmation", async () => {
  for (const reason of ["active", "missing", "goalkeeper", "warm-up", "deleted", "readonly",
    "revoked", "user", "scope", "restored", "edited", "cancelled", "no confirmation"]) {
    let allowed = reason !== "readonly", user = "one", scope = "a", writes = 0, prompts = 0;
    const record = reason === "deleted" ? deleted : { ...archived };
    if (["goalkeeper", "warm-up"].includes(reason)) record.exerciseKind = reason;
    const actions = actionsFor({
      canEdit: () => allowed, getUserId: () => user, getScope: () => scope,
      getExercises: () => [record, active],
      confirm: reason === "no confirmation" ? undefined : async () => {
        prompts++;
        if (reason === "revoked") allowed = false;
        if (reason === "user") user = "two";
        if (reason === "scope") scope = "b";
        if (reason === "restored") record.archivedAt = "";
        if (reason === "edited") record.title = "Another coach";
        return reason !== "cancelled";
      },
      writeExercises: () => { writes++; return { saved: false }; },
    });
    await actions.deleteArchivedExercise(reason === "active" ? active.id : reason === "missing" ? "absent" : archived.id);
    expect(writes, reason).toBe(0);
    expect(prompts, reason).toBe(["revoked", "user", "scope", "restored", "edited", "cancelled"].includes(reason) ? 1 : 0);
  }
});

test("the journal erases all exercise fields and versions and leaves concurrent work untouched", async () => {
  const raw = JSON.stringify([archived, active]);
  const edited = { ...active, title: "Coach changes", extra: true };
  let server = JSON.stringify([archived, edited]), library, writes = 0;
  const runtime = createExerciseLibraryRuntimeController({
    stateAdapter: adapter, exerciseLibraryStorageKey: key, canEdit: () => true,
    getExerciseLibrary: () => library, setExerciseLibrary: rows => { library = rows; },
    win: { footballScienceCentralState: {
      usesLibraryStorage: () => true, getReadScope: () => "team", getCachedValue: () => raw,
      saveLibrary: async (storageKey, before, after) => {
        writes++;
        const change = createLibraryChange(storageKey, before, after, "delete");
        expect(change.records).toEqual([{ id: archived.id, before: archived, after: deleted }]);
        const result = applyLibraryChange(server, change);
        server = result.value;
        expect(applyLibraryChange(server, change)).toMatchObject({ ok: true, unchanged: true });
        return { saved: result.ok, centrallySaved: true, value: result.value };
      },
    } },
  });
  const actions = actionsFor({
    getExercises: runtime.getSessionPlannerExerciseLibrary,
    writeExercises: runtime.writeSessionPlannerExerciseLibraryToStorage,
    setExercises: rows => { library = rows; },
  });
  await actions.deleteArchivedExercise(archived.id);
  expect(JSON.parse(server)).toEqual([{
    id: archived.id, exerciseKind: "deleted-exercise", updatedAt: now, deletedAt: now, archivedAt: "2026-12-10T00:00:00.000Z",
  }, edited]);
  expect(runtime.getSessionPlannerLibraryArchiveCounts()).toEqual({ active: 1, archived: 0 });
  expect(adapter.getExercisesByArchiveState(library, "archived")).toEqual([]);
  expect(actions.getUniqueTitle(archived.title)).toBe(archived.title);
  await actions.restoreExercise(archived.id);
  await actions.deleteArchivedExercise(archived.id);
  expect(writes).toBe(1);
});

test("the record protocol rejects forged deletions, resurrection and changing more than one record", () => {
  const change = createLibraryChange(key, [archived], [deleted], "delete");
  for (const record of [active, { ...archived, exerciseKind: "goalkeeper" }, { ...archived, exerciseKind: "warm-up" }]) {
    const bad = { id: record.id, before: record, after: { ...deleted, id: record.id } };
    expect(() => applyLibraryChange([record], { ...change, records: [bad] })).toThrow();
  }
  expect(() => applyLibraryChange([archived], { ...change, key: librarySaveKeys[1] })).toThrow();
  expect(() => createLibraryChange(key, [archived], [{ ...deleted, title: "leak" }], "bad")).toThrow();
  expect(() => createLibraryChange(key, [archived], [deleted, active], "bad")).toThrow();
  expect(() => createLibraryChange(key, [deleted], [archived], "revive")).toThrow();
  expect(applyLibraryChange([{ ...archived, archivedAt: "" }], change)).toMatchObject({ ok: false, conflicts: [archived.id] });
});

test("failure or conflict never updates the UI with the requested deletion", async () => {
  for (const writeExercises of [() => ({ saved: false }), async () => ({ saved: false, conflict: true }), async () => { throw Error(); }]) {
    let changed = false;
    const actions = actionsFor({ writeExercises, setExercises: () => { changed = true; } });
    await actions.deleteArchivedExercise(archived.id);
    expect(changed).toBe(false);
  }
});
