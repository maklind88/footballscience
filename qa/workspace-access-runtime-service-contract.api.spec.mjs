import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkspaceAccessRuntimeService } from "../src/core/workspace-access-runtime-service.mjs";
import { platformSidebarMoreOrder } from "../src/core/workspace-defaults.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appRuntimeSource = fs.readFileSync(path.join(repoRoot, "app-runtime.js"), "utf8");
const platformRuntimeAccessorsSource = fs.readFileSync(path.join(repoRoot, "src/core/platform-runtime-accessors.mjs"), "utf8");
const platformRuntimeServicesComposerSource = fs.readFileSync(path.join(repoRoot, "src/core/platform-runtime-services-composer.mjs"), "utf8");
const serviceSource = fs.readFileSync(path.join(repoRoot, "src/core/workspace-access-runtime-service.mjs"), "utf8");

const defaultHubState = {
  activeWorkspaceId: "home",
  profile: {},
  workspaces: [
    { id: "home", kind: "dashboard", title: "Home" },
    { id: "schedule", kind: "schedule", title: "Schedule" },
    { id: "admin", kind: "admin", title: "Admin", requiresAdmin: true },
    { id: "transfer-room", kind: "transfer-room", title: "Transfers" },
    { id: "session-planner", kind: "session", title: "Sessions", status: "Ready" },
    { id: "player-profiles", kind: "player-profiles", title: "Squad Room", meta: "Squad", description: "Players", status: "Ready" },
  ],
  workspaceAccess: {},
};

function createMemoryWindow(url = "https://footballscience.xyz/?workspace=schedule") {
  const localStore = new Map();
  const sessionStore = new Map();
  const storageApi = (store) => ({
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
  });
  return {
    location: new URL(url),
    localStorage: storageApi(localStore),
    sessionStorage: storageApi(sessionStore),
  };
}

function createService(overrides = {}) {
  const state = {
    hubState: {
      ...defaultHubState,
      workspaces: defaultHubState.workspaces.map((workspace) => ({ ...workspace })),
      workspaceAccess: { ...defaultHubState.workspaceAccess },
    },
  };
  const win = createMemoryWindow(overrides.url);
  win.platformAuthStore = { canPreviewWorkspaces: (user) => user?.id === "preview-owner" };
  const service = createWorkspaceAccessRuntimeService({
    window: win,
    defaultHubState,
    defaultWorkspaceAccess: {
      home: ["admin", "coach", "guest"],
      schedule: ["admin", "coach", "guest"],
      admin: ["admin", "club-admin", "team-admin"],
      "transfer-room": ["admin", "scout"],
      "session-planner": ["admin", "coach"],
      "player-profiles": ["admin", "coach"],
    },
    defaultWorkspaceEditAccess: {
      schedule: ["admin", "coach"],
      "session-planner": ["admin", "coach"],
      "player-profiles": ["admin", "coach"],
      "transfer-room": ["admin", "scout"],
    },
    requiredWorkspaceAccess: {
      admin: { view: ["admin"], edit: ["admin"] },
    },
    defaultRoles: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"],
    workspaceHubStorageKey: "workspace-hub-test",
    workspaceLastActiveStorageKey: "workspace-last-test",
    defaultActiveWorkspaceId: "home",
    getHubState: () => state.hubState,
    getCurrentPlatformUser: () => overrides.currentUser ?? { id: "coach-1", role: "coach" },
    normalizePlatformRole: (role, fallback = "guest") => String(role || fallback).trim().toLowerCase(),
    isPlatformManagementUser: (user = {}) => ["admin", "club-admin", "team-admin"].includes(String(user.role || "").toLowerCase()),
    isPlatformStaffUser: (user = {}) => !["guest", ""].includes(String(user.role || "").toLowerCase()),
    canUserAccessTransferRoom: overrides.canUserAccessTransferRoom ?? ((user = {}) => ["admin", "scout"].includes(user.role)),
    canUserEditTransferRoom: overrides.canUserEditTransferRoom ?? ((user = {}) => ["admin", "scout"].includes(user.role)),
    logEvent: () => {},
  });
  return { service, state, win };
}

