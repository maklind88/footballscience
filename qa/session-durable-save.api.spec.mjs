import { test, expect } from "@playwright/test";
import { createSessionDateChanges, applySessionDateChange, sameSessionValue, describeSessionDifferences, sessionDateValue } from "../src/modules/session-planner/session-save-protocol.mjs";
import { createSessionSaveClient } from "../src/modules/session-planner/session-save-client.mjs";
import { preserveSessionSaveLocalUi } from "../src/modules/session-planner/session-save-local-ui.mjs";

const date = "2026-09-10";
const copy = (value) => JSON.parse(JSON.stringify(value));
const initial = () => ({ selectedDate: date, sessions: {
  [date]: { date, title: "Training", selectedBlockId: "a", blocks: [
    { id: "a", title: "Press", objective: "Close space", minutes: 15 },
    { id: "b", title: "Game", objective: "Play", minutes: 20 },
  ] },
  "2026-09-09": { date: "2026-09-09", title: "Yesterday", blocks: [{ id: "y", title: "Keep", minutes: 10 }] },
} });
let count = 0;
const makeId = () => `edit-${++count}`;
const change = (before, after) => createSessionDateChanges(before, after, makeId)[0];

test("a save receipt preserves local day, block and frame but never local stale content", () => {
  const local = initial(), saved = copy(local);
  local.selectedDate = "2026-09-09";
  local.sessions[date].selectedBlockId = "b";
  for (const state of [local, saved]) state.sessions[date].blocks[1].tacticalFrames = [{ id: "f1" }, { id: "f2" }];
  local.sessions[date].blocks[1].tacticalActiveFrameId = "f2";
  saved.sessions[date].blocks[1].objective = "Colleague's central instruction";
  const result = JSON.parse(preserveSessionSaveLocalUi(JSON.stringify(saved), JSON.stringify(local)));
  expect(result.selectedDate).toBe("2026-09-09");
  expect(result.sessions[date].selectedBlockId).toBe("b");
  expect(result.sessions[date].blocks[1]).toMatchObject({ tacticalActiveFrameId: "f2", objective: "Colleague's central instruction" });
  expect(createSessionDateChanges(saved, result)).toEqual([]);
  saved.sessions[date].blocks[1].tacticalFrames.pop();
  expect(JSON.parse(preserveSessionSaveLocalUi(JSON.stringify(saved), JSON.stringify(local))).sessions[date].blocks[1].tacticalActiveFrameId).toBeUndefined();
});

test("one changed date excludes the calendar and ignores navigation", () => {
  const before = initial(), after = copy(before);
  after.selectedDate = "2026-09-09";
  after.sessions[date].selectedBlockId = "b";
  expect(createSessionDateChanges(before, after)).toEqual([]);
  after.sessions[date].blocks[0].objective = "New instruction";
  const changes = createSessionDateChanges(before, after, makeId);
  expect(changes).toHaveLength(1);
  expect(JSON.stringify(changes)).not.toContain("Yesterday");
  expect(changes[0].date).toBe(date);
});

test("concurrent dates and different fields in the same block merge without loss", () => {
  const before = initial(), local = copy(before), central = copy(before);
  local.sessions[date].blocks[0].objective = "Local objective";
  central.sessions[date].blocks[0].minutes = 25;
  central.sessions["2026-09-09"].blocks[0].title = "Colleague's edit";
  const result = applySessionDateChange(central, change(before, local));
  expect(result.ok).toBe(true);
  expect(result.state.sessions[date].blocks[0]).toMatchObject({ objective: "Local objective", minutes: 25 });
  expect(result.state.sessions["2026-09-09"]).toEqual(central.sessions["2026-09-09"]);
});

test("same-field conflicts preserve central and report the date, block and field", () => {
  const before = initial(), local = copy(before), central = copy(before);
  local.sessions[date].blocks[0].objective = "Local";
  central.sessions[date].blocks[0].objective = "Central";
  const result = applySessionDateChange(central, change(before, local));
  expect(result.ok).toBe(false);
  expect(result.conflicts).toContain(`${date}.session.blocks.a.objective`);
  expect(result.state).toEqual(central);
});

test("an explicitly rebased local edit changes only its conflicting field", () => {
  const before = initial(), local = copy(before), central = copy(before);
  local.sessions[date].blocks[0].objective = "Latest local objective";
  central.sessions[date].blocks[0].objective = "Earlier central objective";
  central.sessions[date].blocks[0].minutes = 25;
  const result = applySessionDateChange(central, change(before, local), { preferLocalOnConflict: true });
  expect(result.ok).toBe(true);
  expect(result.conflicts).toContain(`${date}.session.blocks.a.objective`);
  expect(result.state.sessions[date].blocks[0]).toMatchObject({ objective: "Latest local objective", minutes: 25 });
  expect(central.sessions[date].blocks[0].objective).toBe("Earlier central objective");
});

test("replaying a committed change is idempotent", () => {
  const before = initial(), local = copy(before);
  local.sessions[date].blocks[0].title = "Renamed";
  const edit = change(before, local);
  const first = applySessionDateChange(before, edit);
  const second = applySessionDateChange(first.state, edit);
  expect(second.ok).toBe(true);
  expect(second.state).toEqual(first.state);
});

