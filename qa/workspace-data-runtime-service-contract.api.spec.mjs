import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createWorkspaceDataRuntimeService } from "../src/core/workspace-data-runtime-service.mjs";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createMemoryStorage(initial = {}) {
  const writes = [];
  const values = new Map(Object.entries(initial));
  return {
    writes,
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => {
      writes.push([key, value]);
      values.set(key, value);
    },
  };
}

function createHarness(options = {}) {
  const rawWrites = [];
  const calls = [];
  const storage = options.storageApi || createMemoryStorage(options.storage);
  const state = {
    activeWorkspaceId: options.activeWorkspaceId || "periodization",
    periodizationState: options.periodizationState ?? null,
    scheduleState: options.scheduleState ?? null,
    scoutingState: options.scoutingState ?? null,
    transferRoomState: null,
    playerProfilesState: options.playerProfilesState ?? null,
  };
  const transferRuntime = {
    addTargetFromScoutingSnapshot: (snapshot, transferOptions) => ({ snapshot, transferOptions }),
    canAccess: (user) => user?.role === "admin" || user?.id === "allowed",
    ensureState: () => ({ module: "transfer-room", linked: true }),
    readState: () => ({ module: "transfer-room" }),
  };
  const service = createWorkspaceDataRuntimeService({
    win: {
      localStorage: storage,
      sessionStorage: options.views,
      footballScienceCentralState: options.bridge,
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: (callback) => callback(),
    },
    ui: {
      periodizationBoard: {
        querySelector: () => ({
          scrollIntoView: (scrollOptions) => calls.push(["scroll", scrollOptions]),
        }),
      },
    },
    periodizationFieldUpdatedAtKey: "_fieldUpdatedAt",
    periodizationStorageKey: "periodization",
    periodizationTrackedFields: new Set(["load"]),
    periodizationYear: 2026,
    scheduleStorageKey: "schedule",
    scoutingStorageKey: "scouting",
    defaultPeriodizationState: { selectedDate: "2026-01-01", selectedMonthIndex: 0, days: {} },
    defaultScheduleState: { events: [] },
    defaultScoutingState: { filters: { query: "" }, records: [] },
    importedNccScheduleEvents: [{ id: "imported", title: "Imported match" }],
    importedNccScheduleVersion: "v1",
    canEditPeriodizationWorkspace: () => options.canEdit !== false,
    clonePeriodizationState: clone,
    cloneScheduleState: clone,
    cloneScoutingState: clone,
    formatScheduleDateValue: (date) => date.toISOString().slice(0, 10),
    getActiveWorkspaceId: () => state.activeWorkspaceId,
    getCurrentPlatformUser: () => ({ id: "allowed", role: "coach" }),
    getPeriodizationDayFromState: (dateValue, periodizationState) => periodizationState?.days?.[dateValue] || {},
    getPeriodizationState: () => state.periodizationState,
    getPlayerProfilesState: () => state.playerProfilesState,
    getScheduleState: () => state.scheduleState,
    getScoutingState: () => state.scoutingState,
    getTransferRoomRuntime: () => transferRuntime,
    getTransferRoomState: () => state.transferRoomState,
    isDateValueInYear: (dateValue) => String(dateValue).startsWith("2026-"),
    logEvent: (message) => calls.push(["log", message]),
    mergeImportedScheduleEvents: (scheduleState, importPayload) => ({
      ...scheduleState,
      importVersion: importPayload.importVersion,
      events: [...(scheduleState.events || []), ...importPayload.events],
    }),
    normalizePeriodizationDay: (day) => ({ ...day, normalized: true }),
    parseScheduleDateValue: (dateValue) => new Date(`${dateValue}T00:00:00Z`),
    preserveScoutingTransientUiState: (nextState, previousState) => ({
      ...nextState,
      transient: previousState?.transient || "",
    }),
    rawDataSafetySetItem: (key, value, writeOptions) => {
      if (options.failRawWrites) throw new Error("Browser cache unavailable");
      rawWrites.push([key, value]);
      options.rawWrite?.(key, value, writeOptions);
    },
    readPlayerProfilesState: () => ({ players: [{ id: "p1" }] }),
    renderPeriodizationWorkspace: () => calls.push("render-periodization"),
    renderTransferRoomWorkspace: () => calls.push("render-transfer-room"),
    setPeriodizationState: (nextState) => { state.periodizationState = nextState; },
    setPlayerProfilesState: (nextState) => { state.playerProfilesState = nextState; },
    setScheduleState: (nextState) => { state.scheduleState = nextState; },
    setScoutingState: (nextState) => { state.scoutingState = nextState; },
    setTransferRoomState: (nextState) => { state.transferRoomState = nextState; },
    shouldDeferCentralizedAppStateReload: () => options.deferReload || false,
  });
  return { calls, rawWrites, service, state, storage, transferRuntime };
}

