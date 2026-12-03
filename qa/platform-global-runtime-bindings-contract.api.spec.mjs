import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { bindPlatformGlobalRuntimeEvents } from "../src/core/platform-global-runtime-bindings.mjs";

function readProjectFile(relativePath) {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
}

function createEventHub(extra = {}) {
  const listeners = {};
  return {
    ...extra,
    listeners,
    addEventListener(type, handler) {
      listeners[type] ||= [];
      listeners[type].push(handler);
    },
    dispatch(type, event = {}) {
      for (const handler of listeners[type] || []) handler(event);
    },
  };
}

test("platform global runtime bindings own lifecycle events outside app-runtime", () => {
  const appSource = readProjectFile("app-runtime.js");
  const moduleSource = readProjectFile("src/core/platform-global-runtime-bindings.mjs");
  const packageJson = JSON.parse(readProjectFile("package.json"));

  expect(appSource).toContain("bindPlatformGlobalRuntimeEvents({");
  expect(appSource).not.toContain('win.addEventListener("platform:user-change"');
  expect(appSource).not.toContain('win.addEventListener("footballscience:central-state-ready"');
  expect(appSource).not.toContain('win.addEventListener("storage"');
  expect(appSource).not.toContain('document.addEventListener("visibilitychange"');
  expect(appSource).not.toContain("workspaceModuleRuntimeController.bindWorkspaceModuleEvents();");

  expect(moduleSource).toContain('win.addEventListener("platform:user-change"');
  expect(moduleSource).toContain('win.addEventListener("footballscience:central-state-ready"');
  expect(moduleSource).toContain('win.addEventListener("storage"');
  expect(moduleSource).toContain('documentRef.addEventListener("visibilitychange"');
  expect(moduleSource).not.toMatch(/data-dashboard-chat-form|data-dashboard-chat-input|createDashboardMessageWithApi/);
  expect(packageJson.scripts.check).toContain("src/core/platform-global-runtime-bindings.mjs");
  expect(packageJson.scripts["qa:contracts"]).toContain("qa/platform-global-runtime-bindings-contract.api.spec.mjs");
});

test("platform global runtime bindings preserve boot, escape, and storage behavior", () => {
  const calls = [];
  let hubState = { activeWorkspaceId: "medical-team" };
  let playerProfilesState = null;
  let medicalPlayerModalOpen = true;
  let medicalPlayerModalTab = "availability";
  const documentRef = createEventHub({
    visibilityState: "visible",
    querySelectorAll: () => [],
  });
  const win = createEventHub({
    setTimeout: (handler) => {
      handler();
      return 1;
    },
  });

  bindPlatformGlobalRuntimeEvents({
    documentRef,
    win,
    ui: { profileMenuButton: { focus: () => calls.push("profile-focus") }, profileMenu: true },
    workspaceModuleRuntimeController: { bindWorkspaceModuleEvents: () => calls.push("bind-workspaces") },
    isSimulatorIntroActive: () => true,
    isEditableKeyboardTarget: () => false,
    launchGameSimulatorFromIntro: () => calls.push("launch-simulator"),
    isProfileMenuOpen: () => true,
    setProfileMenuOpen: (isOpen) => calls.push(`profile-menu:${isOpen}`),
    getMedicalPlayerModalOpen: () => medicalPlayerModalOpen,
    setMedicalPlayerModalOpen: (isOpen) => {
      medicalPlayerModalOpen = isOpen;
      calls.push(`medical-modal:${isOpen}`);
    },
    setMedicalPlayerModalTab: (tab) => {
      medicalPlayerModalTab = tab;
      calls.push(`medical-tab:${tab}`);
    },
    renderMedicalTeamWorkspace: () => calls.push("render-medical"),
    getPlayerProfileModalOpen: () => false,
    getPlayerProfileNewPlayerModalOpen: () => false,
    getPeriodizationOverlayState: () => ({ open: false }),
    hasActiveMetricTooltip: () => false,
    getCurrentPlatformUser: () => ({ id: "coach-1" }),
    startDashboardPresenceRuntime: () => calls.push("presence-start"),
    stopDashboardPresenceRuntime: () => calls.push("presence-stop"),
    getCentralStateBridge: () => ({ isHydrated: () => true }),
    reloadCentralizedAppStateFromStorage: () => calls.push("reload-central"),
    getHubState: () => hubState,
    renderWorkspaceChrome: () => calls.push("render-workspace-chrome"),
    scheduleDashboardLoginPopups: () => calls.push("login-popups"),
    getDataSafetyRuntimeStatus: () => ({ lastError: "x" }),
    retryCentral: () => calls.push("retry-central"),
    flushCentralStateWrites: () => calls.push("flush-central"),
    refreshDashboardPresence: () => calls.push("presence-refresh"),
    requestCentralizedAppStateReload: () => calls.push("request-reload"),
    refreshDataSafetyStatus: () => calls.push("data-safety"),
    flushDeferredCentralizedAppStateReload: () => calls.push("flush-deferred"),
    markDashboardPresenceActivity: () => calls.push("activity"),
    pushDashboardPresence: (status) => calls.push(`push:${status}`),
    queueDashboardChatCurrentViewRefresh: () => calls.push("chat-refresh"),
    refreshCentralStateFromSource: (source) => calls.push(`central-source:${source}`),
    pauseDashboardPresenceRuntime: () => calls.push("presence-pause"),
    renderDashboardChatWidget: () => calls.push("render-chat"),
    centralAppStateReloadService: { startCentralStateRefreshTimer: () => calls.push("central-timer") },
    isDataSafetyProtectedStorageKey: (key) => key === "set-pieces",
    setPiecesRoomStorageKey: "set-pieces",
    reloadSetPiecesRoomFromStorage: () => calls.push("reload-set-pieces"),
    dashboardTaskStorageKey: "tasks",
    dashboardNotificationSeenStorageKey: "seen",
    playerProfilesStorageKey: "profiles",
    scoutingStorageKey: "scouting",
    transferRoomStorageKey: "transfer",
    setPlayerProfilesState: (nextState) => {
      playerProfilesState = nextState;
      calls.push("set-profiles");
    },
    readPlayerProfilesState: () => ({ players: [{ id: "p1" }] }),
    syncTransferRoomLinkedState: () => calls.push("sync-transfer"),
    renderPlayerProfilesWorkspace: () => calls.push("render-profiles"),
    setScoutingState: () => calls.push("set-scouting"),
    readScoutingState: () => ({}),
    getScoutingState: () => ({}),
    preserveScoutingTransientUiState: (nextState) => nextState,
    setTransferRoomState: () => calls.push("set-transfer"),
    readTransferRoomState: () => ({}),
    renderTransferRoomWorkspace: () => calls.push("render-transfer"),
    markDashboardHomeSeenForCurrentUser: () => calls.push("home-seen"),
    renderDashboardCards: () => calls.push("render-home"),
    initializeWorkspaceHub: () => calls.push("init-hub"),
  });

  expect(calls).toEqual(expect.arrayContaining(["bind-workspaces", "central-timer", "data-safety", "init-hub", "presence-start"]));

  const beforePartial = calls.length;
  win.dispatch("footballscience:central-state-partial", { detail: { readKeys: ["medical"] } });
  expect(calls.slice(beforePartial)).toEqual(["request-reload", "data-safety"]);

  let prevented = false;
  documentRef.dispatch("keydown", {
    key: "Enter",
    target: {},
    preventDefault: () => {
      prevented = true;
    },
  });
  expect(prevented).toBe(true);
  expect(calls).toContain("launch-simulator");

  documentRef.dispatch("keydown", { key: "Escape", target: {} });
  expect(medicalPlayerModalOpen).toBe(false);
  expect(medicalPlayerModalTab).toBe("availability");
  expect(calls).toEqual(expect.arrayContaining(["profile-menu:false", "profile-focus", "render-medical"]));

  win.dispatch("platform:user-change", {});
  expect(calls).toEqual(expect.arrayContaining(["presence-start", "reload-central"]));
  expect(calls).not.toContain("login-popups");

  win.dispatch("storage", { key: "profiles" });
  expect(playerProfilesState).toEqual({ players: [{ id: "p1" }] });
  expect(calls).toContain("render-medical");

  win.dispatch("storage", { key: "set-pieces", newValue: '{"plays":[]}' });
  expect(calls).toContain("reload-set-pieces");

  hubState = { activeWorkspaceId: "home" };
  win.dispatch("storage", { key: "tasks" });
  expect(calls).toEqual(expect.arrayContaining(["home-seen", "render-home"]));
});