test("an edit based on the accepted version wins even when its device clock is behind", () => {
  const before = initial(), first = copy(before);
  first.sessions[date].blocks[0].title = "First accepted";
  first.sessions[date].blocks[0].updatedAt = "2030-01-01T00:00:00.000Z";
  first.sessions[date].blocks[0].fieldUpdatedAt = { title: "2030-01-01T00:00:00.000Z" };
  const accepted = applySessionDateChange(before, change(before, first));
  expect(accepted.ok).toBe(true);
  const later = copy(accepted.state);
  later.sessions[date].blocks[0].title = "Later accepted";
  later.sessions[date].blocks[0].updatedAt = "2020-01-01T00:00:00.000Z";
  later.sessions[date].blocks[0].fieldUpdatedAt.title = "2020-01-01T00:00:00.000Z";
  const result = applySessionDateChange(accepted.state, change(accepted.state, later));
  expect(result.ok).toBe(true);
  expect(result.state.sessions[date].blocks[0].title).toBe("Later accepted");
  expect(result.state.sessions["2026-09-09"]).toEqual(before.sessions["2026-09-09"]);
});

test("replaying an older accepted edit cannot overwrite its accepted successor", () => {
  const before = initial(), first = copy(before);
  first.sessions[date].blocks[0].title = "First accepted";
  const oldCommand = change(before, first);
  const accepted = applySessionDateChange(before, oldCommand);
  const later = copy(accepted.state);
  later.sessions[date].blocks[0].title = "Latest accepted";
  const latest = applySessionDateChange(accepted.state, change(accepted.state, later));
  expect(latest.ok).toBe(true);
  const replayed = applySessionDateChange(latest.state, oldCommand);
  expect(replayed.ok).toBe(false);
  expect(replayed.conflicts).toEqual([`${date}.session.blocks.a.title`]);
  expect(replayed.state).toEqual(latest.state);
});

test("a normalized empty field timestamp map is not a content conflict against a legacy record", () => {
  const central = initial(), before = copy(central), after = copy(central);
  before.sessions[date].blocks[0].fieldUpdatedAt = {};
  after.sessions[date].blocks[0].objective = "Actual edit";
  after.sessions[date].blocks[0].fieldUpdatedAt = { objective: "2026-09-25T10:00:00.000Z" };
  const result = applySessionDateChange(central, change(before, after));
  expect(result.conflicts).toEqual([]);
  expect(result.state.sessions[date].blocks[0]).toMatchObject({ objective: "Actual edit", fieldUpdatedAt: after.sessions[date].blocks[0].fieldUpdatedAt });
});

test("timestamp reconciliation preserves the latest stamps without resolving real player position conflicts", () => {
  const before = initial(), central = copy(before), after = copy(before);
  for (const state of [before, central, after]) state.sessions[date].blocks[0].playerBoardPositions = { player: { x: 10, y: 20 } };
  before.sessions[date].blocks[0].fieldUpdatedAt = {};
  central.sessions[date].blocks[0].playerBoardPositions.player.x = 30;
  after.sessions[date].blocks[0].playerBoardPositions.player.x = 40;
  after.sessions[date].blocks[0].fieldUpdatedAt = { playerBoardPositions: "2026-09-25T10:00:00.000Z" };
  const conflict = applySessionDateChange(central, change(before, after));
  expect(conflict.conflicts).toEqual([`${date}.session.blocks.a.playerBoardPositions.player.x`]);
  expect(conflict.state).toEqual(central);
  central.sessions[date].blocks[0].playerBoardPositions.player.x = 10;
  central.sessions[date].blocks[0].fieldUpdatedAt = { playerBoardPositions: "2026-09-25T11:00:00.000Z", minutes: "2026-09-25T09:00:00.000Z" };
  const merged = applySessionDateChange(central, change(before, after));
  expect(merged.ok).toBe(true);
  expect(merged.state.sessions[date].blocks[0].fieldUpdatedAt).toEqual(central.sessions[date].blocks[0].fieldUpdatedAt);
  expect(merged.state.sessions[date].blocks[0].playerBoardPositions.player.x).toBe(40);
});

test("concurrent additions survive and deleting a block requires its tombstone", () => {
  const before = initial(), local = copy(before), central = copy(before);
  local.sessions[date].blocks.push({ id: "local", title: "Local" });
  central.sessions[date].blocks.push({ id: "remote", title: "Remote" });
  expect(applySessionDateChange(central, change(before, local)).state.sessions[date].blocks.map((block) => block.id)).toEqual(["a", "b", "remote", "local"]);
  local.sessions[date].blocks = local.sessions[date].blocks.filter((block) => block.id !== "a");
  expect(() => applySessionDateChange(central, change(before, local))).toThrow("tombstone");
  local.blockDeletionTombstones = { [date]: { a: "2026-09-10T12:00:00Z" } };
  expect(applySessionDateChange(central, change(before, local)).state.sessions[date].blocks.map((block) => block.id)).not.toContain("a");
});

test("Warm Up stays first when independently adding or editing regular blocks", () => {
  const before = initial(), warmUpEditor = copy(before), exerciseEditor = copy(before);
  const warmUp = { id: `session-${date}-warm-up-1`, label: "Warm Up", title: "Activation", minutes: 10 };
  warmUpEditor.sessions[date].blocks.unshift(warmUp);
  exerciseEditor.sessions[date].blocks[0].minutes = 25;
  exerciseEditor.sessions[date].blocks.push({ id: "c", label: "Block 3", title: "Finishing" });

  const warmUpChange = change(before, warmUpEditor);
  const exerciseChange = change(before, exerciseEditor);
  for (const [first, second] of [[warmUpChange, exerciseChange], [exerciseChange, warmUpChange]]) {
    const accepted = applySessionDateChange(before, first);
    const merged = applySessionDateChange(accepted.state, second);
    expect(accepted.ok).toBe(true);
    expect(merged.ok).toBe(true);
    const blocks = merged.state.sessions[date].blocks;
    expect(blocks.map((block) => block.id)).toEqual([warmUp.id, "a", "b", "c"]);
    expect(blocks[1].minutes).toBe(25);
  }
});

