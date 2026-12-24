import assert from "node:assert/strict";
import test from "node:test";
import { createDataSafetyRuntimeService } from "../src/core/data-safety-runtime-service.mjs";
import { createWorkspaceDataRuntimeService } from "../src/core/workspace-data-runtime-service.mjs";
import { createPeriodizationStateAdapter } from "../src/modules/periodization/periodization-state.mjs";
import { cloneScheduleState, createDefaultScheduleState, mergeImportedScheduleEvents, scheduleStorageKey } from "../src/modules/schedule/schedule-state.mjs";
import { defaultScoutingState } from "../src/modules/scouting/scouting-defaults.mjs";
import { cloneScoutingState } from "../src/modules/scouting/scouting-state.mjs";

import { createTransferRoomRuntime } from "../transfer-room-runtime.js";
import { cloneTransferRoomState } from "../transfer-room-state.js";

const periodizationKey = "football-periodization-v2";
const scoutingKey = "football-scouting-v1";
const transferKey = "football-transfer-room-v1";
const manifestKey = "football-data-safety-v1";
const date = "2026-11-30";
const periodization = createPeriodizationStateAdapter({ today: new Date(`${date}T12:00:00Z`) });
const cases = [
  { key: periodizationKey, read: (workspace) => workspace.readPeriodizationState(),
    saved: { selectedDate: date, days: { [date]: { sessionNotes: "Saved note" } } },
    storedRecord: (state) => state.days[date]?.sessionNotes, expected: "Saved note",
    allowedDefault: periodization.clonePeriodizationState(periodization.defaultPeriodizationState) },
  { key: scoutingKey, read: (workspace) => workspace.readScoutingState(),
    saved: { lists: [{ id: "qa-list", name: "Saved list", recordIds: ["qa-player-one", "qa-player-two"] }] },
    storedRecord: (state) => state.lists[0]?.name, expected: "Saved list",
    allowedDefault: cloneScoutingState(defaultScoutingState) },
  { key: transferKey, read: (_workspace, transfer) => transfer.readState(),
    saved: { scenarios: [{ id: "qa-scenario", name: "Saved scenario" }] },
    storedRecord: (state) => state.scenarios[0]?.name, expected: "Saved scenario",
    allowedDefault: cloneTransferRoomState({}) },
];

function createHarness(initial, quotaLimits = new Map(), transferOptions = {}, bridge = undefined) {
  const values = new Map(initial);
  const writeAttempts = [];
  class TestStorage {
    get length() { return values.size; }
    key(index) { return [...values.keys()][index] ?? null; }
    getItem(key) { return values.get(key) ?? null; }
    setItem(key, value) {
      const limit = quotaLimits.get(key) ?? Infinity;
      writeAttempts.push({ key, denied: value.length > limit });
      if (value.length > limit) throw new DOMException("Synthetic quota failure", "QuotaExceededError");
      values.set(key, value);
    }
    removeItem(key) { values.delete(key); }
    clear() { values.clear(); }
  }

  const win = { localStorage: new TestStorage(), footballScienceCentralState: bridge, clearTimeout() {}, setTimeout() { return 0; } };
  const suppressed = new Set();
  const centralWrites = [];
  const dataSafety = createDataSafetyRuntimeService({
    win, storageConstructor: TestStorage, protectedStorageKeys: [scheduleStorageKey, ...cases.map(({ key }) => key)],
    getCentralStateBridge: () => bridge ?? { getReadScope: () => "qa-account-team" },
    getCentralStateWriteSuppressionKeys: () => suppressed,
    queueCentralStateWrite: (key) => centralWrites.push(key),
  });
  dataSafety.install();
  const workspace = createWorkspaceDataRuntimeService({
    win, ...periodization, periodizationStorageKey: periodizationKey, scoutingStorageKey: scoutingKey,
    cloneScheduleState, defaultScheduleState: createDefaultScheduleState(), mergeImportedScheduleEvents, scheduleStorageKey,
    cloneScoutingState, defaultScoutingState, rawDataSafetySetItem: dataSafety.rawSetItem,
  });
  let transferState;
  const transfer = createTransferRoomRuntime({
    storageKey: transferKey, getCurrentTeam: () => ({}), rawDataSafetySetItem: dataSafety.rawSetItem,
    getCachedState: () => transferState,
    suppressCentralWrites: (key) => suppressed.add(key), unsuppressCentralWrites: (key) => suppressed.delete(key),
    ...transferOptions,
  });
  function withWindow(action) {
    const originalWindow = globalThis.window;
    globalThis.window = win;
    try { return action(); }
    finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
  }
  function writeTransfer(state) {
    transferState = state;
    withWindow(() => transfer.writeState());
  }
  return { centralWrites, read: ({ read }) => withWindow(() => read(workspace, transfer)), values, writeAttempts, writeTransfer, transfer, withWindow,
    writeScouting: (state, options) => workspace.setScoutingStateStorageValue(state, options) };
}