test("workspace data runtime service owns state bodies outside app-runtime", () => {
  const runtimeSource = readFileSync(new URL("../app-runtime.js", import.meta.url), "utf8");
  const composerSource = readFileSync(new URL("../src/core/platform-runtime-services-composer.mjs", import.meta.url), "utf8");
  const accessorsSource = readFileSync(new URL("../src/core/platform-runtime-accessors.mjs", import.meta.url), "utf8");
  const serviceSource = readFileSync(new URL("../src/core/workspace-data-runtime-service.mjs", import.meta.url), "utf8");

  expect(runtimeSource).toContain("createPlatformAppRuntimeServices({");
  expect(runtimeSource).not.toContain("createWorkspaceDataRuntimeService({");
  expect(composerSource).toContain("createWorkspaceDataRuntimeService({");
  expect(runtimeSource).toContain("platform-runtime-accessors.mjs");
  expect(runtimeSource).toContain("workspaceDataRuntimeService,");
  expect(accessorsSource).toContain('callAccessorSource("workspaceDataRuntimeService", "readScheduleState"');
  expect(accessorsSource).toContain('callAccessorSource("workspaceDataRuntimeService", "syncTransferRoomLinkedState"');
  expect(runtimeSource).not.toContain("function readScheduleState() {");
  expect(runtimeSource).not.toContain("function readScoutingState() {");
  expect(runtimeSource).not.toContain("function syncTransferRoomLinkedState(options = {})");
  expect(runtimeSource).not.toContain("function readScheduleState(...args)");
  expect(runtimeSource).not.toContain("function syncTransferRoomLinkedState(...args)");
  expect(serviceSource).toContain("function readScheduleState()");
  expect(serviceSource).toContain("function readScoutingState()");
  expect(serviceSource).toContain("function syncTransferRoomLinkedState(options = {})");
});

test("workspace data runtime service preserves periodization write and overlay behavior", () => {
  const { calls, rawWrites, service, state, storage } = createHarness({
    periodizationState: { selectedDate: "2026-05-01", selectedMonthIndex: 4, days: { "2026-05-01": { load: "low" } } },
  });

  service.writePeriodizationDay("2026-05-01", { load: "high" });
  expect(state.periodizationState.days["2026-05-01"]).toMatchObject({ load: "high", normalized: true });
  expect(state.periodizationState.days["2026-05-01"]._fieldUpdatedAt.load).toBeTruthy();
  expect(storage.writes.at(-1)?.[0]).toBe("periodization");
  expect(calls).toContain("render-periodization");

  service.openPeriodizationDateForDashboard("2026-05-02");
  expect(service.getPeriodizationOverlayState()).toEqual({ open: true, mode: "view" });
  expect(rawWrites.at(-1)?.[0]).toBe("periodization");
  expect(calls.filter((call) => call === "render-periodization")).toHaveLength(1);

  service.setPeriodizationMultiSelectOpenField("focus");
  expect(service.getPeriodizationMultiSelectOpenField()).toBe("focus");
});

test("workspace data runtime service preserves schedule and scouting storage normalization", () => {
  const { rawWrites, service, state } = createHarness({
    activeWorkspaceId: "scouting",
    scoutingState: { transient: "modal-open" },
    storage: {
      schedule: JSON.stringify({ events: [{ id: "existing", title: "Existing" }] }),
      scouting: JSON.stringify({ filters: { query: "winger" }, records: [] }),
    },
  });

  const scheduleState = service.readScheduleState();
  expect(scheduleState.events.map((event) => event.id)).toEqual(["existing", "imported"]);
  expect(rawWrites.find(([key]) => key === "schedule")).toBeTruthy();

  const scoutingState = service.readScoutingState();
  expect(scoutingState).toMatchObject({ filters: { query: "winger" }, transient: "modal-open" });
  expect(rawWrites.find(([key]) => key === "scouting")).toBeTruthy();

  state.scheduleState = scheduleState;
  service.writeScheduleState({ syncCentral: false });
  expect(rawWrites.at(-1)?.[0]).toBe("schedule");
});