test("Workspace access runtime owns access and hub-state bodies outside app-runtime", () => {
  expect(appRuntimeSource).toContain("createPlatformAppRuntimeServices({");
  expect(appRuntimeSource).not.toContain("createWorkspaceAccessRuntimeService({");
  expect(platformRuntimeServicesComposerSource).toContain("createWorkspaceAccessRuntimeService({");
  expect(appRuntimeSource).toContain("platform-runtime-accessors.mjs");
  expect(appRuntimeSource).toContain("workspaceAccessRuntimeService,");
  expect(platformRuntimeAccessorsSource).toContain('callAccessorSource("workspaceAccessRuntimeService", "canUserAccessWorkspace"');
  expect(platformRuntimeAccessorsSource).toContain('callAccessorSource("workspaceAccessRuntimeService", "readWorkspaceHubState"');
  expect(appRuntimeSource).not.toContain("function canUserAccessWorkspace(\nworkspace,");
  expect(appRuntimeSource).not.toContain("function readWorkspaceHubState() {\ntry {");
  expect(appRuntimeSource).not.toContain("function canUserAccessWorkspace(...args)");
  expect(appRuntimeSource).not.toContain("function readWorkspaceHubState(...args)");

  expect(serviceSource).toContain("createWorkspaceHubStateHelpers({");
  expect(serviceSource).toContain("function canUserAccessWorkspace(");
  expect(serviceSource).toContain("function repairWorkspaceState(");
  expect(serviceSource).toContain("function readWorkspaceHubState()");
});

test("Workspace access runtime preserves view and edit permission behavior", () => {
  const { service } = createService();
  const schedule = service.getWorkspaceByIdFromPool("schedule");
  const admin = service.getWorkspaceByIdFromPool("admin");
  const transferRoom = service.getWorkspaceByIdFromPool("transfer-room");

  expect(service.canUserAccessWorkspace(schedule, { role: "guest" })).toBe(true);
  expect(service.canUserEditWorkspace("schedule", { role: "guest" })).toBe(false);
  expect(service.canUserEditWorkspace("schedule", { role: "coach" })).toBe(true);
  expect(service.canUserAccessWorkspace(admin, { role: "club-admin" })).toBe(false);
  expect(service.canUserAccessWorkspace(admin, { id: "another-admin", role: "admin" })).toBe(false);
  expect(service.canUserAccessWorkspace(transferRoom, { role: "scout" })).toBe(false);
  expect(service.canUserEditWorkspace("transfer-room", { role: "scout" })).toBe(false);
  const owner = { id: "preview-owner", role: "admin", status: "active" };
  for (const id of platformSidebarMoreOrder) {
    expect(service.canUserAccessWorkspace({ id }, owner)).toBe(true);
    expect(service.canUserEditWorkspace(id, owner)).toBe(id !== "performance-room");
  }
  expect(service.getWorkspaceByIdFromPool("leaderboard")).toBeNull();
  expect(service.canUserEditWorkspace("leaderboard", { role: "coach" })).toBe(false);
});

