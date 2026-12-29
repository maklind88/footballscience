import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import performanceEndpoint from "../api/performance-load-plan.js";
import history from "../api/_lib/performance-player-history.js";
import platformSecurity from "../api/_lib/platform-security.js";

// Multiple performance suites share the synthetic actor and the in-process request budget.
test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());

const playerId = "athlete-a";
const actor = { id: "5fde923a-69d6-4806-ba5c-c6a47cef514f", role: "performance", status: "active" };
const scope = {
  actor, canEdit: true,
  organizationId: "10000000-aaaa-4000-8000-000000000001",
  teamId: "10000000-aaaa-4000-8000-000000000002",
};
const historyPath = `/api/performance-load-plan?view=player-history&playerId=${playerId}`;
const rpeTable = "performance_rpe_checkins";
const wellnessTable = "performance_player_daily_wellness";
const empty = { ok: true, events: [], nextCursor: null };

async function send(handler, { url = historyPath, method = "GET", auth = "valid" } = {}) {
  const req = Readable.from([]);
  req.method = method;
  req.url = url;
  req.headers = auth ? { authorization: `Bearer ${auth}` } : {};
  const headers = {};
  const res = {
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

function fixture(overrides = {}) {
  const calls = [];
  const platform = { ok: true, actor, scope: {} };
  const handler = performanceEndpoint.createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActor: async (auth) => auth ? actor : null,
    readScope: async () => platform,
    resolveTeam: async (identity, action) => {
      calls.push({ identity, action });
      return scope;
    },
    readSources: async () => { throw new Error("History must not depend on the current Schedule."); },
    readHistoryRoster: async () => {
      calls.push("roster");
      return [{ id: playerId }];
    },
    readHistory: async (trustedScope, query) => {
      calls.push({ trustedScope, query });
      return empty;
    },
    ...overrides,
  });
  return { handler, platform, calls };
}

test("Player App submission history checks scoped Performance edit access and returns an empty private page", async () => {
  const { handler, calls, platform } = fixture();
  const result = await send(handler);
  expect(result.status).toBe(200);
  expect(result.body).toEqual(empty);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  expect(calls).toEqual([{ identity: platform, action: "write" }, "roster", {
    trustedScope: scope, query: { playerId, cursor: null },
  }]);

  for (const role of ["coach", "medical"]) {
    const viewer = fixture({ resolveTeam: async () => ({ ...scope, canEdit: false, actor: { ...actor, role } }) });
    expect((await send(viewer.handler)).status).toBe(403);
    expect(viewer.calls).toEqual([]);
  }
  expect((await send(fixture({ resolveTeam: async () => null }).handler)).status).toBe(403);
  const unbound = fixture({ readActor: async () => ({ ...actor, role: "guest", playerOnly: true }) });
  expect((await send(unbound.handler)).status).toBe(403);
  expect(unbound.calls).toEqual([]);
  expect((await send(handler, { auth: "" })).status).toBe(401);
  expect((await send(handler, { url: historyPath.replace(playerId, "different-team") })).status).toBe(404);
  expect(calls.at(-1)).toBe("roster");
});

test("Player App submission history rejects scope parameters, duplicate keys, malformed cursors and writes", async () => {
  const { handler, calls } = fixture();
  for (const suffix of ["&teamId=other", "&playerId=other", "&cursor=", "&cursor=invalid", "&view=checkins"]) {
    expect((await send(handler, { url: historyPath + suffix })).status).toBe(400);
  }
  const write = await send(handler, { method: "POST" });
  expect(write.status).toBe(405);
  expect(write.headers.allow).toBe("GET");
  expect(calls).toEqual([]);
});

test("authorized Performance staff can read exact archived Player App submission history", async () => {
  const url = historyPath.replace("view=player-history", "view=archived-player-history");
  const { handler, calls } = fixture({
    readArchivedPlayer: async (id) => id === playerId ? { player: { id }, through: "2026-12-03" } : null,
  });
  expect((await send(handler, { url })).body).toEqual(empty);
  expect(calls.at(-1)).toEqual({ trustedScope: scope, query: { playerId, cursor: null } });
  expect(calls).not.toContain("roster");
  expect((await send(handler, { url: url.replace(playerId, "another-player") })).status).toBe(404);
  expect((await send(handler, { url, method: "POST" })).status).toBe(405);
  expect((await send(fixture({ resolveTeam: async () => ({ ...scope, canEdit: false, actor: { ...actor, role: "coach" } }) }).handler,
    { url })).status).toBe(403);
});

