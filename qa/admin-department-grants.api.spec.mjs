import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { adjustableWorkspaces, departmentLevel, workspaceLevel } from "../src/core/workspace-person-access.mjs";
import { fixture, hub, schedule, period, departmentAdmin as admin, first, second, third, paused, player } from "./helpers/admin-workspace-access-fixture.mjs";

const require = createRequire(import.meta.url);
const { platformRoles } = require("../src/core/permission-matrix.cjs");
const { accessAllowed, ruleAllowed } = require("../api/_lib/workspace-people.js");
const { workspaceAccess, canReflectRole } = require("../api/_lib/home-training-notices.js");
const { guardStaffWorkspace } = require("../api/_lib/staff-workspace-guard.js");
const key = (name, team = "team-ncc-first") => JSON.stringify(["", "club-ncc", team, name]);
const group = key("analysis"), another = key("football");
const departments = { [group]: { level: "edit", members: [first] }, [another]: { level: "none", members: [third] } };
const direct = { departments, view: ["admin"], edit: ["admin"] };
const sparse = { departments, rules: { roles: { coach: "none" }, people: {} } };
const sessions = "football-session-planner-v3", chat = "football-dashboard-chat-v1";
const rows = [[sessions, "session-planner", { sessions: {} }], [chat, "chat", {}]];
const readHub = response => JSON.parse(response.entries[hub]).workspaceAccess;
const edit = (key, revision = 5) => ({ key, metadata: { revision }, value: key === schedule ? '{"events":[]}' : "{}" });
const person = (role, staffDepartment = group) => ({ id: second, role, appMetadataRole: role, status: "active", staffDepartment });
const read = access => async key => ({ ok: true, entry: {
  key, organizationId: "global", value: JSON.stringify({ workspaceAccess: access }),
} });

test("Every department grant is bounded by the current service role on server and Staff", () => {
  for (const id of adjustableWorkspaces) {
    for (const role of platformRoles) {
      for (const level of ["edit", "view", "none"]) {
        const entry = { departments: { [group]: { level, members: [] } } };
        const actor = person(role);
        const expected = departmentLevel(id, entry, actor);
        if (role === "admin") {
          expect(ruleAllowed(actor, id, entry)).toBeUndefined();
          continue;
        }
        expect(ruleAllowed(actor, id, entry)).toBe(expected !== "none");
        expect(ruleAllowed(actor, id, entry, true)).toBe(expected === "edit");
      }
    }
  }
  for (const actor of [{ ...person("coach"), appMetadataRole: "" }, { ...person("coach"), playerOnly: true },
    { ...person("coach"), status: "paused" }, { ...person("coach"), staffIdentityUnknown: true }]) {
    expect(ruleAllowed(actor, "schedule", direct)).toBe(false);
    expect(ruleAllowed(actor, "chat", sparse)).toBe(false);
  }
});

test("Trusted joins, transfers and removals immediately supersede a reviewed legacy list on a fresh identity", () =>
  fixture(async ({ db, call, save, saved }) => {
    const changes = { schedule: direct, periodization: direct, "analysis-room": direct, "session-planner": sparse,
      chat: sparse, lift: { departments } };
    expect((await save(admin, changes)).status).toBe(200);
    expect(saved()).toMatchObject(changes);
    expect(readHub(await call(admin))).toMatchObject(changes);
    const event = db.audits.find(row => row.action === "access.updated");
    expect(event.details.changedAccess).toContainEqual(expect.objectContaining({ workspaceId: "schedule", departmentsChanged: 2 }));
    for (const privateValue of [first, third, "club-ncc", "team-ncc-first", "football"]) {
      expect(JSON.stringify(event.details)).not.toContain(privateValue);
    }
    const data = [schedule, period, sessions, chat];
    const query = token => call(token, null, [...data, hub]);
    const legacy = await query(first);
    for (const id of data) expect(legacy.entries[id]).toBeTruthy();
    const identity = (token, id, assignment) => db.identities.set(token, {
      id, app: { fs_staff_department: assignment },
      profile: { department: "Analysis", fs_staff_department: group, staffDepartment: group },
    });
    identity("joined", second, group);
    const joined = await query("joined");
    for (const id of data) expect(joined.entries[id]).toBeTruthy();
    for (const id of Object.keys(changes)) {
      expect(readHub(joined)[id].departments).toEqual({ [group]: { level: "edit", members: [second] } });
    }
    expect(JSON.stringify(joined)).not.toContain(first);
    expect(JSON.stringify(joined)).not.toContain(third);
    expect((await call("joined", edit(chat))).status).toBe(200);
    expect((await call("joined", edit(schedule))).status).toBe(200);
    expect(saved().schedule.departments[group].members).toEqual([first]);
    for (const [token, user, assignment] of [["moved", first, another], ["removed", first, ""],
      ["malformed", first, "analysis"], ["other-team", first, key("analysis", "team-b")], ["self", second, undefined]]) {
      identity(token, user, assignment);
      const blocked = await query(token);
      expect(Object.keys(blocked.entries), token).toEqual([hub]);
      expect(Object.keys(blocked.metadata)).toEqual([hub]);
      const groups = readHub(blocked).schedule.departments;
      expect(groups).toEqual(assignment === another ? { [another]: { level: "none", members: [user] } } : {});
      expect((await call(token, edit(chat, 6))).status).toBe(403);
    }
    expect((await query(player)).status).toBe(403);
    expect(JSON.stringify(await query(paused))).not.toContain(first);
  }, false, undefined, rows));

