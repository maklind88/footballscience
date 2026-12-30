import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { test } from "node:test";
import playerAccess from "./server/player-access.cjs";
import session from "./server/session.cjs";
import sessionRelay from "./server/session-relay.cjs";
import account from "./server/account.cjs";
import photo from "./server/photo.cjs";
import checkins from "../../api/performance-rpe.js";

const id = "7638fb89-a40d-4974-bb53-b3df060dcef2";
const actor = { id, status: "active", role: "guest", playerOnly: true };
const productionUrl = "https://bustidorxevacosqhkcz.supabase.co";
const stagingUrl = "https://pokrksgempkuraueglpu.supabase.co";
const config = () => ({ url: productionUrl, anonKey: "anon-test", serviceRoleKey: "service-test" });
const authHeaders = { authorization: "Bearer qa", "Content-Type": "application/json" };

async function request(handler, method, pathname, body, extraHeaders) {
  const req = Object.assign(Readable.from(body == null ? [] : [Buffer.from(JSON.stringify(body))]),
    { method, url: pathname, headers: { ...authHeaders, ...extraHeaders } });
  const headers = new Map();
  const res = { setHeader: (key, value) => headers.set(key.toLowerCase(), value), end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

test("player session relay requires the server secret and sends only an allowlisted Auth action", async () => {
  const calls = [];
  const secret = "a".repeat(64);
  const endpoint = "/api/player-app?operation=session-relay";
  const headers = { "x-football-science-session-relay": secret };
  const handler = sessionRelay.createSessionRelayHandler({ config, secret: () => secret,
    fetchAuth: async (url, options) => {
      calls.push({ url, options });
      return Response.json({ access_token: "fixture.access.token", refresh_token: "fixture-refresh", expires_in: 3600,
        user: { id, email: "private@example.invalid", app_metadata: { role: "guest", status: "active", unrelated: true } } });
    },
  });
  const body = { action: "refresh_token", refresh_token: "fixture-refresh" };
  const missing = await request(handler, "POST", endpoint, body);
  assert.equal(missing.status, 403);
  assert.equal(missing.headers.has("x-football-science-session-relay"), false);
  assert.equal((await request(handler, "POST", endpoint, { ...body, destination: "https://example.invalid" }, headers)).status, 400);
  assert.equal(calls.length, 0);
  const response = await request(handler, "POST", endpoint, body, headers);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-football-science-session-relay"), "1");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(response.body, { access_token: "fixture.access.token", refresh_token: "fixture-refresh", expires_in: 3600,
    user: { id, app_metadata: { role: "guest", status: "active" } } });
  assert.equal(calls[0].url, `${productionUrl}/auth/v1/token?grant_type=refresh_token`);
  assert.deepEqual(JSON.parse(calls[0].options.body), { refresh_token: "fixture-refresh" });
  assert.equal(calls[0].options.headers["X-Football-Science-Session-Relay"], undefined);
});

test("the built player project only ships the standalone UI and five player functions", async () => {
  const root = new URL("./.vercel/output/", import.meta.url);
  const html = await readFile(new URL("static/index.html", root), "utf8");
  assert.match(html, /data-player-app="standalone"/);
  assert.match(html, /src="\/player\.js"/);
  assert.deepEqual((await readdir(new URL("static/", root))).sort(), ["assets", "index.html", "player-nutrition.css", "player.css", "player.js"]);
  assert.deepEqual((await readdir(new URL("static/assets/", root))).sort(), ["football-science-mark.png"]);
  assert.deepEqual((await readdir(new URL("functions/api/", root))).sort(),
    ["account.func", "checkins.func", "nutrition.func", "photo.func", "session.func"]);
  const { version, routes } = JSON.parse(await readFile(new URL("config.json", root), "utf8"));
  assert.equal(version, 3);
  assert.equal(routes.find((route) => route.src === "/").dest, "/index.html");
  assert.equal(routes[0].headers["Cache-Control"], "no-store");
  for (const name of ["session", "checkins", "account", "photo", "nutrition"]) {
    const path = new URL(`functions/api/${name}.func/`, root);
    const settings = JSON.parse(await readFile(new URL(".vc-config.json", path), "utf8"));
    assert.equal(settings.runtime, "nodejs24.x");
    const bundle = await import(new URL(settings.handler, path));
    assert.equal(typeof bundle.default, "function");
  }
});

test("Vercel production and preview fail closed if they point to the other Supabase project", async () => {
  const values = config();
  assert.deepEqual(playerAccess.playerConfig({ VERCEL_ENV: "production" }, values), values);
  assert.equal(playerAccess.playerConfig({ VERCEL_ENV: "preview" }, values), null);
  assert.equal(playerAccess.playerConfig({ VERCEL_ENV: "production" }, { ...values, url: stagingUrl }), null);
  assert.equal(playerAccess.playerConfig({}, values), null);
  const app = session.createSessionHandler({ config: () => null, fetchAuth: () => assert.fail("Auth was accessed") });
  assert.equal((await request(app, "POST", "/api/session", {})).status, 503);
});

