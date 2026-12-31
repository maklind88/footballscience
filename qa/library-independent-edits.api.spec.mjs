import { expect, test } from "@playwright/test";
import { createExerciseLibraryActions } from "../src/modules/exercise-library/exercise-library-actions.mjs";
import { createLibrarySaveClient } from "../src/modules/exercise-library/library-save-client.mjs";
import {
  createExerciseLibraryStateAdapter, sessionPlannerExerciseLibraryVersionLimit as limit,
} from "../src/modules/exercise-library/exercise-library-state.mjs";
import {
  applyLibraryChange, createLibraryChange, deletedExerciseMarker, librarySaveKeys, sameLibraryEditAttempt,
} from "../src/modules/exercise-library/library-save-protocol.mjs";
import { createSessionPlannerBlockHelpers } from "../src/modules/session-planner/session-planner-block-helpers.mjs";

const [key, folders] = librarySaveKeys;
function editor(actor, second) {
  const getNow = () => new Date(Date.UTC(2026, 11, 31, 10, 0, second)).toISOString();
  const getUserId = () => actor, createStableId = prefix => prefix + "-" + actor + "-" + second;
  const normalizeTacticalFrames = frames => frames ?? [];
  const adapter = createExerciseLibraryStateAdapter({
    ...createSessionPlannerBlockHelpers({ normalizeTacticalFrames }),
    normalizeTacticalFrames, getNow, getUserId, createStableId,
  });
  function edit(base, patch) {
    let saved;
    const actions = createExerciseLibraryActions({
      ...adapter, getNow, getUserId, canEdit: () => true, getExerciseById: () => base,
      getExercises: () => [base], getEditFields: () => ({ ...base, ...patch }),
      setExercises: rows => { saved = rows[0]; },
    });
    actions.updateExerciseFromEdit(base.id);
    expect(saved?.versions[0]?.reason).toBe("Edited");
    return saved;
  }
  return { adapter, edit };
}

const { adapter } = editor("owner", 0);
const drill = adapter.createExercise({
  id: "drill", title: "Passing", minutes: 10, tags: ["quick"],
  tacticalFrames: [{ id: "frame" }], reviewNotes: [{ notes: "Retained", updatedAt: "2026-01-01", createdAt: "2026-01-01" }],
});
const rename = editor("first", 1).edit(drill, { title: "Quick passing" });
const duration = editor("second", 2).edit(drill, { minutes: 20 });
const optIn = { fieldMerge: true };
const changeFor = (after, before = drill) => createLibraryChange(key, [before], [after], "edit", optIn);
const conflict = { ok: false, conflicts: [drill.id] };

test("repeated editor clicks share one retained conflict across fresh reads and a reopened client", async () => {
  const pending = [], sent = [], signals = new Set();
  const text = row => JSON.stringify([row]);
  const central = text(editor("peer", 2).edit(drill, { title: "Peer edit" }));
  const open = () => createLibrarySaveClient({
    getScope: () => "owner", canWrite: () => true,
    onConflict: (_scope, id, resolved) => signals.add([id, resolved].join("/")),
    store: {
      async putPending(row) {
        const next = { ...row, id: row.change.id };
        pending.push(structuredClone(next));
        return next;
      },
      async list() { return structuredClone(pending); },
      async cache() { return { cached: true }; },
    },
    async send(_key, change) {
      sent.push(change.id);
      return { ...applyLibraryChange(central, change), status: 409, currentRevision: 2 };
    },
  });
  let client = open();
  const save = (second, title = rename.title) =>
    client.save(key, text(drill), text(editor("first", second).edit(drill, { title })));
  await client.observe(key, text(drill), 1);
  expect(await save(1)).toMatchObject({ conflict: true, locallySaved: true, centrallySaved: false });
  const retained = structuredClone(pending);
  expect(retained[0].change.records[0].after).toEqual(rename);
  expect(await save(3)).toMatchObject({ saved: false, conflict: true, locallySaved: true });
  await client.observe(key, central, 2);
  await Promise.all([save(4), save(5)]);
  client = open();
  await client.observe(key, central, 2);
  expect(await save(6)).toMatchObject({ saved: false, conflict: true, centrallySaved: false, value: central });
  expect(sent).toEqual([retained[0].change.id]);
  expect(pending).toEqual(retained);
  expect(signals).toEqual(new Set([sent[0] + "/false"]));
  // A different edit breaks the repeat chain, even when later clicking the original again.
  await save(7, "Different draft");
  await save(8);
  expect(sent).toHaveLength(3);
  expect(pending.map(row => row.change.records[0].after.title)).toEqual([rename.title, "Different draft", rename.title]);
  expect(pending[0]).toEqual(retained[0]);
});

