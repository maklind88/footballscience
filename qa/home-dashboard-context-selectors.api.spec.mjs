import { expect, test } from "@playwright/test";
import { createDashboardHomeContextSelectors } from "../src/modules/home/dashboard-context-selectors.mjs";
import { clampHomeSeasonDate, isDateInHomeSeason } from "../src/modules/home/home-season-dates.mjs";

function createSelectors(overrides = {}) {
  const scheduleState = {
    events: [
      { id: "training-2", date: "2026-06-02", type: "training", time: "10:00", title: "Training" },
      { id: "match-1", date: "2026-06-03", type: "match", time: "18:00", title: "Match" },
      { id: "off-1", date: "2026-06-01", type: "off", time: "", title: "Off" },
    ],
    ...overrides.scheduleState,
  };
  const sessionPlannerState = {
    sessions: {
      "2026-06-02": { date: "2026-06-02", blocks: [{ minutes: 30 }, { minutes: "15" }] },
      ...(overrides.sessions || {}),
    },
  };
  const periodizationDays = {
    "2026-06-01": { physicalLoad: "Low", matchDay: "" },
    "2026-06-02": { physicalLoad: "High", matchDay: "MD-1" },
    "2026-06-03": { physicalLoad: "Match", matchDay: "MD" },
  };
  const medicalRecords = overrides.medicalRecords ?? [{ date: "2026-06-01", status: "limited" }];

  return createDashboardHomeContextSelectors({
    cloneSession: (session = {}) => ({ ...session, blocks: Array.isArray(session.blocks) ? [...session.blocks] : [] }),
    createEmptySession: (dateValue = "2026-06-01") => ({ date: dateValue, blocks: [] }),
    ensurePlayerProfilesState: overrides.ensurePlayerProfilesState || (() => {}),
    formatScheduleDateValue: (value) => {
      const date = value instanceof Date ? value : new Date(value);
      return date.toISOString().slice(0, 10);
    },
    getMedicalRecords: () => medicalRecords,
    getPeriodizationDay: (dateValue) => periodizationDays[dateValue] || {},
    getPlayerProfilesState: () => overrides.playerProfilesState || { players: [] },
    getPresentationState: () => overrides.presentationState || {},
    getScheduleEventsForDate: (dateValue) => scheduleState.events.filter((event) => event.date === dateValue),
    getScheduleMainEvent: (events = []) => events.find((event) => event.type === "match") || events[0] || null,
    getScheduleState: () => scheduleState,
    getSessionPlannerState: () => sessionPlannerState,
    getUpcomingPlayerProfileBirthdays: overrides.getUpcomingPlayerProfileBirthdays || (() => ({ items: [], next: null })),
    isScheduleSessionEvent: (event) => event?.type === "training",
    parseScheduleDateValue: (value) => new Date(`${value}T00:00:00.000Z`),
    scheduleEventTypes: {
      match: { label: "Match" },
      off: { label: "Off" },
      training: { label: "Training" },
    },
    scheduleMainEventPriority: { match: 0, training: 1, off: 9 },
  });
}

test("Home dashboard context selectors rank events, sessions, microcycle, and alerts", () => {
  const selectors = createSelectors();

  expect(selectors.getRelativeDateLabel("2026-06-01", "2026-06-01")).toBe("Today");
  expect(selectors.getRelativeDateLabel("2026-06-02", "2026-06-01")).toBe("Tomorrow");
  expect(selectors.getUpcomingEvents("2026-06-01").map((event) => event.id)).toEqual(["off-1", "training-2", "match-1"]);
  expect(selectors.getUpcomingEvents("2026-06-01", ["match"]).map((event) => event.id)).toEqual(["match-1"]);
  expect(selectors.getUpcomingMatchEvents("2026-06-01").map((event) => event.id)).toEqual(["match-1"]);

  const nextSession = selectors.getNextSession("2026-06-01");
  expect(nextSession.date).toBe("2026-06-02");
  expect(nextSession.isMissingPlan).toBe(false);
  expect(selectors.getSessionTotalMinutes(nextSession.session)).toBe(45);
  expect(selectors.getMicrocycle("2026-06-01")[1]).toMatchObject({ dateValue: "2026-06-02", tone: "high" });
  expect(selectors.getMedicalAlert("2026-06-01")).toMatchObject({ tone: "medical", workspaceId: "medical-team" });
});