test("Personal settings affect navigation and editing for the reviewed account and role only", () => {
  const user = { role: "coach", id: "ce828121-486e-49d8-a91a-a178bea39163", status: "active" };
  const { service, state, win } = createService({ currentUser: user });
  const rule = { role: "coach", level: "none" };
  const schedule = service.getWorkspaceByIdFromPool("schedule");
  state.hubState.workspaceAccess = {
    schedule: { view: ["coach", "guest"], edit: ["coach"], people: { [user.id]: rule } },
    "session-planner": { view: ["coach"], edit: ["coach"], people: { [user.id]: rule } },
  };
  expect(service.getSafeWorkspaceId("schedule")).not.toBe("schedule");
  expect(service.canUserEditWorkspace("schedule", user)).toBe(false);
  expect(service.canUserAccessWorkspace(schedule, { ...user, role: "guest" })).toBe(true);
  expect(service.canUserEditWorkspace("schedule", { ...user, id: "ce828121-486e-49d8-a91a-a178bea39164" })).toBe(true);
  expect(service.canUserEditWorkspace("session-planner", user)).toBe(true);
  rule.level = "view";
  expect(service.getSafeWorkspaceId("schedule")).toBe("schedule");
  expect(service.canUserEditWorkspace("schedule", user)).toBe(false);
  state.hubState.workspaceAccess.schedule.edit = [];
  rule.level = "edit";
  expect(service.canUserEditWorkspace("schedule", user)).toBe(true);
  expect(service.canUserEditWorkspace("schedule", { ...user, playerOnly: true })).toBe(false);
  expect(service.canUserEditWorkspace("schedule", { ...user, status: "paused" })).toBe(false);
  expect(service.writeWorkspaceHubState()).toBe(true);
  expect(service.readWorkspaceHubState().workspaceAccess.schedule.people[user.id]).toEqual(rule);
  win.localStorage.setItem = () => { throw new Error("full"); };
  expect(service.writeWorkspaceHubState()).toBe(false);
});

test("Workspace access runtime normalizes access once per pool query", () => {
  const { service, state } = createService();
  let accessEntryReads = 0;
  const configuredAccess = Object.fromEntries(
    defaultHubState.workspaces.map((workspace) => [workspace.id, { view: ["coach"], edit: ["coach"] }])
  );
  state.hubState.workspaceAccess = new Proxy(configuredAccess, {
    get(target, property, receiver) {
      if (typeof property === "string" && Object.hasOwn(target, property)) {
        accessEntryReads += 1;
      }
      return Reflect.get(target, property, receiver);
    },
  });

  const accessibleWorkspaceIds = service.getAccessibleWorkspacePool().map((workspace) => workspace.id);
  expect(accessibleWorkspaceIds).toContain("player-profiles");
  expect(accessibleWorkspaceIds).not.toContain("leaderboard");
  expect(accessEntryReads).toBe(defaultHubState.workspaces.length);
});

test("Workspace access runtime repairs inaccessible state and preserves default workspace definitions", () => {
  const { service } = createService({ currentUser: { id: "guest-1", role: "guest" } });
  const repaired = service.repairWorkspaceState({
    activeWorkspaceId: "leaderboard",
    workspaces: [
      { id: "session-planner", kind: "custom", title: "Changed", hiddenFromNav: true },
      { id: "leaderboard", kind: "leaderboard", title: "Legacy Leaderboard" },
    ],
    workspaceAccess: {
      schedule: { view: ["guest"], edit: ["guest"] },
    },
  });

  expect(repaired.activeWorkspaceId).toBe("home");
  expect(repaired.workspaces.find((workspace) => workspace.id === "session-planner")).toMatchObject({
    kind: "session",
    status: "Ready",
  });
  expect(repaired.workspaces.find((workspace) => workspace.id === "player-profiles")).toMatchObject({
    title: "Squad Room",
    meta: "Squad",
    description: "Players",
  });
  expect(repaired.workspaces.find((workspace) => workspace.id === "leaderboard")).toBeUndefined();
  expect(repaired.workspaceAccess.schedule.view).toContain("guest");
});

