import { expect, test } from "@playwright/test";
import { academyHours, playerHours, hoursCsv } from "../src/modules/academy/academy-hours.mjs";
import { createAcademyAdapter } from "../src/modules/academy/academy-adapter.mjs";
import policy from "../api/_lib/academy-schedule.js";

const day = "2027-01-04";
const five = { start: "08:00", end: "13:00" };
const booked = { status: "scheduled", reason: "" };
const entry = hours => ({ ...booked, hours });
const dates = ["2026-12-30", day, "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-02-01"];
const now = new Date("2027-01-07T18:00:00.000Z");

function options() {
  const players = ["One", "Two", "Three"].map(id => ({ id, name: id, countsInSquad: false, rosterType: "guest" }));
  const academy = { members: players.map(p => ({ playerId: p.id, from: dates[0],
    days: Object.fromEntries(dates.map(date => [date, booked])) })) };
  const windows = Object.fromEntries(dates.map(date => [date, five]));
  const state = { players, academy, academyMeals: { rule: "training-offsets", timeZone: "America/New_York", windows } };
  const events = dates.map(date => ({ date, type: "training", title: "Training", time: "10:30" }));
  return { now, events, state, playerId: "One" };
}

test("Hours counts each scheduled player once for the adjusted training window in team time", () => {
  const input = options();
  input.events.push(...input.events, { date: day, title: "IDP", type: "training", time: "15:15" });
  const { members } = input.state.academy;
  members[1].days[day] = { status: "available", reason: "" };
  members[2].days[day] = { status: "unavailable", reason: "School" };
  input.state.academyMeals.windows["2027-01-05"] = { start: "08:15", end: "12:50" };
  const p = playerHours(input);
  expect(p).toMatchObject({ minutes: 1175, visits: 4, plannedMinutes: 300, yearMinutes: 1175, missing: 0 });
  expect(p.days[0]).toMatchObject({ date: day, minutes: 300, planned: false });
  expect(academyHours(input).total.minutes).toBe(1175 * 3 - 600);
  expect(playerHours({ ...input, now: new Date(+now - 1) })).toMatchObject({ minutes: 875, plannedMinutes: 600 });
  expect(playerHours({ ...input, month: "2026-12" })).toMatchObject({ minutes: 300, yearMinutes: 300 });
  expect(playerHours({ ...input, month: "2027-02", now: new Date("2027-02-10T19:00Z") }))
    .toMatchObject({ minutes: 300, yearMinutes: 1775 });
  input.events = input.events.filter(e => e.date !== day);
  expect(playerHours(input).minutes).toBe(875);
  input.state.academyRestricted = true;
  expect(playerHours(input)).toBeNull();
  expect(academyHours(input).rows).toHaveLength(0);
});

test("old meal and meeting projections cannot count as training or override a correction", () => {
  const input = options();
  delete input.state.academyMeals.rule;
  input.state.academyMeals.validUntil = +now + 86400000;
  input.state.academy.members[0].days[day] = entry({ start: "08:30", end: "12:30" });
  expect(playerHours(input)).toMatchObject({ minutes: 240, plannedMinutes: 0, missing: 4 });
  input.state.academyMeals.rule = "technical-staff-meeting";
  expect(playerHours(input)).toMatchObject({ minutes: 240, plannedMinutes: 0, missing: 4 });
});

test("missing, stale, corrected and absent days are explicitly distinguished", () => {
  const input = options();
  input.state.academyMeals.validUntil = +now;
  input.state.academyMeals.fromDate = "2027-01-06";
  input.state.academy.members[0].days[day] = entry({ absent: true });
  input.state.academy.members[0].days["2027-01-06"] = entry({ start: "08:33", end: "12:01" });
  expect(playerHours(input)).toMatchObject({ missing: 2, yearMissing: 1, visits: 2, minutes: 508, absent: 1, plannedMinutes: 0 });
  delete input.state.academyMeals;
  input.events.push({ title: "Breakfast", time: "07:30", date: "2027-01-05" },
    { title: "Staff meeting", time: "08:00", date: "2027-01-05" },
    { title: "Lunch", time: "12:00", date: "2027-01-05" },
    { title: "Unit meeting", time: "14:00", date: "2027-01-05" });
  expect(playerHours(input).minutes).toBe(208);
  input.events.at(-2).time = "12:00–13:00";
  expect(playerHours(input).minutes).toBe(208);
  input.events.push({ title: "TECHNICAL STAFF MEETING", time: "08:15–08:45", date: "2027-01-05" });
  expect(playerHours(input).minutes).toBe(208);
  input.events.find(e => e.date === "2027-01-05").time = "10:45–12:00";
  expect(playerHours(input).minutes).toBe(493);
  input.state.players[0].name = '=FORMULA("subject")';
  expect(hoursCsv(academyHours(input))).toContain('"\u0027=FORMULA(""subject"")","2","493","8.22"');
});

