import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import endpoint from "../api/performance-load-plan.js";
import sources from "../api/_lib/performance-load-sources.js";
import security from "../api/_lib/platform-security.js";

const actorId = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const userId = "d40e552e-451e-48c8-bf59-cd4ba9ce8693";
const teamId = "c42c5d9e-d78b-4267-9ad8-1663360a84fe";
const organizationId = "8065153f-58c1-4955-a0ee-361a4255431b";
const week = "2026-11-23";
const url = "view=wellness-test&week=" + week;
const player = { id: "isolated-account", name: "Test Spelare" };
const linked = "2026-11-25T02:15:00+00:00"; // Still November 24 in New York.
const registered = { user_id: userId, player_id: player.id, recipient_linked_at: linked };
const binding = { player_id: player.id, linked_at: linked };
const ratings = { date: "2026-11-24", source: "player", stress: "4 / 5", fatigue: "3 / 5", soreness: "5 / 5",
  sleepQuality: "4 / 5", wellnessScore: 4, editedAt: "2026-11-25T02:44:00.123456+00:00" };
const row = { ...ratings, playerId: player.id, score: null, sleepMinutes: 420, sleepSource: "oura_csv",
  privateNotes: "private", seasonAverage: 3, seasonCount: 5, painAreas: ["left-knee"], history: [{}] };
const payload = { linkedPlayerIds: [player.id], wellness: [row], deviceSleep: [{ sleepMinutes: 500 }], rpe: [{ rating: 9 }] };

test.beforeEach(() => security.rateLimitBuckets.clear());

async function request(options = {}) {
  const calls = { queries: [], rpc: [], team: [], role: [] };
  const actor = { id: actorId, status: "active", role: "admin", appMetadataRole: "admin", ...options.actor };
  const handler = endpoint.createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActor: async (auth, { fresh }) => {
      calls.fresh = fresh;
      return auth ? actor : null;
    },
    readScope: async () => ({
      ok: true, actor: { id: options.scopeActorId ?? actorId, status: "active" },
      scope: {
        teams: [{ id: teamId, status: "active", organizationId }],
        memberships: [{ scope: "team", organizationId, teamId, role: options.membership ?? "admin", status: "active" }],
      },
    }),
    resolveTeam: (platform, mode) => {
      calls.role.push(mode);
      return sources.resolvePerformanceTeam(platform, mode, async () => ({
        ok: true, rows: options.wrongTeam ? [] : [{ id: teamId, organization_id: organizationId }],
      }));
    },
    readHistoryRoster: async () => options.roster ?? [player, { id: "another", name: "Team member" }],
    wellnessTestRows: async (table, params) => {
      calls.queries.push({ table, params });
      if (table === "performance_gps_test_accounts") return { ok: true, rows: options.registry ?? [registered] };
      if (table === "performance_player_accounts") return { ok: true, rows: options.links ?? [binding] };
      throw new Error("Unexpected lookup.");
    },
    wellnessTestRpc: async (op, args) => {
      calls.rpc.push({ op, args });
      if (options.rpcError) throw options.rpcError;
      return options.data ?? payload;
    },
    readSources: async () => { calls.team.push("schedule"); return {}; },
    checkins: async () => {
      calls.team.push("checkins");
      return { status: 200, payload: { ok: true, week, wellness: [] } };
    },
    rpc: async () => { calls.team.push("plan"); throw new Error("Unexpected plan access."); },
  });
  const method = options.method ?? "GET";
  const req = Object.assign(Readable.from(method === "POST" ? [JSON.stringify({ week, action: "open-rpe" })] : []), {
    method, url: "/api/performance-load-plan?" + (options.query ?? url),
    headers: options.anonymous ? {} : { authorization: "Bearer fixture" },
  });
  const res = { setHeader(name, value) { this[name.toLowerCase()] = value; }, end(text) { this.body = JSON.parse(text); } };
  await handler(req, res);
  expect(res["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, body: res.body, calls };
}

test("only explicit test requests read the registered account and expose exactly its current-week responses", async () => {
  const unedited = { ...ratings, date: "2026-11-29" };
  delete unedited.editedAt;
  const data = { ...payload, wellness: [
    { ...row, date: week }, row, { ...row, date: "2026-11-30" },
    { ...row, playerId: "another" }, { ...row, source: "import", score: 90 },
    { ...row, date: "2026-11-26", stress: "invalid" }, { ...unedited, playerId: player.id, score: null },
  ] };
  const result = await request({ data });
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ ok: true, week, wellness: [ratings, unedited] });
  const filters = { organization_id: "eq." + organizationId, team_id: "eq." + teamId, limit: "2" };
  expect(result.calls).toEqual({
    fresh: true, role: ["write"], team: [],
    queries: [
      { table: "performance_gps_test_accounts", params: { ...filters, select: "player_id,user_id,recipient_linked_at" } },
      { table: "performance_player_accounts", params: { ...filters, select: "player_id,linked_at",
        user_id: "eq." + userId, revoked_at: "is.null", demo_until: "is.null" } },
    ],
    rpc: [{ op: "read_performance_player_checkins_with_sleep", args: { p_actor_id: actorId,
      p_organization_id: organizationId, p_team_id: teamId, p_week: week, p_player_ids: [player.id], p_activity_ids: [] } }],
  });
});