test("Home dashboard context selectors build the complete Home render context", () => {
  let birthdayStateEnsured = false;
  let birthdayOptions = null;
  const selectors = createSelectors({
    medicalRecords: [],
    ensurePlayerProfilesState: () => {
      birthdayStateEnsured = true;
    },
    playerProfilesState: {
      players: [{ id: "p8", name: "Ada Midfielder", birthDate: "2001-07-24" }],
    },
    getUpcomingPlayerProfileBirthdays: (players = [], options = {}) => {
      birthdayOptions = options;
      return {
        items: players.map((player) => ({ id: player.id, name: player.name, referenceDate: options.referenceDate })),
        next: players[0] || null,
        trackedCount: players.length,
        withBirthDateCount: players.length,
        missingBirthDateCount: 0,
        thisMonthCount: 1,
      };
    },
  });
  const context = selectors.getHomeContext(
    { id: "coach-1" },
    [{ id: "coach-1" }, { id: "coach-2" }],
    [
      { id: "mine", title: "Mine", assignedTo: "coach-1", createdBy: "coach-2", scope: "team", status: "open" },
      { id: "personal", title: "Own", assignedTo: "coach-1", createdBy: "coach-1", scope: "personal", status: "open" },
      { id: "delegated", title: "Delegate", assignedTo: "coach-2", createdBy: "coach-1", scope: "team", status: "open" },
    ]
  );

  expect(context.todayValue).toMatch(/\d{4}-\d{2}-\d{2}/);
  expect(context.myOpenTasks.map((task) => task.id)).toEqual(["mine"]);
  expect(context.personalOpenTasks.map((task) => task.id)).toEqual(["personal"]);
  expect(context.delegatedOpenTasks.map((task) => task.id)).toEqual(["delegated"]);
  expect(context.alerts.map((alert) => alert.title)).toContain("Staff follow-up");
  expect(context.alerts.find((alert) => alert.title === "Medical availability")?.tone).toBe("monitor");
  expect(birthdayStateEnsured).toBe(true);
  expect(birthdayOptions).toMatchObject({ referenceDate: context.todayValue, includeTemporary: false, limit: 12 });
  expect(context.birthdayCalendar.items).toEqual([
    expect.objectContaining({ id: "p8", name: "Ada Midfielder", referenceDate: context.todayValue }),
  ]);
});

test("Home moves past matches out of the upcoming slot while preserving saved squad and lineup history", () => {
  const selectors = createSelectors({
    scheduleState: {
      events: [
        { id: "match-old", date: "2026-05-30", type: "match", time: "18:00", title: "NCC - Portland" },
        { id: "match-next", date: "2026-06-03", type: "match", time: "19:00", title: "NCC - Gotham" },
      ],
    },
    playerProfilesState: {
      players: [{ id: "p1", name: "Ada Keeper" }],
    },
    presentationState: {
      decks: {
        "2026-05-29": {
          updatedAt: "2026-05-29T15:00:00.000Z",
          infoSlides: [
            { layout: "match-squad", matchSquadPlayerIds: ["p1"] },
            { layout: "starting-xi", formation: "4-3-3", lineup: { gk: "p1" } },
          ],
        },
        "2026-06-02": {
          updatedAt: "2026-06-02T15:00:00.000Z",
          infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: ["p1"] }],
        },
      },
    },
  });

  expect(selectors.isCompletedMatch({ date: "2026-05-30" }, "2026-06-01")).toBe(true);
  expect(selectors.getUpcomingMatchEvents("2026-06-01").map((event) => event.id)).toEqual(["match-next"]);

  const selection = selectors.getUpcomingMatchLineup("2026-06-01");
  expect(selection).toMatchObject({
    matchId: "match-next",
    title: "NCC - Gotham",
    hasMatchSquad: true,
    hasStartingXi: false,
  });
  expect(selection.history).toHaveLength(1);
  expect(selection.history[0]).toMatchObject({
    matchId: "match-old",
    title: "NCC - Portland",
    hasMatchSquad: true,
    hasStartingXi: true,
    routes: {
      matchSquad: { dateValue: "2026-05-29", meetingType: "team", target: "match-squad" },
      startingXi: { dateValue: "2026-05-29", meetingType: "team", target: "starting-xi" },
    },
  });
});

