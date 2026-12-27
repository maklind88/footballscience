import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { bindPlatformGlobalRuntimeEvents } from "../src/core/platform-global-runtime-bindings.mjs";
import { createCentralAppStateReloadService } from "../src/core/central-app-state-reload-service.mjs";
import { defaultHubState } from "../src/core/workspace-defaults.mjs";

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

test("popup refresh protection covers same-scope notifications but never a change of access", () => {
  const calls = [];
  let scope = "team-one", active = true, hydrated = true, role = "medical";
  const win = createEventHub({ footballScienceOverlayStability: { hasActiveOverlay: () => active } });
  const documentRef = createEventHub({ querySelectorAll: () => [] });
  bindPlatformGlobalRuntimeEvents({
    win, documentRef, getCurrentPlatformUser: () => ({ id: "staff", role }),
    getHubState: () => ({ activeWorkspaceId: "medical-team" }),
    getCentralStateBridge: () => ({ isHydrated: () => hydrated, getReadScope: () => scope }),
    renderWorkspaceChrome: () => calls.push("chrome"),
    playerProfilesStorageKey: "players",
    requestCentralizedAppStateReload: () => calls.push("request"),
    setCentralizedAppStateReloadPending: () => calls.push("pending"),
    reloadCentralizedAppStateFromStorage: () => calls.push("reload"),
    flushDeferredCentralizedAppStateReload: () => calls.push("flush"),
    renderMedicalTeamWorkspace: () => calls.push("render"),
  });
  calls.length = 0;
  win.dispatch("platform:user-change");
  win.dispatch("storage", { key: "players" });
  expect(calls.splice(0)).toEqual(["request", "pending"]);
  hydrated = false;
  win.dispatch("platform:user-change");
  expect(calls).toEqual([]);
  role = "coach";
  win.dispatch("platform:user-change");
  expect(calls.splice(0)).toEqual(["chrome"]);
  hydrated = true;
  scope = "team-two";
  win.dispatch("platform:user-change");
  expect(calls.splice(0)).toEqual(["reload"]);
  active = false;
  documentRef.dispatch("close");
  win.dispatch("storage", { key: "players" });
  expect(calls).toEqual(["flush", "render"]);
});