test("an old addition cannot revive a deleted Warm Up after it is re-added", () => {
  const before = initial(), added = copy(before);
  const warmUp = { id: `session-${date}-warm-up-1`, label: "Warm Up", title: "Activation" };
  added.sessions[date].blocks.unshift(warmUp);
  const firstAddition = change(before, added);
  const accepted = applySessionDateChange(before, firstAddition);
  const deleted = copy(accepted.state);
  deleted.sessions[date].blocks.shift();
  deleted.blockDeletionTombstones = { [date]: { [warmUp.id]: `${date}T12:00:00Z` } };
  const removal = applySessionDateChange(accepted.state, change(accepted.state, deleted));
  expect(removal.ok).toBe(true);

  const readded = copy(removal.state);
  const replacement = { ...warmUp, id: `session-${date}-warm-up-2`, title: "Movement preparation" };
  readded.sessions[date].blocks.unshift(replacement);
  const acceptedReplacement = applySessionDateChange(removal.state, change(removal.state, readded));
  const replay = applySessionDateChange(acceptedReplacement.state, firstAddition);
  expect(acceptedReplacement.ok).toBe(true);
  expect(replay.ok).toBe(true);
  expect(replay.state.sessions[date].blocks.map((block) => block.id)).toEqual([replacement.id, "a", "b"]);
  expect(replay.state.sessions[date].blocks[0]).toEqual(replacement);
  expect(replay.state.blockDeletionTombstones[date][warmUp.id]).toBe(`${date}T12:00:00Z`);
});

test("old edits cannot resurrect a deleted exercise", () => {
  const before = initial(), local = copy(before), central = copy(before);
  local.sessions[date].blocks[0].title = "Offline";
  central.sessions[date].blocks.shift();
  central.blockDeletionTombstones = { [date]: { a: "2026-09-10T12:00:00Z" } };
  const result = applySessionDateChange(central, change(before, local));
  expect(result.ok).toBe(false);
  expect(result.state).toEqual(central);
});

test("all frames and marker data survive; IDs and positions are unchanged", () => {
  const before = initial(), local = copy(before);
  local.sessions[date].blocks[0].tacticalFrames = Array.from({ length: 24 }, (_, index) => ({
    id: `frame-${index}`, elements: [{ id: "player", type: "blue-player", x: index + .5, y: 72.6, playerNumber: ["CB", "RW", "12"][index % 3] }],
  }));
  local.sessions[date].blocks[0].playerBoardPositions = { player: { x: 25, y: 45 } };
  const result = applySessionDateChange(before, change(before, local));
  expect(result.ok).toBe(true);
  expect(result.state.sessions[date].blocks[0]).toEqual(local.sessions[date].blocks[0]);
});

test("malformed dates, duplicate blocks and prototype keys are rejected", () => {
  const before = initial(), after = copy(before);
  after.sessions[date].title = "New";
  const edit = change(before, after);
  expect(() => applySessionDateChange(before, { ...edit, date: "2026-02-30" })).toThrow();
  const duplicate = copy(edit); duplicate.after.session.blocks.push(duplicate.after.session.blocks[0]);
  expect(() => applySessionDateChange(before, duplicate)).toThrow("blocks");
  expect(() => applySessionDateChange(before, JSON.parse(JSON.stringify(edit).replace('"after":{', '"after":{"__proto__":{},')))).toThrow("field");
});

function harness(options = {}) {
  const rows = options.rows || new Map();
  const state = { central: copy(options.central || initial()), revision: 10, scope: "coach:org:team", offline: false, sent: [], failStore: false, loseResponse: false, archived: [] };
  const store = {
    archiveLocal: async (value, context) => { if (state.failArchive) throw new Error("Archive storage full"); state.archived.push({ value, context }); },
    list: async (scope) => Array.from(rows.values()).filter((row) => row.scope === scope).map(copy),
    put: async (row) => { if (state.failStore) throw new Error("Local storage full"); rows.set(row.change.id, copy(row)); },
    archiveReviewed: async (row) => {
      if (state.failStore) throw new Error("Local storage full");
      if (JSON.stringify(rows.get(row.change.id)) !== JSON.stringify(row)) throw new Error("Review changed");
      rows.set(row.change.id, { ...copy(row), status: "archived" });
    },
    replaceWithRebased: async (original, rebased) => {
      if (state.failStore) throw new Error("Local storage full");
      rows.set(original.change.id, { ...copy(original), status: "archived" });
      rows.set(rebased.change.id, copy(rebased));
    },
    remove: async (id) => { rows.delete(id); },
    // This memory fixture tests domain/replay only. Atomic checkpoint durability
    // is covered with real IndexedDB and process crashes in accepted-base tests.
    acknowledge: async (row) => { if (state.failStore) throw new Error("Local storage full"); rows.delete(row.change.id); },
  };
  function client() {
    const result = createSessionSaveClient({ getScope: () => state.scope, store, makeId,
      ...(options.autoRebase ? { getLatest: options.getLatest || (async () => ({ value: JSON.stringify(state.central), metadata: { revision: state.revision } })) } : {}),
      send: async (edit) => {
      state.sent.push(copy(edit));
      if (state.transportFailure) return state.transportFailure;
      if (state.offline) return { ok: false, status: 503 };
      const merged = applySessionDateChange(state.central, edit);
      if (!merged.ok) return { ok: false, status: 409, payload: { conflicts: merged.conflicts, currentRevision: state.revision } };
      state.central = merged.state; state.revision++;
      if (state.loseResponse) { state.loseResponse = false; return { ok: false, status: 504 }; }
      const receipt = { ok: true, payload: { sessionChange: { id: edit.id, date: edit.date, value: sessionDateValue(state.central, edit.date) }, metadata: { revision: state.revision } } };
      await state.beforeReceipt?.();
      return receipt;
    } });
    result.observe(JSON.stringify(state.central), { revision: state.revision });
    return result;
  }
  return { state, rows, client, store };
}