for (const fixture of cases) {
  test(`${fixture.key} retains the valid original when the normalized cache no longer fits`, () => {
    const { key, saved, storedRecord, expected, allowedDefault } = fixture;
    const raw = JSON.stringify(saved);
    const limit = JSON.stringify(allowedDefault).length;
    const harness = createHarness([[key, raw]], new Map([[key, limit]]));
    assert.equal(storedRecord(harness.read(fixture)), expected);
    assert.equal(harness.values.get(key), raw);
    assert.deepEqual(harness.writeAttempts.filter((attempt) => attempt.key === key), [{ key, denied: true }]);
    assert.equal(JSON.parse(harness.values.get(manifestKey)).entries[key], undefined);
    assert.deepEqual(harness.centralWrites, []);
  });

  test(`${fixture.key} still loads defaults for missing or invalid cache data`, () => {
    const { key, storedRecord, allowedDefault } = fixture;
    for (const initial of [[], [[key, "{invalid"]]]) {
      const harness = createHarness(initial);
      assert.equal(storedRecord(harness.read(fixture)), storedRecord(allowedDefault));
      if (key === scoutingKey && initial.length) assert.equal(harness.values.get(key), "{invalid");
      else assert.equal(storedRecord(JSON.parse(harness.values.get(key))), storedRecord(allowedDefault));
      assert.equal(JSON.parse(harness.values.get(manifestKey)).entries[key], undefined);
      assert.deepEqual(harness.centralWrites, []);
    }
  });
}

const scheduleCase = {
  key: scheduleStorageKey, read: workspace => workspace.readScheduleState(),
  saved: { events: [{ id: "training", date, title: "Saved training" }] },
  storedRecord: state => state.events[0]?.title, expected: "Saved training",
};

for (const fixture of [...cases, scheduleCase]) {
  test(fixture.key + " reads centrally cached content without creating a native copy before or after hydration", () => {
    const { key, saved, storedRecord, expected } = fixture;
    let hydrated = false;
    const bridge = {
      getReadScope: () => "qa-account-team",
      isCentralKey: name => name === key,
      isHydrated: () => hydrated,
      getCachedValue: name => hydrated && name === key ? JSON.stringify(saved) : null,
    };
    const harness = createHarness([], new Map(), {}, bridge);
    harness.read(fixture);
    hydrated = true;
    assert.equal(storedRecord(harness.read(fixture)), expected);
    assert.equal(harness.values.has(key), false);
    assert.equal(harness.writeAttempts.some(attempt => attempt.key === key), false);
    assert.deepEqual(harness.centralWrites, []);
  });

  test(fixture.key + " read normalization preserves pending and prepared generations byte-for-byte", () => {
    const { key, saved, storedRecord, expected } = fixture;
    const raw = JSON.stringify(saved);
    for (const receipt of [{ pendingCentralSync: true }, { localWritePrepared: true }]) {
      const manifest = JSON.stringify({ entries: { [key]: receipt } });
      const harness = createHarness([[key, raw], [manifestKey, manifest]]);
      assert.equal(storedRecord(harness.read(fixture)), expected);
      assert.equal(harness.values.get(key), raw);
      assert.equal(harness.writeAttempts.some(attempt => attempt.key === key), false);
      assert.deepEqual(JSON.parse(harness.values.get(manifestKey)).entries[key], receipt);
      assert.deepEqual(harness.centralWrites, []);
    }
  });
}

