import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const adminUsers = require("../api/admin-users.js");
const { normalizePlatformUser, getCurrentActor } = require("../api/_lib/supabase-admin.js");
const { departmentMatch } = require("../src/core/staff-workspace-policy.cjs");
const scope = { department: "Football", clubId: "club-ncc", teamId: "team-ncc-first" };
const key = '["","club-ncc","team-ncc-first","football"]';
const nextKey = '["","club-ncc","team-2","player care"]';
const aliases = { clubId: "club-north-carolina-courage", teamId: "team-north-carolina-courage" };

async function fixture(run) {
  const endpoint = "https://staff-assignment-test.invalid";
  const env = process.env;
  const fetch = globalThis.fetch;
  const accounts = new Map();
  function person(role, claims = {}) {
    const id = randomUUID();
    accounts.set(id, { id, user_metadata: { ...scope }, app_metadata: { role, status: "active", ...claims } });
    return id;
  }
  const owner = person("admin");
  const methods = [];
  const unexpected = [];
  const token = id => "Bearer " + id;
  const actor = id => getCurrentActor(token(id));
  const request = async (caller, method, body = {}) => {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      url: "/api/admin-users", method, headers: { authorization: token(caller) },
    });
    const res = { setHeader() {}, end(raw) { this.body = JSON.parse(raw); } };
    await adminUsers(req, res);
    return { status: res.statusCode, ...res.body };
  };
  process.env = { ...env, SUPABASE_URL: endpoint, SUPABASE_ANON_KEY: "test", SUPABASE_SECRET_KEY: "test",
    APP_STATE_DATABASE_MODE: "database" };
  globalThis.fetch = async (url, options = {}) => {
    const { origin, pathname } = new URL(url);
    const method = options.method || "GET";
    if (origin === endpoint) {
      if (pathname === "/auth/v1/user") return Response.json(accounts.get(options.headers.Authorization.slice(7)));
      if (pathname === "/rest/v1/platform_app_state_records") {
        return Response.json([{ state_key: "football-workspace-hub-v3", organization_id: "global", value: "{}" }]);
      }
      if (pathname.includes("audit") || pathname.includes("/storage/")) return Response.json({}, { status: 503 });
      if (pathname === "/auth/v1/admin/users" && method === "GET") return Response.json({ users: [...accounts.values()] });
      if (pathname.startsWith("/auth/v1/admin/users")) {
        const target = method === "POST" ? person("coach") : pathname.split("/").at(-1);
        const user = accounts.get(target);
        if (!user) return Response.json({}, { status: 404 });
        if (["POST", "PUT"].includes(method)) {
          const data = JSON.parse(options.body);
          methods.push(data);
          // Auth metadata patches merge individual keys. Omitted keys survive.
          Object.assign(user.app_metadata, data.app_metadata);
          Object.assign(user.user_metadata, data.user_metadata);
        }
        return Response.json(user);
      }
    }
    unexpected.push(pathname);
    return Response.json({}, { status: 500 });
  };
  try {
    await run({ owner, person, methods, actor, request, accounts });
    expect(unexpected).toEqual([]);
  } finally {
    process.env = env;
    globalThis.fetch = fetch;
  }
}

test("Directory defaults never suggest membership and cannot erase an approved assignment", () =>
  fixture(async ({ owner, person, request, accounts }) => {
    const partial = [{}, { ...scope, teamId: undefined }, { ...scope, clubId: undefined }, { ...scope, department: undefined },
      { ...scope, department: " " }, { ...scope, teamId: 42 }, { ...scope, clubId: " " }];
    const missing = partial.map(profile => {
      const id = person("coach");
      accounts.get(id).user_metadata = profile;
      return id;
    });
    const unverified = person("");
    accounts.get(unverified).user_metadata.role = "coach";
    missing.push(unverified);
    const explicit = person("coach");
    const alternate = person("coach");
    accounts.get(alternate).user_metadata = { department: "Football", team_id: scope.teamId, club_id: scope.clubId };
    const assigned = person("coach", { fs_staff_department: nextKey });
    accounts.get(assigned).user_metadata = {};
    const directory = await request(owner, "GET");
    const user = id => directory.users.find(row => row.id === id);
    expect(user(missing[0])).toMatchObject(scope);
    for (const id of missing) expect(user(id).departmentSuggestionMissing).toBe(true);
    for (const id of [explicit, alternate, assigned]) expect(user(id).departmentSuggestionMissing).toBeUndefined();
    expect(user(assigned).staffDepartment).toBe(nextKey);
    expect(departmentMatch({ departments: { [key]: { level: "view", members: [missing[0]] } } }, user(missing[0]))?.[0]).toBe(key);
  }));