test("transport interruption preserves the pending Sessions edit and only trusted network diagnostics", async () => {
  const h = harness(), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Pending objective";
  await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  const rows = copy([...h.rows.values()]);
  expect(rows).toHaveLength(1);
  for (const diagnosis of ["network", "offline", undefined, "session"]) {
    h.state.transportFailure = { ok: false, status: 0, diagnosis, payload: { diagnosis: "network" } };
    const result = await client.replay();
    expect(result).toMatchObject({ ok: false, durablePending: true, status: 0 });
    expect(result.diagnosis).toBe(["network", "offline"].includes(diagnosis) ? diagnosis : undefined);
    expect([...h.rows.values()]).toEqual(rows);
    expect(h.state.central).toEqual(before);
  }
  h.state.transportFailure = null;
  expect((await h.client().replay()).ok).toBe(true);
  expect(h.rows.size).toBe(0);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Pending objective");
  expect(h.state.sent.map(edit => edit.id)).toEqual(Array(5).fill(rows[0].change.id));
});

test("the read view overlays only journal deltas without changing the server baseline or acknowledging them", async () => {
  const h = harness(), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "My pending objective";
  await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  const rows = copy([...h.rows.values()]);
  h.state.central.sessions[date].blocks[0].minutes = 35;
  h.state.central.sessions["2026-09-09"].title = "Colleague's other training";
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const view = await client.project();
  expect(view).toMatchObject({ pending: true, revision: 11 });
  expect(JSON.parse(view.value).sessions[date].blocks[0]).toMatchObject({ objective: "My pending objective", minutes: 35 });
  expect(JSON.parse(view.value).sessions["2026-09-09"].title).toBe("Colleague's other training");
  expect(JSON.parse(client.centralValue())).toEqual(h.state.central);
  expect([...h.rows.values()]).toEqual(rows);
  expect(h.state.sent).toEqual([]);
  client.observe(JSON.stringify(before), { revision: 9 });
  expect((await client.project()).value).toBe(view.value);
});

test("review copies and their dependent successors never replace the central read view", async () => {
  const h = harness(), client = h.client(), before = initial(), local = copy(before);
  local.sessions[date].blocks[0].objective = "Rejected local objective";
  h.state.central.sessions[date].blocks[0].objective = "Accepted central objective";
  expect((await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) })).reviewRequired).toBe(true);
  const dependent = copy(local);
  dependent.sessions[date].blocks[0].objective = "Dependent local objective";
  await client.stage(JSON.stringify(dependent), { previousValue: JSON.stringify(local) });
  const independent = copy(dependent);
  independent.sessions[date].blocks[0].minutes = 35;
  await client.stage(JSON.stringify(independent), { previousValue: JSON.stringify(dependent) });
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const rows = copy([...h.rows.values()]), sent = copy(h.state.sent);
  const view = await client.project();
  expect(JSON.parse(view.value).sessions[date].blocks[0]).toMatchObject({ objective: "Accepted central objective", minutes: 35 });
  expect(view.pending).toBe(true);
  expect([...h.rows.values()]).toEqual(rows);
  expect(h.state.sent).toEqual(sent);
  expect(JSON.parse((await h.client().project()).value).sessions[date].blocks[0].objective).toBe("Accepted central objective");
});

test("keeping central archives only the selected review without uploading independent pending edits", async () => {
  const h = harness(), client = h.client(), before = initial(), local = copy(before);
  local.sessions[date].blocks[0].objective = "Local conflict";
  h.state.central.sessions[date].blocks[0].objective = "Central objective";
  await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const edit = copy(h.state.central);
  edit.sessions["2026-09-09"].title = "New independent draft";
  await client.stage(JSON.stringify(edit), { previousValue: JSON.stringify(h.state.central) });
  const [review] = await client.reviews();
  const pending = copy([...h.rows.values()].find((row) => row.status === "pending"));
  const central = copy(h.state.central), sent = copy(h.state.sent);
  expect((await client.resolve(review.change.id, false, review.central)).ok).toBe(true);
  expect(h.state.sent).toEqual(sent);
  expect(h.state.central).toEqual(central);
  expect(h.rows.get(review.change.id)).toMatchObject({ status: "archived", change: review.change });
  expect(h.rows.get(pending.change.id)).toEqual(pending);
  expect(await client.isSettled()).toBe(false);
});

