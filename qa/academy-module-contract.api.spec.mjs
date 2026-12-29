import { expect, test } from "@playwright/test";
import policy from "../api/_lib/academy-schedule.js";
import { createAcademyAdapter } from "../src/modules/academy/academy-adapter.mjs";
import { getAcademyPlanningDecision } from "../src/modules/academy/academy-state.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";
import { createPlayerProfileRuntimeStateService } from "../src/modules/squad/player-profile-runtime-state-service.mjs";

const first = "2027-01-05";
const date = "2027-01-09";
const names = ["One Test", "Two Test", "Three Test", "Four Test", "Five Test", "Six Test"];
const matrix = [
  ["Player", first, "2027-01-06", date],
  ["Training time", "11:00", "OFF", "11:30"],
  ...names.map((name, index) => [name, "Available", "", index >= 3 ? "X" : "Camp"]),
].map(row => row.join("\t")).join("\n");

function fixture() {
  let state, stored, serial = 0, saves = 0, scope = "team", edit = true;
  const createId = prefix => prefix + "-" + (++serial);
  const helpers = createPlayerProfileHelpers({ createId });
  const service = createPlayerProfileRuntimeStateService({
    ...helpers, getPlayerProfilesState: () => state, setPlayerProfilesState: next => { state = next; },
    createDashboardId: createId, getCurrentPlatformUser: () => ({ name: "Test Coach" }),
    defaultMedicalPlayers: [], playerProfilesStorageKey: "profiles", playerProfilesSchemaVersion: 3,
    win: { localStorage: { setItem: (key, value) => { stored = value; saves++; }, getItem: () => stored } },
    logEvent: message => { throw new Error(message); },
  });
  state = service.clonePlayerProfilesState({
    players: names.slice(0,3).map((name, i) => ({
      name, id: "guest-" + i, temporaryTo: "2026-11-01", coachNotes: "Keep",
      position: "Defender", primaryRole: "CB", rosterType: i ? "academy" : "guest", countsInSquad: false,
    })), changeLog: [],
  });
  const events = [first, date].map(date => ({ date, type: "training", title: "Training", time: date === first ? "12:00" : "" }));
  const adapter = createAcademyAdapter({
    ...helpers, ...service, getState: () => state, getEvents: () => events, canOpenSession: () => false,
    getToday: () => "2026-12-29", getScope: () => scope, canEdit: () => edit, write: service.writePlayerProfilesState,
  });
  return {
    ...adapter, get state() { return state; }, get saves() { return saves; },
    reload() { state = service.readPlayerProfilesState(); },
    lock() { edit = false; }, switchTeam() { scope = "new"; },
  };
}

function confirm(app) {
  const preview = app.importSchedule(matrix);
  expect(preview.message).toContain("6 players · 3 matched · 3 new · 3 new scheduled");
  expect(app.saves).toBe(0);
  const saved = app.importSchedule(matrix, true);
  expect(saved.ok, saved.message).toBe(true);
}

test("one save links three guests, adds three and retains all profiles, blank cells and decisions after reload", () => {
  const app = fixture();
  confirm(app);
  expect(app.saves).toBe(1);
  app.reload();
  const { players, days, initialDate } = app.read();
  expect(initialDate).toBe(first);
  expect(players.map(p => p.name)).toEqual(names);
  expect(players.slice(0,3).map(p => p.id)).toEqual(["guest-0", "guest-1", "guest-2"]);
  expect(new Set(players.map(p => p.id)).size).toBe(6);
  expect(days[first].time).toBe("12:00");
  expect(days[date].time).toBe("11:30");
  for (const [i, p] of players.entries()) {
    const profile = app.state.players.find(guest => guest.id === p.id);
    expect(profile.countsInSquad).toBe(false);
    if (i < 3) expect(profile).toMatchObject({ coachNotes: "Keep", temporaryTo: "2026-11-01", primaryRole: "CB" });
    else expect(profile).toMatchObject({ rosterType: "academy", position: "", primaryRole: "" });
    expect(p.days[first].status).toBe("available");
    expect(p.days["2027-01-06"]).toBeUndefined();
    expect(getAcademyPlanningDecision(app.state, profile, first)).toBe(false);
    expect(getAcademyPlanningDecision(app.state, profile, date)).toBe(i >= 3);
  }
  expect(app.importSchedule(matrix).ok).toBe(true);
  const writes = app.saves;
  expect(app.importSchedule(matrix, true).ok).toBe(true);
  expect(app.saves).toBe(writes);
  expect(app.state.players.length).toBe(6);
});

