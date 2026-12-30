import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { normalizeAcademyAccess } from "../src/modules/academy/academy-access.mjs";
const require = createRequire(import.meta.url);
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const key = "football-player-profiles-v1";
const hub = "football-workspace-hub-v3";
const id = n => "98dd332e-8053-4d60-a5e5-" + String(n).padStart(12, "0");
const [owner, viewer, admin, player, other, former, editor] = [1, 2, 3, 4, 5, 6, 7].map(id);
const guest = id(8), roleOnlyAdmin = id(9);
const team = id(10), org = id(11), club = id(12);
const scoped = "keys=" + key;
const stamp = "2026-12-28T12:00:00.000Z";
const sha = value => createHash("sha256").update(value).digest("hex");

test("the deployed state handler loads without require(ESM) and agrees with Academy controls", () => {
  execFileSync(process.execPath, ["--no-experimental-require-module", "-e", "require('./api/app-state.js')"]);
  const api = require("../api/_lib/academy-access.js");
  const roles = require("../src/core/permission-matrix.cjs").platformRoles;
  for (const entry of [undefined, { view: roles }, { version: 2 },
    { version: 1, view: roles, edit: roles, users: { [admin]: "edit", [viewer]: "view", [other]: "none", constructor: "edit" } },
    { version: 1, view: ["coach", "unknown"], edit: ["scout"], users: { [admin]: "bad" } }]) {
    expect(api.normalizeAcademyAccess(entry)).toEqual(normalizeAcademyAccess(entry));
  }
});

