import { expect, test } from "@playwright/test";
import { createPermissionModel, matchesAccessReceipt } from "../src/modules/admin/admin-permission-model.mjs";
import { adjustableWorkspaces, ruleWorkspaces, departmentKey, workspaceLevel } from "../src/core/workspace-person-access.mjs";
import { fixture, hub, schedule, period, departmentAdmin, first, second, third, paused } from "./helpers/admin-workspace-access-fixture.mjs";

const staff = id => ({ id, status: "active", role: "coach", clubId: "club-ncc", teamId: "team-ncc-first", department: "Football" });
const group = departmentKey(staff(first));
const members = [first, second, third].map(staff);
function editor(config, users = members) {
  const model = createPermissionModel({ users, ownerId: departmentAdmin, roles: ["coach"], label: role => role,
    workspaces: ["schedule", "periodization", "chat", "idp"].map(id => ({ id })), config });
  model.draft.mode = "department";
  model.draft.selected.department = group;
  return model;
}

test("A single normal department edit binds existing IDs through the app-state handler and preserves personal access", async () =>
  fixture(async ({ save, saved, call, db }) => {
    const deny = { [first]: { role: "coach", level: "none" } };
    const grant = { [second]: { role: "coach", level: "edit" } };
    const policy = {
      schedule: { view: ["admin"], edit: ["admin"], people: deny, departments: { [group]: { level: "view", members: [] } } },
      periodization: { view: ["admin"], edit: ["admin"], people: grant },
    };
    expect((await save(departmentAdmin, policy)).status).toBe(200);
    expect((await call(third, null, [schedule, period])).entries).toEqual({});
    const model = editor(saved());
    model.record("periodization", "view");
    expect(model.validate()).toBe("");
    const changes = [...model.draft.changes.values()];
    expect(changes).toHaveLength(2);
    expect((await save(departmentAdmin, model.preview())).status).toBe(200);
    expect(db.writes).toBe(2);
    expect(saved().schedule.people).toEqual(deny);
    expect(saved().periodization.people).toEqual(grant);
    expect(matchesAccessReceipt((await call(departmentAdmin)).entries[hub], changes)).toBe(true);
    const read = async id => (await call(id)).entries;
    const closed = await read(first);
    expect(closed[schedule]).toBeUndefined();
    expect(closed[period]).toBeTruthy();
    const ordinary = await read(third);
    for (const state of [schedule, period]) expect(ordinary[state]).toBeTruthy();
    expect(ordinary[hub]).not.toContain(first);
    const edit = { key: period, metadata: { revision: 5 }, value: '{"days":{}}' };
    expect((await call(third, edit)).status).toBe(403);
    expect((await call(second, edit)).status).toBe(200);
    const prior = (await read(second))[hub];
    expect(workspaceLevel("periodization", JSON.parse(prior).workspaceAccess.periodization, staff(second))).toBe("edit");
    db.identities.set("moved", { id: third, app: { fs_staff_department: "" } });
    expect((await call("moved", null, [schedule, period])).entries).toEqual({});
  }));

test("All configurable modules keep their personal exceptions on a single roster update", () => {
  const people = { [second]: { role: "coach", level: "none" } };
  const config = Object.fromEntries(adjustableWorkspaces.map(id => {
    const personal = id === "academy" ? { version: 1, view: ["coach"], edit: [], users: { [second]: "none" } }
      : ruleWorkspaces.includes(id) ? { rules: { roles: {}, people } } : { people };
    return [id, { ...personal, departments: { [group]: { level: "view", members: [] } } }];
  }));
  const before = structuredClone(config);
  const users = [{ ...staff(departmentAdmin), role: "admin" }, ...members];
  const model = createPermissionModel({ users, ownerId: departmentAdmin, roles: ["coach"], label: role => role,
    workspaces: adjustableWorkspaces.map(id => ({ id })), config });
  model.draft.mode = "department";
  model.record("schedule", "view", true);
  expect(model.validate()).toBe("");
  expect(model.draft.changes.size).toBe(adjustableWorkspaces.length);
  const preview = model.preview();
  for (const id of adjustableWorkspaces) {
    expect(preview[id]).toEqual({ ...before[id], departments: { [group]: { level: "view", members: [first, second, third] } } });
    expect(workspaceLevel(id, preview[id], staff(second)), id).toBe("none");
  }
  expect(config).toEqual(before);
});

test("Only the chosen department is extended, retaining inactive IDs solely where previously approved", () => {
  const rule = { level: "none", members: [paused] };
  const config = { chat: { departments: { [group]: rule } }, idp: { departments: { [group]: { level: "edit", members: [] } } } };
  const users = [staff(first), { ...staff(second), departmentSuggestionMissing: true },
    { ...staff(third), staffDepartment: "" }, { ...staff(paused), status: "paused" }];
  const model = editor(config, users);
  expect(model.groups.get(group).members.map(user => user.id)).toEqual([first]);
  model.record("schedule", "view");
  expect(model.validate()).toBe("");
  const result = model.preview();
  expect(result.chat.departments[group]).toEqual({ level: "none", members: [first, paused] });
  for (const id of ["schedule", "idp"]) expect(result[id].departments[group].members).toEqual([first]);
  expect(model.validate(config, members)).toContain("membership changed");
  expect(model.validate({ ...config, chat: {} }, users)).toContain("Permissions changed");
  expect(matchesAccessReceipt(JSON.stringify({ workspaceAccess: { ...result, chat: config.chat } }),
    [...model.draft.changes.values()])).toBe(false);
  model.undo("schedule::" + group);
  expect(model.draft.changes.size).toBe(0);
  expect(model.preview()).toEqual(config);
});

test("Automatic membership does not reinstate a removed rule or supersede another explicit edit", () => {
  const roster = { departments: { [group]: { level: "view", members: [] } } };
  const model = editor({ chat: roster, idp: roster });
  model.record("chat", "inherit");
  model.record("schedule", "view");
  model.record("idp", "none");
  model.undo("schedule::" + group);
  expect(model.preview().chat.departments).toEqual({});
  expect(model.preview().idp.departments[group]).toEqual({ level: "none", members: [first, second, third] });
  model.undo("chat::" + group);
  expect(model.preview().chat.departments[group].members).toEqual([first, second, third]);
  model.undo("idp::" + group);
  expect(model.draft.changes.size).toBe(0);
});
