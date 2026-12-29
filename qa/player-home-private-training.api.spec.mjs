import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import endpoint from "../api/performance-load-plan.js";
import playerRpe from "../api/performance-rpe.js";
import security from "../api/_lib/platform-security.js";

const date = "2026-12-24";
const share = { date, action: "share", revision: 0 };
const staffId = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const teamId = "c42c5d9e-d78b-4267-9ad8-1663360a84fe";
const organizationId = "8065153f-58c1-4955-a0ee-361a4255431b";
const userId = "d40e552e-451e-48c8-bf59-cd4ba9ce8693";
const linked = "2026-11-23T11:01:00+00:00";
const subject = "test-registered-player";
const registry = { user_id: userId, player_id: subject, recipient_linked_at: linked };
const now = () => new Date("2026-12-24T21:00Z");

test.beforeEach(() => security.rateLimitBuckets.clear());

async function send(handler, url, body) {
  const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
    method: body ? "POST" : "GET", url, headers: { authorization: "Bearer test", "content-type": "application/json" },
  });
  const res = { setHeader(name, value) { this[name.toLowerCase()] = value; }, end(s) { this.body = JSON.parse(s); } };
  await handler(req, res);
  expect(res["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, data: res.body };
}

function setup() {
  const state = { queries: [], writes: [], calls: [], eligible: true, registry: [registry], link: linked };
  const readRows = async (table, params) => {
    state.queries.push({ table, params });
    if (table === "performance_gps_test_accounts") return { ok: true, rows: state.registry };
    if (table === "platform_teams") return { ok: true, rows: [{ id: teamId }] };
    if (table === "performance_rpe_checkins") return { ok: true, rows: [] };
    if (table === "performance_player_accounts") return { ok: true, rows: [{
      player_id: state.player ?? subject, linked_at: state.link, organization_id: organizationId, team_id: teamId,
    }] };
    throw new Error(table);
  };
  const readRecord = async (key, org) => {
    if (key !== "fs-player-test-training-v1:" + teamId || org !== organizationId) throw new Error("Wrong store");
    return { ok: true, entry: state.entry };
  };
  const writeRecord = async (entry, revision) => {
    state.writes.push({ entry, revision });
    if (revision !== (state.entry?.revision ?? 0) || state.conflict) return { conflict: true };
    state.entry = entry;
    return { ok: true, entry };
  };
  const staff = (body, role = "performance", query = "") => send(endpoint.createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActor: async () => ({ id: staffId, status: "active" }),
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => ({ actor: { id: staffId, role }, teamId, organizationId, canEdit: true }),
    gpsTestRpc: async (op, fields) => {
      state.calls.push({ op, fields });
      return { eligible: state.eligible };
    },
    homeTestStore: { readRecord, writeRecord, now, readRows },
    readSources: async () => { throw new Error("Unexpected team data access"); },
  }), "/api/performance-load-plan?view=home-test-training" + query, body);

  const player = async (actor = userId, clock = now) => {
    const playerId = state.player ?? subject;
    const handler = playerRpe.createRpeResponseHandler({
      standalone: true, now: clock, readRows, readTestRecord: readRecord,
      readActor: async () => ({ id: actor, status: "active", role: "guest", playerOnly: true }),
      readSources: async () => ({
        homeActivities: [], activities: [], players: [{ id: playerId, name: "Test Spelare" }],
        subjectKeys: new Set(["player:" + playerId]), squadPlayerIds: new Set([playerId]),
      }),
      rpc: async op => {
        if (op === "read_performance_player_portal") return { playerId, demo: false, rpe: [], wellness: [] };
        if (op === "read_courage_player_profile_modules") return { playerId, gps: [] };
        if (op === "read_performance_scheduled_rpe") return [];
        throw new Error(op);
      },
    });
    const result = await send(handler, "/api/player-app?view=profile&week=2026-12-21");
    expect(result.status).toBe(200);
    return result.data;
  };
  return { state, staff, player };
}

