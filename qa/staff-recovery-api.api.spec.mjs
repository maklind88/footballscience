import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const handler = require("../api/send-reset.js");
const users = require("../api/admin-users.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");
const origin = "https://footballscience.xyz";
const service = "https://staff-recovery.invalid";
const email = "coach@staff.invalid", code = "01234567", password = "Synthetic-only secret!";
const access = "fixture-recovery-user-token", refresh = "fixture-refresh-token";
const key = "sb_secret_staff_recovery_fixture_key_no_real_backend";
const adminHeaders = { authorization: "Bearer synthetic-admin" };
const request = { action: "request", email };
const verify = { action: "verify", email, code };
const account = role => ({ id: randomUUID(), email, app_metadata: { role, status: "active" } });

// The route, validation, provider calls and ticket handling are real. The local
// RPC stub simulates an atomic one-use claim, not the production SQL or SMTP.
async function fixture(run) {
  const env = process.env, fetch = globalThis.fetch;
  const original = { log: console.log, warn: console.warn, error: console.error };
  const calls = [], logs = [], unexpected = [], audits = [], tickets = new Map();
  const user = account("coach"), admin = account("admin");
  const state = { limit: {}, verified: user, members: {} };
  const at = path => calls.filter(c => c.path === path);
  const rpc = action => calls.filter(c => c.path.endsWith("/staff_password_recovery") && c.body.p_action === action);
  const fail = () => { throw new Error("Private upstream detail " + [access, refresh, key, password, code].join("/")); };
  const call = async (body, headers = {}, method = "POST") => {
    const isReset = method === "POST";
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      method, url: isReset ? "/api/send-reset" : "/api/admin-users", socket: { remoteAddress: "192.0.2.1" },
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin",
        "x-forwarded-for": "192.0.2.1", host: "footballscience.xyz", origin, ...headers },
    });
    const res = { headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(raw) { this.data = JSON.parse(raw); } };
    await (isReset ? handler : users)(req, res);
    if (isReset) expect(res.headers["cache-control"]).toContain("no-store");
    for (const secret of [access, refresh, key, password, code, body.ticket, "Private upstream detail"].filter(Boolean)) {
      expect(JSON.stringify([res.data, res.headers]).includes(secret)).toBe(false);
    }
    return { status: res.statusCode, data: res.data };
  };
  process.env = { ...env, SUPABASE_URL: service, SUPABASE_ANON_KEY: "sb_publishable_synthetic",
    SUPABASE_SECRET_KEY: key, APP_STATE_DATABASE_MODE: "database", VERCEL_ENV: "production" };
  rateLimitBuckets.clear();
  for (const method of Object.keys(original)) console[method] = (...args) => logs.push(args);
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url), path = target.pathname, method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : {};
    const authorization = new Headers(options.headers).get("authorization");
    calls.push({ path, method, body, authorization, query: target.searchParams });
    if (target.origin !== service) { unexpected.push("unexpected host"); return fail(); }
    if (path === "/rest/v1/rpc/staff_password_recovery" && method === "POST") {
      const { p_action: action, p_ticket: digest, p_session: session } = body;
      if (state.limit[action]) return Response.json({ status: state.limit[action] });
      if (action === "issue") tickets.set(digest, session);
      if (action === "consume") {
        const stored = tickets.get(digest);
        if (!tickets.delete(digest)) return Response.json({ status: "invalid" });
        return Response.json({ status: "ok", user_id: user.id, session: stored });
      }
      return Response.json({ status: "ok", user_id: user.id });
    }
    if (path === "/auth/v1/recover" && method === "POST") return state.sendFails ? fail() : Response.json({});
    if (path === "/auth/v1/verify" && method === "POST") {
      if (state.invalid) return Response.json({ message: "Private upstream detail " + code }, { status: 400 });
      return Response.json({ user: state.verified, access_token: access, refresh_token: refresh, expires_in: 3600 });
    }
    if (path === "/auth/v1/user" && method === "GET") return Response.json(authorization === "Bearer " + access ? user : admin);
    if (path === "/auth/v1/user" && method === "PUT") return state.saveFails ? fail() : Response.json(user);
    if (path === "/auth/v1/logout" && method === "POST") return new Response(null, { status: 204 });
    if (path === "/auth/v1/admin/users/" + user.id && method === "GET") return Response.json(user);
    if (path === "/rest/v1/platform_app_state_records" && method === "GET") {
      return Response.json([{ state_key: "football-workspace-hub-v3", organization_id: "global",
        value: JSON.stringify({ workspaceAccess: state.members }) }]);
    }
    if (path === "/rest/v1/performance_player_accounts" && method === "GET") return Response.json([{ user_id: user.id }]);
    if (path === "/storage/v1/bucket/footballscience-app-state" && method === "GET") return Response.json({});
    if (path.endsWith("/football-platform-audit-log-v1.json")) {
      if (method === "GET") return Response.json({}, { status: 404 });
      if (method === "PUT") { audits.push(...JSON.parse(body.value).entries); return Response.json({}); }
    }
    unexpected.push(method + " " + path);
    return fail();
  };
  try {
    await run({ admin, user, audits, state, call, at, rpc, calls, adminRequest: { userId: user.id, expectedEmail: email } });
    expect(unexpected).toEqual([]);
    for (const { body, method } of at("/rest/v1/rpc/staff_password_recovery")) {
      expect(method).toBe("POST");
      expect(body.p_network).toMatch(/^[0-9a-f]{64}$/);
      if (body.p_action !== "consume") expect(body.p_address).toBe(email);
      if (["issue", "consume"].includes(body.p_action)) expect(body.p_ticket).toMatch(/^[0-9a-f]{64}$/);
      if (body.p_action !== "issue") expect(body.p_session ?? null).toBeNull();
    }
    for (const secret of [access, refresh, key, password, code, "Private upstream detail"]) {
      expect(JSON.stringify([logs, audits]).includes(secret)).toBe(false);
    }
  } finally {
    Object.assign(console, original);
    process.env = env;
    globalThis.fetch = fetch;
    rateLimitBuckets.clear();
  }
}