const scouting = cases.find(({ key }) => key === scoutingKey);
const scoutingRaw = JSON.stringify(scouting.saved);
const scoutingManifest = entry => JSON.stringify({ entries: { [scoutingKey]: entry } });

for (const generation of [
  { pendingCentralSync: true, principalScope: "qa-account-team", pendingBaseRevision: 7 },
  { localWritePrepared: true },
  { pendingCentralSync: true, principalScope: "other-account-team" },
]) {
  test(`Scouting reads and UI changes preserve the recovery copy for ${JSON.stringify(generation)}`, () => {
    const h = createHarness([[scoutingKey, scoutingRaw], [manifestKey, scoutingManifest(generation)]]);
    const state = h.read(scouting);
    assert.equal(scouting.storedRecord(state), scouting.expected);
    h.writeScouting({ ...state, activeTab: "reports" }, { syncCentral: false });
    assert.equal(h.values.get(scoutingKey), scoutingRaw);
    assert.deepEqual(JSON.parse(h.values.get(manifestKey)).entries[scoutingKey], generation);
    assert.ok(!h.writeAttempts.some(({ key }) => key === scoutingKey));
    assert.deepEqual(h.centralWrites, []);
  });
}

test("Scouting never seeds defaults over an evicted pending draft or a pending deletion", () => {
  for (const deletedAt of ["", "2026-11-30T00:00:00Z"]) {
    const h = createHarness([[manifestKey, scoutingManifest({ pendingCentralSync: true, deletedAt })]]);
    const state = h.read(scouting);
    h.writeScouting(state, { syncCentral: false });
    assert.equal(h.values.has(scoutingKey), false);
    assert.deepEqual(h.centralWrites, []);
  }
});

test("Scouting UI resumes local preferences when the pending marker is cleared", () => {
  const h = createHarness([[scoutingKey, scoutingRaw], [manifestKey, scoutingManifest({ pendingCentralSync: true })]]);
  const state = h.read(scouting);
  h.values.set(manifestKey, scoutingManifest({ pendingCentralSync: false, serverRevision: 8 }));
  h.writeScouting({ ...state, activeTab: "reports" }, { syncCentral: false });
  assert.equal(JSON.parse(h.values.get(scoutingKey)).activeTab, "reports");
  assert.deepEqual(h.centralWrites, []);
});

test("Scouting UI retains the raw copy when metadata is unreadable or disappears", () => {
  for (const raw of ["{invalid", '{"entries":[]}', scoutingManifest(null), null]) {
    const h = createHarness([[scoutingKey, scoutingRaw], [manifestKey, raw]]);
    if (raw === null) h.values.delete(manifestKey);
    const state = h.read(scouting);
    h.writeScouting({ ...state, activeTab: "lists" }, { syncCentral: false });
    assert.equal(h.values.get(scoutingKey), scoutingRaw);
    assert.deepEqual(h.centralWrites, []);
  }
  const broken = createHarness([[scoutingKey, "{invalid"]]);
  broken.writeScouting(broken.read(scouting), { syncCentral: false });
  assert.equal(broken.values.get(scoutingKey), "{invalid");
});

