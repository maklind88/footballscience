import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { supportedLevels } from "../src/core/workspace-person-access.mjs";

import { fixture, hub, schedule, period, admin, first, second, third, paused, forged, player, team, org } from "./helpers/admin-workspace-access-fixture.mjs";

const require = createRequire(import.meta.url);
const policy = require("../api/_lib/workspace-people.js");
const { platformRoles } = require("../src/core/permission-matrix.cjs");
const { staffContext } = require("../api/_lib/home-staff-context.js");
const { canReflectRole, workspaceAccess } = require("../api/_lib/home-training-notices.js");
const academy = require("../api/_lib/academy-schedule.js");
const rule = (level, role = "coach") => ({ role, level });
const plans = {
  schedule: { view: ["admin", "coach"], edit: ["admin", "coach"], people: {
    [first]: rule("none"), [second]: rule("view"), [third]: rule("edit", "team-admin"),
  } },
  periodization: { view: ["admin"], edit: ["admin"], people: { [second]: rule("edit") } },
  "analysis-room": { people: { [second]: rule("view") } },
};

test("Workspace people and role ceilings agree with the Staff controls", () => {
  for (const workspace of ["schedule", "periodization", "analysis-room", "admin", "unknown"]) {
    for (const role of [...platformRoles, "player-portal", "unknown"]) {
      const allowed = ["none", "view", "edit"].filter(level => policy.validPeople(workspace, { [first]: rule(level, role) }));
      expect(allowed, workspace + " " + role).toEqual(supportedLevels(workspace, role));
    }
  }
  // The new modules use rules.people or Academy's team policy. A legacy
  // top-level people map must never supersede either authority.
  for (const workspace of ["academy", "staff", "medical-team", "session-planner", "player-profiles",
    "transfer-room", "set-pieces-room", "gameplan"]) {
    for (const role of [...platformRoles, "player-portal", "unknown"]) {
      for (const level of ["none", "view", "edit"]) {
        expect(policy.validPeople(workspace, { [first]: rule(level, role) })).toBe(false);
      }
    }
  }
});

test("Admin sets person rules. Each actor gets their projection and the actual central read/write level", () =>
  fixture(async ({ db, call, save }) => {
    expect((await save(admin, plans)).status).toBe(200);
    const all = await call(admin);
    expect(JSON.parse(all.entries[hub]).workspaceAccess).toMatchObject(plans);
    const change = db.audits.find(event => event.action === "access.updated");
    expect(change.details.changedAccess).toContainEqual(expect.objectContaining({ workspaceId: "schedule", peopleChanged: 3 }));
    expect(JSON.stringify(change.details)).not.toContain(first);
    expect(JSON.stringify(change.details)).not.toContain(second);
    const one = await call(first), two = await call(second);
    expect(JSON.parse(one.entries[hub]).workspaceAccess.schedule.people).toEqual({ [first]: rule("none") });
    expect(JSON.stringify(one)).not.toContain(second);
    expect(JSON.stringify(two)).not.toContain(first);
    expect(one.entries[schedule]).toBeUndefined();
    expect((await call(first, null, [schedule])).entries[schedule]).toBeUndefined();
    expect(two.entries[schedule]).toBeTruthy();
    expect(one.entries[period]).toBeUndefined();
    expect(two.entries[period]).toBeTruthy();
    const edit = { key: schedule, value: JSON.stringify({ events: [] }), metadata: { revision: 5 } };
    expect((await call(second, edit)).status).toBe(403);
    expect((await call(first, edit)).status).toBe(403);
    expect((await call(second, { ...edit, key: period, value: JSON.stringify({ days: {} }) })).status).toBe(200);
    const other = await call(third);
    expect(JSON.parse(other.entries[hub]).workspaceAccess.schedule.people).toBeUndefined();
    expect((await call(third, edit)).status).toBe(200);
    expect((await call(player)).status).toBe(403);
  }));

test("An unprivileged, forged or paused account cannot rewrite or read other people's settings", () =>
  fixture(async ({ call, save, saved, db }) => {
    expect((await save(admin, plans)).ok).toBe(true);
    for (const user of [second, forged, paused]) {
      const result = await save(user, { schedule: { people: {}, view: [], edit: [] } });
      expect(result.status).toBe(200);
      expect(JSON.stringify(result)).not.toContain(first);
      const fresh = await call(user);
      expect(JSON.stringify(fresh)).not.toContain(first);
      expect(result.value).toBe(fresh.entries[hub]);
      expect(result.metadata.hash).toBe(createHash("sha256").update(result.value).digest("hex"));
      if (user === second) expect(JSON.parse(result.value).workspaceAccess.schedule.people).toEqual({ [second]: rule("view") });
      expect(saved()).toMatchObject(plans);
      expect((await call(user, { key: hub, removed: true })).status).toBe(403);
    }
    db.race = true;
    const conflict = await save(second, { schedule: { people: {} } });
    expect(conflict.status).toBe(409);
    expect(JSON.stringify(conflict)).not.toContain(first);
    expect(conflict).not.toHaveProperty("currentEntry");
  }));

test("Role-only tabs preserve exceptions. Explicit reset and inheritance survive a fresh read", () =>
  fixture(async ({ save, saved, call }) => {
    expect((await save(admin, plans)).ok).toBe(true);
    const previous = saved();
    expect((await save(admin, { schedule: ["admin"] })).ok).toBe(true);
    expect(saved().schedule.people).toEqual(plans.schedule.people);
    const actor = JSON.parse((await call(second)).entries[hub]);
    expect(actor.workspaceAccess.schedule.people).toEqual({ [second]: rule("view") });
    expect(JSON.stringify(actor)).not.toContain(first);
    expect(saved().periodization).toEqual(previous.periodization);
    expect((await call(third)).entries[schedule]).toBeUndefined();
    expect((await call(second)).entries[schedule]).toBeTruthy();
    expect((await save(admin, { schedule: { people: {} } })).ok).toBe(true);
    expect(saved().schedule.people).toEqual({});
    expect((await call(second)).entries[schedule]).toBeUndefined();
    expect(saved().periodization).toEqual(previous.periodization);
    expect(saved()["medical-team"].people).toBeUndefined();
  }));

