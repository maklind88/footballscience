import { test, expect } from "@playwright/test";
import { DateTime } from "luxon";
import { readAcademyMeals, recordAcademyMeals } from "../api/_lib/academy-meals.js";
import { readApprovedWindow } from "../api/_lib/schedule-agenda-snapshot.js";

const zone = "America/New_York";
const uid = n => "b08d3358-14d7-4da4-bd65-" + String(n).padStart(12, "0");
const [teamId, organizationId, publisherId] = [1, 2, 3].map(uid);
const source = { type: "approved", timeZone: zone, calendarHash: "a".repeat(64), teamId, organizationId, publisherId };
const team = { id: teamId, organizationId, status: "active" };
const actor = { id: uid(4), role: "coach", status: "active" };
const platform = {
  ok: true,
  actor: { ...actor, profile: { userId: actor.id, primaryTeamId: teamId, primaryOrganizationId: organizationId, status: "active" } },
  scope: {
    teams: [team], organizations: [{ id: organizationId, status: "active" }],
    memberships: [{ scope: "team", teamId, organizationId, status: "active", role: "coach", relationship: "staff" }],
  },
};
const context = { actor, platform, team, canView: module => module === "schedule" };
const day = "2027-01-05", yesterday = "2027-01-04", tomorrow = "2027-01-06";
const leftWindow = "2027-01-07";
const local = (day, time) => DateTime.fromISO(day + "T" + time, { zone });
const event = (title, day, from, to, audience = "STAFF") => ({
  title, audience, start: local(day, from).toUTC().toISO(), end: local(day, to).toUTC().toISO(),
});
const meals = (date, start = "08:00", end = "13:00") => [
  event("Technical Staff Meeting", date, start, "09:00"), event("LUNCH", date, "12:00", end),
];
const five = { start: "08:00", end: "13:00" };

function fixture() {
  let stored = null;
  let at = +local(day, "14:00");
  const now = () => at;
  const readRecord = async (key, org) => {
    expect(key).toBe("fs-academy-meals-v2:" + teamId);
    expect(org).toBe(organizationId);
    return { ok: true, entry: stored };
  };
  const writeRecord = async (row, revision) => {
    expect(revision).toBe(stored?.revision || 0);
    expect(row.revision).toBe(revision + 1);
    expect(row.key).toBe("fs-academy-meals-v2:" + teamId);
    expect(row.organizationId).toBe(organizationId);
    expect(row.updatedBy).toBe(publisherId);
    expect(row.value).not.toMatch(/TEAM|STAFF|ORG|Lunch|Breakfast|Field|Training|Meeting|title|player|audience|location/i);
    stored = row;
    return { ok: true, entry: stored };
  };
  return {
    now, writeRecord, stored: () => stored, value: () => JSON.parse(stored.value),
    time: (date, clock) => { at = +local(date, clock); },
    save: (entries, overrides = {}, body = {}) => recordAcademyMeals(source,
      { entries, capturedMs: at, calendarHash: source.calendarHash, timeZone: zone, ...body },
      { now, readRecord, writeRecord, loadSnapshot: async () => ({ captured_ms: at }), ...overrides }),
    read: (entries, dates = [], overrides = {}, ctx = context) => readAcademyMeals(ctx, dates, {
      config: () => [source], now, readRecord,
      loadAgenda: (source, opts) => readApprovedWindow(source, {
        ...opts, load: async () => ({ entries, captured_ms: at - 1000 }),
      }),
      ...overrides,
    }),
  };
}

test("Schedule provides the entire team-local span before booking, independent of training and later meetings", async () => {
  const app = fixture();
  const [start, end] = meals(day);
  const entries = [
    { ...start, location: "Field 1" }, end, start,
    event("Breakfast", day, "07:00", "08:00"), event("Team Meeting", day, "09:15", "09:45"),
    event("Lunch meeting", day, "13:00", "14:00"),
    event("IDP", day, "14:00", "14:20"), event("Unit meeting", day, "15:00", "16:00"),
    event("NCC Training", day, "10:30", "12:00"),
    event("Technical   staff meeting", tomorrow, "08:15", "09:00", "TEAM"),
    event("Players' lunch", tomorrow, "12:15", "13:45", "ORG"),
  ];
  expect(await app.read(entries)).toEqual({
    windows: { [day]: five, [tomorrow]: { start: "08:15", end: "13:45" } },
    rule: "technical-staff-meeting", fromDate: yesterday, timeZone: zone, validUntil: app.now() + 899000,
  });
  await app.save(entries);
  expect(app.value()).toEqual({ capturedMs: app.now(), windows: { [day]: five } });
});

