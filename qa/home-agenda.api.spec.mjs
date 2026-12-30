import { expect, test } from "@playwright/test";
import { createHomeAgenda } from "../src/modules/home/home-agenda.mjs";

const date = "2027-01-15";
const timeZone = "America/New_York";
const training = { title: "Training", start: "10:00", end: "11:15", audience: "TEAM" };
const agenda = { date, timeZone, entries: [training] };

function response(data = {}, status = 200) {
  return { status, ok: status === 200, json: async () => ({ ok: true, enabled: true, ...agenda, ...data }) };
}

function setup(overrides = {}) {
  const calls = [];
  const updates = [];
  const timers = new Map();
  const context = { user: { id: "coach", teamId: "team" }, access: true, reply: () => response() };
  const win = {
    async fetch(url, options) {
      calls.push({ url, options });
      return context.reply();
    },
    setTimeout(callback, delay) {
      timers.set(callback, delay);
      return callback;
    },
    clearTimeout(callback) {
      timers.delete(callback);
    },
  };
  function fire(delay) {
    const item = [...timers].find(([, ms]) => delay === undefined || ms === delay);
    if (!item) throw new Error("Expected a pending timer");
    timers.delete(item[0]);
    return item[0]();
  }
  const loader = createHomeAgenda({
    win,
    getAuthToken: async () => "synthetic",
    getCurrentUser: () => context.user,
    canAccessSchedule: () => context.access,
    onChange: value => updates.push(value),
    ...overrides,
  });
  return { ...loader, calls, updates, timers, context, fire };
}

test("Home requests the selected day once and keeps only allowed calendar fields", async () => {
  const { sync, clear, calls, updates, context, timers, fire } = setup();
  const allDay = { title: "Club event", start: null, end: null, audience: "ORG" };
  const late = { title: "Arrival", start: "23:30", end: "24:00", audience: "STAFF" };
  context.reply = () => response({ teamName: "Test team", entries: [
    allDay, { ...training, note: "Ignored", title: " Training " }, late,
    { ...training, audience: "PRIVATE" }, { ...training, start: "25:00" }, { ...training, title: " " }, null,
  ] });
  await Promise.all([sync(date), sync(date)]);
  await sync(date);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    url: "/api/schedule-agenda?date=" + date,
    options: { headers: { Authorization: "Bearer synthetic" }, cache: "no-store", redirect: "error" },
  });
  expect(updates).toEqual([{ date, timeZone, entries: [allDay, training, late] }]);
  expect([...timers.values()]).toEqual([300000]);
  await fire(300000);
  expect(calls).toHaveLength(2);
  expect(updates).toHaveLength(1);
  clear();
  expect(timers.size).toBe(0);
});

test("Only an explicit agenda location can supply the space below a Home activity", async () => {
  const { sync, updates, context, clear } = setup();
  context.reply = () => response({ entries: [
    { ...training, location: "  Pitch 1  ", note: "Other" }, { ...training, location: "Locker room" },
    { ...training, location: "   ", description: "Pitch 2" }, { ...training, location: { name: "Gym" } },
  ] });
  await sync(date);
  expect(updates[0].entries).toEqual([
    { ...training, location: "Pitch 1" }, { ...training, location: "Locker room" }, training, training,
  ]);
  clear();
});

test("Home aborts a previous date and rejects its late response even after returning to that date", async () => {
  const { sync, clear, calls, updates, context } = setup();
  let release;
  context.reply = () => new Promise(resolve => { release = resolve; });
  const pending = sync(date);
  await Promise.resolve();
  const next = "2027-01-16";
  context.reply = () => response({ date: next });
  await sync(next);
  expect(calls[0].options.signal.aborted).toBe(true);
  context.reply = () => response({ entries: [] });
  await sync(date);
  release(response());
  await pending;
  expect(updates).toEqual([{ ...agenda, date: next }, { ...agenda, entries: [] }]);
  clear();
});

test("Home labels delayed snapshots, expires them, accepts a fresh empty replacement and clears on denial", async () => {
  const { sync, updates, context, fire, timers, calls } = setup();
  const snapshot = { capturedMs: Date.parse("2027-01-15T16:32:00Z"), freshForMs: 60000, remainingMs: 85560000 };
  context.reply = () => response(snapshot);
  await sync(date);
  expect(calls[0].options.headers["X-Agenda-Display"]).toBe("delayed-v1");
  expect(updates.at(-1)).toEqual(agenda);
  await fire();
  expect(updates.at(-1)).toMatchObject({ entries: [training], syncWarning: expect.stringMatching(/Sync delayed.*11:32/) });
  context.reply = () => response({ ...snapshot, freshForMs: 0, remainingMs: 20000 });
  await fire(300000);
  await fire();
  expect(updates.at(-1)).toEqual({ date, unavailable: true });
  context.reply = () => response({ ...snapshot, entries: [] });
  await fire(300000);
  expect(updates.at(-1)).toEqual({ ...agenda, entries: [] });
  context.reply = () => response({ ...snapshot, freshForMs: 0 });
  await fire(300000);
  expect(updates.at(-1).syncWarning).toContain("Sync delayed");
  context.reply = () => response({}, 403);
  await fire(300000);
  expect(updates.at(-1)).toBeNull();
  expect(timers.size).toBe(0);
});

test("Home clears expired data, refreshes at five minutes, and stops after access is denied", async () => {
  const { sync, updates, timers, context, fire } = setup();
  context.reply = () => response({ remainingMs: 60000 });
  await sync(date);
  await fire();
  expect(updates).toEqual([agenda, { date, unavailable: true }]);
  context.reply = () => response();
  await fire(300000);
  expect(updates.at(-1)).toEqual(agenda);
  context.reply = () => response({}, 403);
  await fire(300000);
  expect(updates.at(-1)).toBeNull();
  expect(timers.size).toBe(0);
});

test("Home drops agenda data on a team change, disabled calendar, or lost permission", async () => {
  const { sync, calls, updates, timers, context, fire } = setup();
  await sync(date);
  context.user.teamId = "other";
  await fire(300000);
  expect(updates).toEqual([agenda, null]);
  expect(calls).toHaveLength(1);
  context.reply = () => response({ enabled: false });
  await sync(date);
  expect(updates.at(-1)).toEqual({ date, enabled: false });
  expect(timers.size).toBe(0);
  context.access = false;
  await sync("2027-01-17");
  expect(calls).toHaveLength(2);
});

test("Home does not request an agenda without a browser or an API token", async () => {
  for (const overrides of [{ win: undefined }, { getAuthToken: async () => "" }]) {
    const { sync, calls, timers } = setup(overrides);
    await sync(date);
    expect(calls).toEqual([]);
    expect(timers.size).toBe(0);
  }
});

test("Home replaces stale data when the API returns the wrong day, invalid zone, expired snapshot, or an error", async () => {
  for (const invalid of [response({ date: "2027-01-14" }), response({ timeZone: "Invalid/Zone" }),
    response({ remainingMs: 0 }), response({}, 503)]) {
    const { sync, updates, context, fire, clear } = setup();
    await sync(date);
    context.reply = () => invalid;
    await fire(300000);
    expect(updates).toEqual([agenda, { date, unavailable: true }]);
    clear();
  }
});