test("a not-yet-durable draft remains visible during refresh and journal failure without becoming saved", async () => {
  const h = harness(), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].title = "Unstaged title";
  const draftToken = client.rememberDraft(JSON.stringify(local), JSON.stringify(before));
  h.state.central.sessions[date].blocks[0].minutes = 40;
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  expect(JSON.parse((await client.project()).value).sessions[date].blocks[0]).toMatchObject({ title: "Unstaged title", minutes: 40 });
  h.state.failStore = true;
  expect((await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before), draftToken })).ok).toBe(false);
  expect(await client.project()).toMatchObject({ pending: true, draftToken });
  expect(await client.isSettled()).toBe(false);
  h.state.failStore = false;
  expect((await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before), draftToken })).ok).toBe(true);
  expect((await client.replay()).ok).toBe(true);
  expect(await client.project()).toMatchObject({ pending: false });
  expect(h.state.central.sessions[date].blocks[0]).toMatchObject({ title: "Unstaged title", minutes: 40 });
});

test("failed review archival retains the exact local version and sends nothing", async () => {
  const h = harness(), client = h.client(), before = initial(), local = copy(before);
  local.sessions[date].title = "Local";
  h.state.central.sessions[date].title = "Central";
  await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const [review] = await client.reviews(), rows = copy([...h.rows.values()]), sent = copy(h.state.sent);
  h.state.failStore = true;
  expect((await client.resolve(review.change.id, false, review.central)).ok).toBe(false);
  expect([...h.rows.values()]).toEqual(rows);
  expect(h.state.sent).toEqual(sent);
});

test("a principal change during review lookup cannot archive the previous actor's version", async () => {
  const h = harness(), client = h.client(), before = initial(), local = copy(before);
  local.sessions[date].title = "Local";
  h.state.central.sessions[date].title = "Central";
  await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const [review] = await client.reviews(), rows = copy([...h.rows.values()]);
  const list = h.store.list;
  h.store.list = async (scope) => { const result = await list(scope); h.state.scope = "other:org:team"; return result; };
  expect((await client.resolve(review.change.id, false, review.central)).ok).toBe(false);
  expect([...h.rows.values()]).toEqual(rows);
});

test("projection cannot resurrect a server-deleted exercise or adopt another account's draft", async () => {
  const h = harness(), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Still only local";
  client.rememberDraft(JSON.stringify(local), JSON.stringify(before));
  h.state.central.sessions[date].blocks.shift();
  h.state.central.blockDeletionTombstones = { [date]: { a: "2026-09-26T12:00:00Z" } };
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  expect(JSON.parse((await client.project()).value).sessions[date].blocks.map((block) => block.id)).toEqual(["b"]);
  h.state.scope = "another:org:team";
  expect(await client.project()).toBeNull();
  client.observe(JSON.stringify(initial()), { revision: 1 });
  expect(await client.project()).toMatchObject({ pending: false, revision: 1 });
  expect(JSON.parse((await client.project()).value)).toEqual(initial());
});

test("retry after a failed draft and server refresh journals only user fields, not the projected colleague fields", async () => {
  const h = harness(), client = h.client();
  const before = copy(h.state.central), first = copy(before);
  first.sessions[date].blocks[0].title = "My title";
  const a = client.rememberDraft(JSON.stringify(first), JSON.stringify(before));
  h.state.failStore = true;
  expect((await client.stage(JSON.stringify(first), { previousValue: JSON.stringify(before), draftToken: a })).ok).toBe(false);
  h.state.central.sessions[date].blocks[0].minutes = 45;
  client.observe(JSON.stringify(h.state.central), { revision: 11 });
  const projected = (await client.project()).value;
  const second = JSON.parse(projected);
  second.sessions[date].blocks[0].objective = "My objective";
  const b = client.rememberDraft(JSON.stringify(second), projected);
  h.state.failStore = false;
  expect((await client.stage(JSON.stringify(second), { previousValue: projected, draftToken: b })).ok).toBe(true);
  const [row] = [...h.rows.values()];
  expect(describeSessionDifferences(row.change.before, row.change.after, date).map((item) => item.field).sort()).toEqual(["objective", "title"]);
  expect((await client.replay()).ok).toBe(true);
  expect(h.state.central.sessions[date].blocks[0]).toMatchObject({ title: "My title", objective: "My objective", minutes: 45 });
  expect(await client.project()).toMatchObject({ pending: false });
});

test("a projection rereads after an acknowledgement changes its journal snapshot", async () => {
  const h = harness(), client = h.client();
  const local = copy(h.state.central);
  local.sessions[date].blocks[0].title = "Acknowledged title";
  await client.stage(JSON.stringify(local));
  const list = h.store.list;
  let release, observed;
  const gate = new Promise((resolve) => { release = resolve; });
  const entered = new Promise((resolve) => { observed = resolve; });
  h.store.list = async (scope) => { const rows = await list(scope); h.store.list = list; observed(); await gate; return rows; };
  const projection = client.project();
  await entered;
  expect((await client.replay()).ok).toBe(true);
  release();
  const result = await projection;
  expect(result).toMatchObject({ pending: false, revision: 11 });
  expect(JSON.parse(result.value)).toEqual(h.state.central);
});

