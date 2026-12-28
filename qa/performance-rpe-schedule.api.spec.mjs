import { expect, test } from "@playwright/test";
import scheduleRpe from "../api/_lib/performance-rpe-schedule.js";
import performanceSources from "../api/_lib/performance-load-sources.js";
import staffCheckins from "../api/_lib/performance-checkins.js";
import playerRpe from "../api/performance-rpe.js";
import playerHomePlan from "../api/_lib/player-home-plan.js";
import { projectPlayerSharingWrite } from "../src/modules/session-planner/session-player-sharing.mjs";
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

test("a missing start opens the same local day and keeps its previous cutoff", () => {
  const untimed = { ...training, time: "" };
  expect(check(untimed, "2026-12-01T04:59:59Z")).toBe(false);
  expect(check(untimed, "2026-12-01T05:00:00Z")).toBe(true);
  expect(check(untimed, "2026-12-02T04:59:59Z")).toBe(true);
  expect(check(untimed, "2026-12-04T04:59:59Z")).toBe(true);
  expect(check(untimed, "2026-12-04T05:00:00Z")).toBe(false);
});

test("spring and autumn clock changes stay safe", () => {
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

test("Performance reporting excludes sandbox profiles without removing portal access", async () => {
  const roster = { players: [{ id:"test", name:"Test Spelare" }, { id:"staff-test", isTestPlayer:true }, { id:"active", name:"Player" }] };
  const read = async key => ({ value: JSON.stringify(key==="football-player-profiles-v1"?roster:{events:[training]}) });
  const staff = await performanceSources.readPerformanceSources(week,end,read);
  expect([...staff.squadPlayerIds]).toEqual(["active"]);
  expect(staff.subjectKeys.has("player:test")).toBe(false);
  const portal = await performanceSources.readPerformanceSources(week,end,read,{squadOnly:false});
  expect(portal.players.map(p=>p.id)).toEqual(["test","staff-test","active"]);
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

const actorId = "d40e552e-451e-48c8-bf59-cd4ba9ce8693";
const playerId = "player-squad";
const linkedAccount = {
  organization_id: "a40cb620-63b5-41da-99d8-dc9cf324c86d",
  team_id: "6309bed5-396f-4674-929d-beb6d9e2131d",
  player_id: playerId,
};

async function readHome(activities, { standalone = true, squad = true, playerOnly = true, demo = false,
  requestedWeek = week, utc = "2026-12-01T13:00:00Z", assignments = [], rated = [], queries = [],
  squadProfile = {}, extraQuery = "",
  homeActivities, readPlans, team = true, failLookup = false, failPreviousHistory = false, scheduledReads = [] } = {}) {
  const subject = demo ? `performance-qa-${actorId}` : playerId;
  const handler = playerRpe.createRpeResponseHandler({
    standalone,
    now: () => new Date(utc),
    readActor: async () => ({ id: actorId, status: "active", role: "guest", playerOnly }),
    readPlans,
    readSources: async (from, until, options) => ({
      ...(options?.includeHome && { homeActivities }),
      activities: activities.filter(({ date }) => date >= from && date < until),
      players: [{ ...squadProfile, id: playerId }], subjectKeys: new Set([`player:${playerId}`]),
      squadPlayerIds: new Set(squad ? [playerId] : []),
    }),
    readRows: async (table, params) => {
      queries.push({ table, params });
      if (table === "platform_teams") return { ok: true, rows: team ? [{ id: linkedAccount.team_id }] : [] };
      if (table === "performance_player_accounts") return { ok: true, rows: [linkedAccount] };
      if (table === "performance_rpe_checkins") return failLookup ? { ok: false, status: 503 } : { ok: true, rows: assignments };
      throw new Error(`Unexpected lookup: ${table}`);
    },
    rpc: async (operation, fields) => {
      if (operation === "read_performance_player_portal") return { playerId: subject, demo, rpe: [], wellness: [] };
      if (operation === "read_courage_player_profile_modules") return demo ? null : { playerId: subject, gps: [] };
      if (operation === "read_performance_scheduled_rpe") {
        scheduledReads.push(fields);
        if (failPreviousHistory && fields.p_week < week) throw new Error("Earlier ratings unavailable");
        return rated.filter(({ activityId }) => fields.p_activity_ids.includes(activityId));
      }
      throw new Error(`Unexpected RPC: ${operation}`);
    },
  });
  const response = { setHeader() {}, end(payload) { this.body = JSON.parse(payload); } };
  const url = `/api/player-app?operation=checkins&view=profile&week=${requestedWeek}${extraQuery}`;
  await handler({ method: "GET", url, headers: {} }, response);
  expect(response.statusCode).toBe(200);
  return response.body;
}

test("Home returns today's team sessions and the next scheduled day only to a bound Squad player", async () => {
  const today = training.date;
  const activities = [
    { ...training, id: "untimed", time: "", title: "  Gym  " },
    { ...match, time: "17:00", visibility: "team" },
    { ...training, note: "Internal Staff plan", location: "Locker room" },
    ...[
      { date: "2026-12-02" }, { date: "2026-11-30" }, { visibility: "staff" },
      { visibility: " Private " }, { visibility: "invite-only" }, { status: "draft" },
      { status: "cancelled" }, { status: "postponed" }, { archivedAt: today }, { deletedAt: today },
      { cancelledAt: today }, { canceled: true }, { title: " " },
    ].map((fields, index) => ({ ...training, id: `excluded-${index}`, ...fields })),
    recovery,
  ];

  const upcoming = await readHome(activities);
  expect(upcoming.rpe.filter(({ date }) => date === today)).toEqual([
    { activityId: "untimed", date: today, type: "training", title: "Gym", rating: null },
  ]);
  expect(upcoming.todaySchedule).toEqual({ date: today, activities: [
    { time: "10:00", type: "training", title: "Training" },
    { time: "17:00", type: "match", title: "Match" },
    { time: null, type: "training", title: "Gym" },
  ] });
  expect(upcoming.nextSession).toEqual({ date: "2026-12-02", time: "10:00", type: "training", title: "Training" });
  expect(upcoming.earlierRpe).toEqual([]);
  expect((await readHome(activities, { utc: "2026-12-02T04:45:00Z" })).todaySchedule).toEqual(upcoming.todaySchedule);
  const restDay = await readHome(activities, { utc: "2026-12-03T05:00:00Z" });
  expect(restDay.todaySchedule).toEqual({ date: "2026-12-03", activities: [] });
  expect(restDay.nextSession).toBeNull();

  for (const restrictions of [{ standalone: false }, { playerOnly: false }, { demo: true },
    { requestedWeek: "2026-11-23" }, { requestedWeek: end }]) {
    const queries = [];
    const body = await readHome(activities, { ...restrictions, queries });
    for (const field of ["todaySchedule", "nextSession", "earlierRpe", "earlierRpeUnavailable"]) {
      expect(body).not.toHaveProperty(field);
    }
    expect(queries).toEqual([]);
  }
});

test("next session can cross Monday but excludes private, cancelled and non-team activities", async () => {
  const activities = [
    { ...training, date: "2026-12-06", time: "21:00" },
    { ...training, date: end, id: "private", visibility: " Private " },
    { ...match, date: end, id: "cancelled", status: "Cancelled" },
    { ...recovery, date: end },
    { ...training, date: "2026-12-08", id: "later", time: "" },
    { ...training, date: "2026-12-08", id: "afternoon", time: "14:30" },
    { ...match, date: "2026-12-08", time: "09:15", title: "  Friendly  ", visibility: "team", note: "Private tactics" },
  ];
  const body = await readHome(activities, { utc: "2026-12-06T18:00:00Z" });
  expect(body.nextSession).toEqual({ date: "2026-12-08", time: "09:15", title: "Friendly", type: "match" });
  expect(body.rpe).toEqual([]);
});

test("Home separates prior open ratings from this week and scopes manual and automatic lookups", async () => {
  const sunday = "2026-11-29";
  const older = { ...recovery, date: "2026-11-10" };
  const activities = [
    { ...training, date: sunday, id: "staff", visibility: " Staff " },
    { ...training, date: sunday, id: "invite", visibility: "invite-only" },
    { ...training, date: sunday, id: "cancelled", status: "Cancelled" },
    older, { ...training, date: sunday, id: "sunday" }, { ...match, date: sunday, id: "answered" },
    { ...training, date: "2026-11-26", id: "expired" }, { ...training, date: week },
  ];
  const queries = [];
  const assignments = [{ activity_id: older.id, activity_date: older.date }];
  const rated = [{ activityId: "answered", date: sunday, rating: 0, type: "match", title: "Match" }];
  const reads = [];
  const body = await readHome(activities, { assignments, rated, queries, scheduledReads: reads });
  expect(body.rpe).toEqual([{ activityId: "training", date: week, title: "Training", type: "training", rating: null }]);
  const manual = { activityId: older.id, date: older.date, title: "Recovery", type: "recovery", rating: null };
  expect(body.earlierRpe).toHaveLength(2);
  expect(body.earlierRpe).toEqual(expect.arrayContaining([
    manual, { activityId: "sunday", date: sunday, title: "Training", type: "training", rating: null },
  ]));
  expect(reads.find(({ p_week }) => p_week === "2026-11-23")).toMatchObject({
    p_user_id: actorId, p_player_id: playerId, p_activity_ids: expect.arrayContaining(["sunday", "answered"]),
  });
  expect(queries[0]).toMatchObject({ table: "performance_player_accounts",
    params: { user_id: `eq.${actorId}`, revoked_at: "is.null", demo_until: "is.null" } });
  expect(queries[1]).toMatchObject({ table: "performance_rpe_checkins", params: {
    organization_id: `eq.${linkedAccount.organization_id}`, team_id: `eq.${linkedAccount.team_id}`,
    player_id: `eq.${playerId}`, activity_date: `lt.${week}`, rating: "is.null",
  } });

  const scheduledReads = [];
  const guest = await readHome(activities, { squad: false, assignments, scheduledReads });
  expect(guest.earlierRpe).toEqual([manual]);
  expect(scheduledReads).toEqual([]);
  expect(guest).not.toHaveProperty("todaySchedule");
  expect(guest).not.toHaveProperty("nextSession");
});

test("an earlier RPE lookup failure never marks the player up to date or hides this week", async () => {
  const activities = [{ ...training, date: week }, { ...match, date: "2026-11-29" }];
  for (const failure of [{ failLookup: true }, { failPreviousHistory: true }]) {
    const body = await readHome(activities, failure);
    expect(body.earlierRpeUnavailable).toBe(true);
    expect(body.rpe).toEqual([{ activityId: "training", date: week, title: "Training", type: "training", rating: null }]);
    expect(body.rpeUnavailable).toBeFalsy();
    if (failure.failPreviousHistory) expect(body.earlierRpe).toEqual([]);
  }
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
  expect(display(automatic)).toContain("1 response · 2 of 3 player accounts linked");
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

test("Home shows a club week of team events, separate from Performance ratings and private content", async () => {
  const lift = { ...training, id: "lift", title: "Lift", time: "11:30" };
  const trip = { ...training, id: "flight", type: "travel", title: "Travel", time: "15:30", note: "secret" };
  const meal = { ...trip, time: "12:00", id: "meal", type: "other", title: "Lunch" };
  const homeActivities = [
    trip, lift, training, meal,
    { ...trip, id: "other-week", date: end }, { ...trip, id: "future", date: "2026-12-05", time: "" },
    ...[{ visibility: "staff" }, { type: "other" }, { teamId: "wrong" }, { playerId: "someone" },
      { visibility: "private" }, { draft: true }, { status: "canceled" }, { visibleToPlayers: false },
      { type: "unknown" }, { private: true }, { staffOnly: true }, { externalId: "external" }]
      .map((fields, i) => ({ ...trip, id: "hidden-" + i, title: "secret", ...fields })),
  ];
  const source = await performanceSources.readPerformanceSources(week, end, async key => ({
    value: JSON.stringify(key === "football-player-profiles-v1" ? { players: [{ id: playerId }] } : { events: homeActivities }),
  }), { includeHome: true });
  expect(source.activities.map(row => row.title)).toEqual(["Lift", "Training"]);
  const plan = { physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up"], blocks: [] };
  const readPlans = async () => new Map([["training", plan], ["flight", plan]]);
  const result = await readHome(source.activities, { homeActivities: source.homeActivities, readPlans });
  expect(result.homeSchedule.week).toBe(week);
  expect(result.homeSchedule.days).toHaveLength(7);
  expect(result.homeSchedule.days[1]).toEqual({ date: training.date, activities: [
    { type: "training", title: "Training", time: "10:00", plan },
    { type: "training", title: "Lift", time: "11:30" },
    { type: "other", title: "Lunch", time: "12:00" },
    { type: "travel", title: "Travel", time: "15:30" },
  ] });
  expect(result.homeSchedule.days[5].activities).toEqual([{ type: "travel", title: "Travel", time: null }]);
  expect(JSON.stringify(result.homeSchedule)).not.toContain("secret");
  expect(result.todaySchedule.activities).toHaveLength(2);
  expect(result.rpe).toEqual([]);
});

test("FS Player Home shares goalkeeper drills only with Squad goalkeepers and removes the plan on withdrawal", async () => {
  const { date } = training;
  const block = { title: "secret title", minutes: 20, subPhase: "High Press", phase: "Out of Possession",
    objective: "Press", why: "Regain", organization: "Two teams", material: "4 balls",
    principles: "Protect the goal", postSessionNotes: "secret note", playerNumber: 9 };
  const goalkeeperPlan = {
    joinBlockId: "", postSessionNotes: "secret GK notes",
    blocks: [{
      id: "gk-1", title: "secret GK drill", minutes: 12, phase: ["Defending the Area"],
      subPhase: ["Shot-stopping", "Crossing"], objective: "Catch high balls", why: "Deny rebounds",
      setup: "Two servers", equipment: "Six balls", coachingPoints: "secret GK cue",
    }],
  };
  const session = { id: "session", date, goalkeeperPlan, blocks: [block, { ...block, private: true, objective: "secret" }] };
  const state = { selectedDate: date, sessions: { [date]: session } };
  const day = { physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up"], matchDay: "Match Day -2" };
  const shared = projectPlayerSharingWrite(state, state, { date, activityId: training.id });
  expect(shared.sessions[date].playerPlanFieldsVersion).toBe(3);
  let saved = shared;
  const readPlans = args => playerHomePlan.readPlayerHomePlans(args, { readRecord: async key => ({
    ok: true, entry: { key, organizationId: "global", value: JSON.stringify(
      key === "football-session-planner-v3" ? saved : { days: { [date]: day } }) },
  }) });
  const read = (squadProfile, extraQuery) => readHome([training], { homeActivities: [training], readPlans, squadProfile, extraQuery });
  const teamPlan = {
    physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up"],
    blocks: [{ subPhases: ["High Press"], objective: "Press", why: "Regain", organization: "Two teams", material: "4 balls" }],
  };
  const keeper = { primaryRole: "GK" };
  const outfield = { primaryRole: "CB", secondaryRoles: ["GK"] };
  for (const profile of [keeper, { primary_role: "gk" }]) {
    const result = await read(profile);
    expect(result.homeSchedule.days[1].activities[0].plan).toStrictEqual({
      ...teamPlan,
      goalkeeperBlocks: [{
        subPhases: ["Shot-stopping", "Crossing"], objective: "Catch high balls", why: "Deny rebounds",
        organization: "Two servers", material: "Six balls",
      }],
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  }
  const expectTeamOnly = result => {
    expect(result.homeSchedule.days[1].activities[0].plan).toStrictEqual(teamPlan);
    expect(JSON.stringify(result)).not.toMatch(/secret|goalkeeperBlocks|Shot-stopping|Crossing|Catch high balls|Deny rebounds|Two servers|Six balls/);
  };
  expectTeamOnly(await read());
  expectTeamOnly(await read(outfield, "&playerId=keeper&primaryRole=GK&positionId=GK&goalkeeper=true"));

  saved = { ...shared, sessions: { [date]: { ...shared.sessions[date], playerPlanFieldsVersion: 2 } } };
  expectTeamOnly(await read(keeper));
  saved = projectPlayerSharingWrite(shared, shared, { date, activityId: null });
  for (const profile of [keeper, outfield]) {
    const result = await read(profile);
    expect(result.homeSchedule.days[1].activities[0]).not.toHaveProperty("plan");
    expect(JSON.stringify(result)).not.toMatch(/secret|goalkeeperBlocks|Catch high balls/);
  }
});

test("Home plans require current week, active Courage Squad binding and player app. Read failures keep check-ins", async () => {
  let calls = 0;
  const options = { homeActivities: [training], readPlans: async () => { calls++; throw new Error("Unavailable"); } };
  for (const denied of [{ squad: false }, { team: false }, { standalone: false }, { playerOnly: false },
    { demo: true }, { requestedWeek: end }]) {
    const result = await readHome([training], { ...options, ...denied });
    expect(result).not.toHaveProperty("homeSchedule");
  }
  expect(calls).toBe(0);
  const result = await readHome([training], { ...options, utc: "2026-12-01T20:00:00Z" });
  expect(calls).toBe(1);
  expect(result.rpe[0].activityId).toBe(training.id);
  expect(result.homeSchedule.days[1].activities).toEqual(result.todaySchedule.activities);
});