test("Both staff forms assign a canonical department on platform-admin creation and expose it to actor and directory", () =>
  fixture(async ({ owner, methods, actor, request }) => {
    for (const ids of [{}, aliases]) {
      const created = await request(owner, "POST", { ...scope, ...ids, email: "synthetic@example.invalid",
        app_metadata: { role: "admin", fs_staff_department: nextKey }, staffDepartment: nextKey });
      expect(created.status).toBe(201);
      expect(methods.at(-1).app_metadata).toEqual({ role: "coach", status: "active", fs_staff_department: key });
      expect(created.user.staffDepartment).toBe(key);
      const authenticated = await actor(created.user.id);
      expect(authenticated.staffDepartment).toBe(key);
      const roster = await request(owner, "GET");
      expect(roster.users.find(user => user.id === authenticated.id).staffDepartment).toBe(key);
      expect(departmentMatch({ departments: { [key]: { level: "view", members: [] } } }, authenticated)?.[0]).toBe(key);
    }
  }));

test("Creating an account without a department cannot grant the default profile label's permissions", () =>
  fixture(async ({ owner, actor, request }) => {
    const created = await request(owner, "POST", { ...scope, department: "", email: "empty@example.invalid" });
    expect(created.status).toBe(201);
    const staff = await actor(created.user.id);
    expect(staff).toMatchObject({ staffDepartment: "", department: "" });
    expect(departmentMatch({ departments: { [key]: { level: "edit", members: [] } } }, staff)).toBeUndefined();
  }));

test("Explicit reassignment replaces old department membership and invalidates all cached actor copies", () =>
  fixture(async ({ owner, person, methods, actor, request }) => {
    const id = person("coach");
    const reviewed = { departments: { [key]: { level: "view", members: [id] } } };
    expect(departmentMatch(reviewed, await actor(id))?.[0]).toBe(key);
    await request(owner, "PUT", { id, ...scope, ...aliases, title: "Assistant" });
    expect(methods.at(-1).app_metadata).not.toHaveProperty("fs_staff_department");
    const approval = await request(owner, "PUT", { id, ...scope, assignStaffDepartment: true });
    expect(approval.user.staffDepartment).toBe(key);
    expect((await actor(id)).staffDepartment).toBe(key);
    const moved = await request(owner, "PATCH", { id, department: "Player  Care", teamId: "team-2", assignStaffDepartment: true });
    expect(moved.user.staffDepartment).toBe(nextKey);
    expect(departmentMatch(reviewed, await actor(id))).toBeUndefined();
    const before = methods.length;
    expect((await request(owner, "PUT", { id, generatePassword: true })).status).toBe(403);
    expect(methods).toHaveLength(before);
    await request(owner, "PUT", { id, title: "Assistant coach" });
    expect(methods.at(-1).app_metadata).not.toHaveProperty("fs_staff_department");
    expect((await actor(id)).staffDepartment).toBe(nextKey);
    const removed = await request(owner, "PUT", { id, assignStaffDepartment: true, department: "" });
    expect(removed.user.staffDepartment).toBe("");
    expect(departmentMatch(reviewed, await actor(id))).toBeUndefined();
  }));

