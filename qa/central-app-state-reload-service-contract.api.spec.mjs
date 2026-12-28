import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createCentralAppStateReloadService } from "../src/core/central-app-state-reload-service.mjs";
import { getSquadCentralReloadKey } from "../src/modules/squad/squad-central-reload-key.mjs";

for (const nested of [false, true]) {
for (const fails of [false, true]) {
test(`central reload restores its normalization barrier (nested: ${nested}, failure: ${fails})`, () => {
  const win = { __footballScienceCentralReloading: nested };
  let observed = false;
  const service = createCentralAppStateReloadService({ win, getCurrentPlatformUser: () => ({ id: "actor" }),
    readMedicalState: () => {
      observed = win.__footballScienceCentralReloading;
      if (fails) throw new Error("Read failed");
      return {};
    },
  });
  if (fails) expect(() => service.reloadCentralizedAppStateFromStorage()).toThrow("Read failed");
  else service.reloadCentralizedAppStateFromStorage();
  expect(observed).toBe(true);
  expect(win.__footballScienceCentralReloading).toBe(nested);
});
}
}

function createHarness(options = {}) {
  const calls = [];
  const timers = [];
  const state = {
    hubState: { activeWorkspaceId: options.activeWorkspaceId || "session-planner" },
    sessionPlannerState: {
      selectedDate: "2026-06-08",
      sessions: {
        "2026-06-08": { selectedBlockId: "block-1", blocks: [{ id: "block-1" }, { id: "block-2" }] },
      },
    },
  };
  const documentRef = {
    activeElement: options.activeElement || null,
    hasFocus: () => options.hasFocus !== false,
    platformOverlay: options.platformOverlay || null,
    querySelectorAll() {
      return this.platformOverlay ? [this.platformOverlay] : [];
    },
    visibilityState: options.visibilityState || "visible",
  };
  const service = createCentralAppStateReloadService({
    activeRefreshMinMs: 10,
    defaultActiveWorkspaceId: "home",
    documentRef,
    getCentralStateBridge: () => ({
      hydrate: async () => calls.push("hydrate"),
      getStatus: () => ({ metadata: options.metadata }),
    }),
    getCurrentPlatformUser: () => options.currentUser ?? { id: "coach-1" },
    getNow: () => options.now || new Date(2026, 8, 23),
    getHubState: () => state.hubState,
    getSessionPlannerState: () => state.sessionPlannerState,
    hasPendingCentralStateWrites: () => options.pendingWrites || false,
    intervalRefreshMinMs: 10,
    isEditableKeyboardTarget: (element) => Boolean(element?.isEditable),
    queueCentralStateStatus: (message) => calls.push(["status", message]),
    queueSessionPlannerSnapshotRecovery: () => calls.push("snapshot-recovery"),
    reloadSetPiecesRoomFromStorage: () => calls.push("set-pieces-reload"),
    readMedicalState: () => ({ module: "medical" }),
    readPeriodizationState: () => ({ module: "periodization" }),
    readPlayerProfilesState: () => ({ module: "profiles" }),
    readScheduleState: () => ({ module: "schedule" }),
    readScoutingState: () => ({ module: "scouting" }),
    readSessionPlannerExerciseLibrary: () => ({ module: "exercise-library" }),
    readSessionPlannerExerciseLibraryFolders: () => [{ id: "staff", exerciseIds: ["test"] }],
    readSessionPlannerState: () => ({
      selectedDate: "server-date",
      sessions: {
        "2026-06-08": { selectedBlockId: "server-block", blocks: [{ id: "block-1" }, { id: "block-3" }] },
      },
    }),
    readTransferRoomState: () => ({ module: "transfer-room" }),
    readWorkspaceHubState: () => ({ activeWorkspaceId: "admin", workspaces: [] }),
    refreshIntervalMs: 100,
    renderWorkspaceChrome: () => calls.push("render-workspace"),
    repairWorkspaceState: (hubState) => ({ ...hubState, repaired: true }),
    retryCentral: () => calls.push("retry"),
    scheduleDashboardLoginPopups: () => calls.push("login-popups"),
    sessionPlannerLocalUiState: { state: options.localUiState || {} },
    setHubState: (nextState) => { state.hubState = nextState; },
    setMedicalState: (nextState) => { state.medicalState = nextState; },
    setPeriodizationState: (nextState) => { state.periodizationState = nextState; },
    setPlayerProfilesState: (nextState) => { state.playerProfilesState = nextState; },
    setScheduleState: (nextState) => { state.scheduleState = nextState; },
    setScoutingState: (nextState) => { state.scoutingState = nextState; },
    setSessionPlannerExerciseLibrary: (nextState) => { state.sessionPlannerExerciseLibrary = nextState; },
    setSessionPlannerExerciseLibraryFolders: (nextState) => { state.sessionPlannerExerciseLibraryFolders = nextState; },
    setSessionPlannerState: (nextState) => { state.sessionPlannerState = nextState; },
    setTransferRoomState: (nextState) => { state.transferRoomState = nextState; },
    syncGameSimulatorSavedSequencesFromStorage: () => calls.push("simulator-sync"),
    syncSelectedSessionPlannerBlockFieldsFromDom: () => calls.push("session-dom-sync"),
    ui: {
      scoutingWorkspace: {
        querySelector: () => options.scoutingOverlay || null,
      },
    },
    win: {
      getComputedStyle: () => ({ display: "block", opacity: "1", visibility: "visible" }),
      setInterval: (callback, delay) => {
        timers.push({ callback, delay });
        return timers.length;
      },
    },
  });
  return { calls, documentRef, service, state, timers };
}