test("retry equivalence requires a proven predecessor, actor, snapshot and identical work", () => {
  const edit = changeFor(rename);
  const again = editor("first", 4).edit(drill, { title: rename.title });
  const retry = createLibraryChange(key, [drill], [again], "retry", optIn);
  expect(again.versions[0].id).not.toBe(rename.versions[0].id);
  expect(again.updatedAt).not.toBe(rename.updatedAt);
  expect(sameLibraryEditAttempt(edit, retry)).toBe(true);
  expect(sameLibraryEditAttempt(createLibraryChange(key, [drill], [rename], "legacy"), retry)).toBe(true);
  const before = { ...drill, updatedAt: rename.updatedAt };
  const prior = editor("owner", 1).edit(drill, { objective: "Old goal" });
  const later = editor("first", 5).edit(prior, { title: rename.title });
  const altered = { ...later.versions[1], createdBy: "other" };
  expect(sameLibraryEditAttempt(changeFor(later, prior),
    changeFor({ ...later, versions: [later.versions[0], altered] }, prior))).toBe(false);
  for (const other of [
    changeFor(editor("other", 4).edit(drill, { title: rename.title })),
    changeFor(editor("first", 4).edit(drill, { title: rename.title, objective: "different" })),
    changeFor(editor("first", 4).edit(before, { title: rename.title }), before),
    changeFor({ ...again, reviewNotes: [] }), changeFor({ ...again, tacticalFrames: [] }),
    changeFor({ ...again, updatedAt: "unknown" }), changeFor({ ...again, archivedAt: again.updatedAt }),
    changeFor({ ...again, versions: [{ ...again.versions[0], reason: "Restored" }] }),
    changeFor({ ...again, versions: [{ ...again.versions[0], createdBy: "other" }] }),
    { ...retry, key: folders }, { ...retry, records: [...retry.records, ...retry.records] },
  ]) expect(sameLibraryEditAttempt(edit, other)).toBe(false);
});

test("two ordinary editor actions merge in either order and both receipts replay without new versions", () => {
  for (const [peer, mine] of [[rename, duration], [duration, rename]]) {
    const current = [peer, { id: "other", title: "Elsewhere" }];
    const local = changeFor(mine);
    const original = structuredClone({ current, local });
    expect(local.fieldMerge).toBe(1);
    const result = applyLibraryChange(current, local);
    expect(result).toMatchObject({ ok: true, unchanged: false });
    expect(JSON.parse(result.value)).toEqual([{
      ...peer, title: rename.title, minutes: duration.minutes, updatedBy: mine.updatedBy,
      updatedAt: duration.updatedAt, versions: [mine.versions[0], ...peer.versions],
    }, current[1]]);
    for (const change of [local, changeFor(peer)]) {
      expect(applyLibraryChange(result.value, change)).toEqual({ ...result, unchanged: true });
    }
    expect({ current, local }).toEqual(original);
  }
});

test("an ordinary editor edit survives timestamp drift but never owner drift or an invalid clock", () => {
  const local = changeFor(rename);
  const result = applyLibraryChange([{ ...drill, updatedAt: duration.updatedAt }], local);
  expect(JSON.parse(result.value)).toEqual([{ ...rename, updatedAt: duration.updatedAt }]);
  expect(applyLibraryChange(result.value, local).unchanged).toBe(true);
  for (const patch of [{ createdBy: "other" }, { updatedBy: "other" }, { updatedAt: "invalid" }]) {
    expect(applyLibraryChange([{ ...drill, ...patch }], local)).toEqual(conflict);
  }
});

test("the saving client keeps a lost receipt pending and replays the merged change exactly once", async () => {
  let value = JSON.stringify([duration]), writes = 0;
  const pending = new Map(), sent = [], conflicts = [];
  const client = createLibrarySaveClient({
    getScope: () => "team", canWrite: () => true, makeId: () => "my-change",
    onConflict: (scope, id, resolved) => { if (!resolved) conflicts.push(id); },
    store: {
      async putPending(row) {
        const saved = { ...row, id: row.change.id };
        pending.set(saved.id, structuredClone(saved));
        return saved;
      },
      async list() { return structuredClone([...pending.values()]); },
      async cache(scope, key, value, revision, row) {
        if (row) pending.delete(row.id);
        return { cached: true };
      },
    },
    async send(key, change) {
      sent.push(structuredClone(change));
      const applied = applyLibraryChange(value, change);
      if (!applied.ok) return { ok: false, status: 409, conflicts: applied.conflicts };
      if (!applied.unchanged) { value = applied.value; writes++; }
      if (sent.length === 1) throw new Error("Response lost");
      return { ok: true, value, metadata: { revision: 3 }, libraryChange: { id: change.id } };
    },
  });
  await client.observe(key, JSON.stringify([drill]), 1);
  const saved = await client.save(key, JSON.stringify([drill]), JSON.stringify([rename]));
  expect(saved).toMatchObject({ locallySaved: true, centrallySaved: false });
  expect(pending.size).toBe(1);
  expect(JSON.parse(value)[0]).toMatchObject({ title: rename.title, minutes: duration.minutes });
  expect(await client.observe(key, value, 3)).toMatchObject({ value, pending: true, conflicts: [] });
  await client.replay();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(pending.size).toBe(0);
  expect(writes).toBe(1);
  expect(conflicts).toEqual([]);
  expect(client.centralValue(key)).toBe(value);
});

