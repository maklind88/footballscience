import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { supportedLevels } from "../src/core/workspace-person-access.mjs";

const require = createRequire(import.meta.url);
const handler = require("../api/app-state.js");
const policy = require("../api/_lib/workspace-people.js");
const { platformRoles } = require("../src/core/permission-matrix.cjs");
const { staffContext } = require("../api/_lib/home-staff-context.js");
const { canReflectRole, workspaceAccess } = require("../api/_lib/home-training-notices.js");
const academy = require("../api/_lib/academy-schedule.js");
const hub = "football-workspace-hub-v3";
const schedule = "football-schedule-v1";
const period = "football-periodization-v2";
const id = n => "79f132ab-3994-4025-9117-" + String(n).padStart(12,"0");
const [admin, first, second, third, paused, forged, player, team, org] = Array.from({length: 9}, (_, n) => id(n + 1));
const rule = (level, role = "coach") => ({ role, level });
const plans = {
  schedule: { view: ["admin", "coach"], edit: ["admin", "coach"], people: {
    [first]: rule("none"), [second]: rule("view"), [third]: rule("edit", "team-admin"),
  } },
  periodization: { view: ["admin"], edit: ["admin"], people: { [second]: rule("edit") } },
  "analysis-room": { people: { [second]: rule("view") } },
};

// The regular HTTP handler, auth, access, CAS and audit implementation run in
// process. All requests end at this fixture, including storage compatibility I/O.
async function fixture(run, legacy = false, academyPolicy) {
  const env = process.env, fetch = global.fetch;
  process.env = { ...env, SUPABASE_URL: "https://example.supabase.co", APP_STATE_DATABASE_MODE: "database",
    SUPABASE_ANON_KEY: "synthetic", SUPABASE_SERVICE_ROLE_KEY: "synthetic" };
  const db = { writes: 0, audits: [], race: false };
  const rows = [
    [hub, "platform-shell", { workspaces: [{ id: "schedule" }], workspaceAccess: { academy: academyPolicy, schedule: {
      view: ["admin", "coach", ...(legacy ? ["scout"] : [])], edit: ["admin", "coach", ...(legacy ? ["scout"] : [])],
    } } }],
    [schedule, "schedule", { events: [] }],
    [period, "periodization", { days: {} }],
  ].map(([state_key, module_id, value]) => ({
    state_key, module_id, value: JSON.stringify(value), organization_id: "global", revision: 5, removed: false,
  }));
  global.fetch = async (url, options = {}) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe("https://example.supabase.co");
    if (pathname === "/auth/v1/user") {
      const user = new Headers(options.headers).get("authorization").slice(7);
      return Response.json({ id: user, user_metadata: { role: "admin", department: "Football" },
        app_metadata: { role: user === forged ? undefined : user === player ? "player-portal"
          : [admin, paused].includes(user) ? "admin" : "coach", status: user === paused ? "paused" : "active" } });
    }
    if (pathname === "/rest/v1/platform_app_state_records") {
      const keys = searchParams.get("state_key");
      return Response.json(rows.filter(row => !keys || keys.includes(row.state_key)));
    }
    if (pathname.endsWith("/rpc/write_platform_app_state_record")) {
      const write = JSON.parse(options.body);
      const row = rows.find(item => item.state_key === write.p_state_key);
      if (db.race || row.revision !== write.p_expected_revision) return Response.json([{ ...row, applied: false }]);
      Object.assign(row, { value: write.p_value, revision: write.p_next_revision, removed: write.p_removed,
        value_hash: write.p_value_hash, updated_by: write.p_updated_by, metadata: write.p_metadata });
      db.writes++;
      return Response.json([{ ...row, applied: true }]);
    }
    if (pathname.startsWith("/storage/v1/object/")) {
      if ((options.method || "GET") === "GET") return Response.json({}, { status: 404 });
      if (pathname.includes("football-platform-audit-log-v1")) {
        db.audits.push(...JSON.parse(JSON.parse(options.body).value).entries);
      }
      return Response.json({});
    }
    if (pathname.startsWith("/storage/v1/bucket/")) return Response.json({});
    return Response.json([]);
  };
  const call = async (user, body, keys = [hub, schedule, period]) => {
    const req = { method: body ? "POST" : "GET", url: "/api/app-state?fresh=1&keys=" + keys.join(","),
      headers: { authorization: "Bearer " + user, "content-type": "application/json" },
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    const res = { setHeader() {}, end(payload) { this.data = JSON.parse(payload); } };
    await handler(req, res);
    return { status: res.statusCode, ...res.data };
  };
  const save = (user, workspaceAccess, revision = rows[0].revision) =>
    call(user, { key: hub, metadata: { revision }, value: JSON.stringify({ workspaceAccess }) });
  const saved = () => JSON.parse(rows[0].value).workspaceAccess;
  try { await run({ db, call, save, saved }); }
  finally { process.env = env; global.fetch = fetch; }
}

test("Workspace people and role ceilings agree with the Staff controls", () => {
  for (const workspace of ["schedule", "periodization", "analysis-room", "academy", "staff", "admin", "medical-team",
    "session-planner", "player-profiles", "transfer-room", "set-pieces-room", "gameplan", "unknown"]) {
    for (const role of [...platformRoles, "player-portal", "unknown"]) {
      const allowed = ["none", "view", "edit"].filter(level => policy.validPeople(workspace, { [first]: rule(level, role) }));
      expect(allowed, workspace + " " + role).toEqual(supportedLevels(workspace, role));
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
  config["player-profiles"].view = ["admin"];
  expect((await project(coach(second))).academyRestricted).toBe(true);
});