const squadKey = "football-player-profiles-v1";
const medicalKey = "football-medical-team-v1";

test("the first unchanged sync after rendering Squad also preserves the view", () => {
  const h = createHarness({ activeWorkspaceId: "player-profiles", metadata: { [squadKey]: { revision: 3 } } });
  h.service.rememberSquadWorkspaceRender();
  h.service.requestCentralizedAppStateReload();
  expect(h.calls).not.toContain("render-workspace");
});

test("Squad keeps its DOM on unchanged sync and unrelated module changes", () => {
  const metadata = { [squadKey]: { revision: 3 }, [medicalKey]: { revision: 7 } };
  const h = createHarness({ activeWorkspaceId: "player-profiles", metadata });
  h.service.requestCentralizedAppStateReload();
  h.calls.length = 0;
  h.service.requestCentralizedAppStateReload();
  metadata["football-scouting-v1"] = { revision: 40 };
  metadata[squadKey].updatedAt = "new read timestamp";
  h.service.requestCentralizedAppStateReload();
  expect(h.calls).not.toContain("render-workspace");
  expect(h.state.scoutingState).toEqual({ module: "scouting" });
  expect(h.state.medicalState).toEqual({ module: "medical" });
});

for (const key of [squadKey, medicalKey, "football-schedule-v1", "football-session-planner-v3",
  "football-periodization-v2", "football-platform-structure-v1", "football-workspace-hub-v3"]) {
  test(`Squad redraws when its dependency changes: ${key}`, () => {
    const metadata = { [squadKey]: { revision: 3 }, [key]: { revision: 7 } };
    const h = createHarness({ activeWorkspaceId: "player-profiles", metadata });
    h.service.requestCentralizedAppStateReload();
    h.calls.length = 0;
    metadata[key].revision += 1;
    h.service.requestCentralizedAppStateReload();
    h.service.requestCentralizedAppStateReload();
    expect(h.calls.filter((call) => call === "render-workspace")).toHaveLength(1);
  });
}

test("Squad defers real changes until editing ends without consuming the new revision", () => {
  const metadata = { [squadKey]: { revision: 3 } };
  const h = createHarness({ activeWorkspaceId: "player-profiles", metadata });
  h.service.requestCentralizedAppStateReload();
  h.calls.length = 0;
  h.documentRef.activeElement = { isEditable: true };
  metadata[squadKey].revision++;
  h.service.requestCentralizedAppStateReload();
  h.service.requestCentralizedAppStateReload();
  expect(h.calls).not.toContain("render-workspace");
  h.service.rememberSquadWorkspaceRender();
  h.documentRef.activeElement = null;
  h.service.flushDeferredCentralizedAppStateReload();
  expect(h.calls.filter((call) => call === "render-workspace")).toHaveLength(1);
  expect(h.service.isCentralizedAppStateReloadPending()).toBe(false);
});

