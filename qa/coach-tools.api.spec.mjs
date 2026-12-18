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
    chatBadge: () => "",
    getTasks: () => [],
  };
  return { api, active };
}

test("Search limits fixtures to the selected season, including both endpoints", () => {
  const { api, active } = setup(["home","schedule","session-planner","player-profiles"]);
  expect(getCoachResults(api, "cup").map(r => r.title)).toEqual(["Summer Cup", "Final Cup"]);
  expect(getCoachResults(api, "solvi")[0].id).toBe("p");
  expect(getCoachResults(api, "3 January")[0].type).toBe("session");
  expect(getCoachResults(api, "2027-03-12")[0].id).toBe("2027-03-12");
  expect(getCoachResults(api, "2027-02-30")).toEqual([]);
  expect(getCoachResults(api, "2027-07-02")).toEqual([]);
  active.season = null;
  expect(getCoachResults(api, "cup")).toHaveLength(3);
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

test("The bell reads only assigned open staff tasks, unread chat and upcoming visible events", () => {
  const { api, active } = setup(["home", "schedule"]);
  const task = { id: "a", title: "Review clips", status: "open", assignedTo: "coach", createdBy: "staff", scope: "team" };
  api.getTasks = () => [task, { ...task, assignedTo: "other" }, { ...task, status: "done" }, { ...task, scope: "personal" }];
  api.chatBadge = () => "3";
  expect(getHomeReminders(api).map(r => r.title)).toEqual(["Team chat", "Review clips", "Summer Cup", "Team training", "Final Cup"]);
  api.getActive = () => "schedule";
  expect(getHomeReminders(api).map(r => r.title)).toEqual(["Team chat", "Review clips", "Summer Cup", "Team training", "Final Cup"]);
  active.workspaces = [{ id: "schedule" }];
  expect(getHomeReminders(api)).toEqual([]);
});