test("platform global runtime bindings reconcile state when central hydration finished before binding", () => {
  const calls = [];
  const documentRef = createEventHub({
    visibilityState: "visible",
    querySelectorAll: () => [],
  });
  const win = createEventHub({
    setInterval: () => 1,
    setTimeout: () => 1,
  });

  bindPlatformGlobalRuntimeEvents({
    documentRef,
    win,
    getCurrentPlatformUser: () => ({ id: "coach-1" }),
    getCentralStateBridge: () => ({ isHydrated: () => true }),
    getHubState: () => ({ activeWorkspaceId: "session-planner" }),
    flushCentralStateWrites: () => calls.push("flush-central"),
    initializeWorkspaceHub: () => calls.push("initialize-workspace"),
    requestCentralizedAppStateReload: () => calls.push("request-reload"),
    retryCentral: () => calls.push("retry-central"),
  });

  expect(calls).toEqual(expect.arrayContaining([
    "initialize-workspace",
    "retry-central",
    "flush-central",
    "request-reload",
  ]));
  expect(calls.indexOf("retry-central")).toBeGreaterThan(calls.indexOf("initialize-workspace"));
  expect(calls.indexOf("flush-central")).toBeGreaterThan(calls.indexOf("retry-central"));
  expect(calls.indexOf("request-reload")).toBeGreaterThan(calls.indexOf("initialize-workspace"));
});

test("reconnect reads first and partial events only resume verified Sessions", () => {
  const win = createEventHub({ setTimeout: () => 1, setInterval: () => 1 });
  const documentRef = createEventHub({ querySelectorAll: () => [] });
  const calls = [], key = "football-session-planner-v3";
  const statusRefreshes = [];
  let ready = false;
  bindPlatformGlobalRuntimeEvents({ win, documentRef,
    getCentralStateBridge: () => ({ isHydrated: () => false, isKeyHydrated: k => ready && k === key }),
    refreshCentralStateFromSource: (...args) => calls.push(["read", ...args]),
    refreshDataSafetyStatus: () => statusRefreshes.push(calls.length),
    retryCentral: options => calls.push(["retry", options]),
  });
  const initialRefreshes = statusRefreshes.length;
  win.dispatch("offline");
  expect(calls).toEqual([]);
  win.dispatch("online");
  expect(calls).toEqual([["read", "online", { force: true }]]);
  expect(statusRefreshes.slice(initialRefreshes)).toEqual([0, 1]);
  win.dispatch("footballscience:central-state-partial", { detail: { readKeys: [key] } });
  expect(calls).toHaveLength(1);
  ready = true;
  win.dispatch("footballscience:central-state-partial", { detail: { readKeys: ["football-medical-team-v1"] } });
  expect(calls).toHaveLength(1);
  win.dispatch("footballscience:central-state-partial", { detail: { readKeys: [key] } });
  expect(calls[1]).toEqual(["retry", { readKeys: [key] }]);
});