test("old clients, imports, folders, multi-record batches and unsupported flags remain exact", () => {
  const legacy = createLibraryChange(key, [drill], [rename], "existing");
  expect(legacy).not.toHaveProperty("fieldMerge");
  for (const command of [legacy, { ...legacy, fieldMerge: "1" }, { ...legacy, fieldMerge: 2 },
    { ...legacy, fieldMerge: 1, key: folders }]) {
    expect(applyLibraryChange([duration], command)).toEqual(conflict);
  }
  const b = { ...drill, id: "b" }, b2 = { ...b, title: "New B" };
  const batch = createLibraryChange(key, [b, drill], [b2, rename], "batch", optIn);
  expect(batch).not.toHaveProperty("fieldMerge");
  const current = structuredClone([b, duration]);
  expect(applyLibraryChange(current, { ...batch, fieldMerge: 1 })).toEqual(conflict);
  expect(current).toEqual([b, duration]);
});

test("overlap, malformed edits, unknown changes, linked fields and deleted records require review", () => {
  const renameChange = changeFor(rename);
  const archived = { ...duration, archivedAt: duration.updatedAt };
  for (const changed of [
    { title: "Other edit" }, { objective: {} }, { minutes: -1 }, { minutes: "20" }, { time: "10:00" },
    { label: "Other label" }, { unknown: "unsupported" }, { fieldUpdatedAt: { minutes: duration.updatedAt } },
    { reviewNotes: [] }, { tacticalFrames: [] }, { phase: "Changed" }, { subPhase: "Changed" },
    { archivedAt: duration.updatedAt }, { exerciseKind: "warm-up" }, { exerciseKind: "goalkeeper" },
    { versions: [] }, { versions: [{ ...duration.versions[0], title: "Different predecessor" }] },
    { versions: [{ ...duration.versions[0], id: rename.versions[0].id }] },
  ]) {
    const malformed = { ...duration, ...changed };
    const field = Object.keys(changed)[0];
    expect(applyLibraryChange([malformed], renameChange), field).toEqual(conflict);
    expect(applyLibraryChange([rename], { ...changeFor(malformed), fieldMerge: 1 }), field).toEqual(conflict);
  }
  expect(applyLibraryChange([deletedExerciseMarker(archived, duration.updatedAt)], renameChange)).toEqual(conflict);
  expect(applyLibraryChange([], renameChange)).toEqual(conflict);
  // A matching version ID by itself cannot certify a malformed receipt.
  expect(applyLibraryChange([{ ...rename, minutes: 30 }], renameChange)).toEqual(conflict);
  expect(applyLibraryChange([{ ...duration, versions: rename.versions }], renameChange)).toEqual(conflict);
  expect(applyLibraryChange([duration, { id: "b", title: " QUICK  passing" }], renameChange)).toEqual(conflict);
  const timed = { ...drill, time: "10:00–10:10" };
  expect(changeFor(editor("second", 2).edit(timed, { minutes: 20 }), timed)).not.toHaveProperty("fieldMerge");
  const legacy = { id: "legacy", title: "Old", archivedAt: "" };
  expect(changeFor({ ...legacy, title: "New" }, legacy)).not.toHaveProperty("fieldMerge");
  const specialized = { id: "idp-training-middle-gate" };
  expect(changeFor({ ...rename, ...specialized }, { ...drill, ...specialized })).not.toHaveProperty("fieldMerge");
});

test("history capacity is respected and an old receipt cannot undo a subsequent change", () => {
  let before = drill;
  for (let step = 1; step < limit; step++) {
    before = editor("owner", step).edit(before, { objective: "Goal " + step });
    if (step < limit - 2) continue;
    const first = editor("one", 21).edit(before, { material: "Cones" });
    const second = editor("two", 22).edit(before, { objective: "Acceleration" });
    const change = changeFor(second, before);
    const result = applyLibraryChange([first], change);
    if (step === limit - 1) {
      expect(result).toEqual(conflict);
      continue;
    }
    const [merged] = JSON.parse(result.value);
    expect(merged.versions).toEqual([second.versions[0], first.versions[0], ...before.versions]);
    expect(applyLibraryChange([merged], change).unchanged).toBe(true);
    const reverted = editor("three", 23).edit(merged, { objective: before.objective });
    expect(applyLibraryChange([reverted], change)).toEqual(conflict);
  }
});