test("Staff shares one private day, the player receives four playable boards, and withdrawal is effective", async () => {
  const { state, staff, player } = setup();
  const before = await player();
  expect(await staff()).toMatchObject({ status: 200, data: { shared: false, date, revision: 0 } });
  expect(await staff(share)).toMatchObject({ status: 200, data: { shared: true, date, revision: 1 } });
  expect(state.writes).toEqual([{ revision: 0, entry: expect.objectContaining({
    key: "fs-player-test-training-v1:" + teamId, moduleId: "performance-room", organizationId, updatedBy: staffId,
  }) }]);
  expect(state.calls).toEqual(Array(2).fill({ op: "access_performance_gps_test_report", fields: {
    p_actor_id: staffId, p_team_id: teamId, p_organization_id: organizationId,
  } }));
  const after = await player();
  const [activity] = after.homeSchedule.days[3].activities;
  expect(activity).toMatchObject({ type: "training", title: "Test training", time: "15:00", plan: { physicalLoad: "Moderate" } });
  expect(activity.plan.blocks.map(b => b.minutes)).toEqual([10, 15, 15, 20]);
  expect(activity.plan.blocks.map(b => b.participationMin)).toEqual([10, 25, 50, 75]);
  for (const b of activity.plan.blocks) expect(b.board.frames).toHaveLength(3);
  expect(JSON.stringify(activity)).not.toMatch(/linkedAt|userId|playerId|updatedBy|sharedActivityId/);
  expect(after.homeSchedule.days[3].activities.pop()).toEqual(activity);
  expect(after).toEqual(before);
  expect(await staff({ action: "withdraw", revision: 1, date })).toMatchObject({ status: 200, data: { shared: false } });
  expect(state.entry).toMatchObject({ value: "", removed: true, revision: 2 });
  expect(await player()).toEqual(before);
});

test("same name, changed bindings, tenant mismatches and midnight cannot extend the ticket", async () => {
  const { state, staff, player } = setup();
  expect((await staff(share)).status).toBe(200);
  const count = async (...args) => (await player(...args)).homeSchedule.days.flatMap(d => d.activities).length;
  expect(await count(staffId)).toBe(0);
  state.player = "other";
  expect(await count()).toBe(0);
  state.player = subject;
  state.link = "2026-12-23T11:01:00+00:00";
  expect(await count()).toBe(0);
  state.link = linked;
  state.registry = [];
  expect(await count()).toBe(0);
  state.registry = [registry];
  expect(await count(userId, () => new Date("2026-12-25T04:59:59Z"))).toBe(1);
  expect(await count(userId, () => new Date("2026-12-25T05:00:00Z"))).toBe(0);
  state.entry.organizationId = "global";
  expect(await count()).toBe(0);
  expect((await staff()).status).toBe(503);
});

test("client cannot change the recipient, content, date or revision or bypass eligibility", async () => {
  const { state, staff } = setup();
  for (const role of ["medical", "coach", "guest"]) expect((await staff(share, role)).status).toBe(403);
  expect((await staff(share, "admin", "&playerId=other")).status).toBe(400);
  for (const extra of [{ userId }, { playerId: subject }, { blocks: [] }, { action: "edit" }]) {
    expect((await staff({ ...share, ...extra })).status).toBe(400);
  }
  expect((await staff({ ...share, date: "2026-12-25" })).status).toBe(409);
  expect((await staff({ ...share, revision: 3 })).status).toBe(409);
  state.eligible = false;
  expect((await staff(share)).status).toBe(403);
  state.eligible = true;
  state.registry = [registry, registry];
  expect((await staff(share)).status).toBe(403);
  expect(state.writes).toEqual([]);
  state.registry = [registry];
  state.conflict = true;
  expect((await staff(share)).status).toBe(409);
  expect(state.entry).toBeUndefined();
});
