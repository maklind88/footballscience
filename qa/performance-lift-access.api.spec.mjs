import { expect, test } from "@playwright/test";
import { createWorkspaceAccessRuntimeService } from "../src/core/workspace-access-runtime-service.mjs";
import { defaultWorkspaceAccess, defaultWorkspaceEditAccess } from "../src/core/app-runtime-constants.mjs";
import { defaultHubState } from "../src/core/workspace-defaults.mjs";

function fixture(role) {
  const user = { id: "staff", role, status: "active" };
  const state = structuredClone(defaultHubState);
  const storage = () => {
    const values = new Map();
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  };
  const window = {
    location: new URL("https://example.test/?workspace=lift&performancePlayer=19"),
    platformAuthStore: { canPreviewWorkspaces: actor => actor?.id === "owner" },
    localStorage: storage(),
    sessionStorage: storage(),
  };
  const service = createWorkspaceAccessRuntimeService({
    window, defaultHubState, defaultWorkspaceAccess, defaultWorkspaceEditAccess,
    workspaceHubStorageKey: "hub", workspaceLastActiveStorageKey: "last",
    getCurrentPlatformUser: () => user, getHubState: () => state,
  });
  return { user, state, window, service };
}

test("Lift uses the Performance container without unlocking the owner preview or shared workspace edits", () => {
  for (const role of ["performance", "admin", "team-admin", "club-admin"]) {
    const { service, state } = fixture(role);
    expect(service.getSafeWorkspaceId(service.getWorkspaceIdFromUrl())).toBe("lift");
    expect(service.getWorkspaceById("lift")).toMatchObject({ id: "lift", title: "Lift" });
    expect(service.getWorkspaceViewId("lift")).toBe("performance-room");
    state.activeWorkspaceId = "lift";
    expect(service.repairWorkspaceState().activeWorkspaceId).toBe("lift");
    expect(service.canCurrentUserEditWorkspace("lift")).toBe(false);
    expect(service.getSafeWorkspaceId("performance-room")).toBeNull();
    expect(service.getWorkspaceById("performance-room")).toBeNull();
    expect(service.getWorkspaceViewId("performance-room")).toBe("home");
  }
});

test("Lift cannot be opened by a role override or retained after staff access is lost", () => {
  for (const change of [{ role: "coach" }, { role: "medical" }, { role: "analyst" }, { role: "guest" },
    { role: "scout" }, { status: "paused" }, { id: "" }, { playerOnly: true }]) {
    const { user, state, service } = fixture("performance");
    state.activeWorkspaceId = service.getSafeWorkspaceId("lift");
    state.workspaceAccess = { lift: { view: [change.role || "performance"], edit: [change.role || "performance"] } };
    Object.assign(user, change);
    expect(service.getSafeWorkspaceId("lift")).toBeNull();
    expect(service.getWorkspaceById("lift")).toBeNull();
    expect(service.getWorkspaceViewId("lift")).toBe("home");
    expect(service.canCurrentUserEditWorkspace("lift")).toBe(false);
    expect(service.repairWorkspaceState().activeWorkspaceId).toBe("home");
    expect(state.workspaceAccess).not.toHaveProperty("lift");
  }
  const { user, window, service } = fixture("admin");
  user.id = "owner";
  expect(service.getSafeWorkspaceId("performance-room")).toBe("performance-room");
  window.platformAuthStore.isDevMode = () => true;
  expect(service.getSafeWorkspaceId("lift")).toBeNull();
});

test("only explicit staff Lift links can fall back to the standalone route", () => {
  for (const role of ["performance", "admin", "team-admin", "club-admin", "coach", "guest"]) {
    const { window, service, user } = fixture(role);
    window.location.search = "?workspace=performance-room&performancePlan=lift";
    const resolve = () => service.getSafeWorkspaceId(service.getWorkspaceIdFromUrl());
    expect(resolve()).toBe(["coach", "guest"].includes(role) ? null : "lift");
    window.location.search = "?workspace=performance-room&performancePlan=team-week";
    expect(resolve()).toBeNull();
    window.location.search = "?workspace=performance-room&performancePlan=lift";
    user.playerOnly = true;
    expect(resolve()).toBeNull();
    if (role === "admin") {
      user.playerOnly = false;
      user.id = "owner";
      expect(resolve()).toBe("performance-room");
    }
  }
});

test("Lift has no saved hub record or role configuration and preserves the previous workspace", () => {
  const { service, window, state } = fixture("performance");
  service.rememberActiveWorkspaceId("player-profiles");
  state.activeWorkspaceId = "lift";
  service.repairWorkspaceState();
  service.rememberActiveWorkspaceId("lift");
  service.writeWorkspaceHubState();
  expect(service.getAccessibleWorkspacePool().map(workspace => workspace.id)).not.toContain("lift");
  expect(window.localStorage.getItem("hub")).not.toContain('"lift"');
  expect(window.localStorage.getItem("last")).toBe("player-profiles");
  expect(window.sessionStorage.getItem("last")).toBe("player-profiles");
});