test("even a recent local text conflict retains the accepted server version until explicit review", async () => {
  const h = harness({ autoRebase: true }), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  h.state.central.sessions[date].blocks[0].minutes = 30;
  h.state.revision++;
  local.sessions[date].blocks[0].objective = "My latest edit";
  const result = await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  expect(result).toMatchObject({ ok: false, reviewRequired: true });
  expect(h.state.central.sessions[date].blocks[0]).toMatchObject({ objective: "Colleague", minutes: 30 });
  expect(h.state.sent).toHaveLength(1);
  expect(h.rows.size).toBe(1);
  expect([...h.rows.values()][0]).toMatchObject({ status: "review" });
  expect(await client.reviews()).toHaveLength(1);
  expect(JSON.parse((await client.project()).value).sessions[date].blocks[0]).toMatchObject({ objective: "Colleague", minutes: 30 });
});

test("a previous-tab local edit remains for review and never overwrites a colleague", async () => {
  const h = harness({ autoRebase: true }), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Old tab";
  expect((await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before) })).ok).toBe(true);
  const row = [...h.rows.values()][0];
  h.rows.set(row.change.id, { ...row, writer: "previous-tab" });
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  h.state.revision++;
  const result = await client.replay();
  expect(result.reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Colleague");
  expect((await client.reviews()).map((review) => review.change.date)).toEqual([date]);
});

test("a stale local text edit still needs review", async () => {
  const h = harness({ autoRebase: true }), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Old local edit";
  await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  const row = [...h.rows.values()][0];
  h.rows.set(row.change.id, { ...row, createdAt: (Date.now() - 120000) * 1000 });
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  h.state.revision++;
  expect((await client.replay()).reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Colleague");
  expect(h.state.sent).toHaveLength(1);
});

test("a recent tactical board conflict is never automatically overwritten", async () => {
  const h = harness({ autoRebase: true }), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].tacticalFrames = [{ id: "local" }];
  h.state.central.sessions[date].blocks[0].tacticalFrames = [{ id: "colleague" }];
  h.state.revision++;
  expect((await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) })).reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0].tacticalFrames).toEqual([{ id: "colleague" }]);
  expect(h.state.sent).toHaveLength(1);
});

test("failed durable conflict marking cannot send an unjournaled local winner", async () => {
  const h = harness({ autoRebase: true }), client = h.client();
  const before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Local";
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  h.state.revision++;
  h.state.beforeReceipt = null;
  h.state.failStore = false;
  await client.stage(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  h.state.failStore = true;
  expect((await client.replay()).ok).toBe(false);
  expect(h.state.sent).toHaveLength(1);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Colleague");
  expect([...h.rows.values()].filter((row) => row.status === "pending")).toHaveLength(1);
});

test("a temporary fresh-read failure cannot authorize a later automatic local winner", async () => {
  let available = false;
  let h;
  h = harness({ autoRebase: true, getLatest: async () => available ?
    { value: JSON.stringify(h.state.central), metadata: { revision: h.state.revision } } : null });
  const client = h.client(), before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "My active edit";
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  h.state.revision++;
  const first = await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  expect(first).toMatchObject({ ok: false, durablePending: true });
  expect(await client.reviews()).toHaveLength(1);
  expect([...h.rows.values()].filter((row) => row.status === "review")).toHaveLength(1);
  available = true;
  expect((await client.replay()).reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Colleague");
  expect(h.state.sent).toHaveLength(1);
  expect([...h.rows.values()].filter((row) => row.status === "review")).toHaveLength(1);
});

test("staging before hydration retains the first edit's baseline for later retries", async () => {
  const h = harness(), before = copy(h.state.central), first = copy(before), second = copy(before);
  const client = createSessionSaveClient({ getScope: () => h.state.scope, store: h.store, send: async () => { throw new Error("Not needed"); }, makeId });
  first.sessions[date].blocks[0].objective = "First edit";
  second.sessions[date].blocks[0].objective = "First edit";
  second.sessions[date].blocks[0].title = "Second edit";
  expect((await client.stage(JSON.stringify(first), { previousValue: JSON.stringify(before) })).ok).toBe(false);
  client.observe(JSON.stringify(before), { revision: 10 });
  expect((await client.stage(JSON.stringify(second), { previousValue: JSON.stringify(first) })).ok).toBe(true);
  const row = [...h.rows.values()][0];
  expect(row.change.before.session.blocks[0].objective).toBe("Close space");
  expect(row.change.after.session.blocks[0]).toMatchObject({ objective: "First edit", title: "Second edit" });
});

test("legacy pending cache must be archived before sending a new date edit", async () => {
  const h = harness(), client = h.client(), before = copy(h.state.central), after = copy(before);
  before.sessions["2026-09-09"].title = "Unresolved legacy draft";
  after.sessions["2026-09-09"].title = "Unresolved legacy draft";
  after.sessions[date].title = "Today's edit";
  const options = { previousValue: JSON.stringify(before), previousPending: true, recoveryContext: { scope: "legacy-scope", revision: 10 } };
  h.state.failArchive = true;
  expect((await client.save(JSON.stringify(after), options)).ok).toBe(false);
  expect(h.state.sent).toEqual([]);
  expect(h.rows.size).toBe(0);
  h.state.failArchive = false;
  expect((await client.save(JSON.stringify(after), options)).ok).toBe(true);
  expect(h.state.archived).toEqual([{ value: JSON.stringify(before), context: options.recoveryContext }]);
  expect(h.state.central.sessions["2026-09-09"].title).toBe("Yesterday");
  expect(h.state.central.sessions[date].title).toBe("Today's edit");
});

test("an offline save survives a new runtime and only clears after the matching server receipt", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].blocks[0].title = "Offline training";
  h.state.offline = true;
  expect((await client.save(JSON.stringify(local))).ok).toBe(false);
  expect(h.rows.size).toBe(1);
  h.state.offline = false;
  const reloaded = h.client();
  expect(await reloaded.pendingState()).toBeTruthy();
  expect((await reloaded.save(JSON.stringify(h.state.central))).ok).toBe(true);
  expect(h.rows.size).toBe(0);
  expect(h.state.central.sessions[date].blocks[0].title).toBe("Offline training");
});

