import { expect, test } from "@playwright/test";
import scheduleRpe from "../api/_lib/performance-rpe-schedule.js";
import performanceSources from "../api/_lib/performance-load-sources.js";
import staffCheckins from "../api/_lib/performance-checkins.js";
import { renderPerformanceCheckins } from "../src/modules/performance/performance-checkins.mjs";

const { canRateScheduledActivity } = scheduleRpe;
const training = { id: "training", date: "2026-12-01", time: "10:00", title: "Training", type: "training" };
const match = { ...training, id: "match", title: "Match", type: "match" };
const recovery = { ...training, id: "recovery", title: "Recovery", type: "recovery" };
const week = "2026-11-30";
const end = "2026-12-07";
const check = (activity, utc) => canRateScheduledActivity(activity, new Date(utc));

test("scheduled RPE uses local session timing and a 48 elapsed hour response window", () => {
  expect(check(training, "2026-12-01T14:59:00Z")).toBe(false);
  expect(check(training, "2026-12-01T16:59:59Z")).toBe(false);
  expect(check(training, "2026-12-01T17:00:00Z")).toBe(true);
  expect(check(match, "2026-12-01T17:29:59Z")).toBe(false);
  expect(check(match, "2026-12-01T17:30:00Z")).toBe(true);
  expect(check(training, "2026-12-03T16:59:59Z")).toBe(true);
  expect(check(training, "2026-12-03T17:00:00Z")).toBe(false);
  expect(check({ ...training, time: "23:30" }, "2026-12-02T06:29:59Z")).toBe(false);
  expect(check({ ...training, time: "23:30" }, "2026-12-02T06:30:00Z")).toBe(true);
});

test("a missing start opens the next local day; spring and autumn clock changes stay safe", () => {
  expect(check({ ...training, time: "" }, "2026-12-02T04:59:59Z")).toBe(false);
  expect(check({ ...training, time: "" }, "2026-12-02T05:00:00Z")).toBe(true);
  const beforeSpringGap = { ...training, date: "2026-03-08", time: "01:30" };
  expect(check(beforeSpringGap, "2026-03-08T08:29:59Z")).toBe(false);
  expect(check(beforeSpringGap, "2026-03-08T08:30:00Z")).toBe(true);
  expect(check({ ...beforeSpringGap, time: "02:30" }, "2026-03-08T09:30:00Z")).toBe(false);
  const repeatedAutumnStart = { ...training, date: "2026-11-01", time: "01:30" };
  expect(check(repeatedAutumnStart, "2026-11-01T07:30:00Z")).toBe(false);
  expect(check(repeatedAutumnStart, "2026-11-01T08:30:00Z")).toBe(true);
  expect(check({ ...repeatedAutumnStart, date: "2026-10-31", time: null }, "2026-11-01T04:00:00Z")).toBe(true);
});

test("only saved eligible training and matches can produce an automatic prompt", () => {
  for (const changes of [
    { date: "2026-12-03" }, { date: "2026-11-31" }, { time: "24:00" }, { time: "09:60" }, { time: "TBD" },
    { type: "recovery" }, { type: "meeting" }, { status: "cancelled" }, { status: "postponed" },
    { archivedAt: "2026-12-01" }, { deletedAt: "2026-12-01" }, { canceled: true }, { visibility: "staff" },
  ]) {
    expect(check({ ...training, ...changes }, "2026-12-01T18:00:00Z")).toBe(false);
  }
});

test("automatic RPE uses regular Squad membership while the portal keeps other active profiles", async () => {
  const roster = { players: [
    { id: "squad", rosterType: "squad" }, { id: "legacy-player" }, { id: "other", rosterType: "training-guest" },
    { id: "excluded", countsInSquad: false }, { id: "archived", archivedAt: "2026-11-15" },
    { id: "deleted" }, { id: "duplicate" }, { id: "duplicate" },
  ], removedPlayerIds: ["deleted"] };
  const reads = [];
  const read = async (key) => {
    reads.push(key);
    return { value: JSON.stringify(key === "football-player-profiles-v1" ? roster : { events: [training, recovery] }) };
  };
  const portal = await performanceSources.readPerformanceSources(week, end, read, { squadOnly: false });
  expect(reads).toEqual(["football-player-profiles-v1", "football-schedule-v1"]);
  expect([...portal.squadPlayerIds]).toEqual(["squad", "legacy-player"]);
  expect(portal.players.map(({ id }) => id)).toEqual(["squad", "legacy-player", "other", "excluded"]);
  expect(portal.activities).toEqual([training, recovery]);
  const staff = await performanceSources.readPerformanceSources(week, end, read);
  expect(staff.players.map(({ id }) => id)).toEqual(["squad", "legacy-player"]);
});

test("Staff sees actual RPE responses with automatic opening and preserves manual recovery", async () => {
  const players = [{ id: "rated", name: "Rated" }, { id: "awaiting", name: "Awaiting" }, { id: "unlinked", name: "Unlinked" }];
  const activities = [training, recovery];
  const sources = { players, activities, subjectKeys: new Set(players.map(({ id }) => `player:${id}`)),
    activityIds: new Set(activities.map(({ id }) => id)) };
  const base = { scope: { canEdit: true, actor: { id: "staff", role: "performance" }, teamId: "team", organizationId: "org" }, week, sources };
  const reads = [];
  const dependencies = { now: () => new Date("2026-12-01T18:00:00Z"), rpc: async (name) => {
    reads.push(name);
    if (name === "open_performance_rpe") return ["awaiting"];
    return { linkedPlayerIds: ["rated", "awaiting"], wellness: [], rpe: [
      { playerId: "rated", activityId: training.id, date: training.date, rating: 7 },
      { playerId: "awaiting", activityId: training.id, date: training.date, rating: null },
    ] };
  } };
  const response = await staffCheckins.handleStaffCheckins(base, dependencies);
  expect(response.status).toBe(200);
  const [automatic, manual] = response.payload.activities;
  expect(automatic.autoRpe).toBe(true);
  expect(manual.autoRpe).toBeUndefined();
  const display = (activity) => renderPerformanceCheckins({ ...response.payload, date: training.date, activity, phase: "ready" }, String);
  expect(display(automatic)).toContain("1 response</p>");
  expect(display(automatic)).toContain("7 / 10");
  expect(display(automatic)).toContain("Available automatically in the player app.");
  expect(display(automatic)).toContain("Account not linked");
  expect(display(automatic)).not.toContain("assigned players answered");
  expect(display(automatic)).not.toContain("data-pr-rpe-form");
  expect(display(manual)).toContain("data-pr-rpe-form");
  expect(display(manual)).toContain("assigned players answered");

  const open = (activityId) => staffCheckins.handleStaffCheckins({ ...base, write: true,
    body: { action: "open-rpe", playerIds: ["awaiting"], activityId } }, dependencies);
  expect((await open(training.id)).status).toBe(409);
  expect(reads).toEqual(["read_performance_player_checkins"]);
  expect((await open(recovery.id)).payload.opened).toEqual(["awaiting"]);
});