test("only passive workspace reads are marked as cache normalization", () => {
  const writes = [];
  const { service, state, storage } = createHarness({
    rawWrite: (key, _value, options) => writes.push([key, options?.normalizeView === true]),
  });
  state.periodizationState = service.readPeriodizationState();
  state.scheduleState = service.readScheduleState();
  state.scoutingState = service.readScoutingState();
  expect(writes).toEqual([["periodization", true], ["schedule", true], ["scouting", true]]);
  expect(storage.writes).toEqual([]);
  service.writePeriodizationState();
  service.writeScheduleState();
  service.writeScoutingState();
  expect(storage.writes.map(([key]) => key)).toEqual(["periodization", "schedule", "scouting"]);
  service.writePeriodizationState({ syncCentral: false });
  service.writeScheduleState({ syncCentral: false });
  service.writeScoutingState({ syncCentral: false });
  expect(writes.slice(3)).toEqual([["periodization", false], ["schedule", false], ["scouting", false]]);
});

test("managed navigation stores only scoped preferences and never touches protected data", () => {
  let scope = "coach-team-A";
  const views = createMemoryStorage();
  const bridge = { isCentralKey: () => true, getReadScope: () => scope };
  const storageApi = createMemoryStorage({
    periodization: JSON.stringify({ selectedDate: "2026-01-01", days: { saved: {} } }),
    schedule: JSON.stringify({ events: [{ id: "saved" }] }),
    scouting: JSON.stringify({ activeTab: "lists", reports: [{ id: "saved" }], shadowXi: { boards: ["saved"] } }),
  });
  const options = { storageApi, bridge, views };
  const { service, state, rawWrites } = createHarness(options);
  state.periodizationState = { ...service.readPeriodizationState(), days: { rejected: {} } };
  state.scheduleState = { ...service.readScheduleState(), selectedDate: "2026-04-03", overviewSpan: 3, events: ["rejected"], visibleEventTypes: ["match"] };
  state.scoutingState = {
    ...service.readScoutingState(), reports: ["rejected"], activeTab: "database", databaseFilters: { query: "GK", extra: "rejected" },
    shadowXi: { boards: ["rejected"], selectedSlotId: "gk" },
  };
  expect(views.writes).toEqual([]);
  service.selectPeriodizationDate("2026-03-14");
  service.writeScheduleState({ syncCentral: false });
  expect(service.writeScoutingState({ syncCentral: false })).toEqual({ viewOnly: true });
  expect(views.writes).toHaveLength(3);
  expect(JSON.stringify(views.writes)).not.toContain("rejected");
  expect(rawWrites).toEqual([]);
  expect(storageApi.writes).toEqual([]);

  const reload = createHarness(options).service;
  expect(reload.readPeriodizationState()).toMatchObject({ selectedDate: "2026-03-14", days: { saved: {} } });
  expect(reload.readScheduleState()).toMatchObject({ selectedDate: "2026-04-03", overviewSpan: 3, visibleEventTypes: ["match"] });
  expect(reload.readScheduleState().events.map(event => event.id)).toEqual(["saved", "imported"]);
  expect(reload.readScoutingState()).toMatchObject({
    activeTab: "database", databaseFilters: { query: "GK" }, reports: [{ id: "saved" }],
    shadowXi: { selectedSlotId: "gk", boards: ["saved"] },
  });
  scope = "coach-team-B";
  expect(reload.readPeriodizationState().selectedDate).toBe("2026-01-01");
  expect(reload.readScheduleState().overviewSpan).toBeUndefined();
  expect(reload.readScoutingState().activeTab).toBe("lists");
  scope = "";
  service.selectPeriodizationDate("2026-01-05");
  service.writeScheduleState({ syncCentral: false });
  service.writeScoutingState({ syncCentral: false });
  expect(views.writes).toHaveLength(3);
  expect(rawWrites).toEqual([]);
  expect(storageApi.writes).toEqual([]);
});