test("Jan 9 scheduled players have 5 hours each, adjusted independently and counted only at departure", () => {
  const input = options();
  const date = "2027-01-09";
  delete input.state.academyMeals;
  for (const member of input.state.academy.members) member.days = { [date]: booked };
  const session = { date, type: "training", title: "NCC Training", time: "11:00", endTime: "12:30" };
  input.events = [session, { ...session }, { ...session, title: "Preactivation", time: "10:15", endTime: "11:00" }];
  expect(academyHours(input).total).toMatchObject({ plannedMinutes: 900, minutes: 0, visits: 0, missing: 0 });
  expect(playerHours(input).days[0]).toMatchObject({ start: "08:30", end: "13:30", minutes: 300 });
  input.now = new Date("2027-01-09T18:29:59Z");
  expect(academyHours(input).total.plannedMinutes).toBe(900);
  input.now = new Date("2027-01-09T18:30:00Z");
  expect(academyHours(input).total).toMatchObject({ plannedMinutes: 0, minutes: 900, visits: 3 });
  input.state.academy.members[0].days[date] = entry({ start: "09:00", end: "13:00" });
  input.state.academy.members[1].days[date] = entry({ absent: true });
  expect(academyHours(input).total).toMatchObject({ minutes: 540, visits: 2, absent: 1 });
  input.events.push({ ...session, time: "11:15" });
  expect(academyHours(input).total).toMatchObject({ minutes: 240, visits: 1, absent: 1, missing: 1 });
});

test("one atomic adjustment fills only missing attendance, preserves other players and can revert to automatic", () => {
  const input = options();
  let store = input.state, writes = 0, edit = true;
  delete store.academyMeals.windows[day];
  const prior = entry({ start: "09:00", end: "13:00" });
  store.academy.members[2].days[day] = prior;
  const app = createAcademyAdapter({
    getState: () => store, getToday: () => day, getEvents: () => input.events, canOpenSession: () => true,
    canEdit: () => edit, now: () => now, write: state => { store = state; writes++; return true; },
    recordPlayerProfileChange: () => {},
  });
  const adjust = { playerId: "One", date: day, value: five };
  expect(app.setHours({ ...adjust, include: ["Three"] }).ok).toBe(false);
  expect(app.setHours({ ...adjust, value: { start: "11:00", end: "10:20" } }).ok).toBe(false);
  expect(app.setHours({ ...adjust, include: ["Two"] }).ok).toBe(true);
  expect(writes).toBe(1);
  expect(app.reportHours("2027-01").rows.map(p => p.days[0].minutes)).toEqual([300, 300, 240]);
  expect(store.academy.members[2].days[day]).toEqual(prior);
  expect(app.setHours({ ...adjust, value: null }).ok).toBe(false);
  expect(app.setHours({ ...adjust, previous: five, value: null }).ok).toBe(true);
  expect(app.reportHours("2027-01").rows[0].days[0].missing).toBe(true);
  store.academyMeals.windows[day] = { start: "07:45", end: "13:00" };
  expect(app.reportHours("2027-01").rows.map(p => p.days[0].minutes)).toEqual([315, 300, 240]);
  edit = false;
  expect(app.setHours(adjust).ok).toBe(false);
  expect(writes).toBe(2);
});

test("server protects calculated hours and validates every attendance exception", async () => {
  const { state } = options();
  for (const [hours, ok] of [[five, true], [{ absent: true }, true], [false, false], [{ start: "09:00", end: "09:00" }, false],
    [{ start: "07:00", end: "24:00" }, false], [{ absent: true, ...five }, false], [{ ...five, minutes: 250 }, false]]) {
    state.academy.members[0].days[day] = entry(hours);
    expect(policy.validSchedule(state.academy, null, state.players)).toBe(ok);
  }
  state.academy.members[0].days[day] = { ...entry(five), status: "available" };
  expect(policy.validSchedule(state.academy, null, state.players)).toBe(false);
  state.academy.members[0].days[day] = entry(five);
  const actor = { id: "staff", role: "coach", status: "active", appMetadataRole: "coach" };
  const resolve = async actor => ({ actor, team: { id: "team", organizationId: "org" } });
  const config = () => ({ "player-profiles": { view: ["coach"], edit: ["coach"] }, schedule: { view: ["coach"] } });
  const changed = { windows: { [day]: { start: "07:45", end: "13:00" } } };
  const raw = JSON.stringify(state);
  const saved = JSON.parse(await policy.project(raw, actor, config, resolve, async (ctx, dates) => {
    expect(ctx.actor).toBe(actor);
    expect(dates).toContain(day);
    return changed;
  }));
  expect(saved.academyMeals).toEqual(changed);
  expect(await policy.authorize({ incoming: saved, actor, config, resolve })).toBeNull();
  expect(saved.academyMeals).toBeUndefined();
  const hidden = JSON.parse(await policy.project(raw, actor, config, () => null));
  expect(hidden.academyMeals).toBeUndefined();
  expect(hidden.academy).toBeUndefined();
  const unavailable = JSON.parse(await policy.project(raw, actor, config, resolve, () => { throw Error("offline"); }));
  expect(unavailable.academy).toEqual(state.academy);
  expect(unavailable.academyMeals.unavailable).toBe(true);
});