test("A profile patch, manager or forged metadata cannot assign a trusted department or elevate a role", () =>
  fixture(async ({ owner, person, methods, actor, request, accounts }) => {
    const id = person("coach", { fs_staff_department: key });
    const attack = { id, department: "Player Care", teamId: "team-2", clubId: "club-2", role: "admin",
      staffDepartment: nextKey, app_metadata: { role: "admin", fs_staff_department: nextKey } };
    expect((await request(id, "PUT", { ...attack, assignStaffDepartment: true })).status).toBe(403);
    expect((await request(owner, "PUT", { ...attack, id: owner, assignStaffDepartment: true })).status).toBe(403);
    for (const role of ["team-admin", "club-admin"]) {
      const manager = person(role, { fs_staff_department: key });
      expect((await request(manager, "PUT", { ...attack, assignStaffDepartment: true })).status).toBe(403);
    }
    const forged = person(undefined);
    accounts.get(forged).user_metadata = attack;
    expect((await actor(forged)).role).toBe("guest");
    expect((await request(forged, "POST", { ...scope, email: "fake@example.invalid" })).status).toBe(403);
    expect((await request(forged, "PUT", attack)).status).toBe(403);
    expect((await request(person("admin", { status: "paused" }), "PUT", attack)).status).toBe(403);
    expect(methods).toHaveLength(0);
    expect((await request(id, "PUT", attack)).status).toBe(200);
    expect(methods.at(-1).app_metadata).toEqual({ role: "coach", status: "active" });
    expect(methods.at(-1).user_metadata.teamId).toBe(scope.teamId);
    Object.assign(accounts.get(id).user_metadata, attack);
    expect(await actor(id)).toMatchObject({ role: "coach", staffDepartment: key, clubId: scope.clubId, teamId: scope.teamId });
  }));

test("Legacy moves detach without silently authorizing the new group. Malformed claims and player accounts stay separate", () =>
  fixture(async ({ owner, person, request }) => {
    const id = person("coach");
    const moved = await request(owner, "PUT", { id, ...scope, department: "Player Care", teamId: "team-2" });
    expect(moved.user.staffDepartment).toBe("");
    expect((await request(owner, "PUT", { id, assignStaffDepartment: true, department: "Player Care" })).status).toBe(400);
    const raw = { id, user_metadata: { ...scope, staffDepartment: key, fs_staff_department: key } };
    const normalize = claims => normalizePlatformUser({ ...raw, app_metadata: claims });
    expect(normalize({ role: "coach" })).not.toHaveProperty("staffDepartment");
    for (const bad of [null, true, "invalid", [key], ""]) {
      expect(normalize({ role: "coach", fs_staff_department: bad }).staffDepartment).toBe("");
    }
    expect(normalize({ role: "player-portal", fs_staff_department: key })).not.toHaveProperty("staffDepartment");
  }));

test("Legacy staff keep profile editing and delegated edits cannot move assigned accounts", () =>
  fixture(async ({ person, request, actor, accounts, methods }) => {
    const legacy = person(undefined);
    accounts.get(legacy).user_metadata.role = "analyst";
    expect(await actor(legacy)).toMatchObject({ role: "analyst", appMetadataRole: "" });
    const self = await request(legacy, "PUT", { id: legacy, title: "New title", role: "admin" });
    expect(self.status).toBe(200);
    expect(self.user).toMatchObject({ title: "New title", role: "analyst" });
    expect(methods.at(-1).app_metadata).not.toHaveProperty("role");
    const manager = person("team-admin", { fs_staff_department: key });
    const assigned = person("coach", { fs_staff_department: key });
    const result = await request(manager, "PUT", { id: assigned, title: "New title", teamId: "other" });
    expect(result.status).toBe(200);
    expect(result.user).toMatchObject({ staffDepartment: key, teamId: scope.teamId, title: "New title" });
    const moved = person("coach", { fs_staff_department: nextKey });
    expect((await request(manager, "PUT", { id: moved, title: "New title" })).status).toBe(403);
    for (const role of ["team-admin", "club-admin"]) {
      const profileOnly = person(role);
      const differentOrg = person(role, { fs_staff_department: '["org-2","club-ncc","team-ncc-first","football"]' });
      for (const caller of [profileOnly, differentOrg]) {
        expect((await request(caller, "PUT", { id: assigned, generatePassword: true })).status).toBe(403);
        expect((await request(caller, "DELETE", { id: assigned })).status).toBe(403);
      }
    }
  }));