test("Player App submission history rejects a different primary team or organization before reading the roster", async () => {
  const wrongId = "10000000-aaaa-4000-8000-000000000003";
  const matching = { teamId: scope.teamId, organizationId: scope.organizationId };
  for (const [primary, profile] of [
    [{ ...matching, teamId: wrongId }, null],
    [matching, { primaryOrganizationId: wrongId }],
  ]) {
    const { handler, calls } = fixture({
      readScope: async () => ({ ok: true, actor: { ...actor, profile }, scope: { primary } }),
    });
    expect((await send(handler)).status).toBe(403);
    expect(calls).toHaveLength(1);
  }
  const valid = fixture({
    readScope: async () => ({
      ok: true, actor: { ...actor, profile: { primaryTeamId: scope.teamId, primaryOrganizationId: scope.organizationId } },
      scope: { primary: matching },
    }),
  });
  expect((await send(valid.handler)).status).toBe(200);
});

test("Player App submission history merges durable rows with exact ordering and a private allowlist", async () => {
  const tiedAt = "2026-12-03T10:15:30.987654Z";
  const rpe = Array.from({ length: 31 }, (_, index) => ({
    activity_id: `session-${String(31 - index).padStart(2, "0")}`,
    answered_at: "2026-12-03T05:15:30.987654-05:00",
    rating: 8, activity_title: "Exclude this training title",
  }));
  const wellness = [
    { day: "2026-12-03", submitted_at: "2026-12-03T10:15:30.987655+00:00", soreness: 1, body_report: "Exclude symptoms" },
    { day: "2026-12-02", submitted_at: tiedAt, stress: 3 },
    { day: "2026-12-01", submitted_at: "2026-12-03T10:15:30.987653Z", fatigue: 4 },
  ];
  const calls = [];
  const readRows = async (table, args) => {
    calls.push({ table, args });
    if (table === rpeTable) return { ok: true, rows: args.or ? rpe.slice(-2) : rpe };
    return { ok: true, rows: args.submitted_at.startsWith("lte.") ? wellness.slice(1) : wellness };
  };
  const { handler } = fixture({ readHistory: (trustedScope, query) =>
    history.readPerformancePlayerHistory(trustedScope, query, readRows) });
  const page = await send(handler);
  expect(page.status).toBe(200);
  expect(page.body.events).toHaveLength(30);
  expect(page.body.events[0]).toEqual({
    id: expect.stringMatching(/^wellness:[a-f0-9]{64}$/),
    source: "player-app", kind: "wellness", title: "Wellness submitted", createdAt: "2026-12-03T10:15:30.987655Z",
  });
  expect(page.body.events[1]).toEqual({
    id: expect.stringMatching(/^rpe:[a-f0-9]{64}$/),
    source: "player-app", kind: "rpe", title: "RPE submitted", createdAt: tiedAt,
  });
  expect(page.body.nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);
  const wrongPlayer = `${historyPath.replace(playerId, "athlete-b")}&cursor=${page.body.nextCursor}`;
  expect((await send(handler, { url: wrongPlayer })).status).toBe(400);
  const next = await send(handler, { url: `${historyPath}&cursor=${page.body.nextCursor}` });
  expect(next.status).toBe(200);
  expect(next.body.events.map(({ kind, createdAt }) => [kind, createdAt])).toEqual([
    ["rpe", tiedAt], ["rpe", tiedAt], ["wellness", tiedAt], ["wellness", "2026-12-03T10:15:30.987653Z"],
  ]);
  expect(next.body.nextCursor).toBeNull();
  expect(new Set([...page.body.events, ...next.body.events].map(({ id }) => id)).size).toBe(34);
  const repeated = await send(handler);
  expect(repeated.body).toEqual(page.body);

  const scoped = { organization_id: `eq.${scope.organizationId}`, team_id: `eq.${scope.teamId}`, player_id: `eq.${playerId}`, limit: "31" };
  expect(calls[0]).toEqual({ table: rpeTable, args: { ...scoped, select: "activity_id,answered_at",
    answered_at: "not.is.null", order: "answered_at.desc,activity_id.desc" } });
  expect(calls[1]).toEqual({ table: wellnessTable, args: { ...scoped, select: "day,submitted_at",
    submitted_at: "not.is.null", order: "submitted_at.desc,day.desc" } });
  expect(calls[2].args.or).toBe(`(answered_at.lt.${tiedAt},and(answered_at.eq.${tiedAt},activity_id.lt."session-03"))`);
  expect(calls[3].args.submitted_at).toBe(`lte.${tiedAt}`);
});

test("Player App submission history fails closed when a durable source is unavailable", async () => {
  const readRows = async (table) => table === wellnessTable ? { ok: false } : { ok: true, rows: [] };
  const { handler } = fixture({ readHistory: (trustedScope, query) =>
    history.readPerformancePlayerHistory(trustedScope, query, readRows) });
  const result = await send(handler);
  expect(result.status).toBe(503);
  expect(result.body).toEqual({ ok: false, reason: "Player App submissions are temporarily unavailable." });
});
