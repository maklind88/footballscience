import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import playerApp from "../api/player-app.js";
import adminRequests from "../api/player-account-requests.js";
import registration from "../apps/player/server/registration.cjs";
import setup from "../apps/player/server/account-setup.cjs";
import invitations from "../apps/player/server/invitation.cjs";
import playerSession from "../apps/player/server/session.cjs";
import playerAccess from "../apps/player/server/player-access.cjs";
import auth from "../api/_lib/supabase-admin.js";

const actorId = "5121c05d-5fea-4e77-9882-c0d7bdf69cba";
const requestId = "a1f611ac-d346-436e-87cc-a237fe56ca75";
const config = () => ({ url: "https://example.invalid", serviceRoleKey: "synthetic" });
const liveRegistrationConfig = () => ({
  ...config(), url: "https://bustidorxevacosqhkcz.supabase.co", anonKey: "synthetic-anon",
});
const applicant = { firstName: "  Alex ", lastName: " Athlete ", email: "  Alex@Example.Invalid  " };
const admin = { id: actorId, role: "club-admin", status: "active" };
const requestPath = "/api/player-app?operation=account-request";
const adminPath = "/api/player-account-requests";
const linkedAccountsPath = `${adminPath}?view=accounts`;
const linkedAccount = {
  playerId: "former-squad-player",
  userId: requestId,
  linkedAt: "2026-11-30T13:00:00.123456+00:00",
};

test("Team lists only scoped account summaries even when the player is absent from Squad", async () => {
  let actor = admin;
  let inScope = false;
  let lookups = 0;
  const handler = adminRequests.createPlayerAccountRequestsHandler({
    config, readActor: async () => actor,
    readRoster: async () => { throw new Error("Synthetic roster unavailable"); },
    rpc: async (_target, name, fields) => {
      expect(name).toBe("manage_player_app_accounts");
      expect(fields).toEqual({ p_actor_id: actorId });
      lookups += 1;
      return inScope ? [{ ...linkedAccount, email: "qa-player@example.invalid", canSetPassword: true, privateField: "never" }] : null;
    },
  });
  actor = { ...admin, role: "coach" };
  expect((await request(handler, "GET", linkedAccountsPath)).status).toBe(403);
  expect(lookups).toBe(0);
  actor = admin;
  expect((await request(handler, "GET", linkedAccountsPath)).status).toBe(403);
  inScope = true;
  expect((await request(handler, "GET", linkedAccountsPath)).body).toEqual({
    ok: true,
    accounts: [{ ...linkedAccount, name: "Squad player", email: "qa-player@example.invalid", canSetPassword: true }],
  });
});

test("Team password change and access revocation apply to the exact binding used by Player App", async () => {
  const email = "qa-player@example.invalid";
  const player = { id: linkedAccount.userId, role: "guest", playerOnly: true, status: "active" };
  let password = "Original-fixture-password";
  let linked = true;
  let authCalls = 0;
  const auditEvents = [];
  const bind = (token) => playerAccess.readBoundPlayer(token, {
    readActor: async () => player,
    rpc: async (name, fields) => {
      expect(name).toBe("read_performance_player_portal");
      expect(fields.p_user_id).toBe(player.id);
      return linked ? { playerId: linkedAccount.playerId } : null;
    },
  });
  const session = playerSession.createSessionHandler({
    config, bind,
    fetchAuth: async (_url, options) => {
      const input = JSON.parse(options.body);
      if (input.email !== email || input.password !== password) return Response.json({}, { status: 400 });
      return Response.json({ access_token: "synthetic-player-session", user: { id: player.id } });
    },
  });
  const handler = adminRequests.createPlayerAccountRequestsHandler({
    config, readActor: async () => admin,
    rpc: async (_target, name, fields) => {
      expect(name).toBe("manage_player_app_accounts");
      expect(fields).toMatchObject({ p_actor_id: actorId, p_player_id: linkedAccount.playerId, p_user_id: player.id });
      if (!linked || fields.p_linked_at !== linkedAccount.linkedAt) return { status: "stale" };
      if (fields.p_action === "password-target") return { status: "ready", userId: player.id };
      expect(fields.p_action).toBe("revoke");
      linked = false;
      return { status: "revoked" };
    },
    fetchAuth: async (url, options) => {
      expect(url).toBe(`https://example.invalid/auth/v1/admin/users/${player.id}`);
      authCalls += 1;
      if (options.method === "GET") return Response.json({
        id: player.id, email_confirmed_at: "2026-11-29T12:00:00Z", app_metadata: { role: "player-portal" },
      });
      expect(options.method).toBe("PUT");
      expect(Object.keys(JSON.parse(options.body))).toEqual(["password"]);
      password = JSON.parse(options.body).password;
      return Response.json({ id: player.id });
    },
    audit: async (actor, event) => { auditEvents.push({ actor, event }); },
  });
  const original = password;
  const replacement = "Replacement-fixture-password";
  const login = (password) => request(session, "POST", "/api/player-app?operation=session", { body: { email, password } });
  const mutate = (body) => request(handler, "PATCH", linkedAccountsPath, { body });
  expect((await login(original)).status).toBe(200);
  expect((await mutate({ ...linkedAccount, action: "set-password", password: "short" })).status).toBe(400);
  expect((await mutate({ ...linkedAccount, action: "set-password", password: replacement, teamId: actorId })).status).toBe(400);
  expect((await mutate({ ...linkedAccount, action: "revoke", linkedAt: "2026-11-30T13:00:00.123455+00:00" })).status).toBe(409);
  expect(authCalls).toBe(0);

  const reset = await mutate({ ...linkedAccount, action: "set-password", password: replacement });
  expect(reset.status).toBe(200);
  expect(reset.body).toEqual({ ok: true });
  expect((await login(original)).status).toBe(401);
  expect((await login(replacement)).status).toBe(200);

  expect((await mutate({ ...linkedAccount, action: "revoke" })).status).toBe(200);
  expect((await bind("Bearer synthetic-player-session")).status).toBe(403);
  expect((await login(replacement)).status).toBe(403);
  expect((await mutate({ ...linkedAccount, action: "set-password", password: original })).status).toBe(409);
  expect(authCalls).toBe(2);
  expect(auditEvents.map(({ event }) => event.action)).toEqual(["player_app.password_changed", "player_app.access_revoked"]);
  expect(JSON.stringify(auditEvents)).not.toContain(replacement);
});

