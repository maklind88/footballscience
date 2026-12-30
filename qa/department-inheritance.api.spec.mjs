import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { departmentKey, departmentLevel, supportedLevels, workspaceLevel, adjustableWorkspaces } from "../src/core/workspace-person-access.mjs";
import { validDepartmentMap } from "../src/core/department-access.mjs";
import { platformRoles } from "../src/core/platform-contracts.mjs";
import { createWorkspaceAccessRuntimeService } from "../src/core/workspace-access-runtime-service.mjs";
import { defaultHubState } from "../src/core/workspace-defaults.mjs";
import * as defaults from "../src/core/app-runtime-constants.mjs";

const require = createRequire(import.meta.url);
const server = require("../src/core/staff-workspace-policy.cjs");
const { createPlatformActorScopePayload } = require("../api/_lib/platform-identity.js");
const user = { id: "31000000-1000-4000-8000-000000000001", role: "coach", status: "active",
  department: "High Performance", clubId: "club-ncc", teamId: "team-ncc-first" };
const key = departmentKey(user);
const foreign = departmentKey({ ...user, teamId: "reserve" });
const policy = (level, members = []) => ({ departments: { [key]: { level, members } } });
const actor = { ...user, staffDepartment: key };
const deny = { roles: { coach: "none" }, people: {} };

test("all adjustable department rules agree between browser and server for every role and ceiling", () => {
  expect(adjustableWorkspaces).toHaveLength(21);
  expect(adjustableWorkspaces).not.toContain("sdp");
  for (const id of adjustableWorkspaces) for (const role of platformRoles) {
    for (const requested of ["none", "view", "edit"]) {
      const staff = { ...actor, role, appMetadataRole: role };
      const entry = policy(requested);
      const allowed = supportedLevels(id, role);
      const expected = role === "admin" ? undefined : allowed.includes(requested) ? requested : allowed.includes("view") ? "view" : "none";
      expect(departmentLevel(id, entry, staff), id + " " + role).toBe(expected);
      expect(server.departmentLevel(id, entry, staff), id + " " + role).toBe(expected);
    }
  }
});

test("same-name departments remain scoped and only reviewed IDs or trusted assignments can match", () => {
  const fields = { ...user, clubId: "club-north-carolina-courage", teamId: "team-north-carolina-courage", department: "  HIGH   performance " };
  expect(key).toBe('["","club-ncc","team-ncc-first","high performance"]');
  expect(departmentKey(fields)).toBe(key);
  expect(server.departmentKey(fields)).toBe(key);
  const rule = policy("edit");
  for (const staff of [user, { ...user, staffDepartment: foreign }, { ...user, staffDepartment: "" },
    { ...user, staffDepartment: departmentKey({ ...user, organizationId: "another" }) },
    { ...user, staffDepartment: departmentKey({ ...user, clubId: "another" }) }]) {
    expect(departmentLevel("schedule", rule, staff)).toBeUndefined();
    expect(server.departmentLevel("schedule", rule, staff)).toBeUndefined();
  }
  const approved = policy("edit", [user.id]);
  expect(departmentLevel("schedule", approved, { ...user, department: "Editable label" })).toBe("edit");
  for (const scope of ["", foreign, null, "malformed"]) {
    expect(departmentLevel("schedule", approved, { ...user, staffDepartment: scope })).toBeUndefined();
    expect(server.departmentLevel("schedule", approved, { ...user, staffDepartment: scope })).toBeUndefined();
  }
  for (const invalid of [{ [key]: { level: "edit", members: [user.id, user.id] } },
      { ...approved.departments, [foreign]: { level: "none", members: [user.id] } },
      { [key]: { level: "edit", members: [], extra: true } }, { bad: { level:"view", members:[] } }]) {
    expect(validDepartmentMap(invalid)).toBe(false);
    expect(server.validDepartments("session-planner", invalid)).toBe(false);
  }
});

test("normal Staff navigation recalculates levels on reassignment without rewriting permissions", () => {
  const exception = { [actor.id]: { role: actor.role, level: "view" } };
  const access = {
    schedule: { view: ["admin"], edit: ["admin"], ...policy("edit") },
    scouting: { rules: deny, ...policy("edit") },
    "session-planner": { rules: { ...deny, people: exception }, ...policy("none") },
    "player-profiles": policy("view"),
    academy: { version: 1, users: {}, view: [], edit: [], ...policy("edit") },
    lift: policy("none"),
  };
  let current = actor;
  const hub = { ...defaultHubState, workspaceAccess: access };
  const service = createWorkspaceAccessRuntimeService({ ...defaults, defaultHubState,
    getHubState: () => hub, getCurrentPlatformUser: () => current });
  const allowed = id => service.getSafeWorkspaceId(id);
  expect(allowed("scouting")).toBe("scouting");
  expect(service.canCurrentUserEditWorkspace("scouting")).toBe(true);
  expect(service.canCurrentUserEditWorkspace("schedule")).toBe(true);
  expect(allowed("academy")).toBe("academy");
  expect(service.canCurrentUserEditWorkspace("academy")).toBe(false);
  expect(allowed("session-planner")).toBe("session-planner");
  expect(service.canCurrentUserEditWorkspace("session-planner")).toBe(false);
  expect(service.getWorkspaceAccessConfig().lift.departments).toEqual(access.lift.departments);
  current = { ...actor, staffDepartment: foreign };
  for (const id of ["scouting", "schedule", "academy"]) expect(allowed(id)).toBeNull();
  expect(allowed("session-planner")).toBe("session-planner");
  expect(workspaceLevel("session-planner", access["session-planner"], current)).toBe("view");
});

test("only server-owned assignments travel with identity scope to Staff reminders", () => {
  const scope = metadata => createPlatformActorScopePayload(user,
    { id: user.id, app_metadata: { role: "coach", ...metadata }, user_metadata: { fs_staff_department: key } },
    { memberships: [], teams: [], clubs: [], organizations: [], checkpoints: [] }).actor;
  expect(scope({}).staffDepartment).toBeUndefined();
  expect(scope({ fs_staff_department: key }).staffDepartment).toBe(key);
  expect(scope({ fs_staff_department: null }).staffDepartment).toBe("");
});