test("An individual exception outranks the department and expires after a role change", () =>
  fixture(async ({ db, save, call }) => {
    const people = { [first]: { role: "coach", level: "none" }, [third]: { role: "coach", level: "edit" } };
    const settings = { schedule: { ...direct, people }, chat: { ...sparse, rules: { roles: { coach: "view" }, people } } };
    expect((await save(admin, settings)).status).toBe(200);
    const checks = [schedule, chat];
    expect((await call(first, null, checks)).entries).toEqual({});
    for (const id of checks) expect((await call(third, edit(id))).status).toBe(200);
    db.identities.set("new-role", { id: first, app: { role: "scout", fs_staff_department: group } });
    const updated = await call("new-role", null, [hub, ...checks]);
    expect(updated.entries[schedule]).toBeTruthy();
    const account = { ...person("scout"), id: first };
    const projected = readHub(updated);
    expect(projected.schedule.people).toBeUndefined();
    expect(projected.chat.rules.people).toEqual({});
    expect(workspaceLevel("schedule", projected.schedule, account)).toBe("view");
    expect(workspaceLevel("chat", projected.chat, account)).toBe("edit");
    expect((await call("new-role", edit(schedule, 6))).status).toBe(403);
    expect((await call("new-role", edit(chat, 6))).status).toBe(200);
    expect((await call("new-role", { key: chat, removed: true, metadata: { revision: 7 } })).status).toBe(403);
  }, false, undefined, rows));

test("Older role-only saves and non-admin projection writes preserve departments. Only a current explicit reset removes one", () =>
  fixture(async ({ db, save, saved, call }) => {
    expect((await save(admin, { schedule: direct, chat: sparse })).ok).toBe(true);
    const projected = readHub(await call(first));
    expect((await save(first, { ...projected, chat: { departments: {} } })).ok).toBe(true);
    expect((await save(admin, { schedule: ["admin"], chat: { rules: sparse.rules } })).ok).toBe(true);
    expect(saved().schedule.departments).toEqual(departments);
    expect(saved().chat.departments).toEqual(departments);
    const clear = { schedule: { departments: {} } };
    expect((await save(admin, clear, 5)).status).toBe(409);
    db.race = true;
    expect((await save(admin, clear)).status).toBe(409);
    expect(saved().schedule.departments).toEqual(departments);
    db.race = false;
    expect((await save(admin, clear)).ok).toBe(true);
    expect(saved().schedule.departments).toEqual({});
    expect(saved().chat.departments).toEqual(departments);
    expect((await call(first, null, [schedule])).entries).toEqual({});
  }, false, undefined, rows));

test("Reject malformed groups, conflicting memberships and unsupported surfaces atomically", () =>
  fixture(async ({ db, save }) => {
    const rule = departments[group];
    for (const input of [null, [], { x: rule }, { [key("Analysis")]: rule }, { [key("analysis", "")]: rule },
      { [group]: { level: "owner", members: [] } }, { [group]: { ...rule, name: "bad" } },
      { [group]: { ...rule, members: [first, first] } }, { [group]: { ...rule, members: ["bad"] } },
      { [group]: rule, [another]: rule }]) {
      expect((await save(admin, { chat: sparse, schedule: { departments: input } })).status).toBe(400);
    }
    for (const id of ["admin", "season-review", "unknown"]) {
      expect((await save(admin, { [id]: { departments } })).status).toBe(400);
    }
    expect(db.writes).toBe(0);
  }));

test("Home and dedicated service reads use the same department membership and fail closed on invalid policies", async () => {
  const config = await workspaceAccess(read({ schedule: direct, "session-planner": sparse, home: sparse }));
  const member = person("coach"), moved = person("coach", another);
  expect(canReflectRole("coach", config, member)).toBe(true);
  expect(canReflectRole("coach", config, moved)).toBe(false);
  expect(accessAllowed(member, "home", config.home, true)).toBe(true);
  expect(accessAllowed(moved, "home", config.home)).toBe(false);
  const malformed = { ...direct, departments: { [group]: { level: "view", members: null } } };
  await expect(workspaceAccess(read({ schedule: malformed }))).rejects.toThrow("Access unavailable");
  const check = async (actor, id, entry) => {
    const res = { setHeader() {}, end() {} };
    const result = await guardStaffWorkspace({ method: "GET" }, res, actor, id, {
      readAccess: async () => ({ [id]: entry }),
    });
    return result || res.statusCode;
  };
  for (const id of ["schedule", "analysis-room", "periodization", "chat", "home", "idp", "staff"]) {
    const entry = ["schedule", "analysis-room", "periodization"].includes(id) ? direct :
      { departments, rules: { roles: { "team-admin": "none" }, people: {} } };
    expect(await check(person("team-admin", another), id, entry), id).toBe(403);
    expect(await check(member, id, malformed), id).toBe(403);
    expect(await check(person("team-admin"), id, entry), id).toEqual({ canEdit: true });
  }
});
