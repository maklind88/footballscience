import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import playerApp from "../api/player-app.js";
import adminRequests from "../api/player-account-requests.js";

const actorId = "5121c05d-5fea-4e77-9882-c0d7bdf69cba";
const requestId = "a1f611ac-d346-436e-87cc-a237fe56ca75";
const config = () => ({ url: "https://example.invalid", serviceRoleKey: "synthetic" });
const applicant = { firstName: "  Alex ", lastName: " Athlete ", email: "  Alex@Example.Invalid  " };
const admin = { id: actorId, role: "club-admin", status: "active" };
const requestPath = "/api/player-app?operation=account-request";
const adminPath = "/api/player-account-requests";

async function request(handler, method, url, { body, type = "application/json", token } = {}) {
  const stream = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  const req = Object.assign(stream, { method, url, headers: {
    "content-type": type,
    ...(token ? { authorization: token } : {}),
  } });
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await handler(req, res);
  expect(headers["cache-control"]).toBe("private, no-store");
  expect(headers["content-type"]).toBe("application/json");
  return { status: res.statusCode, body: res.body, headers };
}

test("the live gateway accepts only applicant details and returns the same receipt on retry", async () => {
  const env = {
    VERCEL_ENV: "preview",
    SUPABASE_URL: "https://pokrksgempkuraueglpu.supabase.co",
    SUPABASE_ANON_KEY: "synthetic-anon",
    SUPABASE_SECRET_KEY: "synthetic-service",
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  const databaseCalls = [];
  Object.assign(process.env, env);
  globalThis.fetch = async (url, options) => {
    expect(url).toBe(`${env.SUPABASE_URL}/rest/v1/rpc/submit_player_account_request`);
    expect(options.method).toBe("POST");
    databaseCalls.push(JSON.parse(options.body));
    return Response.json(true);
  };
  try {
    for (const body of [
      {}, { ...applicant, email: "not an email" }, { ...applicant, password: "invalid" },
      { ...applicant, firstName: "A\nB" }, { ...applicant, teamId: actorId },
    ]) {
      expect((await request(playerApp, "POST", requestPath, { body })).status).toBe(400);
    }
    expect((await request(playerApp, "GET", requestPath)).status).toBe(405);
    expect((await request(playerApp, "POST", `${requestPath}&club=${actorId}`, { body: applicant })).status).toBe(400);
    expect((await request(playerApp, "POST", requestPath, { body: applicant, type: "text/plain" })).status).toBe(415);
    expect((await request(playerApp, "POST", requestPath, { body: { ...applicant, firstName: "x".repeat(3000) } })).status).toBe(413);
    expect(databaseCalls).toEqual([]);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await request(playerApp, "POST", requestPath, { body: applicant });
      expect(response.status).toBe(202);
      expect(response.body).toEqual({ ok: true });
      expect(response.headers["x-football-science-player-api"]).toBe("1");
    }
    expect(databaseCalls).toEqual(Array.from({ length: 2 }, () => ({
      p_first_name: "Alex", p_last_name: "Athlete", p_email: "alex@example.invalid",
    })));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("the review inbox denies anonymous, player, wrong-role and inactive identities before the database", async () => {
  const doNotRead = () => { throw new Error("Permission must be verified before attempting data access."); };
  for (const [actor, expected] of [
    [null, 401], [{ ...admin, role: "guest", playerOnly: true }, 403], [{ ...admin, role: "team-admin" }, 403],
    [{ ...admin, role: "coach" }, 403], [{ ...admin, status: "paused" }, 403],
  ]) {
    const handler = adminRequests.createPlayerAccountRequestsHandler({ config, readActor: async () => actor, rpc: doNotRead });
    expect((await request(handler, "GET", adminPath)).status).toBe(expected);
    expect((await request(handler, "PATCH", adminPath, { body: { id: requestId } })).status).toBe(expected);
  }
});

test("the review inbox resolves membership in the database for every read and review", async () => {
  const parameters = [];
  const handler = adminRequests.createPlayerAccountRequestsHandler({ config, readActor: async () => admin,
    rpc: async (_config, name, fields) => {
      parameters.push({ name, fields });
      return name === "get_player_account_requests" ? null : "forbidden";
    },
  });
  expect((await request(handler, "GET", adminPath)).status).toBe(403);
  expect((await request(handler, "PATCH", adminPath, { body: { id: requestId } })).status).toBe(403);
  expect(parameters).toEqual([
    { name: "get_player_account_requests", fields: { p_actor_id: actorId } },
    { name: "mark_player_account_request_reviewed", fields: { p_actor_id: actorId, p_request_id: requestId } },
  ]);
});

test("the review inbox returns only its approved fields and marks one exact request handled", async () => {
  const calls = [];
  const row = { id: requestId, firstName: "Alex", lastName: "Athlete", email: "alex@example.invalid",
    requestedAt: "2026-11-29T21:15:00Z" };
  let reviewResult = "reviewed";
  const handler = adminRequests.createPlayerAccountRequestsHandler({ config, readActor: async (token) => {
    expect(token).toBe("Bearer verified-club-admin");
    return admin;
  }, rpc: async (_config, name, fields) => {
    calls.push({ name, fields });
    if (name === "get_player_account_requests") return Array(51).fill({ ...row, internal: "private" });
    return reviewResult;
  } });
  const token = "Bearer verified-club-admin";
  const list = await request(handler, "GET", adminPath, { token });
  expect(list.status).toBe(200);
  expect(list.body).toEqual({ ok: true, requests: Array(50).fill(row), hasMore: true });
  expect((await request(handler, "PATCH", adminPath, { token, body: { id: requestId, actorId: requestId } })).status).toBe(400);
  expect((await request(handler, "PATCH", adminPath, { token, body: { id: requestId } })).body).toEqual({ ok: true });
  reviewResult = "not_found";
  expect((await request(handler, "PATCH", adminPath, { token, body: { id: requestId } })).status).toBe(404);
  expect(calls).toHaveLength(3);
});