test("Squad invalidates refresh evidence on date, identity, scope, hash and dependency removal", () => {
  const options = { currentUser: { id: "coach", teamId: "team-a", role: "coach" },
    metadata: { [squadKey]: { revision: 3 }, [medicalKey]: { revision: 7 } }, now: new Date(2026, 8, 23) };
  const original = getSquadCentralReloadKey(options);
  for (const currentUser of [{ id: "other" }, { ...options.currentUser, teamId: "team-b" },
    { ...options.currentUser, role: "guest" }]) {
    expect(getSquadCentralReloadKey({ ...options, currentUser })).not.toBe(original);
  }
  expect(getSquadCentralReloadKey({ ...options, now: new Date(2026, 8, 24) })).not.toBe(original);
  expect(getSquadCentralReloadKey({ ...options, metadata: { [squadKey]: { revision: 3 } } })).not.toBe(original);
  options.metadata[squadKey].hash = "changed";
  expect(getSquadCentralReloadKey(options)).not.toBe(original);
});

test("missing Squad version evidence fails open to rendering; other workspaces stay unchanged", () => {
  for (const metadata of [undefined, {}, { [squadKey]: { revision: "3" } },
    { [squadKey]: { revision: 3 }, [medicalKey]: {} }]) {
    const h = createHarness({ activeWorkspaceId: "player-profiles", metadata });
    h.service.requestCentralizedAppStateReload();
    h.service.requestCentralizedAppStateReload();
    expect(h.calls.filter((call) => call === "render-workspace")).toHaveLength(2);
  }
  const h = createHarness({ activeWorkspaceId: "home", metadata: { [squadKey]: { revision: 3 } } });
  h.service.requestCentralizedAppStateReload();
  h.service.requestCentralizedAppStateReload();
  expect(h.calls.filter((call) => call === "render-workspace")).toHaveLength(2);
});

test("Squad refresh evidence resets when changing workspaces and at midnight", () => {
  const options = { activeWorkspaceId: "player-profiles", metadata: { [squadKey]: { revision: 3 } }, now: new Date(2026, 8, 23) };
  const h = createHarness(options);
  h.service.requestCentralizedAppStateReload();
  h.calls.length = 0;
  options.now = new Date(2026, 8, 24);
  h.service.requestCentralizedAppStateReload();
  expect(h.calls).toContain("render-workspace");
  h.state.hubState.activeWorkspaceId = "home";
  h.service.requestCentralizedAppStateReload();
  h.calls.length = 0;
  h.state.hubState.activeWorkspaceId = "player-profiles";
  h.service.requestCentralizedAppStateReload();
  expect(h.calls).toContain("render-workspace");
});

test("central app-state reload service owns reload and refresh bodies outside app-runtime", () => {
  const runtimeSource = readFileSync(new URL("../app-runtime.js", import.meta.url), "utf8");
  const accessorsSource = readFileSync(new URL("../src/core/platform-runtime-accessors.mjs", import.meta.url), "utf8");
  const composerSource = readFileSync(new URL("../src/core/workspace-runtime-composer.mjs", import.meta.url), "utf8");
  const serviceSource = readFileSync(new URL("../src/core/central-app-state-reload-service.mjs", import.meta.url), "utf8");

  expect(runtimeSource).toContain("createWorkspaceRuntimeComposition({");
  expect(runtimeSource).not.toContain("createCentralAppStateReloadService({");
  expect(composerSource).toContain("createCentralAppStateReloadService({");
  expect(runtimeSource).toContain("platform-runtime-accessors.mjs");
  expect(runtimeSource).toContain("centralAppStateReloadService,");
  expect(accessorsSource).toContain("reloadCentralizedAppStateFromStorage");
  expect(accessorsSource).toContain('callAccessorSource("centralAppStateReloadService", "reloadCentralizedAppStateFromStorage"');
  expect(runtimeSource).not.toContain("let centralizedAppStateReloadPending = false");
  expect(runtimeSource).not.toContain("function refreshCentralStateFromSource(reason = \"refresh\", options = {})");
  expect(runtimeSource).not.toContain("function reloadCentralizedAppStateFromStorage(...args)");
  expect(serviceSource).toContain("function reloadCentralizedAppStateFromStorage({ refreshSetPieces = true } = {})");
  expect(serviceSource).toContain("function refreshCentralStateFromSource(reason = \"refresh\", options = {})");
});