test("an uncertain response safely retries the same edit without duplicating players or frames", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].blocks.push({ id: "added", title: "Added once" });
  h.state.loseResponse = true;
  expect((await client.save(JSON.stringify(local))).ok).toBe(false);
  expect((await client.save(JSON.stringify(local))).ok).toBe(true);
  expect(h.state.central.sessions[date].blocks.filter((block) => block.id === "added")).toHaveLength(1);
  expect(h.rows.size).toBe(0);
});

test("a genuine conflict is durable and does not block another date", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].blocks[0].objective = "Local";
  local.sessions["2026-09-09"].blocks[0].title = "Other date";
  h.state.central.sessions[date].blocks[0].objective = "Colleague";
  const result = await client.save(JSON.stringify(local));
  expect(result.reviewRequired).toBe(true);
  expect(h.state.central.sessions["2026-09-09"].blocks[0].title).toBe("Other date");
  expect(h.rows.size).toBe(1);
  expect((await client.reviews())[0].change.after.session.blocks[0].objective).toBe("Local");
});

test("a mismatched server receipt never clears the local journal", async () => {
  const h = harness(), local = copy(h.state.central);
  const client = createSessionSaveClient({ getScope: () => h.state.scope, store: h.store, makeId,
    send: async () => ({ ok: true, payload: { metadata: { revision: 11 }, sessionChange: { id: "unrelated-edit", date, value: sessionDateValue(local, date) } } }) });
  client.observe(JSON.stringify(h.state.central), { revision: 10 });
  local.sessions[date].title = "Must remain local";
  expect(await client.save(JSON.stringify(local))).toMatchObject({ ok: false, durablePending: true });
  expect(h.rows.size).toBe(1);
  expect([...h.rows.values()][0].change.after.session.title).toBe("Must remain local");
});

test("storage failure never sends or reports the edit as saved", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].title = "Unsaved";
  h.state.failStore = true;
  expect((await client.save(JSON.stringify(local))).ok).toBe(false);
  expect(h.state.sent).toEqual([]);
});

test("a different account never replays another account's queued data", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].title = "Private draft";
  h.state.offline = true;
  await client.save(JSON.stringify(local));
  h.state.scope = "other:org:team"; h.state.offline = false;
  const other = h.client();
  expect(await other.pendingState()).toBeNull();
  await other.save(JSON.stringify(h.state.central));
  expect(h.rows.size).toBe(1);
  expect(h.state.sent).toHaveLength(1);
});

test("review explains changed text without interpreting HTML", () => {
  const before = initial(), after = copy(before);
  after.sessions[date].blocks[0].objective = '<img src=x onerror="alert(1)">';
  const differences = describeSessionDifferences(sessionDateValue(before, date), sessionDateValue(after, date), date);
  expect(differences).toEqual([expect.objectContaining({ field: "objective", before: "Close space", after: '<img src=x onerror="alert(1)">' })]);
  expect(sameSessionValue({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
});

test("two tabs never silently chain one coach's edit onto another tab's pending edit", async () => {
  const h = harness(), first = h.client(), second = h.client();
  const a = copy(h.state.central), b = copy(h.state.central);
  a.sessions[date].blocks[0].objective = "First tab";
  b.sessions[date].blocks[0].objective = "Second tab";
  h.state.offline = true;
  await first.save(JSON.stringify(a));
  h.state.offline = false;
  const result = await second.save(JSON.stringify(b));
  expect(result.reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("First tab");
  expect(Array.from(h.rows.values()).some((row) => row.change.after.session.blocks[0].objective === "Second tab")).toBe(true);
});

test("a supplied pre-edit cache limits the save to the actual edited date", async () => {
  const h = harness(), client = h.client(), displayed = copy(h.state.central);
  displayed.sessions["2026-09-09"].title = "Old unresolved local version";
  const after = copy(displayed);
  after.sessions[date].blocks[0].objective = "Today's actual edit";
  expect((await client.save(JSON.stringify(after), { previousValue: JSON.stringify(displayed) })).ok).toBe(true);
  expect(h.state.sent.map((edit) => edit.date)).toEqual([date]);
  expect(h.state.central.sessions["2026-09-09"].title).toBe("Yesterday");
});

test("a delayed receipt cannot replace a newer observed central revision", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].title = "My edit";
  h.state.beforeReceipt = async () => {
    h.state.central.sessions[date].title = "Later colleague edit";
    h.state.revision++;
    client.observe(JSON.stringify(h.state.central), { revision: h.state.revision });
  };
  const result = await client.save(JSON.stringify(local));
  expect(result.ok).toBe(true);
  expect(JSON.parse(client.centralValue()).sessions[date].title).toBe("Later colleague edit");
  expect(result.metadata.revision).toBe(h.state.revision);
});

test("keeping central during review cannot silently replay dependent later edits", async () => {
  const h = harness(), client = h.client(), local = copy(h.state.central);
  local.sessions[date].title = "First draft";
  h.state.central.sessions[date].title = "Colleague";
  await client.save(JSON.stringify(local));
  local.sessions[date].title = "Second draft";
  await client.save(JSON.stringify(local));
  client.observe(JSON.stringify(h.state.central), { revision: h.state.revision });
  const [first] = await client.reviews();
  const sentBefore = h.state.sent.length;
  await client.resolve(first.change.id, false, first.central);
  expect(h.state.sent).toHaveLength(sentBefore);
  expect((await client.reviews())).toHaveLength(1);
  expect(h.state.central.sessions[date].title).toBe("Colleague");
});

test("a review does not block an independent field on the same date after reload", async () => {
  const h = harness(), client = h.client(), before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks[0].objective = "Unresolved local objective";
  h.state.central.sessions[date].blocks[0].objective = "Colleague objective";
  expect((await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) })).reviewRequired).toBe(true);
  const next = copy(local);
  next.sessions[date].blocks[0].minutes = 35;
  expect((await client.stage(JSON.stringify(next), { previousValue: JSON.stringify(local) })).ok).toBe(true);
  const reloaded = h.client();
  expect((await reloaded.replay()).reviewRequired).toBe(true);
  expect(h.state.central.sessions[date].blocks[0]).toMatchObject({ objective: "Colleague objective", minutes: 35 });
  expect([...h.rows.values()]).toHaveLength(1);
  expect((await reloaded.reviews())[0].change.after.session.blocks[0].objective).toBe("Unresolved local objective");
  const count = h.state.sent.length;
  await reloaded.replay();
  expect(h.state.sent).toHaveLength(count);
  const review = (await reloaded.reviews())[0];
  expect((await reloaded.resolve(review.change.id, true, review.central)).ok).toBe(true);
  expect(h.state.central.sessions[date].blocks[0]).toMatchObject({ objective: "Unresolved local objective", minutes: 35 });
});