test("the normal team read exposes just an admin capability, without loading test data", async () => {
  const query = "view=checkins&week=" + week;
  const result = await request({ query });
  expect(result.body).toEqual({ ok: true, week, wellness: [], canViewWellnessTest: true });
  expect(result.calls).toMatchObject({ team: ["schedule", "checkins"], queries: [], rpc: [] });
  for (const overrides of [{ query: query + "&player=another" }, { membership: "performance" },
    { actor: { appMetadataRole: "performance" } }, { method: "POST" }]) {
    const response = await request({ query, ...overrides });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true, week, wellness: [] });
    expect(response.calls).toMatchObject({ queries: [], rpc: [] });
  }
});

test("test reads require authenticated admin and a matching active Performance team admin membership", async () => {
  for (const overrides of [{ anonymous: true }, { actor: { appMetadataRole: undefined } }, { actor: { status: "paused" } },
    { actor: { role: "performance" } }, { actor: { playerOnly: true } }, { scopeActorId: userId }, { wrongTeam: true },
    ...["coach", "medical", "performance", "club-admin", "team-admin"].map(membership => ({ membership }))]) {
    const response = await request(overrides);
    expect([401, 403]).toContain(response.status);
    expect(response.calls).toMatchObject({ queries: [], rpc: [], team: [] });
  }
});

test("test reads refuse client selection, ambiguous views, non-Mondays and writes without fallback", async () => {
  for (const query of [url + "&player=" + player.id, url + "&playerId=another", url + "&teamId=" + teamId,
    url + "&week=" + week, url + "&view=checkins", "view=checkins&" + url, "view=wellness-test",
    "view=wellness-test&week=2026-11-24", "view=wellness-test&week=2026-11-31"]) {
    expect(await request({ query })).toMatchObject({ status: 400, calls: { queries: [], rpc: [], team: [] } });
  }
  expect(await request({ method: "POST" })).toMatchObject({ status: 405, calls: { queries: [], rpc: [], team: [] } });
});

test("missing, ambiguous, relinked or reporting players are never exposed in the isolated view", async () => {
  for (const overrides of [{ registry: [] }, { registry: [registered, registered] }, { links: [] },
    { links: [binding, binding] }, { links: [{ ...binding, player_id: "another" }] },
    { links: [{ ...binding, linked_at: "2026-11-26T02:30:00Z" }] }, { roster: [] }, { roster: [player, player] },
    { roster: [{ ...player, name: "Team member" }] }, { roster: [{ ...player, archivedAt: linked }] },
    { roster: [{ ...player, rosterType: "trial" }] }]) {
    expect(await request(overrides)).toMatchObject({ status: 403, calls: { rpc: [], team: [] } });
  }
  for (const linkedPlayerIds of [[], ["another"], [player.id, "another"]]) {
    expect((await request({ data: { ...payload, linkedPlayerIds } })).status).toBe(403);
  }
});

test("test reads fail closed on RPC denials, duplicate dates or inconsistent scores", async () => {
  expect((await request({ rpcError: { code: "42501" } })).status).toBe(403);
  for (const wellness of [undefined, [row, row], [{ ...row, wellnessScore: 4.75 }]]) {
    const response = await request({ data: { ...payload, wellness } });
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ ok: false, reason: "Test Wellness is temporarily unavailable." });
  }
  expect((await request({ data: { ...payload, wellness: [] } })).body).toEqual({ ok: true, week, wellness: [] });
});
