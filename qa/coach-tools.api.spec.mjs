import { expect, test } from "@playwright/test";
import { getCoachResults, getCoachSearchFilters, getHomeReminders, hasAcademySearch } from "../src/modules/platform/coach-search.mjs";
import { createReminderHistory, reminderStorageKey } from "../src/modules/platform/coach-reminders.mjs";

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

test("Home players are the current squad plus registered academy members, including existing guests", () => {
  const { api } = setup(["home", "player-profiles", "academy"]);
  const guest = { countsInSquad: false, rosterType: "guest" };
  const squad = Array.from({ length: 32 }, (_, i) => ({ id: "s" + i, name: "First " + i, rosterType: "squad" }));
  api.getPlayers = () => [
    ...squad, { ...guest, id: "old", name: "Former" },
    { ...guest, id: "y", name: "Zoe Lee", number: "6", primaryRole: "LB", temporaryTo: "2026-01-01" },
    { ...guest, id: "u", name: "Zoe Lee", rosterType: "academy", number: "6" },
    { ...guest, id: "unlisted", name: "Unlisted", rosterType: "academy" },
    { ...guest, id: "trial", name: "Trial", rosterType: "trialist" },
    { ...guest, id: "loan", name: "Loan", rosterType: "loan" },
    { ...guest, id: "gone", name: "Removed", deletedAt: "2025-06-29" },
    { ...guest, id: "archive", name: "Retired", archivedAt: "2025-06-19" },
    { id: "test", name: "Test Spelare", rosterType: "squad" },
  ];
  api.getAcademyMemberIds = () => ["s0", "y", "u", "u", "loan", "trial", "gone", "archive", "missing"];
  expect(hasAcademySearch(api)).toBe(true);
  const rows = getCoachResults(api, "", "player");
  expect(rows).toHaveLength(34);
  expect(rows.filter(r => r.roster === "Academy").map(r => r.id)).toEqual(["y", "u"]);
  expect(getCoachResults(api, "First", "player")).toHaveLength(32);
  expect(getCoachResults(api, "Academy", "player").map(r => r.id)).toEqual(["y", "u"]);
  expect(getCoachResults(api, "#6").map(r => r.id)).toEqual(["y", "u"]);
  expect(getCoachResults(api, "zoe lb").map(r => r.id)).toEqual(["y"]);
  expect(getCoachResults(api, "ad", "player")).toEqual([]);
  expect(getCoachResults(api, "Academy").filter(r => r.type === "player")).toHaveLength(2);
  expect(getCoachResults(api).every(r => r.type !== "player")).toBe(true);
});

test("Home hides academy players on restricted membership, loss of access or a hidden workspace", () => {
  const { api, active } = setup(["home", "player-profiles", "academy"]);
  api.getPlayers = () => [
    { id: "a", name: "Goalkeeper" },
    { id: "b", name: "Youth Keeper", rosterType: "academy", countsInSquad: false },
  ];
  api.getAcademyMemberIds = () => null;
  expect(hasAcademySearch(api)).toBe(false);
  expect(getCoachResults(api, "keeper", "player").map(r => r.id)).toEqual(["a"]);
  api.getAcademyMemberIds = () => { throw Error("Unexpected membership read"); };
  active.workspaces[2].hiddenFromNav = true;
  expect(hasAcademySearch(api)).toBe(false);
  expect(getCoachResults(api, "youth")).toEqual([]);
  active.workspaces = [{ id: "home" }, { id: "academy" }];
  api.getPlayers = () => { throw Error("Unexpected profile read"); };
  expect(hasAcademySearch(api)).toBe(false);
  expect(getCoachResults(api, "", "player")).toEqual([]);
});

test("Search filters browse accessible players and in-season dates before ranking or limiting results", () => {
  const { api } = setup(["home", "schedule", "session-planner", "player-profiles"]);
  api.dashboard.getTodayValue = () => "2027-01-01";
  api.getPlayers = () => [
    { id: "z", name: "Zara", number: 9 }, { id: "a", name: "Anna", number: 7 },
    { id: "old", name: "Former", archived: true },
  ];
  expect(getCoachSearchFilters(api)).toEqual(["all", "player", "session", "match"]);
  expect(getCoachResults(api, "", "player").map(row => row.id)).toEqual(["a", "z"]);
  expect(getCoachResults(api, "#7", "player").map(row => row.id)).toEqual(["a"]);
  expect(getCoachResults(api, "", "match").map(row => row.title)).toEqual(["Final Cup", "Summer Cup"]);
  expect(getCoachResults(api, "cup", "session")).toEqual([]);
  expect(getCoachResults(api, "", "session")).toMatchObject([{ type: "session", id: "2027-01-03" }]);
  expect(getCoachResults(api, "2027-01-03", "match")).toEqual([]);
  const training = Array.from({ length: 35 }, (_, i) => ({ date: "2027-01-01", title: "Red " + i, type: "training" }));
  api.getSchedule = () => ({ events: [...training, { date: "2027-02-02", title: "Red United", type: "match" }] });
  expect(getCoachResults(api, "Red", "match")).toMatchObject([{ id: "2027-02-02", eventType: "match", type: "date" }]);
});