test("rescheduling one expired guest only changes the selected day and respects current coaching decisions", () => {
  const app = fixture();
  confirm(app);
  const player = app.state.players.find(p => p.id === "guest-0");
  const apply = (status, date = first) => app.update({ playerId: player.id, status, date });
  expect(apply("scheduled", "2027-01-06").ok).toBe(false);
  expect(apply("scheduled").ok).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, first)).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, date)).toBe(false);
  expect(app.importSchedule(matrix).ok).toBe(false);
  expect(apply("available").ok).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, first)).toBe(false);
  app.lock();
  expect(apply("scheduled").ok).toBe(false);
});

test("preview must match team, active guests, dates and confirmed selection", () => {
  const app = fixture();
  expect(app.importSchedule(matrix, true).ok).toBe(false);
  expect(app.importSchedule(matrix.replace("Available", "Available\tX")).ok).toBe(false);
  expect(app.importSchedule(matrix.replace("Two Test", "ONE TEST")).ok).toBe(false);
  expect(app.importSchedule(matrix.replace("2027-01-06", "2027-02-29")).ok).toBe(false);
  expect(app.importSchedule(matrix).ok).toBe(true);
  app.switchTeam();
  expect(app.importSchedule(matrix, true).ok).toBe(false);
  app.state.archivedPlayers = [{ name: names[4], id: "archive" }];
  expect(app.importSchedule(matrix).ok).toBe(false);
  expect(app.saves).toBe(0);
  expect(app.state.players).toHaveLength(3);
});

const actor = { role: "coach", appMetadataRole: "coach", id: "staff", status: "active" };
const resolve = async actor => ({ team: { id: "home", organizationId: "club" }, actor });
const config = () => Object.fromEntries(["academy","player-profiles","schedule"].map(k => [k, { view: ["coach"], edit: ["coach"] }]));

test("only verified source-team staff can read dates or change the Academy schedule", async () => {
  const app = fixture();
  confirm(app);
  const incoming = app.state;
  const value = JSON.stringify(incoming);
  const payload = { incoming, actor, config, resolve };
  expect(await policy.authorize(payload)).toBeNull();
  expect(await policy.project(value, actor, config, resolve)).toBe(value);
  for (const override of [
    { actor: { ...actor, appMetadataRole: "" } }, { actor: { ...actor, playerOnly: true } },
    { resolve: async () => null }, { config: () => ({ ...config(), schedule: { view: [] } }) },
  ]) {
    const args = { ...payload, ...override };
    expect((await policy.authorize(args)).status).toBe(403);
    const projected = JSON.parse(await policy.project(value, args.actor, args.config, args.resolve));
    expect(projected.academyRestricted).toBe(true);
    expect(projected.academy).toBeUndefined();
    expect(projected.changeLog.some(c => c.type === "academy-schedule")).toBe(false);
  }
  expect((await policy.authorize({ ...payload, stale: true })).status).toBe(409);
  const restricted = await policy.project(value, actor, config, () => { throw new Error("offline"); });
  expect(JSON.parse(restricted).academyRestricted).toBe(true);
  expect(await policy.authorize({ ...payload, existing: incoming, incoming: JSON.parse(restricted) })).toBeNull();
});

test("the API preserves archived history and refuses duplicate or unknown members", () => {
  const app = fixture();
  confirm(app);
  const { academy, players } = app.state;
  const changed = structuredClone(academy);
  const member = changed.members[0];
  const active = players.filter(p => p.id !== member.playerId);
  expect(policy.validSchedule(changed, academy, active)).toBe(true);
  member.days[date].reason = "Changed";
  expect(policy.validSchedule(changed, academy, active)).toBe(false);
  expect(policy.validSchedule({ ...changed, members: [] }, academy, players)).toBe(false);
  changed.members.push(member);
  expect(policy.validSchedule(changed, academy, players)).toBe(false);
});