test("central app-state reload service preserves session selection while reloading every module state", () => {
  const { calls, service, state } = createHarness();

  service.reloadCentralizedAppStateFromStorage();

  expect(calls).toEqual(["session-dom-sync", "simulator-sync", "snapshot-recovery", "render-workspace", "login-popups"]);
  expect(state.hubState).toMatchObject({ activeWorkspaceId: "session-planner", repaired: true });
  expect(state.periodizationState).toEqual({ module: "periodization" });
  expect(state.scheduleState).toEqual({ module: "schedule" });
  expect(state.medicalState).toEqual({ module: "medical" });
  expect(state.playerProfilesState).toEqual({ module: "profiles" });
  expect(state.scoutingState).toEqual({ module: "scouting" });
  expect(state.transferRoomState).toEqual({ module: "transfer-room" });
  expect(state.sessionPlannerExerciseLibrary).toEqual({ module: "exercise-library" });
  expect(state.sessionPlannerExerciseLibraryFolders).toEqual([{ id: "staff", exerciseIds: ["test"] }]);
  expect(state.sessionPlannerState.selectedDate).toBe("2026-06-08");
  expect(state.sessionPlannerState.sessions["2026-06-08"].selectedBlockId).toBe("block-1");
});

test("central app-state reload service preserves defer, pending, and flush behavior", () => {
  const editableHarness = createHarness({ activeElement: { isEditable: true } });
  editableHarness.service.requestCentralizedAppStateReload();
  expect(editableHarness.service.isCentralizedAppStateReloadPending()).toBe(true);

  editableHarness.documentRef.activeElement = null;
  editableHarness.service.flushDeferredCentralizedAppStateReload();
  expect(editableHarness.service.isCentralizedAppStateReloadPending()).toBe(false);
  expect(editableHarness.calls).toContain("render-workspace");

  const overlayHarness = createHarness({ activeWorkspaceId: "scouting", scoutingOverlay: {} });
  expect(overlayHarness.service.shouldDeferCentralizedAppStateReload()).toBe(true);

  const sessionOverlayHarness = createHarness({ localUiState: { sessionPlannerPlayerBoardOpen: true } });
  expect(sessionOverlayHarness.service.shouldDeferCentralizedAppStateReload()).toBe(true);
});

test("central reload keeps a locally selected empty day without restoring content from another date", () => {
  const { service, state } = createHarness();
  state.sessionPlannerState.selectedDate = "2026-09-10";
  state.sessionPlannerState.sessions["2026-09-10"] = { selectedBlockId: "", blocks: [] };

  service.reloadCentralizedAppStateFromStorage();

  expect(state.sessionPlannerState.selectedDate).toBe("2026-09-10");
  expect(state.sessionPlannerState.sessions["2026-09-10"]).toBeUndefined();
  expect(state.sessionPlannerState.sessions["2026-06-08"].blocks.map((block) => block.id)).toEqual(["block-1", "block-3"]);
});

test("central reload stays on the same day when the selected block was removed centrally", () => {
  const { service, state } = createHarness();
  state.sessionPlannerState.sessions["2026-06-08"].selectedBlockId = "block-2";

  service.reloadCentralizedAppStateFromStorage();

  expect(state.sessionPlannerState.selectedDate).toBe("2026-06-08");
  expect(state.sessionPlannerState.sessions["2026-06-08"].blocks.some((block) => block.id === "block-2")).toBe(false);
});

test("background sync cannot change the coach's Sessions day while another module is open", () => {
  const { service, state } = createHarness({ activeWorkspaceId: "medical-team" });
  state.sessionPlannerState.selectedDate = "2026-09-10";
  service.reloadCentralizedAppStateFromStorage();
  expect(state.sessionPlannerState.selectedDate).toBe("2026-09-10");
});

test("central reload refreshes the active Set Pieces controller from shared storage", () => {
  const { calls, service, state } = createHarness({ activeWorkspaceId: "set-pieces-room" });

  service.requestCentralizedAppStateReload();
  expect(calls).not.toContain("set-pieces-reload");
  service.setCentralizedAppStateReloadPending(true, { refreshSetPieces: true });
  service.setCentralizedAppStateReloadPending(true);
  service.flushDeferredCentralizedAppStateReload();
  service.requestCentralizedAppStateReload();
  expect(calls.filter(item => item === "set-pieces-reload")).toHaveLength(1);
  calls.length = 0;
  service.reloadCentralizedAppStateFromStorage();

  expect(calls).toContain("set-pieces-reload");
  expect(state.hubState.activeWorkspaceId).toBe("set-pieces-room");
});