// Use the real auth, role, team, membership, storage and projection paths.
// Only the request boundary is synthetic. Never contact a live service.
async function exercise(run, empty = false, agenda = null) {
  const env = { APP_STATE_DATABASE_MODE: "database", PLATFORM_PREVIEW_OWNER_USER_ID: owner,
    ...(agenda ? { VERCEL_ENV: "production", SCHEDULE_TEAM_AGENDAS: JSON.stringify([{
      type: "approved", teamId: team, organizationId: org, publisherId: owner, timeZone: "UTC",
      clientId: "test.apps.googleusercontent.com", publisherHash: "a".repeat(64), calendarHash: "b".repeat(64),
    }]) } : {}),
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "synthetic", SUPABASE_SECRET_KEY: "synthetic" };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  const originalFetch = global.fetch;
  const value = JSON.stringify({ players: [{ id: "player", name: "Test Guest", rosterType: "academy", countsInSquad: false }] });
  const db = { row: empty ? null : { state_key: key, organization_id: "global", module_id: "player-profiles", removed: false,
    revision: 7, value, value_hash: sha(value), updated_at: stamp, updated_by: owner }, writes: 0 };
  const members = [owner, viewer, admin, player, other, former, editor, guest].map((user_id, i) => ({
    id: id(i + 100), user_id, role: user_id === guest ? "guest" : [owner, admin].includes(user_id) ? "admin" : "coach",
    scope: "team", status: user_id === former ? "paused" : "active", relationship: "staff", updated_at: stamp,
    organization_id: org, club_id: club, team_id: user_id === other ? id(99) : team,
  }));
  const tables = {
    platform_memberships: members,
    platform_user_profiles: members.map(({ user_id }, i) => ({ user_id, display_name: "Staff " + i, status: "active",
      ...(agenda ? { primary_team_id: team, primary_organization_id: org, primary_club_id: club } : {}) })),
    performance_player_accounts: [{ user_id: player }],
    platform_organizations: [{ id: org, status: "active" }],
    platform_clubs: [{ id: club, organization_id: org, status: "active" }],
    platform_teams: [{ id: team, club_id: club, organization_id: org, legacy_team_id: "team-north-carolina-courage", status: "active" }],
    platform_module_migration_checkpoints: [],
  };
  Object.assign(process.env, env);
  rateLimitBuckets.clear();
  global.fetch = async (input, options = {}) => {
    const { origin, pathname, searchParams } = new URL(input);
    expect(origin).toBe(env.SUPABASE_URL);
    if (agenda && pathname === "/rest/v1/schedule_approved_agendas") {
      expect(searchParams.get("organization_id")).toBe("eq." + org);
      expect(searchParams.get("team_id")).toBe("eq." + team);
      return Response.json([agenda]);
    }
    if (pathname.startsWith("/auth/v1/")) {
      const user = pathname.endsWith("/user") ? new Headers(options.headers).get("authorization").slice(7) : pathname.split("/").at(-1);
      const member = members.find(m => m.user_id === user);
      const role = user === roleOnlyAdmin ? "admin" : member?.authRole || member?.role;
      if (!role) return Response.json({}, { status: 401 });
      return Response.json({ id: user, user_metadata: { role: "admin" }, app_metadata: { status: "active", role } });
    }
    if (pathname === "/rest/v1/platform_app_state_records") {
      const filter = searchParams.get("state_key");
      return Response.json([db.row, db.hub].filter(row => row && (!filter || filter.includes(row.state_key))));
    }
    if (pathname === "/rest/v1/rpc/write_platform_app_state_record") {
      const b = JSON.parse(options.body);
      expect([key, hub]).toContain(b.p_state_key);
      expect(b.p_organization_id).toBe("global");
      const target = b.p_state_key === key ? "row" : "hub";
      if (db.race || (db[target]?.revision || 0) !== b.p_expected_revision) return Response.json([{ ...db[target], applied: false }]);
      db.writes++;
      db[target] = { state_key: b.p_state_key, organization_id: "global", module_id: b.p_module_id, revision: b.p_next_revision, removed: b.p_removed,
        value: b.p_value, value_hash: b.p_value_hash, updated_by: b.p_updated_by, updated_at: stamp, merge_policy: b.p_merge_policy };
      return Response.json([{ ...db[target], applied: true }]);
    }
    if (pathname.startsWith("/storage/v1/bucket/")) return Response.json({});
    if (pathname.startsWith("/storage/v1/object/"))
      return Response.json({}, { status: options.method === "GET" ? 404 : 200 });
    const table = pathname.split("/").at(-1);
    if (tables[table]) {
      if (table === "platform_teams" && searchParams.has("metadata->>legacyTeamId") && db.wrongTeam)
        return Response.json([]);
      if (table === "performance_player_accounts" && db.failedDirectory) return Response.json({}, { status: 503 });
      const who = searchParams.get("user_id");
      return Response.json(tables[table].filter(row => (!who || who.includes(row.user_id)) &&
        (!searchParams.has("status") || row.status === "active")));
    }
    throw new Error("Unexpected synthetic request " + pathname);
  };
  const path = require.resolve("../api/app-state.js");
  const previousModule = require.cache[path];
  delete require.cache[path];
  try {
    const handler = require(path);
    const call = async (user, query, body, method = body ? "POST" : "GET") => {
      const req = { method, url: "/api/app-state?" + query,
        headers: { authorization: "Bearer " + user, "content-type": "application/json" },
        async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
      const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(str) { this.data = JSON.parse(str); } };
      await handler(req, res);
      expect(res.headers["cache-control"]).toContain("no-store");
      return { status: res.statusCode, data: res.data };
    };
    const store = async user => JSON.parse((await call(user, scoped)).data.entries[key]);
    const saved = () => JSON.parse(db.row.value);
    await run({ db, members, call, store, saved });
  } finally {
    global.fetch = originalFetch;
    delete require.cache[path];
    if (previousModule) require.cache[path] = previousModule;
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}


const update = (roster, baseRevision) => ({ key, baseRevision, value: JSON.stringify(roster) });

test("approved Schedule hours are server projections and only corrected times are stored in Squad", async () => {
  const date = new Date().toISOString().slice(0, 10);
  const event = (title, from, to) => ({ audience: "STAFF", title, start: date + "T" + from + ":00.000Z", end: date + "T" + to + ":00.000Z" });
  const agenda = { captured_ms: Date.now(), entries: [
    event("NCC Training", "10:30", "12:00"),
    event("Technical staff meeting", "07:30", "08:00"), event("Lunch", "12:15", "13:15"),
    event("Breakfast", "07:15", "08:00"), event("IDP", "14:00", "15:00"),
  ] };
  const original = { start: "08:00", end: "13:00" }, correction = { start: "08:20", end: "12:45" };
  await exercise(async ({ call, store, saved }) => {
    const days = { [date]: { status: "scheduled", reason: "", hours: correction } };
    const academy = { members: [{ playerId: "player", from: date, days }] };
    const response = await call(editor, "", update({ ...await store(editor), academy,
      academyMeals: { windows: { [date]: correction } } }, 7));
    expect(response.status).toBe(200);
    expect(JSON.parse(response.data.value).academyMeals).toMatchObject({
      rule: "training-offsets", windows: { [date]: original },
    });
    expect(response.data.metadata.hash).toBe(sha(response.data.value));
    expect(saved().academyMeals).toBeUndefined();
    expect(saved().academy).toEqual(academy);
    expect((await store(other)).academyMeals).toBeUndefined();
    expect((await store(owner)).academyMeals).toBeUndefined();
    agenda.entries[0] = event("NCC Training", "10:30", "12:30");
    expect((await store(editor)).academyMeals.windows[date].end).toBe("13:30");
    agenda.entries[0] = event("NCC Training", "10:45", "12:30");
    expect((await store(editor)).academyMeals.windows[date]).toEqual({ start: "08:15", end: "13:30" });
    agenda.entries.shift();
    expect((await store(editor)).academyMeals.windows[date]).toBeUndefined();
    expect((await store(editor)).academy).toEqual(academy);
  }, false, agenda);
});

test("the real Squad API persists Academy, protects membership and preserves the calendar on older client writes", async () => {
  await exercise(async ({ db, call, store, saved }) => {
    const old = await store(owner);
    const calendar = { "2027-01-09": { time: "11:00", label: "Training" } };
    const days = { "2027-01-09": { status: "scheduled", reason: "" } };
    const academy = { members: [{ playerId: "player", from: "2027-01-09", days }] };
    expect((await call(owner, "", update({ ...old, academy: { ...academy, calendar } }, 7))).status).toBe(400);
    const request = update({ ...old, academy }, 7);
    for (const user of [owner, admin, other, former, roleOnlyAdmin]) {
      expect((await call(user, "", request)).status).toBe(403);
    }
    expect(db.writes).toBe(0);
    expect(await call(editor, "", request)).toMatchObject({ status: 200 });
    expect(saved().academy).toEqual(academy);
    expect((await store(viewer)).academy).toEqual(academy);
    expect((await store(owner)).academy).toBeUndefined();
    expect((await store(admin)).academy).toBeUndefined();
    expect((await store(other)).academy).toBeUndefined();
    expect((await store(former)).academy).toBeUndefined();
    expect((await store(roleOnlyAdmin)).academy).toBeUndefined();
    expect((await call(viewer, "", update(old, 8))).status).toBe(200);
    expect(saved().academy).toEqual(academy);
    days["2027-01-09"].status = "available";
    expect((await call(owner, "", update({ ...old, academy }, 8))).status).toBe(409);
    expect((await call(viewer, "", update({ ...old, academy }, 9))).status).toBe(200);
    expect(saved().academy).toEqual(academy);
  });
});

test("An Academy roster extension preserves a previously approved inactive ID without granting it access", async () => {
  await exercise(async ({ db, members, call, store }) => {
    const group = JSON.stringify(["", "club-ncc", "team-ncc-first", "analysis"]);
    const save = (ids, level = "view") => call(owner, "", {
      key: hub, baseRevision: db.hub?.revision || 0, value: JSON.stringify({ workspaceAccess: { academy: {
        version: 1, view: [], edit: [], users: { [owner]: "edit" }, departments: { [group]: { level, members: ids } },
      } } }),
    });
    expect((await save([viewer])).status).toBe(200);
    members.find(row => row.user_id === viewer).status = "paused";
    for (const id of [player, other, former]) expect((await save([viewer, id])).status).toBe(400);
    expect((await save([viewer, editor])).status).toBe(200);
    expect((await save([viewer, editor], "edit")).status).toBe(400);
    const rule = JSON.parse((await call(owner, "keys=" + hub)).data.entries[hub]).workspaceAccess.academy.departments[group];
    expect(rule).toEqual({ level: "view", members: [viewer, editor] });
    const academy = { members: [{ playerId: "player", from: "2027-01-10", days: {} }] };
    expect((await call(owner, "", update({ ...await store(owner), academy }, 7))).status).toBe(200);
    expect((await store(viewer)).academy).toBeUndefined();
    expect((await store(editor)).academy).toEqual(academy);
  });
});

test("Academy departments respect team scope, user denials and saves from the original panel", async () => {
  await exercise(async ({ db, call, store }) => {
    const save = (user, academy) => call(user, "", {
      key: hub, baseRevision: db.hub?.revision || 0, value: JSON.stringify({ workspaceAccess: { academy } }),
    });
    const read = async user => JSON.parse((await call(user, "keys=" + hub)).data.entries[hub]).workspaceAccess.academy;
    const group = JSON.stringify(["", "club-ncc", "team-ncc-first", "analysis"]);
    const role = { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"] };
    const groupRule = { level: "edit", members: [viewer, editor] };
    const departments = { [group]: groupRule };
    const policy = { ...role, users: { [owner]: "edit", [viewer]: "none" }, departments };
    expect((await save(roleOnlyAdmin, policy)).status).toBe(403);
    for (const user of [player, other, former]) {
      const invalid = { [group]: { ...groupRule, members: [user] } };
      expect((await save(owner, { ...policy, departments: invalid })).status).toBe(400);
    }
    const foreign = JSON.stringify([org, club, id(99), "analysis"]);
    expect((await save(owner, { departments: { [foreign]: groupRule } })).status).toBe(400);
    expect(db.writes).toBe(0);
    expect((await save(owner, policy)).status).toBe(200);
    expect(await read(owner)).toEqual(policy);
    expect((await read(roleOnlyAdmin)).departments).toBeUndefined();
    expect((await read(editor)).departments).toEqual({ [group]: { ...groupRule, members: [editor] } });
    const academy = { members: [{ playerId: "player", from: "2027-01-10", days: {} }] };
    expect((await call(editor, "", update({ ...await store(editor), academy }, 7))).status).toBe(200);
    expect((await store(viewer)).academy).toBeUndefined();
    const oldPanel = { ...role, users: { [owner]: "edit", [viewer]: "view" } };
    expect((await save(owner, oldPanel)).status).toBe(200);
    expect((await read(owner)).departments).toEqual(departments);
    expect((await save(owner, { departments: { [group]: { ...groupRule, level: "none" } } })).status).toBe(200);
    expect((await store(viewer)).academy).toEqual(academy);
    expect((await store(editor)).academy).toBeUndefined();
    expect((await save(owner, { departments: {} })).status).toBe(200);
    expect(await read(owner)).toEqual({ ...oldPanel, departments: {} });
    expect((await store(editor)).academy).toEqual(academy);
  });
});

test("Academy access is managed by verified team admins, scoped by account and preserved by older hubs", async () => {
  await exercise(async ({ db, call, store }) => {
    const saveAccess = (user, academy) => call(user, "", {
      key: hub, baseRevision: db.hub?.revision || 0, value: JSON.stringify({ workspaceAccess: { academy } }),
    });
    const savedAccess = () => JSON.parse(db.hub.value).workspaceAccess.academy;
    const readAccess = async user => JSON.parse((await call(user, "keys=" + hub)).data.entries[hub]).workspaceAccess.academy;
    const role = { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"] };
    const access = { ...role, users: { [owner]: "edit", [viewer]: "view", [editor]: "none" } };
    expect((await saveAccess(roleOnlyAdmin, access)).status).toBe(403);
    for (const account of [other, player, former, guest]) {
      expect((await saveAccess(owner, { ...role, users: { [account]: "edit" } })).status).toBe(400);
    }
    const result = await saveAccess(owner, access);
    expect(result.status, JSON.stringify(result.data).slice(0,200)).toBe(200);
    expect(savedAccess()).toEqual(access);
    expect(await readAccess(owner)).toEqual(access);
    expect((await readAccess(editor)).users).toEqual({ [editor]: "none" });
    expect((await readAccess(viewer)).users).toEqual({ [viewer]: "view" });
    const days = { "2027-01-09": { status: "scheduled", reason: "" } };
    const roster = { ...await store(owner), academy: { members: [{ playerId: "player", from: "2027-01-09", days }] } };
    for (const user of [viewer, editor, admin]) expect((await call(user, "", update(roster, 7))).status).toBe(403);
    expect((await call(owner, "", update(roster, 7))).status).toBe(200);
    expect((await store(viewer)).academy).toEqual(roster.academy);
    expect((await store(editor)).academy).toBeUndefined();
    expect((await store(admin)).academy).toBeUndefined();
    await saveAccess(viewer, { ...role, users: { [viewer]:"edit" } });
    expect(savedAccess()).toEqual(access);
    expect((await saveAccess(owner, { view: ["admin"], edit: ["admin"] })).status).toBe(200);
    expect(savedAccess()).toEqual(access);
    expect((await saveAccess(owner, { ...role, users: {} })).status).toBe(200);
    expect((await store(owner)).academy).toBeUndefined();
    expect((await store(editor)).academy).toEqual(roster.academy);
  });
});