test("Team reports rejected passwords without exposing the submitted password or upstream diagnostics", async () => {
  const password = "Weak-fixture-password-123";
  const internalDiagnostic = `Internal diagnostic for ${password}`;
  let rejection = {};
  let auditCalls = 0;
  const handler = adminRequests.createPlayerAccountRequestsHandler({
    config, readActor: async () => admin,
    rpc: async () => ({ status: "ready", userId: linkedAccount.userId }),
    fetchAuth: async (_url, { method }) => method === "GET"
      ? Response.json({ id: linkedAccount.userId, email_confirmed_at: "2026-11-29T12:00:00Z",
        app_metadata: { role: "player-portal" } })
      : Response.json({ msg: internalDiagnostic, ...rejection.body }, { status: 422, headers: rejection.headers }),
    audit: async () => { auditCalls += 1; },
  });

  for (const response of [
    { body: { error_code: "weak_password" } },
    { headers: { "x-sb-error-code": "weak_password" } },
  ]) {
    rejection = response;
    const result = await request(handler, "PATCH", linkedAccountsPath, {
      body: { ...linkedAccount, action: "set-password", password },
    });
    expect(result.status).toBe(422);
    expect(result.body).toMatchObject({ ok: false, code: "weak_password", reason: expect.stringContaining("security requirements") });
    expect(JSON.stringify(result.body)).not.toContain(password);
    expect(JSON.stringify(result.body)).not.toContain(internalDiagnostic);
  }

  rejection = { body: { error_code: "unexpected_failure" } };
  const unknown = await request(handler, "PATCH", linkedAccountsPath, {
    body: { ...linkedAccount, action: "set-password", password },
  });
  expect(unknown.status).toBe(503);
  expect(JSON.stringify(unknown.body)).not.toContain(internalDiagnostic);
  expect(auditCalls).toBe(0);
});

test("club admins can create a code only for a current Squad profile and only its digest reaches storage", async () => {
  const path = `${adminPath}?view=invitations`;
  let stored;
  const handler = adminRequests.createPlayerAccountRequestsHandler({
    config, readActor: async () => admin,
    readRoster: async () => [{ id: "player-fixture", name: "Test Player" }],
    rpc: async (_target, name, fields) => {
      expect(name).toBe("manage_player_invitations");
      if (!fields.p_player_id) return [];
      stored = fields;
      return { status: "created", id: requestId, expiresAt: "2026-12-07T00:00:00Z" };
    },
  });
  expect((await request(handler, "POST", path, { body: { playerId: "outside-squad" } })).status).toBe(404);
  expect(stored).toBeUndefined();
  const { status, body } = await request(handler, "POST", path, { body: { playerId: "player-fixture" } });
  expect(status).toBe(201);
  expect(body.code).toMatch(/^[0-9A-F]{5}(?:-[0-9A-F]{5}){3}$/);
  expect(stored).toMatchObject({ p_actor_id: actorId, p_player_id: "player-fixture" });
  expect(stored.p_code_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(stored)).not.toContain(body.code);
});

