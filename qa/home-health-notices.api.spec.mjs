import { test, expect } from "@playwright/test";
import { healthNotices } from "../api/_lib/home-health-notices.js";

const date = "2027-01-21";
const now = Date.parse(date + "T13:35-05:00");
const team = {
  id: "0e4d40ae-8bca-4d2b-b3b2-b5e1c236ed74",
  organizationId: "1ff89a77-9773-4011-8868-807b6b4adfd9",
  status: "active",
};
const denied = async () => { throw new Error("Private source should not be queried"); };
function context(role) {
  const actor = { id: "1f5feffb-3a78-4e28-8949-4ffeaa4bb24e", role, status: "active" };
  const memberships = [{ role, status: "active", scope: "team", relationship: "staff",
    teamId: team.id, organizationId: team.organizationId }];
  return { date, now, team, role, actor, platform: { ok: true, actor, scope: { memberships, teams: [team] } } };
}
async function resolveTeam({ actor }, action) {
  return { actor, teamId: team.id, organizationId: team.organizationId, canEdit: action === "write" };
}

test("Home health summaries require exact staff role, active membership and mapped team", async () => {
  for (const role of ["admin", "team-admin", "coach", "analyst", "guest"]) {
    expect(await healthNotices(context(role), { resolveTeam: denied })).toEqual([]);
  }
  for (const role of ["medical", "performance"]) {
    const input = context(role);
    const other = context(role === "medical" ? "performance" : "medical");
    expect(await healthNotices({ ...input, role: other.role }, { resolveTeam: denied })).toEqual([]);
    expect(await healthNotices({ ...input, actor: { ...input.actor, playerOnly: true } }, { resolveTeam: denied })).toEqual([]);
    expect(await healthNotices(input, { resolveTeam: async () => ({ ...await resolveTeam(input, "write"),
      teamId: team.organizationId }), rpc: denied, readSources: denied })).toEqual([]);
    input.platform.scope.memberships[0].status = "revoked";
    expect(await healthNotices(input, { resolveTeam: denied })).toEqual([]);
  }
});

const medical = {
  resolveTeam,
  rpc: async name => name === "access_medical_wellness_policy" ? { alerts: {}, revision: 1, context: {} }
    : { firstDay: "2027-01-15", lastDay: date, groups: [] },
  loadQueue: async () => [
    { playerName: "Private", state: "new", date },
    { state: "acknowledged", date },
    { state: "follow-up", due: "2027-01-22" },
    { state: "follow-up", due: "2027-01-20" },
  ],
  availability: async () => {
    const active = { playerId: "private", endDate: "2027-02-05", reviewDate: "2027-01-22", notes: "Private" };
    return { ok: true, playerProfilesState: { players: [{ id: "private" }] }, medicalState: { injuryPlans: [
      active, { ...active, archivedAt: date }, { ...active, playerId: "removed" },
      { ...active, endDate: "2027-01-20" }, { ...active, reviewDate: "2027-02-04" },
    ] } };
  },
};

test("Medical shows new reports, outstanding follow-ups and active review dates without clinical data", async () => {
  const input = context("medical");
  expect(await healthNotices(input, medical)).toEqual([
    { kind: "body-medical", count: 1, date },
    { kind: "medical-followup", count: 1, date: "2027-01-20" },
    { kind: "rtp-review", count: 1, date: "2027-01-22" },
  ]);
  expect(await healthNotices(input, { ...medical, loadQueue: async () => [], availability: async () => null })).toEqual([]);
  let loaded = false;
  expect(await healthNotices(input, { ...medical,
    loadQueue: async () => { loaded = true; return []; },
    rpc: async () => { throw Object.assign(new Error(), { code: "42501" }); },
  })).toEqual([]);
  expect(loaded).toBe(false);
});

const activity = { id: "private-training", type: "training", date, time: "11:00", title: "Private" };
const players = ["p", "q", "r"].map(id => ({ id, name: "Private" }));
const readSources = async () => ({
  players, activities: [activity], subjectKeys: new Set(players.map(({ id }) => "player:" + id)),
  activityIds: new Set([activity.id]),
});
function performance(extra = {}) {
  const rows = {
    wellness: ["p", "q", "r"].map(playerId => ({ date, playerId, source: "player", score: null,
      sleepQuality: "5 / 5", stress: "5 / 5", soreness: "2 / 5", fatigue: "1 / 5" })),
    linkedPlayerIds: ["p", "q", "r", "other"],
    rpe: [{ playerId: "p", activityId: activity.id, rating: 0, date }],
    ...extra,
  };
  return {
    resolveTeam, readSources, participation: async () => null,
    readRows: async (table, params) => {
      expect(table).toBe("performance_player_daily_wellness");
      expect(params).toMatchObject({ select: "player_id", organization_id: "eq." + team.organizationId,
        team_id: "eq." + team.id, day: "eq." + date, "body_report->>mode": "eq.reported" });
      return { ok: true, rows: ["p", "q", "other"].map(player_id => ({ player_id })) };
    },
    readGps: async () => ({ rows: [
      ...players.map(({ id }) => ({ playerId: id, activityId: activity.id, comparable: ["distance"], metrics: { distance: 5400 } })),
      { playerId: "r", activityId: activity.id, comparable: ["distance"], metrics: { distance: 9200 } },
    ] }),
    rpc: async (operation, args) => {
      if (operation === "read_performance_load_records") {
        return players.map(({ id }) => ({ kind: "plan", subjectKey: "player:" + id,
          activityId: activity.id, targets: { distance: 5000 }, revision: 1 }));
      }
      expect(operation).toBe("read_performance_player_checkins");
      expect(args.p_week).toBe("2027-01-18");
      return rows;
    },
  };
}

test("Performance counts only current check-ins and eligible RPE, and compares paired unique GPS rows", async () => {
  const input = context("performance");
  const result = await healthNotices(input, performance());
  expect(result).toEqual([
    { kind: "body-performance", date, count: 2 },
    { kind: "rpe-missing", date, count: 2, total: 3 },
    { kind: "session-load", date, count: 2, value: 8 },
    { kind: "wellness-complete", date, count: 3, total: 3 },
  ]);
  const noReport = performance({ wellness: [] });
  expect(await healthNotices(input, { ...noReport, participation: denied, readRows: denied,
    readGps: async () => ({ connected: false }) })).toEqual([{ kind: "rpe-missing", date, count: 2, total: 3 }]);
});

test("No RPE notice before opening, on cancelled training, or once eligible players responded", async () => {
  const input = context("performance");
  const deps = { ...performance({ wellness: [] }), readGps: async () => ({ connected: false }) };
  expect(await healthNotices({ ...input, now: now - 3600000 }, deps)).toEqual([]);
  expect(await healthNotices(input, { ...deps, readSources: async () => ({
    ...await readSources(), activities: [{ ...activity, cancelled: true }],
  }) })).toEqual([]);
  const rpe = players.map(({ id }) => ({ playerId: id, date, activityId: activity.id, rating: 0 }));
  expect(await healthNotices(input, { ...deps, rpc: performance({ rpe, wellness: [] }).rpc })).toEqual([]);
});