test("managed edits are still tracked when tab preferences are unavailable", () => {
  const { service, storage, rawWrites } = createHarness({
    views: { getItem() { throw new Error("Denied"); }, setItem() { throw new Error("Quota"); } },
    bridge: { isCentralKey: () => true, getReadScope: () => "coach-team" },
    storage: { periodization: "{invalid", scouting: "{invalid" },
  });
  service.ensurePeriodizationState();
  service.ensureScheduleState();
  service.ensureScoutingState();
  expect(rawWrites).toEqual([]);
  expect(storage.writes).toEqual([]);
  expect(service.writePeriodizationDay("2026-01-01", { load: "low" })).toBe(true);
  expect(service.writeScheduleState()).toBe(true);
  service.writeScoutingState();
  expect(storage.writes.map(([key]) => key)).toEqual(["periodization", "schedule", "scouting"]);
  expect(JSON.parse(storage.getItem("periodization")).days["2026-01-01"].load).toBe("low");
});

test("Schedule keeps valid days and notes when normalization cannot update the cache", () => {
  const saved = {
    selectedDate: "2026-11-05", selectedMonthIndex: 10,
    events: [{ id: "saved-training", date: "2026-11-05", type: "training", title: "Training/Lift" }],
    dayNotes: { "2026-11-05": "Morning training" },
  };
  const raw = JSON.stringify(saved);
  const { service, state, storage, rawWrites, calls } = createHarness({
    storage: { schedule: raw }, failRawWrites: true,
  });

  const loaded = service.ensureScheduleState();
  expect(loaded).toMatchObject({ ...saved, events: expect.arrayContaining(saved.events) });
  expect(loaded.events.map((event) => event.id)).toEqual(["saved-training", "imported"]);
  expect(state.scheduleState).toBe(loaded);
  expect(storage.getItem("schedule")).toBe(raw);
  expect(storage.writes).toEqual([]);
  expect(rawWrites).toEqual([]);
  expect(calls).toContainEqual(["log", "Schedule data loaded; the browser cache could not be updated."]);
});

test("Schedule still handles invalid cached JSON without writing fallback data", () => {
  const { service, storage, rawWrites } = createHarness({ storage: { schedule: "invalid" }, failRawWrites: true });
  expect(service.readScheduleState().events.map((event) => event.id)).toEqual(["imported"]);
  expect(storage.getItem("schedule")).toBe("invalid");
  expect(storage.writes).toEqual([]);
  expect(rawWrites).toEqual([]);
});

test("Schedule navigation cannot persist an edit rejected by protected storage", () => {
  const saved = { selectedDate: "2026-11-04", events: [{ id: "saved", title: "Training" }], dayNotes: {} };
  const storage = createMemoryStorage({ schedule: JSON.stringify(saved) });
  const rawWrite = storage.setItem;
  storage.setItem = () => { throw new Error("Recovery metadata could not be saved"); };
  const draft = clone(saved);
  draft.events.push({ id: "unsaved", date: "2026-11-05", title: "Training/Lift" });
  draft.dayNotes["2026-11-05"] = "Unsaved note";
  const { service } = createHarness({ storageApi: storage, scheduleState: draft, rawWrite });

  service.writeScheduleState();
  draft.selectedDate = "2026-11-06";
  service.writeScheduleState({ syncCentral: false });

  const persisted = JSON.parse(storage.getItem("schedule"));
  expect(persisted.events).toEqual(saved.events);
  expect(persisted.dayNotes).toEqual(saved.dayNotes);
  expect(persisted.selectedDate).toBe("2026-11-06");
  expect(draft.events).toHaveLength(2);
  expect(draft.dayNotes["2026-11-05"]).toBe("Unsaved note");
});

test("workspace data runtime service preserves transfer room linked state sync", () => {
  const { calls, service, state } = createHarness({ activeWorkspaceId: "transfer-room" });

  const transferState = service.syncTransferRoomLinkedState({ render: true });

  expect(state.playerProfilesState).toEqual({ players: [{ id: "p1" }] });
  expect(state.scoutingState).toMatchObject({ filters: { query: "" }, records: [] });
  expect(state.transferRoomState).toEqual({ module: "transfer-room", linked: true });
  expect(transferState).toEqual(state.transferRoomState);
  expect(calls).toContain("render-transfer-room");
  expect(service.canUserAccessTransferRoom({ id: "allowed", role: "coach" })).toBe(true);
  expect(service.addTransferRoomTargetFromScoutingSnapshot({ id: "s1" }, { source: "test" })).toEqual({
    snapshot: { id: "s1" },
    transferOptions: { source: "test" },
  });
});
