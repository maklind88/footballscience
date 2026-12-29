import { expect, test } from "@playwright/test";
import policy from "../api/_lib/academy-schedule.js";
import { createAcademyAdapter } from "../src/modules/academy/academy-adapter.mjs";
import { getAcademyPlanningDecision } from "../src/modules/academy/academy-state.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";
import { createPlayerProfileRuntimeStateService } from "../src/modules/squad/player-profile-runtime-state-service.mjs";

const first = "2027-01-05";
const date = "2027-01-09";
const names = ["One Test", "Two Test", "Three Test", "Four Test", "Five Test", "Six Test"];

function fixture() {
  let state, stored, serial = 0, saves = 0, edit = true;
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
    players: [...names, "Other Guest"].map((name, i) => ({
      name, id: "guest-" + i, temporaryTo: i < 3 ? "2026-11-01" : "", coachNotes: "Keep",
      position: i < 3 ? "Defender" : "", primaryRole: i < 3 ? "CB" : "",
      rosterType: i ? "academy" : "guest", countsInSquad: false,
    })), changeLog: [],
    academy: { members: names.map((name, i) => ({
      playerId: "guest-" + i, from: first, days: {
        [first]: { status: "available", reason: "" },
        [date]: i >= 3 ? { status: "scheduled", reason: "" } : { status: "unavailable", reason: "Camp" },
      },
    })) },
  });
  const events = [first, date].map(date => ({ date, type: "training", title: "Training", time: date === first ? "12:00" : "" }));
  const adapter = createAcademyAdapter({
    ...helpers, ...service, getState: () => state, getEvents: () => events, canOpenSession: () => false,
    getToday: () => "2026-12-29", canEdit: () => edit, write: service.writePlayerProfilesState,
  });
  return {
    ...adapter, events, get state() { return state; }, get saves() { return saves; },
    reload() { state = service.readPlayerProfilesState(); },
    lock() { edit = false; },
  };
}

test("Academy retains six existing guest IDs and their decisions after a Squad save and reload", () => {
  const app = fixture();
  expect(app.update({ playerId: "guest-1", date: "2027-01-12", status: "available" }).ok).toBe(true);
  app.reload();
  const { players, days, initialDate } = app.read();
  expect(initialDate).toBe(first);
  expect(players.map(p => p.name)).toEqual(names);
  expect(players.slice(0,3).map(p => p.id)).toEqual(["guest-0", "guest-1", "guest-2"]);
  expect(new Set(players.map(p => p.id)).size).toBe(6);
  expect(days[first].time).toBe("12:00");
  expect(days[date].time).toBe("");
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
});

test("Schedule exclusively supplies days and times, including changes and cancellations", () => {
  const app = fixture();
  app.state.academy.calendar = {
    [date]: { time: "11:30", label: "Training" }, "2027-01-06": { time: "08:30", label: "Training" },
  };
  expect(app.read().days[date].time).toBe("");
  expect(app.read().days["2027-01-06"]).toBeUndefined();
  app.events[1].time = "09:45";
  expect(app.read().days[date].time).toBe("09:45");
  app.events[1].title = "Lift";
  expect(app.read().days[date]).toBeUndefined();
  expect(app.read().players[4].days[date].status).toBe("available");
  expect(app.update({ playerId: "guest-0", date, status: "scheduled" }).ok).toBe(false);
  app.events[1].title = "Training";
  expect(app.read().players[4].days[date].status).toBe("scheduled");
  expect(app.saves).toBe(0);
});

test("rescheduling one expired guest only changes the selected day and respects current coaching decisions", () => {
  const app = fixture();
  const player = app.state.players.find(p => p.id === "guest-0");
  const apply = (status, date = first) => app.update({ playerId: player.id, status, date });
  expect(apply("scheduled", "2027-01-06").ok).toBe(false);
  expect(apply("scheduled").ok).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, first)).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, date)).toBe(false);
  expect(apply("available").ok).toBe(true);
  expect(getAcademyPlanningDecision(app.state, player, first)).toBe(false);
  app.lock();
  expect(apply("scheduled").ok).toBe(false);
});

test("Academy can link each existing training guest just once and cannot create profiles", () => {
  const app = fixture();
  expect(app).not.toHaveProperty("importSchedule");
  expect(app.addGuest("other").ok).toBe(false);
  expect(app.addGuest("guest-1").ok).toBe(false);
  expect(app.addGuest("guest-6").ok).toBe(true);
  app.reload();
  expect(app.addGuest("guest-6").ok).toBe(false);
  expect(app.read().players).toHaveLength(7);
  expect(app.state.players).toHaveLength(7);
});

const actor = { role: "coach", appMetadataRole: "coach", id: "staff", status: "active" };
const resolve = async actor => ({ team: { id: "home", organizationId: "club" }, actor });
const config = () => Object.fromEntries(["academy","player-profiles","schedule"].map(k => [k, { view: ["coach"], edit: ["coach"] }]));

test("only verified source-team staff can read dates or change the Academy schedule", async () => {
  const app = fixture();
  expect(app.update({ playerId: "guest-0", date, status: "available" }).ok).toBe(true);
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