test("The service ceiling prevents new role grants while preserving legacy grants on unrelated changes", () =>
  fixture(async ({ save, saved }) => {
    const legacy = saved().schedule;
    expect(legacy.edit).toContain("scout");
    expect((await save(admin, { schedule: { ...legacy, people: plans.schedule.people } })).ok).toBe(true);
    expect(saved().schedule.edit).toContain("scout");
    expect((await save(admin, { schedule: { ...legacy, edit: ["coach"] } })).ok).toBe(true);
    expect((await save(admin, { schedule: legacy })).status).toBe(400);
    expect((await save(admin, { periodization: { view: ["guest"] } })).status).toBe(400);
    expect((await save(admin, { schedule: { view: ["invented"] } })).status).toBe(400);
    expect(saved().schedule.edit).not.toContain("scout");
    expect(saved().schedule.people).toEqual(plans.schedule.people);
  }, true));

test("Ordinary Staff edits preserve the verified Academy policy and cannot disclose or replace other recipients", () => {
  const restricted = { version: 1, view: ["coach"], edit: ["coach"], users: { [first]: "none", [second]: "view" } };
  return fixture(async ({ call, save, saved }) => {
    const result = await save(admin, plans);
    expect(result.status).toBe(200);
    expect(JSON.parse(result.value).workspaceAccess.academy.users).toEqual({});
    expect(saved().academy).toEqual(restricted);
    const own = await call(second);
    expect(JSON.parse(own.entries[hub]).workspaceAccess.academy.users).toEqual({ [second]: "view" });
    expect(JSON.stringify(own)).not.toContain(first);
    expect((await save(admin, { academy: { view: ["admin"], edit: [] } })).status).toBe(200);
    expect((await save(admin, { academy: { people: plans.schedule.people } })).status).toBe(400);
    expect((await save(admin, { academy: { ...restricted, users: {} } })).status).toBe(403);
    expect(saved().academy).toEqual(restricted);
    expect(saved().schedule.people).toEqual(plans.schedule.people);
  }, false, restricted);
});

test("Illegal or stale access changes cannot discard other rules, including batch writes and a database race", () =>
  fixture(async ({ db, call, save, saved }) => {
    expect((await save(admin, plans)).ok).toBe(true);
    const previous = saved();
    for (const people of [null, [], "any", { [first.toUpperCase()]: rule("edit") }, { x: rule("view") },
      { [first]: rule("edit", "performance") }, { [first]: rule("view", "admin") }, { [first]: rule("allow") },
      { [first]: { ...rule("view"), name: "private" } }]) {
      expect((await save(admin, { schedule: { people } })).status).toBe(400);
    }
    expect((await save(admin, { "medical-team": { people: plans.schedule.people } })).status).toBe(400);
    const batch = { entries: { [hub]: JSON.stringify({ workspaceAccess: { schedule: { people: {} } } }) } };
    expect((await call(admin, { ...batch, metadata: { [hub]: { revision: 5 } } })).status).toBe(409);
    expect((await call(admin, { key: hub, value: "{}" })).status).toBe(409);
    expect((await save(admin, {}, 7)).status).toBe(409);
    db.race = true;
    expect((await save(admin, { schedule: { people: {} } })).status).toBe(409);
    expect(db.writes).toBe(1);
    expect(saved()).toEqual(previous);
  }));

test("Staff home, reflections and Academy enforce individual access plus the original source restrictions", async () => {
  const read = async key => ({ ok: true, entry: { key, organizationId: "global", value: JSON.stringify({ workspaceAccess: plans }) } });
  const config = await workspaceAccess(read);
  const coach = user => ({ role: "coach", status: "active", appMetadataRole: "coach", id: user });
  const context = actor => staffContext(actor, team, {
    config: () => [], read,
    readScope: async () => ({ ok: true, actor, scope: {
      organizations: [{ id: org, status: "active" }], teams: [{ id: team, organizationId: org, status: "active" }],
      memberships: [{ scope: "team", organizationId: org, teamId: team, relationship: "staff", status: "active", role: "coach" }],
    } }),
  });
  const a = await context(coach(first)), b = await context(coach(second));
  expect(a.canView("schedule")).toBe(false);
  expect(b.canView("schedule")).toBe(true);
  expect(b.canEdit("schedule")).toBe(false);
  expect(b.canEdit("periodization")).toBe(true);
  expect(canReflectRole("coach", config, coach(first))).toBe(false);
  expect(canReflectRole("coach", config, coach(second))).toBe(true);
  const entry = JSON.stringify({ academy: { members: [] } });
  const project = async actor => JSON.parse(await academy.project(entry, actor, async () => config, context));
  expect((await project(coach(second))).academy).toBeTruthy();
  config.academy.users[first] = "edit";
  expect((await project(coach(first))).academyRestricted).toBe(true);
  config.academy.users[second] = "none";
  expect((await project(coach(second))).academyRestricted).toBe(true);
  config.academy.users[second] = "view";
  config["player-profiles"].rules = { roles: { coach: "edit" }, people: { [second]: rule("none") } };
  expect((await project(coach(second))).academyRestricted).toBe(true);
  delete config["player-profiles"].rules;
  config["player-profiles"].view = ["admin"];
  expect((await project(coach(second))).academyRestricted).toBe(true);
});