test("same-scope events coalesce while editing in every workspace; changes of access bypass the guard", () => {
  const workspaces = new Set([...defaultHubState.workspaces.map(item => item.id), "season-review", "game-simulator", "lift"]);
  for (const activeWorkspaceId of workspaces) {
    const user = { id: "account", role: "admin", teamId: "one", status: "active" };
    let busy = true, renders = 0;
    const render = () => { renders++; };
    const win = createEventHub({ footballScienceOverlayStability: { hasActiveWork: () => busy } });
    const documentRef = createEventHub({ querySelectorAll: () => [] });
    const deps = {
      win, documentRef, getCurrentPlatformUser: () => user, getHubState: () => ({ activeWorkspaceId }),
      getCentralStateBridge: () => ({ isHydrated: () => true, getReadScope: () => "account" }),
      renderWorkspaceChrome: render, renderDashboardCards: render, renderPlayerProfilesWorkspace: render,
      renderMedicalTeamWorkspace: render, renderScoutingWorkspace: render, renderTransferRoomWorkspace: render,
      syncTransferRoomLinkedState: render, reloadSetPiecesRoomFromStorage: render,
      playerProfilesStorageKey: "players", scoutingStorageKey: "scouting", transferRoomStorageKey: "transfer",
      setPiecesRoomStorageKey: "pieces", dashboardTaskStorageKey: "tasks",
      isDataSafetyProtectedStorageKey: key => key === "pieces",
    };
    const service = createCentralAppStateReloadService(deps);
    bindPlatformGlobalRuntimeEvents({ ...deps, ...service });
    renders = 0;
    win.dispatch("platform:user-change");
    win.dispatch("footballscience:central-state-partial");
    const keys = { home: "tasks", "medical-team": "players", "player-profiles": "players",
      scouting: "scouting", "transfer-room": "transfer", "set-pieces-room": "pieces" };
    if (keys[activeWorkspaceId]) win.dispatch("storage", { key: keys[activeWorkspaceId], newValue: "{}" });
    documentRef.dispatch("close");
    expect(renders, activeWorkspaceId).toBe(0);
    expect(service.isCentralizedAppStateReloadPending()).toBe(true);
    busy = false;
    documentRef.dispatch("close");
    documentRef.dispatch("close");
    expect(renders, activeWorkspaceId).toBe(activeWorkspaceId === "set-pieces-room" ? 2 : 1);
    expect(service.isCentralizedAppStateReloadPending()).toBe(false);
    busy = true;
    renders = 0;
    user.teamId = "two";
    win.dispatch("platform:user-change");
    expect(renders, activeWorkspaceId).toBeGreaterThan(0);
  }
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

test("only the freshly rendered Home or IDP shell can reuse its first unhydrated render", () => {
  for (const change of ["same", "user", "scope", "workspace", "hydrated", "refresh", "other", "missing", "preview", "logout"]) {
    const win = createEventHub({ platformAuthStore: { canPreviewWorkspaces: () => state.preview } });
    const state = { activeWorkspaceId: change === "other" ? "medical-team" : "home",
      user: { id: "coach" }, scope: change === "missing" ? "" : "team", hydrated: false, preview: false };
    const calls = [];
    bindPlatformGlobalRuntimeEvents({
      win, documentRef: createEventHub({ querySelectorAll: () => [] }),
      getCurrentPlatformUser: () => state.user, getHubState: () => state,
      getCentralStateBridge: () => ({ getReadScope: () => state.scope, isHydrated: () => state.hydrated }),
      initializeWorkspaceHub: () => calls.push("initialize"),
      syncAccountMenu: () => calls.push("account"),
      reloadCentralizedAppStateFromStorage: () => calls.push("reload"),
      renderWorkspaceChrome: () => calls.push("render"),
    });
    if (change === "user") state.user = { id: "coach" };
    if (change === "logout") state.user = null;
    if (change === "scope") state.scope = "team-2";
    if (change === "workspace") state.activeWorkspaceId = "idp";
    if (change === "hydrated") state.hydrated = true;
    if (change === "preview") state.preview = true;
    const event = { detail: { user: state.user, initialShell: change !== "refresh" } };
    win.dispatch("platform:user-change", event);
    expect(calls.slice(0, 2), change).toEqual(["initialize", "account"]);
    expect(calls.slice(2), change).toEqual(change === "same" ? [] : [change === "hydrated" ? "reload" : "render"]);
    if (change === "same") {
      win.dispatch("platform:user-change", event);
      expect(calls.slice(2)).toEqual(["account", "render"]);
    }
  }
});

function idpStartup({ hydrated = false, overview = true } = {}) {
  const calls = [];
  const frames = new Map(), timers = new Map();
  const state = { activeWorkspaceId: "idp", scope: "coach:team", loading: true, user: { id: "coach" }, preview: false };
  let id = 0;
  const win = createEventHub({
    platformAuthStore: { canPreviewWorkspaces: () => state.preview },
    requestAnimationFrame: fn => frames.set(++id, fn) && id,
    cancelAnimationFrame: key => frames.delete(key),
    setTimeout: (fn, ms) => timers.set(++id, { fn, ms }) && id,
    clearTimeout: key => timers.delete(key),
  });
  bindPlatformGlobalRuntimeEvents({
    win, documentRef: createEventHub({ querySelectorAll: () => [] }),
    getHubState: () => state, getCurrentPlatformUser: () => state.user,
    getCentralStateBridge: () => ({ getReadScope: () => state.scope, isHydrated: () => hydrated }),
    ui: { idpWorkspace: { querySelector: selector => ({
      ".idp-shell.is-overview-mode": overview, ".idp-notice.is-loading": state.loading,
    })[selector] } },
    retryCentral: () => calls.push("retry"),
    flushCentralStateWrites: () => calls.push("flush"),
    requestCentralizedAppStateReload: () => calls.push("rebuild"),
    reloadCentralizedAppStateFromStorage: () => calls.push("direct"),
    syncAccountMenu: () => calls.push("account"),
  });
  const frame = () => {
    const queued = [...frames.values()];
    frames.clear();
    queued.forEach(fn => fn());
  };
  const ready = () => win.dispatch("footballscience:central-state-ready");
  return { win, state, calls, timers, frames, frame, ready };
}

test("IDP lets the list paint before the first rebuild and never delays writes or later refreshes", () => {
  for (const hydrated of [false, true]) {
    const h = idpStartup({ hydrated });
    if (!hydrated) h.ready();
    expect(h.calls).toEqual(["retry", "flush"]);
    h.ready();
    h.frame();
    h.state.loading = false;
    h.frame();
    expect(h.calls).toEqual(["retry", "flush", "retry", "flush"]);
    h.frame();
    expect(h.calls.filter(x => x === "rebuild")).toHaveLength(1);
    expect(h.timers.size + h.frames.size).toBe(0);
    h.ready();
    expect(h.calls.slice(-3)).toEqual(["retry", "flush", "rebuild"]);
  }
});

test("only repeated profile notifications for the same authorization share a pending IDP rebuild", () => {
  for (const change of ["same", "account", "team", "paused", "player", "preview", "logout"]) {
    const h = idpStartup({ hydrated: true });
    h.win.dispatch("platform:user-change");
    expect(h.calls).toEqual(["retry", "flush", "account"]);
    if (change === "account") h.state.user.id = "other";
    if (change === "team") h.state.scope = "coach:other-team";
    if (change === "paused") h.state.user.status = "paused";
    if (change === "player") h.state.user.playerOnly = true;
    if (change === "preview") h.state.preview = true;
    if (change === "logout") h.state.user = null;
    h.win.dispatch("platform:user-change");
    expect(h.calls.filter(x => x === "account")).toHaveLength(2);
    expect(h.calls.filter(x => x === "direct"), change).toHaveLength(["same", "logout"].includes(change) ? 0 : 1);
    h.state.loading = false;
    h.frame();
    h.frame();
    expect(h.calls.filter(x => x === "rebuild"), change).toHaveLength(change === "same" ? 1 : 0);
    expect(h.frames.size + h.timers.size).toBe(0);
  }
});

test("startup cannot strand a rebuild or apply a previous account's delayed callback", () => {
  for (const reason of ["timeout", "switch", "partial", "user", "scope", "import"]) {
    const h = idpStartup({ overview: reason !== "import" });
    h.ready();
    if (reason === "timeout") {
      const [timer] = h.timers.values();
      expect(timer.ms).toBe(1000);
      timer.fn();
    }
    if (reason === "switch") h.state.activeWorkspaceId = "session-planner";
    if (reason === "partial") h.win.dispatch("footballscience:central-state-partial");
    if (reason === "user") h.win.dispatch("platform:user-change");
    if (reason === "scope") { h.state.scope = "coach:other-team"; h.state.loading = false; }
    h.frame();
    h.frame();
    expect(h.calls.filter(x => x === "rebuild"), reason).toHaveLength(["scope", "user"].includes(reason) ? 0 : 1);
    expect(h.frames.size + h.timers.size, reason).toBe(0);
  }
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