test("only a verified bound player can get a token from the standalone login", async () => {
  const binds = [];
  const options = {
    config,
    fetchAuth: async (url, { body }) => {
      assert.equal(url, `${productionUrl}/auth/v1/token?grant_type=password`);
      assert.equal(JSON.parse(body).email, "player@example.com");
      return Response.json({ user: { id }, access_token: "qa-token", refresh_token: "qa-refresh" });
    },
    bind: async (authorization) => {
      binds.push(authorization);
      return { actor };
    },
  };
  const credentials = { email: " Player@example.com ", password: "test-only" };
  const signedIn = await request(session.createSessionHandler(options), "POST", "/api/session", credentials);
  assert.equal(signedIn.status, 200);
  assert.deepEqual(signedIn.body, { ok: true, session: { access_token: "qa-token" } });
  assert.deepEqual(binds, ["Bearer qa-token"]);
  const denied = session.createSessionHandler({ ...options, bind: async () => ({ status: 403 }) });
  assert.equal((await request(denied, "POST", "/api/session", credentials)).status, 403);
  assert.equal((await request(denied, "GET", "/api/session")).status, 405);
  const bind = (user, record) => playerAccess.readBoundPlayer("Bearer qa", {
    readActor: async () => user,
    rpc: async () => record,
  });
  assert.equal((await bind({ ...actor, role: "coach" }, { playerId: "subject" })).status, 403);
  assert.equal((await bind(actor, null)).status, 403);
  assert.equal((await bind({ ...actor, playerOnly: false }, { playerId: "subject" })).status, 403);
  assert.equal((await bind(actor, { playerId: "subject" })).actor.id, id);
});

test("account and photo edits require an active player and use only self-service fields", async () => {
  const writes = [];
  const options = {
    config,
    bind: async () => ({ actor }),
    save: async (_target, auth, patch) => {
      writes.push({ auth, patch });
      return { ok: true, user: { id, firstName: "Taylor", lastName: "Player" } };
    },
  };
  const body = { action: "name", firstName: "Taylor", lastName: "Player", id: "someone-else", role: "admin", email: "other@example.com", password: "ignored" };
  const handler = account.createAccountHandler(options);
  assert.equal((await request(handler, "PATCH", "/api/account", body)).status, 200);
  assert.deepEqual(writes, [{ auth: "Bearer qa", patch: { data: { firstName: "Taylor", lastName: "Player" } } }]);
  assert.equal((await request(handler, "GET", "/api/account")).status, 405);
  const revoked = { ...options, bind: async () => ({ status: 403 }) };
  assert.equal((await request(account.createAccountHandler(revoked), "PATCH", "/api/account", body)).status, 403);
  assert.equal((await request(photo.createPhotoHandler(revoked), "POST", "/api/photo", body)).status, 403);
  const realPhoto = photo.createPhotoHandler({ config, bind: options.bind });
  assert.equal((await request(realPhoto, "POST", "/api/photo", { userId: "someone-else" })).status, 403);
  assert.equal(writes.length, 1);
});

test("standalone check-ins require the production schema even for an isolated RPE practice account", async () => {
  const week = "2026-11-23";
  const activityId = "performance-qa-session";
  const calls = [];
  let schemaInstalled = true;
  const mock = checkins.createRpeResponseHandler({
    standalone: true,
    readActor: async () => actor,
    now: () => new Date("2026-11-28T15:00:00Z"),
    rpc: async (name, params) => {
      calls.push({ name, params });
      if (name === "read_courage_player_profile_modules") return schemaInstalled ? null : undefined;
      if (name === "submit_performance_rpe") return "saved";
      return { playerId: `performance-qa-${id}`, demo: true, wellness: [], rpe: [{ activityId, date: week, rating: null }] };
    },
  });
  const path = `/api/checkins?week=${week}`;
  const data = await request(mock, "GET", path);
  assert.equal(data.status, 200);
  assert.equal(data.body.demo, true);
  assert.equal(data.body.profile.id, id);
  assert.equal(calls.at(-1).name, "read_courage_player_profile_modules");
  for (const rating of [0, 11]) assert.equal((await request(mock, "POST", path, { week, activityId, rating })).status, 400);
  assert.equal(calls.length, 2);
  for (const rating of [1, 10]) {
    assert.equal((await request(mock, "POST", path, { week, activityId, rating })).body.rating, rating);
    assert.equal(calls.at(-1).params.p_rating, rating);
  }
  schemaInstalled = false;
  assert.equal((await request(mock, "GET", path)).status, 503);
});