test("Home custom seasons include both dates and All seasons accepts unscoped dates", () => {
  const season = { id: "winter", label: "2025/26", startsOn: "2025-08-15", endsOn: "2026-05-31" };
  expect(isDateInHomeSeason("2025-08-15", season)).toBe(true);
  expect(isDateInHomeSeason("2026-05-31", season)).toBe(true);
  expect(isDateInHomeSeason("2025-08-14", season)).toBe(false);
  expect(isDateInHomeSeason("2026-06-01", season)).toBe(false);
  expect(isDateInHomeSeason("2026-06-01", null)).toBe(true);
  expect(clampHomeSeasonDate("2025-08-14", season)).toBe(season.startsOn);
  expect(clampHomeSeasonDate("2026-06-01", season)).toBe(season.endsOn);
  expect(clampHomeSeasonDate("2026-02-01", season)).toBe("2026-02-01");
  expect(clampHomeSeasonDate("2026-06-01", null)).toBe("2026-06-01");
});

test("Home filters visible matches by season without reassigning legacy decks", () => {
  const season = { id: "winter", label: "2025/26", startsOn: "2025-08-15", endsOn: "2026-05-31" };
  const futureMatch = { id: "outside-after", date: "2026-06-03", type: "match", title: "Summer opener" };
  const events = [
    { id: "outside-before", date: "2025-08-14", type: "match", title: "Preseason friendly" },
    { id: "first", date: season.startsOn, type: "match", title: "Winter opener" },
    { id: "last", date: season.endsOn, type: "match", title: "Winter finale" },
    futureMatch,
  ];
  const selectors = createSelectors({
    scheduleState: { events },
    presentationState: {
      decks: {
        "2025-08-14": { infoSlides: [{ layout: "starting-xi", lineup: { gk: "p1" } }] },
        "2025-08-15": { infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: ["p1"] }] },
        "2026-05-31": { infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: ["p1"] }] },
      },
    },
  });

  const historical = selectors.getUpcomingMatchLineup("2026-06-01", futureMatch, season);
  expect(historical.hasMatch).toBe(false);
  expect(historical.history.map((match) => match.matchId)).toEqual(["last", "first"]);
  expect(historical.history[1]).toMatchObject({ hasMatchSquad: true, hasStartingXi: false });
  expect(selectors.getUpcomingMatchLineup("2026-06-01").history.map((match) => match.matchId))
    .toEqual(["last", "first", "outside-before"]);
  expect(selectors.getUpcomingMatchLineup("2025-08-14", events[0], season).matchId).toBe("first");
  expect(selectors.getScheduleState().events).toEqual(events);
});

test("Home season selection affects the match card and leaves daily context on today", () => {
  const selectors = createSelectors({
    scheduleState: {
      events: [{ id: "future", date: "2100-02-01", type: "match", title: "Future match" }],
    },
    getUpcomingPlayerProfileBirthdays: (players, options) => ({ referenceDate: options.referenceDate }),
  });
  const coach = { id: "coach-1" };
  const season = { id: "historic", label: "2000", startsOn: "2000-01-01", endsOn: "2000-12-31" };
  const all = selectors.getHomeContext(coach, [coach], []);
  const scoped = selectors.getHomeContext(coach, [coach], [], season);
  expect(scoped.season).toEqual(season);
  expect(scoped.upcomingLineup.hasMatch).toBe(false);
  expect(all.upcomingLineup.matchId).toBe("future");
  expect(scoped.todayValue).toBe(all.todayValue);
  expect(scoped.birthdayCalendar.referenceDate).toBe(all.todayValue);
  expect(scoped.nextMatch).toEqual(all.nextMatch);
  expect(scoped.alerts).toEqual(all.alerts);
});
