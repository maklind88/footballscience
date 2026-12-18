import { expect, test } from "@playwright/test";
import { getCoachResults, getHomeReminders } from "../src/modules/platform/coach-search.mjs";

function setup(ids) {
  const active = {
    user: { id: "coach" },
    workspaces: ids.map(id => ({ id, title: id })),
    season: { startsOn: "2026-08-15", endsOn: "2027-06-30" },
  };
  const api = {
    getUser: () => active.user,
    getWorkspaces: () => active.workspaces,
    getLabel: item => item.title,
    getActive: () => "home",
    getPlayers: () => [{ id: "p", name: "Sölvi Day" }],
    getSchedule: () => ({ events: [
      { date: "2026-08-14", title: "Rouge FC", type: "match" },
      { date: "2026-08-15", title: "Summer Cup", type: "match" },
      { date: "2027-01-03", title: "Team training", type: "training" },
      { date: "2027-06-30", title: "Final Cup", type: "match" },
      { date: "2027-07-01", title: "Winter Cup", type: "match" },
    ] }),
    dashboard: { getHomeDate: () => "2026-08-15", getTodayValue: () => "2026-08-15", getHomeSeason: () => active.season },
    isTraining: event => event.type === "training",
    meetingButton: () => true,
    leaderboardButton: () => null,
    getTasks: () => [],
  };
  return { api, active };
}

test("Search limits fixtures to the selected season, including both endpoints", () => {
  const { api, active } = setup(["home","schedule","session-planner","player-profiles"]);
  expect(getCoachResults(api, "cup").map(r => r.title)).toEqual(["Summer Cup", "Final Cup"]);
  expect(getCoachResults(api, "Schedule").map(row => row.type)).toEqual(["workspace"]);
  expect(getCoachResults(api, "schedule summer").map(row => row.title)).toEqual(["Summer Cup"]);
  expect(getCoachResults(api, "solvi")[0].id).toBe("p");
  expect(getCoachResults(api, "3 January")[0].type).toBe("session");
  expect(getCoachResults(api, "2027-01 training")[0].id).toBe("2027-01-03");
  expect(getCoachResults(api, "2027-03 training")).toEqual([]);
  expect(getCoachResults(api, "2027-03-12")[0].id).toBe("2027-03-12");
  expect(getCoachResults(api, "2027-02-30")).toEqual([]);
  expect(getCoachResults(api, "2027-07-02")).toEqual([]);
  active.season = null;
  expect(getCoachResults(api, "cup")).toHaveLength(3);
});

test("Home search matches names across accents, punctuation and term order, and supports exact shirt numbers", () => {
  const { api } = setup(["home", "player-profiles", "schedule"]);
  api.getPlayers = () => [
    { id: "wide", name: "Søl Madsen", number: 71 },
    { id: "target", name: "Inès-Marie O’Neil", position: "CB", number: "7" },
    { id: "keeper", name: "Eli Becker", number: 0 },
    { id: "former", name: "Marie Oneil", number: "7", archivedAt: "2025-10-15" },
    { id: "removed", name: "Marie Oneil", number: "7", deletedAt: "2026-01-01" },
  ];
  for (const term of ["ines marie o'neil", "oneil, ines", "cb marie #7", "# 7"]) {
    expect(getCoachResults(api, term).map(row => row.id)).toEqual(["target"]);
  }
  expect(getCoachResults(api, "7")[0].id).toBe("target");
  expect(getCoachResults(api, "#0")[0].id).toBe("keeper");
  expect(getCoachResults(api, "#70")).toEqual([]);
});

test("A full Home calendar cannot crowd direct name and workspace shortcuts out of the first results", () => {
  const { api } = setup(["home", "player-profiles", "schedule", "session-planner"]);
  api.getSchedule = () => ({ events: Array.from({ length: 40 }, (_, i) => ({
    date: "2026-08-15", title: `Day ${i}`, type: "training",
  })) });
  const rows = getCoachResults(api, "day");
  expect(rows).toHaveLength(30);
  expect(rows[0].id).toBe("p");
  expect(getCoachResults(api, "schedule")[0].type).toBe("workspace");
  expect(getCoachResults(api)).toHaveLength(9);
});

test("Search outside Home never reads schedule or roster data", () => {
  const { api, active } = setup(["home", "schedule", "player-profiles"]);
  api.getPlayers = api.getSchedule = () => { throw Error("Unexpected read"); };
  api.getActive = () => "schedule";
  expect(getCoachResults(api, "training")).toEqual([]);
  api.getActive = () => "home";
  active.workspaces = active.workspaces.filter(item => item.id !== "home");
  expect(getCoachResults(api, "#7")).toEqual([]);
});

test("Search and notifications recheck permissions before accessing source data", () => {
  const { api, active } = setup(["home"]);
  active.workspaces.push({ id: "admin", title: "Admin", hiddenFromNav: true });
  active.workspaces.push({ id: "sdp", title: "SDP" });
  expect(getCoachResults(api, "sdp")).toEqual([]);
  api.getPlayers = api.getSchedule = () => { throw Error("Unexpected read"); };
  expect(getCoachResults(api, "admin")).toEqual([]);
  expect(getCoachResults(api, "cup")).toEqual([]);
  expect(getHomeReminders(api)).toEqual([]);
  active.user = null;
  expect(getCoachResults(api)).toEqual([]);
  expect(getHomeReminders(api)).toEqual([]);
});

test("Unread chat never creates a reminder, even with access to the shared bell outside Home", () => {
  const { api } = setup(["home", "schedule"]);
  api.getSchedule = () => ({ events: [] });
  for (const count of ["", "1", "99+"]) {
    api.chatBadge = () => count;
    for (const workspace of ["home", "schedule"]) {
      api.getActive = () => workspace;
      expect(getHomeReminders(api)).toEqual([]);
    }
  }
});

test("The bell reads assigned open staff tasks and upcoming visible events independently of chat", () => {
  const { api, active } = setup(["home", "schedule"]);
  const task = { id: "a", title: "Review clips", status: "open", assignedTo: "coach", createdBy: "staff", scope: "team" };
  api.getTasks = () => [task, { ...task, assignedTo: "other" }, { ...task, status: "done" }, { ...task, scope: "personal" }];
  api.chatBadge = () => { throw Error("The bell must not read chat state"); };
  const expected = ["Review clips", "Summer Cup", "Team training", "Final Cup"];
  expect(getHomeReminders(api).map(r => r.title)).toEqual(expected);
  api.getActive = () => "schedule";
  expect(getHomeReminders(api).map(r => r.title)).toEqual(expected);
  active.workspaces = [{ id: "schedule" }];
  expect(getHomeReminders(api)).toEqual([]);
});
