import { expect, test } from "@playwright/test";
import { defaultWorkspaceAccess, defaultWorkspaceEditAccess, requiredWorkspaceAccess } from "../src/core/app-runtime-constants.mjs";
import { platformModuleRegistry } from "../src/core/module-registry.mjs";
import { platformRoles } from "../src/core/platform-contracts.mjs";
import { createPlatformModuleReadinessMap } from "../src/core/platform-readiness-contracts.mjs";
import { createWorkspaceAccessRuntimeService } from "../src/core/workspace-access-runtime-service.mjs";
import { defaultHubState } from "../src/core/workspace-defaults.mjs";
import { createWorkspaceModuleRuntimeController } from "../src/core/workspace-module-runtime-controller.mjs";

function fixture(overrides = {}, workspaceAccess = {}) {
  const user = { id: "staff", teamId: "team", status: "active", role: "coach", ...overrides };
  const hub = {
    workspaces: defaultHubState.workspaces.filter(workspace => workspace.id !== "academy"),
    activeWorkspaceId: "academy",
    workspaceAccess,
  };
  const workspace = createWorkspaceAccessRuntimeService({
    defaultHubState, defaultWorkspaceAccess, defaultWorkspaceEditAccess, requiredWorkspaceAccess,
    getCurrentPlatformUser: () => user, getHubState: () => hub,
    window: { location: new URL("https://example.test/?workspace=academy") },
  });
  workspace.repairWorkspaceState(hub);
  return { workspace, hub };
}

test("Academy opens in existing hubs and hydrates Schedule and Squad without Medical", () => {
  const { workspace, hub } = fixture();
  expect(hub.activeWorkspaceId).toBe("academy");
  expect(workspace.getSafeWorkspaceId(workspace.getWorkspaceIdFromUrl())).toBe("academy");
  expect(workspace.getVisibleWorkspacePool().find(item => item.id === "academy")?.title).toBe("Academy");
  const reads = [];
  const controller = createWorkspaceModuleRuntimeController({
    getWorkspaceViewId: workspace.getWorkspaceViewId,
    hydrateState: {
      schedule: () => reads.push("schedule"),
      academy: () => reads.push("squad"),
      medical: () => reads.push("medical"),
      playerProfiles: () => reads.push("profiles-and-medical"),
    },
  });
  controller.hydrateWorkspaceModuleState("academy");
  expect(reads).toEqual(["schedule", "squad"]);

  const saved = hub.workspaces.find(item => item.id === "academy");
  Object.assign(saved, { title: "Old label", kind: "dashboard", hiddenFromNav: true });
  workspace.repairWorkspaceState(hub);
  expect(workspace.getWorkspaceViewId("academy")).toBe("academy");
  expect(workspace.getWorkspaceById("academy")?.title).toBe("Academy");
  expect(workspace.getVisibleWorkspacePool().some(item => item.id === "academy")).toBe(false);
});

test("Only coaches and scouts see Academy by default even on saved broad Squad settings", () => {
  const academy = platformModuleRegistry.require("academy");
  const squad = platformModuleRegistry.require("player-profiles");
  expect(academy).toMatchObject({ storageKeys: [], permissionModuleId: squad.id });
  expect(academy.viewRoles).toEqual(["coach", "scout"]);
  expect(academy.editRoles).toEqual(["coach", "scout"]);
  const readiness = createPlatformModuleReadinessMap().find(item => item.id === "academy");
  expect(readiness).toMatchObject({ scope: "team", status: "pass" });
  expect(readiness.permissions.read).toEqual(squad.viewRoles);
  expect(readiness.permissions.write).toEqual(squad.editRoles);
  for (const role of platformRoles) {
    const { workspace } = fixture({ role }, { academy: { view: squad.viewRoles, edit: squad.editRoles } });
    const allowed = ["coach", "scout"].includes(role);
    expect(Boolean(workspace.getSafeWorkspaceId("academy")), role).toBe(allowed);
    expect(workspace.canCurrentUserEditWorkspace("academy"), role).toBe(allowed);
  }
});

test("Saved overrides cannot bypass account, team, Schedule or Squad boundaries", () => {
  const all = { view: [...platformRoles], edit: [...platformRoles] };
  for (const user of [{ role: "guest" }, { role: "analyst" }, { teamId: "" }, { status: "paused" },
    { playerOnly: true }, { staffIdentityUnknown: true }, { role: "admin", playerOnly: true }]) {
    const { workspace, hub } = fixture(user, { academy: all, "player-profiles": all });
    expect(workspace.getSafeWorkspaceId("academy")).toBeNull();
    expect(workspace.canCurrentUserEditWorkspace("academy")).toBe(false);
    expect(hub.activeWorkspaceId).not.toBe("academy");
  }
  const restricted = fixture({}, { academy: all, schedule: { view: [], edit: [] } });
  expect(restricted.workspace.getSafeWorkspaceId("academy")).toBeNull();
  expect(restricted.workspace.canCurrentUserEditWorkspace("academy")).toBe(false);
  const medical = fixture({ role: "medical" }, { academy: { ...all, version: 1, users: {staff:"edit"} }, "player-profiles": all });
  expect(medical.workspace.getSafeWorkspaceId("academy")).toBe("academy");
  expect(medical.workspace.canCurrentUserEditWorkspace("academy")).toBe(false);
});

test("Role settings can be disabled, assigned or overridden per active team account", () => {
  for (const [role, selected, canRead, canEdit] of [
    ["admin", "edit", true, true], ["admin", "none", false, false], ["coach", "none", false, false],
    ["scout", "view", true, false], ["medical", "view", true, false], ["analyst", "edit", false, false],
    ["team-admin", "edit", true, true], ["performance", "edit", true, false], ["guest", "view", false, false],
  ]) {
    const access = { version: 1, view: ["coach","scout"], edit: ["coach","scout"], users: {staff:selected} };
    const { workspace } = fixture({role}, {academy: access});
    expect(Boolean(workspace.getSafeWorkspaceId("academy")), role).toBe(canRead);
    expect(workspace.canCurrentUserEditWorkspace("academy"), role).toBe(canEdit);
    expect(Boolean(fixture({role, status:"paused"}, {academy:access}).workspace.getWorkspaceById("academy"))).toBe(false);
  }
  const none = { version: 1, view: [], edit: [], users: {} };
  expect(fixture({}, {academy:none}).workspace.getWorkspaceById("academy")).toBeNull();
  const reactivated = { ...none, view:["performance"] };
  expect(fixture({role:"performance"}, {academy:reactivated}).workspace.getWorkspaceById("academy")).toBeTruthy();
});