test("Staff requests use one canonical destination and never disclose an account or delivery outcome", () =>
  fixture(async ({ call, state, rpc, at }) => {
    for (const status of ["invalid", "limited", "", "send failure"]) {
      state.sendFails = status === "send failure";
      state.limit.request = state.sendFails ? "" : status;
      expect(await call({ ...request, email: "  COACH@staff.invalid " })).toEqual({ status: 200, data: { ok: true } });
    }
    expect(rpc("request")).toHaveLength(4);
    const sent = at("/auth/v1/recover");
    expect(sent).toHaveLength(2);
    for (const mail of sent) {
      expect(mail.body).toEqual({ email });
      expect(mail.query.get("redirect_to")).toBe(origin + "/?recovery=code");
    }
    state.limit.request = "blocked";
    expect((await call(request)).status).toBe(429);
    expect(at("/auth/v1/recover")).toHaveLength(2);
  }));

test("Cross-site, preview, non-JSON and malformed recovery requests never reach the provider", () =>
  fixture(async ({ call, calls }) => {
    for (const headers of [{ origin: "https://other.invalid" }, { host: "preview.vercel.app" }, { "content-type": "text/plain" }]) {
      expect((await call(request, headers)).status).toBeGreaterThanOrEqual(400);
    }
    for (const body of [{ action: "other" }, { ...verify, code: "1234567" }, { ...verify, code: "1234567x" },
      { ...request, email: "invalid" }, { ...request, redirectTo: "https://other.invalid" }]) {
      expect((await call(body)).status).toBeGreaterThanOrEqual(400);
    }
    process.env.VERCEL_ENV = "preview";
    expect((await call(request)).status).toBe(403);
    expect(calls).toEqual([]);
  }));

test("Recovery accepts only the matching verified identity, never a wrong, limited or rejected code", () =>
  fixture(async ({ state, call, at, rpc, user }) => {
    for (const [status, expected] of [["invalid", 400], ["limited", 429], ["blocked", 429]]) {
      state.limit.verify = status;
      expect((await call(verify)).status).toBe(expected);
    }
    expect(at("/auth/v1/verify")).toHaveLength(0);
    state.limit.verify = "";
    state.invalid = true;
    expect((await call(verify)).status).toBe(400);
    state.invalid = false;
    for (const bad of [{ id: randomUUID() }, { email: "different@staff.invalid" }]) {
      state.verified = { ...user, ...bad };
      expect((await call(verify)).status).toBe(400);
    }
    expect(rpc("issue")).toHaveLength(0);
  }));

