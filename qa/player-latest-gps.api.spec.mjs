import { expect, test } from "@playwright/test";
import latestGps from "../apps/player/server/gps-latest.cjs";
import platformSecurity from "../api/_lib/platform-security.js";

const actor = { id: "a6fab77f-66aa-4dd0-84d7-b6de00107bcc", role: "guest", status: "active", playerOnly: true };
const playerId = "current-player";
const scope = {
  organization_id: "a40cb620-63b5-41da-99d8-dc9cf324c86d",
  team_id: "6309bed5-396f-4674-929d-beb6d9e2131d",
  player_id: playerId,
};
const schedule = [
  { id: "other", date: "2026-12-02", title: "Other session" },
  { id: "early", date: "2026-11-26", title: "Early session" },
  { id: "late", date: "2026-11-28", title: "Match" },
  { id: "same-day", date: "2026-11-28", title: "Recovery" },
];
const metric = (activityId, metrics, owner = playerId) => ({ playerId: owner, activityId, metrics });
const reports = {
  "2026-11-30": [
    metric("removed", { distance: 40 }),
    metric("other", { distance: 6000 }, "other-player"),
  ],
  "2026-11-23": [
    metric("early", { distance: 2100 }),
    metric("late", { distance: 0, maxSpeed: 25, hml: 200 }),
    metric("same-day", { hsr: 45 }),
  ],
};

test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());

async function request({ bind = { actor, playerId }, weekResult, linkedPlayer = scope, rpc, sample = null } = {}) {
  const calls = [];
  const headers = {};
  const response = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  const handler = latestGps.createLatestGpsHandler({
    config: () => ({}),
    bind: async (authorization) => {
      expect(authorization).toBe("Bearer fixture");
      return bind;
    },
    now: () => new Date("2026-12-06T23:00:00Z"),
    readRoster: async () => [{ id: playerId }],
    readActivities: async (_from, end) => {
      expect(end).toBe("2026-12-07");
      return schedule;
    },
    readRows: async (table, params) => {
      calls.push({ table, params });
      return table === "performance_player_accounts" ? { ok: true, rows: [linkedPlayer] }
        : weekResult ?? { ok: true, rows: Object.keys(reports).map((week_start) => ({ week_start })) };
    },
    readTestReport: async (name, fields) => {
      expect(name).toBe("read_player_gps_test_report");
      expect(fields).toEqual({ p_user_id: actor.id, p_player_id: playerId });
      return sample;
    },
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      return rpc ? rpc() : { playerId, gps: reports[fields.p_week] };
    },
  });
  await handler({ method: "GET", url: "/api/player-app?operation=gps-latest", headers: { authorization: "Bearer fixture" } }, response);
  expect(headers["cache-control"]).toBe("private, no-store");
  return { status: response.statusCode, body: response.body, calls };
}

test("returns every measured session on the latest published day for the bound player", async () => {
  const { status, body, calls } = await request();
  expect(status).toBe(200);
  expect(body).toEqual({
    ok: true, date: "2026-11-28", gps: [
      { activityId: "late", date: "2026-11-28", title: "Match", distance: 0, maxSpeed: 25 },
      { activityId: "same-day", date: "2026-11-28", title: "Recovery", hsr: 45 },
    ],
  });
  expect(calls[0].params).toMatchObject({ user_id: `eq.${actor.id}`, revoked_at: "is.null", demo_until: "is.null" });
  expect(calls[1].params).toMatchObject({
    organization_id: `eq.${scope.organization_id}`,
    team_id: `eq.${scope.team_id}`,
    select: "week_start,published:performance_gps_imports!inner()",
    "published.is_current": "eq.true",
    observations: `cs.${JSON.stringify([{ playerId }])}`,
    week_start: "lte.2026-11-30",
  });
  expect(calls.slice(2)).toEqual(Object.keys(reports).map((p_week) => ({
    name: "read_courage_player_profile_modules", fields: { p_user_id: actor.id, p_week },
  })));
});

test("checks identity again and preserves a distinct empty and unavailable response", async () => {
  const empty = { ok: true, date: null, gps: [] };
  expect(await request({ bind: { actor, playerId, demo: true } })).toEqual({ status: 200, body: empty, calls: [] });
  expect(await request({ bind: { status: 401 } })).toMatchObject({ status: 401, calls: [] });
  expect((await request({ linkedPlayer: { ...scope, player_id: "other-player" } })).status).toBe(403);
  expect((await request({ rpc: () => null })).status).toBe(403);
  expect((await request({ weekResult: { ok: true, rows: [] } })).body).toEqual(empty);
  expect((await request({ weekResult: { ok: false, status: 500 } })).status).toBe(503);
});

test("keeps the designated player's test report separate from the measured GPS response", async () => {
  const sample = { date: "2026-12-05", distance: 5000, hsr: 420, maxSpeed: 28.1, auditActor: "private" };
  const { status, body } = await request({ sample });
  expect(status).toBe(200);
  expect(body.date).toBe("2026-11-28");
  expect(body.gps.map(({ activityId }) => activityId)).toEqual(["late", "same-day"]);
  expect(body.testReport).toEqual({
    date: sample.date,
    gps: [{
      date: sample.date, activityId: "gps-test-report", title: "Test session",
      distance: 5000, hsr: 420, maxSpeed: 28.1,
    }],
  });
});