test("identical central revisions do not rebuild Sessions but changed dependencies do", () => {
  const metadata = { "football-session-planner-v3": { revision: 7 }, "football-medical-team-v1": { revision: 3 } };
  const { calls, service } = createHarness({ metadata });
  service.reloadCentralizedAppStateFromStorage();
  service.reloadCentralizedAppStateFromStorage();
  expect(calls.filter((call) => call === "render-workspace")).toHaveLength(1);
  metadata["football-medical-team-v1"].revision += 1;
  service.reloadCentralizedAppStateFromStorage();
  expect(calls.filter((call) => call === "render-workspace")).toHaveLength(2);
});

test("reload deduplication is scoped to the current user and does not affect other workspaces", () => {
  const currentUser = { id: "coach-a", teamId: "team-a" };
  const metadata = { "football-session-planner-v3": { revision: 7 } };
  const { calls, service, state } = createHarness({ currentUser, metadata });
  service.reloadCentralizedAppStateFromStorage();
  currentUser.id = "coach-b";
  service.reloadCentralizedAppStateFromStorage();
  expect(calls.filter((call) => call === "render-workspace")).toHaveLength(2);
  state.hubState.activeWorkspaceId = "medical-team";
  service.reloadCentralizedAppStateFromStorage();
  service.reloadCentralizedAppStateFromStorage();
  expect(calls.filter((call) => call === "render-workspace")).toHaveLength(4);
});

test("central app-state reload service defers workspace reload while a platform overlay is active", () => {
  const overlayNode = {
    hidden: false,
    closest() { return null; },
    getBoundingClientRect() { return { width: 360, height: 280 }; },
  };
  const overlayHarness = createHarness({ platformOverlay: overlayNode });

  expect(overlayHarness.service.shouldDeferCentralizedAppStateReload()).toBe(true);
  overlayHarness.service.requestCentralizedAppStateReload();
  expect(overlayHarness.service.isCentralizedAppStateReloadPending()).toBe(true);
  expect(overlayHarness.calls).not.toContain("render-workspace");

  overlayHarness.documentRef.platformOverlay = null;
  overlayHarness.service.flushDeferredCentralizedAppStateReload();
  expect(overlayHarness.service.isCentralizedAppStateReloadPending()).toBe(false);
  expect(overlayHarness.calls).toContain("render-workspace");
});

test("central app-state reload service preserves central refresh throttling and interval setup", async () => {
  const { calls, service, timers } = createHarness({ pendingWrites: true });

  await service.refreshCentralStateFromSource("focus", { force: true });

  expect(calls).toContain("hydrate");
  expect(calls).toContain("retry");

  service.startCentralStateRefreshTimer();
  service.startCentralStateRefreshTimer();
  expect(timers).toHaveLength(1);
  expect(timers[0].delay).toBe(100);
});

for (const selectedPlayerStillActive of [false, true]) {
  test(`Medical reload preserves memory-only view choices while replacing clinical data (player active: ${selectedPlayerStillActive})`, () => {
    let medical = { selectedDate: "2026-10-05", selectedPlayerId: "selected",
      records: [{ id: "record", participation: 25 }] };
    const service = createCentralAppStateReloadService({
      getCurrentPlatformUser: () => ({ id: "actor" }),
      getMedicalState: () => medical,
      readMedicalState: () => ({ selectedDate: "2026-10-07", selectedPlayerId: "fallback",
        players: [{ id: "selected", archivedAt: selectedPlayerStillActive ? "" : "2026-10-06" }, { id: "fallback" }],
        records: [{ id: "record", participation: 50 }] }),
      setMedicalState: value => { medical = value; },
    });
    service.reloadCentralizedAppStateFromStorage();
    expect(medical.selectedDate).toBe("2026-10-05");
    expect(medical.selectedPlayerId).toBe(selectedPlayerStillActive ? "selected" : "fallback");
    expect(medical.records).toEqual([{ id: "record", participation: 50 }]);
  });
}
for (const previous of [null, { selectedDate: "invalid", selectedPlayerId: "missing" }]) {
  test(`Medical reload keeps verified defaults without a valid prior view (${previous ? "invalid" : "cold"})`, () => {
    let result;
    const verified = { selectedDate: "2026-10-07", selectedPlayerId: "fallback", players: [{ id: "fallback" }], records: [] };
    const service = createCentralAppStateReloadService({
      getCurrentPlatformUser: () => ({ id: "actor" }), getMedicalState: () => previous,
      readMedicalState: () => ({ ...verified }), setMedicalState: value => { result = value; },
    });
    service.reloadCentralizedAppStateFromStorage();
    expect(result).toEqual(verified);
  });
}
