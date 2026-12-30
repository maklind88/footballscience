import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { guardStaffWorkspace } = require("../api/_lib/staff-workspace-guard.js");
const id = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const coach = { id, status: "active", role: "coach", appMetadataRole: "coach" };
const key = "football-workspace-hub-v3";

function response() {
  return { setHeader() {}, end(raw) { this.body = JSON.parse(raw); } };
}

async function check(access, actor = coach, workspace = "idp", method = "GET") {
  const res = response();
  const result = await guardStaffWorkspace({ method }, res, actor, workspace, { readAccess: async () => access });
  return res.statusCode || result;
}

test("Dedicated Staff service policy narrows existing permissions and preserves personal exceptions", async () => {
  const rules = { roles: { coach: "none" }, people: { [id]: { role: "coach", level: "view" } } };
  const access = { idp: { rules } };
  expect(await check({})).toEqual({ canEdit: true });
  expect(await check(access)).toEqual({ canEdit: false });
  expect(await check(access, coach, "idp", "POST")).toBe(403);
  expect(await check(access, { ...coach, id: other })).toBe(403);
  expect(await check(access, { ...coach, appMetadataRole: "" })).toBe(403);
  expect(await check(access, { ...coach, playerOnly: true })).toBe(403);
  expect(await check(access, { ...coach, status: "inactive" })).toBe(403);
  rules.people[id].level = "edit";
  expect(await check(access, coach, "idp", "POST")).toEqual({ canEdit: true });
  rules.people[id].level = "invalid";
  expect(await check(access)).toBe(403);
  expect(await check(null)).toBe(503);
  expect(await check(null, { ...coach, role: "admin", appMetadataRole: "admin" })).toEqual({ canEdit: true });
});

test("Leaderboard honours the same restriction across Home, Sessions and Presentation", async () => {
  const rules = { roles: { coach: "none" }, people: { [id]: { role: "coach", level: "view" } } };
  const access = { leaderboard: { rules } };
  expect(await check(access, { ...coach, id: other }, "leaderboard")).toBe(403);
  expect(await check(access, coach, "leaderboard")).toEqual({ canEdit: false });
  expect(await check(access, coach, "leaderboard", "POST")).toBe(403);
});

test("Legacy roles and exceptions still govern Schedule and Analysis service access", async () => {
  for (const workspace of ["schedule", "analysis-room"]) {
    const entry = { view: ["coach"], edit: [], people: {} };
    const access = { [workspace]: entry };
    expect(await check(access, coach, workspace)).toEqual({ canEdit: false });
    expect(await check(access, coach, workspace, "POST")).toBe(403);
    entry.people[id] = { role: "coach", level: "none" };
    expect(await check(access, coach, workspace)).toBe(403);
    entry.people = null;
    expect(await check(access, coach, workspace)).toBe(403);
  }
});

// Exercise the actual endpoints and authorization pipeline. No real backend or
// customer credentials are used, and every unexpected downstream call fails.
async function call(path, role, workspace, method = "GET", body = {}, source = "db") {
  const env = { SUPABASE_URL: "https://staff-policy-test.invalid", SUPABASE_SECRET_KEY: "sb_secret_test",
    SUPABASE_ANON_KEY: "sb_publishable_test", APP_STATE_DATABASE_MODE: "database" };
  const savedEnv = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  const reads = [];
  const unexpected = [];
  const entry = workspace === "analysis-room" || workspace === "schedule"
    ? { view: ["admin"], edit: ["admin"] }
    : { rules: { roles: { [role]: method === "GET" || path === "squad-ages" ? "none" : "view" }, people: {} } };
  const value = JSON.stringify({ workspaceAccess: { [workspace]: entry } });
  try {
    Object.assign(process.env, env);
    globalThis.fetch = async (url, options = {}) => {
      const { origin, pathname, searchParams } = new URL(url);
      if (origin === env.SUPABASE_URL && (options.method || "GET") === "GET") {
        if (pathname === "/auth/v1/user") return Response.json({ id, app_metadata: { role, status: "active" } });
        if (pathname === "/rest/v1/platform_app_state_records" && searchParams.get("state_key") === "eq." + key) {
          reads.push("db");
          if (source === "unavailable") return Response.json({ message: "private failure" }, { status: 503 });
          return Response.json(source === "storage" ? [] : [{ state_key: key, organization_id: "global", value }]);
        }
        if (pathname === "/storage/v1/object/footballscience-app-state/global/" + key + ".json") {
          reads.push("storage");
          return Response.json({ key, value });
        }
      }
      unexpected.push(pathname);
      return Response.json({}, { status: 500 });
    };
    const req = {
      headers: { authorization: "Bearer policy-fixture-" + role, "x-footballscience-chat-active": "1",
        ...(path === "send-reset" && { host: "footballscience.xyz", origin: "https://footballscience.xyz", "content-type": "application/json" }) },
      url: "/api/" + path, method, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); },
    };
    const res = response();
    await require("../api/" + path.split("?")[0] + ".js")(req, res);
    expect(unexpected, path).toEqual([]);
    return { reads, status: res.statusCode, body: res.body };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

for (const row of [
  ["idp", "coach", "idp"],
  ["chat", "coach", "chat"],
  ["scouting", "scout", "scouting"],
  ["football-science-db", "scout", "scouting"],
  ["medical", "medical", "medical-team"],
  ["rtp", "medical", "medical-team"],
  ["squad-ages", "coach", "player-profiles", "POST"],
  ["video-analysis", "coach", "analysis-room"],
  ["gameplan-player-brief", "coach", "gameplan", "POST", { action: "sign" }],
  ["performance-load-plan", "performance", "performance-room"],
  ["performance-load-plan?view=lift", "performance", "lift"],
  ["performance-load-plan?view=wellness-body-reports", "medical", "medical-team"],
  ["performance-load-plan?view=coach-brief", "coach", "session-planner"],
  ["admin-users", "team-admin", "staff", "POST"],
  ["admin-users", "club-admin", "staff", "PATCH", { id: other }],
  ["send-reset", "team-admin", "staff", "POST", { userId: other }],
]) {
  test("Dedicated " + (row[3] || "GET") + " " + row[0] + " respects " + row[2] + " restrictions", async () => {
    const result = await call(...row);
    expect(result).toEqual({ reads: ["db"], status: 403,
      body: { ok: false, reason: "You do not have permission for this workspace action." } });
  });
}

test("Server fallback requires missing DB record, not a failed read, and login stays independent", async () => {
  const fallback = await call("idp", "coach", "idp", "GET", {}, "storage");
  expect(fallback).toMatchObject({ reads: ["db", "storage"], status: 403 });
  const unavailable = await call("idp", "coach", "idp", "GET", {}, "unavailable");
  expect(unavailable).toEqual({ reads: ["db"], status: 503,
    body: { ok: false, reason: "Cannot verify workspace access. Try again." } });
  const me = await call("admin-users?me=1", "team-admin", "staff", "GET", {}, "unavailable");
  expect(me).toMatchObject({ reads: [], status: 200, body: { ok: true, user: { id } } });
});