test("Scouting preferences can still be cached without an entry and explicit edits use the save pipeline", () => {
  const h = createHarness([[scoutingKey, scoutingRaw]]);
  const state = h.read(scouting);
  h.writeScouting({ ...state, activeTab: "reports" }, { syncCentral: false });
  assert.equal(JSON.parse(h.values.get(scoutingKey)).activeTab, "reports");
  assert.deepEqual(h.centralWrites, []);
  h.writeScouting({ ...state, lists: [{ id: "qa-two", name: "New list" }] });
  assert.equal(scouting.storedRecord(JSON.parse(h.values.get(scoutingKey))), "New list");
  assert.equal(JSON.parse(h.values.get(manifestKey)).entries[scoutingKey].pendingCentralSync, true);
  assert.deepEqual(h.centralWrites, [scoutingKey]);
});

test("Transfer Room read-cache normalization succeeds without generating a central write", () => {
  const fixture = cases.find(({ key }) => key === transferKey);
  const raw = JSON.stringify(fixture.saved);
  const harness = createHarness([[transferKey, raw]]);
  assert.equal(fixture.storedRecord(harness.read(fixture)), fixture.expected);
  assert.notEqual(harness.values.get(transferKey), raw);
  assert.equal(fixture.storedRecord(JSON.parse(harness.values.get(transferKey))), fixture.expected);
  assert.equal(JSON.parse(harness.values.get(manifestKey)).entries[transferKey], undefined);
  assert.deepEqual(harness.centralWrites, []);
});

test("explicit Transfer Room edits still queue central persistence", () => {
  const fixture = cases.find(({ key }) => key === transferKey);
  const harness = createHarness([]);
  harness.writeTransfer(cloneTransferRoomState(fixture.saved));
  assert.equal(fixture.storedRecord(JSON.parse(harness.values.get(transferKey))), fixture.expected);
  assert.equal(JSON.parse(harness.values.get(manifestKey)).entries[transferKey].pendingCentralSync, true);
  assert.deepEqual(harness.centralWrites, [transferKey]);
});

test("Transfer Room navigation survives central refresh without writing the shared plan", async () => {
  let state = cloneTransferRoomState({ targetPlans: [{ recordId: "qa-target", name: "QA" }] });
  let actor = "qa-admin";
  const raw = JSON.stringify(state);
  const rendered = [];
  const h = createHarness([[transferKey, raw]], new Map(), {
    getCachedState: () => state, getCurrentUser: () => ({ id: actor }), normalizeRole: () => "admin",
    getRoot: () => ({}),
    platformModuleLoader: {
      loadStylesheet() {},
      loadModule: () => ({ render: ({ state }) => rendered.push([state.activeTab, state.activeTargetProfileRecordId]) }),
    },
  });
  const { transfer } = h;
  await transfer.loadWorkspaceModule();
  const writesBefore = h.writeAttempts.length;
  h.withWindow(() => {
    transfer.setActiveTab("targets");
    transfer.openTargetProfile("qa-target");
    assert.equal(JSON.stringify(state), raw);
    state = cloneTransferRoomState({ ...state, activeTab: "squad" });
    transfer.render();
    transfer.closeTargetProfile();
    assert.deepEqual(rendered, [["targets", ""], ["targets", "qa-target"], ["targets", "qa-target"], ["targets", ""]]);
    assert.equal(h.writeAttempts.length, writesBefore);
    assert.equal(h.values.get(transferKey), raw);
    assert.deepEqual(h.centralWrites, []);

    transfer.openTargetProfile("qa-target");
    transfer.updateSettings({ capBuffer: 1500 });
    const saved = JSON.parse(h.values.get(transferKey));
    assert.equal(saved.settings.capBuffer, 1500);
    assert.equal(saved.activeTab, "squad");
    assert.equal(saved.activeTargetProfileRecordId, "");
    assert.deepEqual(h.centralWrites, [transferKey]);
    actor = "another-admin";
    transfer.render();
    assert.deepEqual(rendered.at(-1), ["squad", ""]);
  });
});