test("an unresolved structural edit still blocks dependent block writes", async () => {
  const h = harness(), client = h.client(), before = copy(h.state.central), local = copy(before);
  local.sessions[date].blocks.push({ id: "new", title: "Local new block" });
  h.state.central.sessions[date].blocks.push({ id: "new", title: "Colleague block" });
  await client.save(JSON.stringify(local), { previousValue: JSON.stringify(before) });
  const next = copy(local);
  next.sessions[date].blocks.at(-1).title = "Dependent edit";
  await client.save(JSON.stringify(next), { previousValue: JSON.stringify(local) });
  expect(h.state.sent).toHaveLength(1);
  expect(h.state.central.sessions[date].blocks.at(-1).title).toBe("Colleague block");
  expect(await client.reviews()).toHaveLength(2);
});

test("review includes exercise ordering and date-level fields", () => {
  const before = initial(), after = copy(before);
  after.sessions[date].blocks.reverse();
  after.sessions[date].sessionNotes = "Coach note";
  expect(describeSessionDifferences(sessionDateValue(before, date), sessionDateValue(after, date), date).map((entry) => entry.field)).toEqual(expect.arrayContaining(["blockOrder", "sessionNotes"]));
});

test("a newer edit is durable while an older network request is still pending", async () => {
  const h = harness(), client = h.client(), before = copy(h.state.central), first = copy(before);
  first.sessions[date].title = "First edit";
  let release, entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  h.state.beforeReceipt = async () => { entered(); await gate; };
  const saving = client.save(JSON.stringify(first), { previousValue: JSON.stringify(before) });
  await started;
  const second = copy(first); second.sessions[date].blocks[0].objective = "Newer edit";
  try {
    expect((await client.stage(JSON.stringify(second), { previousValue: JSON.stringify(first) })).ok).toBe(true);
    expect(h.rows.size).toBe(2);
  } finally { release(); await saving; }
  h.state.beforeReceipt = null;
  const reloaded = h.client();
  expect((await reloaded.replay()).ok).toBe(true);
  expect(h.state.central.sessions[date]).toMatchObject({ title: "First edit", blocks: [expect.objectContaining({ objective: "Newer edit" }), expect.anything()] });
  expect(h.rows.size).toBe(0);
});

test("a failed journal stage cannot silently lose an earlier change on the next edit", async () => {
  const h = harness(), client = h.client(), before = copy(h.state.central), first = copy(before);
  first.sessions[date].title = "Must survive";
  h.state.failStore = true;
  expect((await client.stage(JSON.stringify(first), { previousValue: JSON.stringify(before) })).ok).toBe(false);
  h.state.failStore = false;
  const second = copy(first); second.sessions[date].blocks[0].objective = "Later edit";
  expect((await client.save(JSON.stringify(second), { previousValue: JSON.stringify(first) })).ok).toBe(true);
  expect(h.state.central.sessions[date].title).toBe("Must survive");
  expect(h.state.central.sessions[date].blocks[0].objective).toBe("Later edit");
});


test("read readiness belongs to the observed actor and team", () => {
  let scope = "coach:team-a";
  const client = createSessionSaveClient({ getScope: () => scope, send: async () => ({ ok: false }) });
  expect(client.isReady()).toBe(false);
  client.observe('{"sessions":{}}', { revision: 7 });
  expect(client.isReady()).toBe(true);
  scope = "coach:team-b";
  expect(client.isReady()).toBe(false);
  client.observe('{"sessions":{}}', { revision: 2 });
  expect(client.isReady()).toBe(true);
  scope = "";
  expect(client.isReady()).toBe(false);
});
