import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import publicationApi from "../api/_lib/idp-player-publication.js";
import auth from "../api/_lib/supabase-admin.js";
import security from "../api/_lib/platform-security.js";
import playerApp from "../api/player-app.js";

const actor = { id: "5121c05d-5fea-4e77-9882-c0d7bdf69cba", role: "coach", status: "active" };
const team = { organizationId: "courage-org", teamId: "courage-team" };

test("IDP publishing only passes permitted fields and the actor's resolved Courage team to the database", async () => {
  const calls = [];
  const dependencies = {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => team,
    rpc: async (name, params) => {
      calls.push({ name, params });
      return { state: "ready", published: true, revision: 2 };
    },
  };
  const input = { actor, playerId: "courage-player", body: {
    operation: "publish", focus: "  Scan early  ", nextStep: "Check both shoulders", feedback: "",
    revision: 1, organizationId: "other-org", teamId: "other-team", staffNotes: "private",
  } };
  expect((await publicationApi.handleIdpPlayerPublication(input, dependencies)).payload.publication.revision).toBe(2);
  expect(calls).toEqual([{ name: "manage_idp_player_publication", params: {
    p_actor_id: actor.id, p_organization_id: team.organizationId, p_team_id: team.teamId,
    p_player_id: "courage-player", p_action: "publish", p_focus: "Scan early",
    p_next_step: "Check both shoulders", p_feedback: "", p_revision: 1,
  } }]);
  for (const role of ["guest", "analyst", "performance"]) {
    expect((await publicationApi.handleIdpPlayerPublication({ ...input, actor: { ...actor, role } }, dependencies)).status).toBe(403);
  }
  expect((await publicationApi.handleIdpPlayerPublication(input, { ...dependencies, resolveTeam: async () => null })).status).toBe(403);
  expect((await publicationApi.handleIdpPlayerPublication(input, {
    ...dependencies, rpc: async () => ({ state: "conflict" }),
  })).status).toBe(409);
  expect(calls).toHaveLength(1);
});

test("only a fresh empty binding lookup gives a Guest legacy access", async () => {
  const keys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SECRET_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    SUPABASE_URL: "https://supabase.example.test", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key",
  });
  const fetchOriginal = global.fetch;
  let links = [];
  global.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/auth/v1/user") return Response.json({ id: actor.id, app_metadata: { role: "guest" } });
    expect(path).toBe("/rest/v1/performance_player_accounts");
    return links === null ? Response.json({}, { status: 503 }) : Response.json(links);
  };
  try {
    const token = "Bearer player-profile-contract-fixture";
    expect((await auth.getCurrentActor(token)).playerOnly).toBe(false);
    links = [{ user_id: actor.id }];
    const player = await auth.getCurrentActor(token);
    expect(player.playerOnly).toBe(true);
    const res = { setHeader() {}, end() {} };
    const req = { method: "GET", headers: {} };
    expect(security.guardApiRequest(req, res, { route: "/api/app-state", actor: player, enforcePermission: false }).status).toBe(403);
    expect(security.guardApiRequest(req, res, { route: "/api/performance-rpe", actor: player }).ok).toBe(true);
    links = null;
    expect((await auth.getCurrentActor(token)).playerOnly).toBe(true);
  } finally {
    global.fetch = fetchOriginal;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

async function requestPlayerApp(method, query, { body, headers = {} } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, url: `/api/player-app?${query}`, headers,
  });
  const responseHeaders = {};
  const res = {
    setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await playerApp(req, res);
  expect(responseHeaders["x-football-science-player-api"]).toBe("1");
  expect(responseHeaders["cache-control"]).toBe("private, no-store");
  expect(responseHeaders["content-type"]).toBe("application/json");
  return {
    status: res.statusCode, body: res.body, headers: responseHeaders, actorId: res.__platformSecurityContext?.actorId,
  };
}

test("the Sites gateway restricts operations, methods and parameters before dispatch", async () => {
  expect((await requestPlayerApp("GET", "operation=admin-users")).status).toBe(404);
  expect((await requestPlayerApp("GET", "operation=constructor")).status).toBe(404);
  const method = await requestPlayerApp("DELETE", "operation=checkins");
  expect(method.status).toBe(405);
  expect(method.headers.allow).toBe("GET, POST");

  for (const query of [
    "operation=checkins&operation=account",
    "operation=checkins&week=2026-11-23&week=2026-11-16",
    "operation=checkins&view=staff",
    "operation=checkins&playerId=other-player",
  ]) expect((await requestPlayerApp("GET", query)).status).toBe(400);
  expect((await requestPlayerApp("POST", "operation=session", {
    body: {}, headers: { "content-type": "text/plain" },
  })).status).toBe(415);
});

test("the Sites gateway rejects an unsafe environment and forwards only verified player data for the requested week", async () => {
  const week = "2026-11-23";
  const query = `operation=checkins&view=profile&week=${week}`;
  const environment = {
    VERCEL_ENV: "production",
    SUPABASE_URL: "https://pokrksgempkuraueglpu.supabase.co",
    SUPABASE_ANON_KEY: "public-test-key",
    SUPABASE_SECRET_KEY: "secret-test-key",
  };
  const previous = Object.fromEntries(Object.keys(environment).map((name) => [name, process.env[name]]));
  const fetchOriginal = global.fetch;
  const calls = [];
  Object.assign(process.env, environment);
  global.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === "/auth/v1/user") return Response.json({ id: actor.id, app_metadata: { role: "guest" } });
    if (path === "/rest/v1/performance_player_accounts") return Response.json([{ user_id: actor.id }]);
    expect(JSON.parse(options.body)).toEqual({ p_user_id: actor.id, p_week: week });
    if (path === "/rest/v1/rpc/read_performance_player_portal") {
      return Response.json({ playerId: `performance-qa-${actor.id}`, demo: true, rpe: [], wellness: [] });
    }
    expect(path).toBe("/rest/v1/rpc/read_courage_player_profile_modules");
    return Response.json(null);
  };
  try {
    expect((await requestPlayerApp("GET", query)).status).toBe(503);
    expect(calls).toEqual([]);
    process.env.SUPABASE_URL = "https://bustidorxevacosqhkcz.supabase.co";
    expect((await requestPlayerApp("GET", query)).status).toBe(401);
    expect((await requestPlayerApp("PATCH", "operation=account", {
      body: {}, headers: { "content-type": "application/json" },
    })).status).toBe(401);
    expect((await requestPlayerApp("POST", "operation=photo", {
      body: {}, headers: { "content-type": "application/json" },
    })).status).toBe(401);
    expect(calls).toEqual([]);

    const response = await requestPlayerApp("GET", query, {
      headers: { authorization: "Bearer sites-player-contract-fixture" },
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true, week, demo: true, profile: { id: actor.id }, development: null, gps: [], wellness: [], rpe: [],
    });
    expect(response.actorId).toBe(actor.id);
    expect(calls.slice(-2)).toEqual([
      "/rest/v1/rpc/read_performance_player_portal", "/rest/v1/rpc/read_courage_player_profile_modules",
    ]);
  } finally {
    global.fetch = fetchOriginal;
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