test("Verification returns only an opaque ticket. Concurrent completion changes only the password once and signs out globally", () =>
  fixture(async ({ call, at, rpc, user }) => {
    const checked = await call(verify);
    expect(checked).toEqual({ status: 200, data: { ok: true, ticket: expect.any(String) } });
    const { ticket } = checked.data;
    expect(ticket.length).toBeGreaterThanOrEqual(32);
    expect(at("/auth/v1/verify")[0].body).toMatchObject({ email, type: "recovery", token: code });
    const issue = rpc("issue")[0].body;
    expect(issue.p_user).toBe(user.id);
    expect(issue.p_session.length).toBeGreaterThanOrEqual(32);
    for (const secret of [access, refresh, ticket, code]) expect(JSON.stringify(issue).includes(secret)).toBe(false);
    const finish = { action: "complete", ticket, password };
    for (const value of ["short", "x".repeat(73), "å".repeat(37), " " + password, password + " "]) {
      expect((await call({ ...finish, password: value })).status).toBe(422);
    }
    expect(rpc("consume")).toHaveLength(0);
    const results = await Promise.all([call(finish), call(finish)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 410]);
    expect(results.find(result => result.status === 200).data).toEqual({ ok: true });
    const writes = at("/auth/v1/user").filter(c => c.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ authorization: "Bearer " + access, body: { password } });
    expect(Object.keys(writes[0].body)).toEqual(["password"]);
    expect(at("/auth/v1/logout").some(c => c.query.get("scope") === "global" && c.authorization === "Bearer " + access)).toBe(true);
  }));

test("Changed account status or interrupted provider writes cannot reuse a ticket", () =>
  fixture(async ({ call, state, at }) => {
    state.limit.issue = "invalid";
    expect((await call(verify)).status).toBe(400);
    state.limit.issue = "";
    state.limit.consume = "invalid";
    const first = { action: "complete", password, ticket: (await call(verify)).data.ticket };
    expect((await call(first)).status).toBe(410);
    expect(at("/auth/v1/user").some(c => c.method === "PUT")).toBe(false);
    state.limit.consume = "";
    state.saveFails = true;
    const next = { ...first, ticket: (await call(verify)).data.ticket };
    expect((await call(next)).status).toBeGreaterThanOrEqual(400);
    expect((await call(next)).status).toBe(410);
    expect(at("/auth/v1/user").filter(c => c.method === "PUT")).toHaveLength(1);
  }));

test("Admin must match the current account email. Only a successful send produces a reset audit", () =>
  fixture(async ({ call, adminRequest, at, audits, user, rpc }) => {
    expect((await call({ ...adminRequest, redirectTo: "https://other.invalid" }, adminHeaders)).status).toBe(400);
    expect((await call({ ...adminRequest, expectedEmail: "stale@staff.invalid" }, adminHeaders)).status).toBe(409);
    expect(at("/auth/v1/recover")).toHaveLength(0);
    expect(audits).toEqual([]);
    expect((await call(adminRequest, adminHeaders)).status).toBe(200);
    expect(rpc("request")[0].body.p_user).toBe(user.id);
    expect(at("/auth/v1/recover")).toHaveLength(1);
    expect(at("/auth/v1/recover")[0].query.get("redirect_to")).toBe(origin + "/?recovery=code");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "user.reset_email_sent", target: { id: user.id } });
  }));

test("Admin edits cannot set or generate another existing Staff account's password", () =>
  fixture(async ({ call, user, calls, audits }) => {
    for (const [method, change] of [["PUT", { password }], ["PUT", { generatePassword: true }], ["PATCH", { generatePassword: "yes" }]]) {
      const result = await call({ id: user.id, ...change }, adminHeaders, method);
      expect(result.status).toBe(403);
      expect(result.data.reason).toMatch(/reset code/i);
    }
    expect(calls.every(call => call.method === "GET")).toBe(true);
    expect(audits).toEqual([]);
  }));

test("Staff resets recheck privileges and reject players and delegated managers without access", () =>
  fixture(async ({ call, adminRequest, admin, user, at, state }) => {
    expect((await call(adminRequest)).status).toBe(401);
    const run = async () => (await call(adminRequest, adminHeaders)).status;
    user.app_metadata.role = "player-portal";
    expect(await run()).toBe(403);
    user.app_metadata.role = "guest";
    expect(await run()).toBe(403);
    user.app_metadata.role = "coach";
    admin.app_metadata.role = "coach";
    expect(await run()).toBe(403);
    admin.app_metadata.role = "admin";
    admin.app_metadata.status = "paused";
    expect(await run()).toBe(403);
    admin.app_metadata = { role: "team-admin", status: "active" };
    state.members.staff = { rules: { roles: { "team-admin": "view" }, people: {} } };
    expect(await run()).toBe(403);
    expect(at("/auth/v1/recover")).toHaveLength(0);
  }));