test("code registration uses an invitation-owned identity and its fixed verification redirect", async () => {
  const path = "/api/player-app?operation=account-invite";
  const body = { email: "Player@Example.Invalid", code: "ABCDE-12345-ABCDE-12345", password: "Fixture-password!" };
  const delivery = [];
  const handler = invitations.createInvitationRegistrationHandler({
    config: liveRegistrationConfig,
    rpc: async (_target, name, fields) => {
      expect(name).toBe("reserve_player_invitation");
      expect(fields.p_email).toBe("player@example.invalid");
      expect(fields.p_code_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(fields)).toHaveLength(2);
      return { id: requestId, firstName: "Test", lastName: "Player", action: "create" };
    },
    fetchAuth: async (url, options) => {
      const payload = JSON.parse(options.body);
      delivery.push({ url, payload });
      if (url.endsWith("/admin/users")) return Response.json({ id: actorId, ...payload });
      return Response.json({});
    },
  });
  expect((await request(handler, "POST", path, { body: { ...body, playerId: "other" } })).status).toBe(400);
  expect(delivery).toHaveLength(0);
  expect((await request(handler, "POST", path, { body })).status).toBe(202);
  expect(delivery).toHaveLength(2);
  expect(delivery[0].payload).toMatchObject({ email_confirm: false, password: body.password,
    app_metadata: { role: "player-portal", player_request_id: requestId, player_invitation: true } });
  expect(new URL(delivery[1].url).searchParams.get("redirect_to")).toBe("https://player.footballscience.xyz/?setup=1");
  expect(delivery[1].payload).toEqual({ email: "player@example.invalid" });
});

test("activation uses the authenticated player identity and current server roster only", async () => {
  const path = "/api/player-app?operation=account-invite-activation";
  let actor = admin;
  const calls = [];
  const handler = invitations.createInvitationActivationHandler({
    config, readActor: async () => actor,
    readRoster: async () => [{ id: "player-fixture" }],
    rpc: async (_target, name, fields) => { calls.push([name, fields]); return "linked"; },
  });
  expect((await request(handler, "POST", path, { body: {} })).status).toBe(403);
  expect(calls).toHaveLength(0);
  actor = { ...admin, role: "guest", playerOnly: true, playerRegistration: true };
  expect((await request(handler, "POST", path, { body: {} })).body).toEqual({ ok: true, linked: false });
  actor.playerInvitation = true;
  const response = await request(handler, "POST", path, { body: {} });
  expect(response.body).toEqual({ ok: true, linked: true });
  expect(calls).toEqual([["activate_player_invitation", { p_user_id: actorId, p_roster_ids: ["player-fixture"] }]]);
});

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

test("registration creates a restricted unconfirmed identity and uses the fixed email setup callback", async () => {
  const authCalls = [];
  const handler = registration.createPlayerRegistrationHandler({
    config: liveRegistrationConfig,
    rpc: async (_target, operation) => {
      expect(operation).toBe("prepare_player_registration");
      return { action: "create", id: requestId };
    },
    fetchAuth: async (url, options) => {
      const current = { url: new URL(url), body: JSON.parse(options.body), headers: options.headers };
      authCalls.push(current);
      return current.url.pathname.endsWith("/admin/users")
        ? Response.json({ id: actorId, email: current.body.email, app_metadata: current.body.app_metadata })
        : Response.json({});
    },
  });
  const response = await request(handler, "POST", "/api/player-app?operation=account-registration", { body: applicant });
  expect(response.status).toBe(202);
  expect(response.body).toEqual({ ok: true });
  expect(authCalls).toHaveLength(2);
  expect(authCalls[0].body).toMatchObject({
    email: "alex@example.invalid",
    email_confirm: false,
    app_metadata: { role: "player-portal", status: "active", player_request_id: requestId },
    user_metadata: { firstName: "Alex", lastName: "Athlete" },
  });
  expect(authCalls[0].body.password).toMatch(/^Aa1![A-Za-z0-9_-]{43}$/);
  expect(authCalls[1].url.pathname).toBe("/auth/v1/recover");
  expect(authCalls[1].url.searchParams.get("redirect_to")).toBe("https://player.footballscience.xyz/?setup=1");
  expect(authCalls[1].body).toEqual({ email: "alex@example.invalid" });
});