test("A player brief link resolves only to the recipient view", () => {
  const { service, win } = createService({ url: "https://footballscience.xyz/?workspace=gameplan&playerBrief=1&token=signed-link" });
  expect(service.getSafeWorkspaceId("gameplan")).toBe("player-brief");
  expect(service.getWorkspaceById("gameplan")).toBeNull();
  expect(service.getWorkspaceViewId("player-brief")).toBe("gameplan");
  expect(service.canUserEditWorkspace("player-brief")).toBe(false);
  expect(service.getVisibleWorkspacePool().find(({ id }) => id === "player-brief")).toBeUndefined();
  win.location.searchParams.delete("token");
  expect(service.getSafeWorkspaceId("gameplan")).toBeNull();
  expect(service.getSafeWorkspaceId("player-brief")).toBeNull();
});

test("Workspace access runtime preserves hub storage, remembered workspace, safe id, and view mapping", () => {
  const { service, state, win } = createService();
  state.hubState.activeWorkspaceId = "schedule";
  service.writeWorkspaceHubState();

  const stored = JSON.parse(win.localStorage.getItem("workspace-hub-test"));
  expect(stored.activeWorkspaceId).toBeUndefined();
  expect(service.readWorkspaceHubState().activeWorkspaceId).toBe("home");
  expect(service.getWorkspaceIdFromUrl()).toBe("schedule");

  service.rememberActiveWorkspaceId("session-planner");
  expect(service.readRememberedWorkspaceId()).toBe("session-planner");
  expect(service.getSafeWorkspaceId("schedule")).toBe("schedule");
  expect(service.getSafeWorkspaceId("admin")).toBeNull();
  expect(service.getWorkspaceViewId("session-planner")).toBe("session-planner");
  expect(service.getWorkspaceViewId("leaderboard")).toBe("home");
  expect(service.getWorkspaceViewId("transfer-room")).toBe("home");
});

test("SDP ignores stored grants and is locked to the same verified owner for viewing and editing", () => {
  const user = { id: "ce828121-486e-49d8-a91a-a178bea39163", role: "coach", status: "active" };
  const { service, win } = createService({ currentUser: user });
  const access = { sdp: { view: ["coach"], edit: ["coach"],
    rules: { roles: { coach: "edit" }, people: { [user.id]: { role: "coach", level: "edit" } } } } };
  for (const person of [user, { ...user, role: "admin" }]) {
    expect(service.canUserAccessWorkspace({ id: "sdp" }, person, access)).toBe(false);
    expect(service.canUserEditWorkspace("sdp", person, access)).toBe(false);
  }
  const owner = { id: "preview-owner", role: "admin" };
  expect(service.canUserAccessWorkspace({ id: "sdp" }, owner, access)).toBe(true);
  win.platformAuthStore.isDevMode = () => true;
  expect(service.canUserEditWorkspace("sdp", owner, access)).toBe(false);
});

test("Season Review requires the verified owner and is absent from persisted settings and quick switches", () => {
  const currentUser = { id: "preview-owner", role: "admin" };
  const { service, state, win } = createService({ currentUser });
  const id = "season-review";
  expect(service.getSafeWorkspaceId(id)).toBe(id);
  expect(service.getWorkspaceViewId(id)).toBe(id);
  state.hubState.activeWorkspaceId = id;
  expect(service.repairWorkspaceState().activeWorkspaceId).toBe(id);
  expect(service.getAccessibleWorkspacePool().map(item => item.id)).not.toContain(id);
  service.rememberActiveWorkspaceId(id);
  expect(service.readRememberedWorkspaceId()).toBeNull();
  service.writeWorkspaceHubState();
  expect(win.localStorage.getItem("workspace-hub-test")).not.toContain(id);
  win.platformAuthStore.isDevMode = () => true;
  expect(service.getSafeWorkspaceId(id)).toBeNull();
  win.platformAuthStore.isDevMode = () => false;
  currentUser.id = "another-admin";
  state.hubState.workspaceAccess[id] = { view: ["admin"], edit: ["admin"] };
  expect(service.canUserEditWorkspace(id)).toBe(false);
  expect(service.getWorkspaceById(id)).toBeNull();
  expect(service.repairWorkspaceState().activeWorkspaceId).toBe("home");
});