test("Missing, overlapping, ambiguous and unrelated events never invent an arrival or a lunch end", async () => {
  const app = fixture();
  const [meeting, lunch] = meals(day);
  for (const entries of [
    [event("Breakfast", day, "07:00", "08:00"), lunch],
    [event("Staff Meeting", day, "08:00", "09:00"), lunch],
    [event("Technical Staff Meeting cancelled", day, "08:00", "09:00"), lunch],
    [event("Pre-Technical Staff Meeting", day, "08:00", "09:00"), lunch],
    [lunch], [meeting], [meeting, ...meals(tomorrow)],
    [meeting, { ...lunch, title: "Coach Lunch" }],
    [meeting, { ...lunch, title: "Post-lunch" }],
    [meeting, { ...lunch, title: "Lunch cancelled" }],
    [meeting, { ...lunch, end: local(tomorrow, "01:00").toUTC().toISO() }],
    [meeting, { ...lunch, start: day, end: tomorrow }],
    [meeting, event("Lunch", day, "08:15", "09:00")],
    [...meals(day), event("Technical staff meeting", day, "08:15", "09:00")],
    [...meals(day), event("Lunch", day, "13:00", "14:30")],
  ]) expect((await app.read(entries)).windows[day]).toBeUndefined();
});

test("Archive only elapsed PBR intervals, amend in-window changes, honor withdrawals, retain older dates on rollover", async () => {
  const app = fixture();
  app.time(day, "12:59");
  await app.save(meals(day));
  expect(app.stored()).toBeNull();
  app.time(day, "13:00");
  await app.save(meals(day));
  expect(app.value().windows).toEqual({ [day]: five });
  app.time(day, "13:01");
  await app.save(meals(day));
  expect(app.stored().revision).toBe(1);
  app.time(day, "13:02");
  await app.save(meals(day, "08:00", "13:30"));
  expect(app.value().windows).toEqual({});
  app.time(tomorrow, "14:00");
  const both = [...meals(day, "08:00", "13:30"), ...meals(tomorrow)];
  await app.save(both);
  const amended = { ...five, end: "13:30" };
  expect(app.value().windows).toEqual({ [day]: amended, [tomorrow]: five });
  expect((await app.read([], [day])).windows).toEqual({});
  app.time(leftWindow, "01:30");
  await app.save([]);
  expect(app.value().windows).toEqual({ [day]: amended });
  expect((await app.read([], [tomorrow])).windows).toEqual({});
  expect((await app.read([], [day, tomorrow])).windows).toEqual({ [day]: amended });
  expect(await app.read([], [day], { loadAgenda: async () => { throw Error("Agenda expired"); } }))
    .toEqual({ rule: "technical-staff-meeting", timeZone: zone, windows: { [day]: amended }, fromDate: tomorrow, validUntil: 0, unavailable: true });
});

test("Stale or unpaired callbacks, write conflicts, and invalid archives cannot remove confirmed hours", async () => {
  const app = fixture();
  let attempts = 0;
  await app.save(meals(day), { writeRecord: (...args) =>
    ++attempts === 1 ? { ok: false, status: 409 } : app.writeRecord(...args) });
  expect(attempts).toBe(2);
  await app.save([], {}, { capturedMs: app.now() - 1000 });
  await app.save([], {}, { calendarHash: "b".repeat(64), capturedMs: app.now() + 100 });
  app.time(day, "15:00");
  await app.save([], { loadSnapshot: async () => ({ captured_ms: app.now() + 1000 }) });
  expect(app.value().windows).toEqual({ [day]: five });
  const corrupted = { readRecord: async () => ({ ok: true, entry: { ...app.stored(), key: "another-team" } }) };
  await expect(app.save([], corrupted)).rejects.toThrow("Invalid Academy record.");
  expect(app.stored().revision).toBe(1);
  app.time(leftWindow, "15:00");
  const view = await app.read(meals(leftWindow), [day], corrupted);
  expect(view.windows).toEqual({ [leftWindow]: five });
  expect(view.unavailable).toBe(true);
});

test("Only paired team staff with Schedule access can read fresh or archived ranges", async () => {
  const app = fixture();
  let calls = 0;
  const denied = { loadAgenda: () => calls++, readRecord: () => calls++ };
  for (const ctx of [
    { ...context, canView: () => false },
    { ...context, actor: { ...actor, playerOnly: true } },
    { ...context, team: { ...team, id: uid(9) } },
    { ...context, platform: { ...platform, scope: { ...platform.scope, memberships: [] } } },
  ]) expect(await app.read([], [yesterday, "2026-01-01"], denied, ctx)).toBeNull();
  expect(await app.read([], [], { ...denied, config: () => [] })).toBeNull();
  expect(await app.read([], [], { ...denied, config: () => [{ ...source, type: "google" }] })).toBeNull();
  expect(calls).toBe(0);
});

test("Use team-local dates through UTC midnight and summer offsets", async () => {
  const app = fixture();
  const summer = "2027-07-01";
  app.time(summer, "23:30");
  expect((await app.read(meals(summer))).windows).toEqual({ [summer]: five });
  await app.save(meals(summer));
  expect(app.value().windows).toEqual({ [summer]: five });
});