test("preview registration cannot send links to the live portal or create identities", async () => {
  const unexpected = () => { throw new Error("Preview must stay side-effect free."); };
  const handler = registration.createPlayerRegistrationHandler({
    config: () => ({ ...liveRegistrationConfig(), url: "https://pokrksgempkuraueglpu.supabase.co" }),
    rpc: unexpected,
    fetchAuth: unexpected,
  });
  const response = await request(handler, "POST", "/api/player-app?operation=account-registration", { body: applicant });
  expect(response.status).toBe(503);
  expect(response.body.reason).toBe("Could not send your setup link. Try again shortly.");
});

test("registration never edits or emails a separate existing account", async () => {
  let reads = 0;
  const authCalls = [];
  const handler = registration.createPlayerRegistrationHandler({
    config: liveRegistrationConfig,
    rpc: async () => (++reads === 1 ? { action: "create", id: requestId } : { action: "none" }),
    fetchAuth: async (url) => {
      authCalls.push(url);
      return Response.json({ code: "email_exists" }, { status: 422 });
    },
  });
  expect((await request(handler, "POST", requestPath, { body: applicant })).body).toEqual({ ok: true });
  expect(reads).toBe(2);
  expect(authCalls.map((url) => new URL(url).pathname)).toEqual(["/auth/v1/admin/users"]);
});

test("only a server-marked portal account can set a password before approval", async () => {
  const pending = auth.normalizePlatformUser({
    id: actorId, app_metadata: { role: "player-portal", player_request_id: requestId },
    user_metadata: { role: "admin" },
  });
  expect(pending).toMatchObject({ id: actorId, role: "guest", playerOnly: true, playerRegistration: true });
  const legacy = auth.normalizePlatformUser({
    id: actorId, app_metadata: { role: "guest" }, user_metadata: { role: "player-portal", player_request_id: requestId },
  });
  expect(legacy.playerRegistration).toBeUndefined();
  const path = "/api/player-app?operation=account-setup";
  const token = "Bearer setup-token";
  const body = { password: "synthetic-password" };
  const blocked = setup.createAccountSetupHandler({ config, readActor: async () => legacy,
    saveUser: () => { throw new Error("Legacy account reached setup"); } });
  expect((await request(blocked, "PATCH", path, { body, token })).status).toBe(403);
  const allowed = setup.createAccountSetupHandler({ config, readActor: async () => pending,
    saveUser: async (_target, credential, values) => {
      expect(credential).toBe(token);
      expect(values).toEqual(body);
      return { ok: true, user: { id: actorId } };
    } });
  expect((await request(allowed, "PATCH", path, { body: { ...body, userId: requestId }, token })).status).toBe(400);
  expect((await request(allowed, "PATCH", path, { body, token })).body).toEqual({ ok: true });
});

test("approval requires canonical scope and a current Squad selection", async () => {
  const operations = [];
  let scoped = false;
  let rosterCalls = 0;
  let state = "linked";
  const handler = adminRequests.createPlayerAccountRequestsHandler({ config, readActor: async () => admin,
    rpc: async (_config, operation, fields) => {
      operations.push({ operation, fields });
      if (operation === "get_player_account_requests") return scoped ? [] : null;
      return state;
    },
    readRoster: async () => {
      rosterCalls += 1;
      return [{ id: "current-player", name: "Current Player", number: "9" }];
    } });
  const submit = playerId => request(handler, "PATCH", adminPath, { body: { id: requestId, playerId } });
  expect((await submit("current-player")).status).toBe(403);
  expect(rosterCalls).toBe(0);
  scoped = true;
  expect((await submit("outside-roster")).status).toBe(404);
  expect((await submit("current-player")).status).toBe(200);
  expect(operations.at(-1)).toEqual({
    operation: "approve_player_account_request",
    fields: { p_actor_id: actorId, p_request_id: requestId, p_player_id: "current-player" },
  });
  state = "not_ready";
  expect((await submit("current-player")).status).toBe(409);
});

test("the inbox supplies only eligible roster display fields after a ready request is visible", async () => {
  const handler = adminRequests.createPlayerAccountRequestsHandler({ config, readActor: async () => admin,
    rpc: async () => [{ id: requestId, registration: "ready" }],
    readRoster: async () => [
      { id: "squad-player-1", name: "Current Player", shirtNumber: 9, private: "withheld" },
      { id: "performance-qa-example", name: "Synthetic record" },
    ] });
  const response = await request(handler, "GET", adminPath);
  expect(response.body.players).toEqual([{ id: "squad-player-1", name: "Current Player", number: "9" }]);
});