test("Hidden or revoked categories never read the roster or calendar through filters", () => {
  const { api, active } = setup(["home", "schedule"]);
  active.workspaces.push({ id: "player-profiles", hiddenFromNav: true });
  api.getPlayers = api.getSchedule = () => { throw Error("Unexpected read"); };
  expect(getCoachSearchFilters(api)).toEqual(["all", "match"]);
  expect(getCoachResults(api, "7", "player")).toEqual([]);
  expect(getCoachResults(api, "", "session")).toEqual([]);
  active.workspaces = [{ id: "home" }];
  expect(getCoachResults(api, "cup", "match")).toEqual([]);
  active.user = null;
  expect(getCoachSearchFilters(api)).toEqual([]);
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

test("The bell reads only assigned open staff tasks, excluding normal training, matches and chat", () => {
  const { api, active } = setup(["home", "schedule"]);
  const task = { id: "a", title: "Review clips", status: "open", assignedTo: "coach", createdBy: "staff", scope: "team" };
  api.getTasks = () => [task, { ...task, assignedTo: "other" }, { ...task, status: "done" },
    { ...task, scope: "personal" }, { ...task, createdBy: "coach" }];
  api.chatBadge = () => { throw Error("The bell must not read chat state"); };
  const expected = ["Review clips"];
  expect(getHomeReminders(api).map(r => r.title)).toEqual(expected);
  api.getSchedule = () => { throw Error("The bell must not read the local calendar"); };
  api.getActive = () => "schedule";
  expect(getHomeReminders(api).map(r => r.title)).toEqual(expected);
  active.workspaces = [{ id: "schedule" }];
  expect(getHomeReminders(api)).toEqual([]);
});

function reminderFixture() {
  const values = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const scope = JSON.stringify(["coach", "team"]);
  const history = createReminderHistory({ localStorage });
  return { localStorage, scope, history };
}

test("Legacy event receipts distinguish replacements and changed times on the same day", () => {
  const { localStorage, scope, history } = reminderFixture();
  const event = { type: "date", id: "2026-08-15", eventId: "one", keywords: "14:00", title: "Staff training" };
  const events = [event, { ...event, eventId: "two", title: "Other training" }];
  const previous = JSON.stringify(["date", event.id, event.keywords]);
  localStorage.setItem(reminderStorageKey(scope), JSON.stringify([previous, previous]));
  const unread = () => history.unread(scope, events);
  expect(unread().map(row => row.eventId)).toEqual(["two"]);
  history.acknowledge(scope, unread(), event.id);
  expect(unread()).toEqual([]);
  event.title = "Edited title";
  events.reverse();
  expect(unread()).toEqual([]);
  event.keywords = "16:00";
  expect(unread().map(row => row.eventId)).toEqual(["one"]);
  const preview = owner => history.unread(owner, events, { highlightTimeChanges: true });
  expect(preview(scope)[0]).toMatchObject({ eventId: "one", changed: true });
  expect(preview("other-team").some(row => row.changed)).toBe(false);
  history.acknowledge(scope, unread(), event.id);
  events.push({ ...event, eventId: "three", keywords: "14:00", title: "New entry" });
  expect(unread().map(row => row.eventId)).toEqual(["three"]);
  expect(preview(scope)[0].changed).toBeFalsy();
  expect(localStorage.getItem(reminderStorageKey(scope))).not.toContain("training");
});

test("Reading visible updates leaves later arrivals unread and stores only opaque receipt IDs", () => {
  const { scope, history } = reminderFixture();
  const rows = ["a", "b", "c"].map(letter => ({
    type: "review", id: letter.repeat(64), title: "Private update", keywords: "14:00",
  }));
  const unread = () => history.unread(scope, rows);
  const visible = unread();
  expect(visible).toHaveLength(3);
  const arrival = { ...rows[0], id: "d".repeat(64) };
  rows.push(arrival);
  history.acknowledge(scope, visible, "2026-08-15");
  expect([...history.read(scope)].map(key => JSON.parse(key))).toEqual(visible.map(row => ["private", row.id]));
  expect(unread()).toEqual([arrival]);
  history.acknowledge(scope, unread(), "2026-08-15");
  expect(unread()).toEqual([]);
});

test("Task receipts stay unique beyond 100 entries and isolated by account and team", () => {
  const { localStorage, scope, history } = reminderFixture();
  const rows = Array.from({ length: 105 }, (_, index) => ({ type: "task", id: String(index), keywords: "" }));
  history.acknowledge(scope, rows, "2026-08-15");
  history.acknowledge(scope, rows, "2026-08-15");
  expect(JSON.parse(localStorage.getItem(reminderStorageKey(scope)))).toHaveLength(rows.length);
  const reloaded = createReminderHistory({ localStorage });
  expect(reloaded.unread(scope, rows)).toEqual([]);
  expect(reloaded.unread(JSON.stringify(["other", "team"]), rows)).toEqual(rows);
  expect(reloaded.unread(JSON.stringify(["coach", "other"]), rows)).toEqual(rows);
  expect(reloaded.unread("", rows)).toEqual([]);
  const next = { type: "task", id: "new", keywords: "" };
  expect(reloaded.unread(scope, [...rows, next, next])).toEqual([next]);
});

test("Blocked storage keeps the bell quiet in the current tab without dropping new tasks", () => {
  const history = createReminderHistory({ get localStorage() { throw Error("Storage disabled"); } });
  const first = { type: "task", id: "a", keywords: "" };
  const next = { ...first, id: "b" };
  history.acknowledge("coach", [first], "2026-08-15");
  expect(history.unread("coach", [first, next])).toEqual([next]);
});
