import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import gateway from "../api/player-app.js";
import reminders from "../apps/player/server/rpe-reminders.cjs";

const secret = "a".repeat(64);
const env = { VERCEL_ENV: "production", PLAYER_RPE_REMINDER_SECRET: secret, CRON_SECRET: "cron-test-secret" };
const training = { id: "training", date: "2026-12-01", time: "10:00", title: "Training", type: "training" };
const user = (n) => `d40e552e-451e-48c8-bf59-${String(n).padStart(12, "0")}`;
const authorization = `Bearer ${secret}`;
const time = (utc) => () => new Date(utc);

async function request(handler, {
  method = "POST", operation = "rpe-reminder-status", auth = authorization, body,
} = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  req.method = method;
  req.url = `/api/player-app?operation=${operation}`;
  req.headers = { authorization: auth, "content-type": "application/json" };
  const headers = new Map();
  const res = {
    setHeader(name, value) { headers.set(name.toLowerCase(), value); },
    end(value) { this.body = JSON.parse(value); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

test("RPE reminder producers reject unauthenticated, oversized, malformed or far-future requests before source reads", async () => {
  const body = { day: training.date, playerIds: [user(1)] };
  const reads = [];
  const status = reminders.createRpeReminderStatus({
    env, config: () => true, now: time("2026-12-01T17:00:00Z"), readSources: async () => { reads.push(true); },
  });
  expect((await request(status, { method: "GET", body })).status).toBe(405);
  expect((await request(status, { auth: "Bearer invalid", body })).status).toBe(401);
  expect((await request(gateway, { auth: "", body })).headers.get("x-football-science-player-api")).toBe("1");
  expect((await request(gateway, { method: "GET", body })).headers.get("allow")).toBe("POST");
  for (const invalid of [
    { ...body, day: "2026-12-03" }, { ...body, day: "2026-11-29" }, { ...body, day: "2026-11-31" },
    { ...body, playerIds: [user(1), user(1)] }, { ...body, playerIds: [` ${user(1)}`] }, { ...body, playerIds: [] },
    { ...body, playerIds: Array.from({ length: 33 }, (_, i) => user(i)) }, { ...body, organizationId: "other" },
  ]) expect((await request(status, { body: invalid })).status).toBe(400);
  expect((await request(status, { body: { ...body, padding: "x".repeat(2048) } })).status).toBe(413);
  expect(reads).toEqual([]);
});

test("status returns only the eligible bound account and excludes every saved rating including zero", async () => {
  const activities = [training,
    { ...training, id: "missing-time", time: "" },
    { ...training, id: "private", visibility: " PRIVATE " },
    { ...training, id: "non-team", visibility: "invite-only" },
    { ...training, id: "canceled", status: "CANCELLED" },
    { ...training, id: "recovery", type: "recovery" },
  ];
  const accounts = [user(1), user(2), user(3), user(4), user(5), user(6)];
  const sources = { activities, squadPlayerIds: new Set(["bound-1", "bound-2", "bound-6"]) };
  const handler = reminders.createRpeReminderStatus({
    env, config: () => true, now: time("2026-12-01T20:00:00Z"),
    readSources: async (week, end) => {
      expect([week, end]).toEqual(["2026-11-30", "2026-12-07"]);
      return sources;
    },
    rpc: async (name, fields) => {
      const index = accounts.indexOf(fields.p_user_id) + 1;
      expect(index).toBeGreaterThan(0);
      if (name === "read_performance_player_portal") {
        if (index === 5) return null;
        return { playerId: `bound-${index}`, demo: index === 4,
          rpe: index === 2 ? [{ activityId: training.id, rating: 0 }] : [],
          wellness: [{ privateNotes: "never include" }] };
      }
      expect(name).toBe("read_performance_scheduled_rpe");
      expect(fields).toEqual({
        p_user_id: accounts[index - 1], p_week: "2026-11-30", p_player_id: `bound-${index}`,
        p_activity_ids: ["training", "missing-time"],
      });
      if (index === 6) return null;
      return index === 2 ? [{ activityId: "missing-time", rating: 9, date: "2026-11-26" }] : [];
    },
  });
  const response = await request(handler, { body: { day: training.date, playerIds: accounts } });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ ok: true, players: accounts.map((id) => ({ id, due: id === accounts[0] })) });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test("status opens untimed sessions at local midnight and permits only a bounded late timed opening", async () => {
  const id = user(1);
  const check = async (activity, utc, expected) => {
    const status = reminders.createRpeReminderStatus({
      env, config: () => true, now: time(utc),
      readSources: async () => ({ activities: [activity], squadPlayerIds: new Set(["bound"]) }),
      rpc: async (name) => name === "read_performance_player_portal" ? { playerId: "bound", rpe: [] } : [],
    });
    const response = await request(status, { body: { day: activity.date, playerIds: [id] } });
    expect(response.body).toEqual({ ok: true, players: [{ id, ...expected }] });
  };
  await check(training, "2026-12-01T16:59:59Z", { due: false, nextAt: Date.parse("2026-12-01T17:00:00Z") });
  await check(training, "2026-12-01T17:00:00Z", { due: true });
  await check(training, "2026-12-02T05:00:00Z", { due: false });
  await check({ ...training, time: "" }, "2026-12-01T05:00:00Z", { due: true });
  const late = { ...training, type: "match", time: "23:30" };
  await check(late, "2026-12-02T04:59:59Z", { due: false, nextAt: Date.parse("2026-12-02T07:00:00Z") });
  await check(late, "2026-12-02T07:00:00Z", { due: true });
  await check(late, "2026-12-02T08:00:00Z", { due: false });
});

test("Vercel dispatch calls only the fixed Sites tick from production and discloses only success", async () => {
  const operation = "rpe-reminder-dispatch";
  const auth = `Bearer ${env.CRON_SECRET}`;
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, method: options.method, headers: options.headers, redirect: options.redirect });
    return new Response("internal", { status: 202 });
  };
  const handler = reminders.createRpeReminderDispatch({ env, fetchImpl,
    config: () => true, now: time("2026-12-01T17:00:00Z"), readActivities: async () => [training],
  });
  const preview = reminders.createRpeReminderDispatch({ env: { ...env, VERCEL_ENV: "preview" }, fetchImpl });
  const disabled = reminders.createRpeReminderDispatch({ env: { ...env, PLAYER_RPE_REMINDER_SECRET: `${secret}\n` }, fetchImpl });
  expect((await request(handler, { operation, auth })).status).toBe(405);
  expect((await request(handler, { method: "GET", operation, auth: authorization })).status).toBe(401);
  expect((await request(preview, { method: "GET", operation, auth })).status).toBe(401);
  expect((await request(disabled, { method: "GET", operation, auth })).status).toBe(503);
  expect(requests).toEqual([]);

  expect((await request(handler, { method: "GET", operation, auth })).body).toEqual({ ok: true });
  expect(requests).toEqual([{
    url: "https://player.footballscience.xyz/api/rpe-reminders/tick", method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json" }, redirect: "error",
  }]);
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  expect(config.crons).toContainEqual({ path: `/api/player-app?operation=${operation}`, schedule: "* * * * *" });
});


test("minute dispatch uses the first team training, separate session keys, and never sends private schedule data", async () => {
  const activities = [
    { ...training, time: "09:30–10:35", title: "Training 1" },
    { ...training, id: "second", time: "14:00—15:00" },
    { ...training, id: "gym", time: "07:00-08:00", title: "Lift" },
    { ...training, id: "staff", time: "06:00-10:35", private: true },
    { ...training, id: "draft", time: "05:00-10:35", status: "draft" },
    { ...training, id: "cancelled", time: "05:00-10:35", cancelled: true },
    { ...training, id: "other", time: "05:00-10:35", teamId: "other-team" },
    { ...training, id: "tbd", time: "" },
  ];
  const tick = async (at, items = activities) => {
    let plan;
    const handler = reminders.createRpeReminderDispatch({
      env, config: () => true, now: time(at), readActivities: async () => items,
      fetchImpl: async (_, options) => {
        plan = JSON.parse(options.body).plan;
        return new Response(null, { status: 200 });
      },
    });
    expect((await request(handler, { method: "GET", operation: "rpe-reminder-dispatch", auth: "Bearer " + env.CRON_SECRET })).status).toBe(200);
    return plan;
  };
  const before = await tick("2026-12-01T15:34:59Z");
  expect(before).toEqual({ day: training.date, firstTrainingAt: Date.parse("2026-12-01T14:30Z"), sessions: [] });
  const first = await tick("2026-12-01T15:35:00Z");
  const second = await tick("2026-12-01T20:00:00Z");
  expect(first.sessions).toEqual([{ day: training.date, opensAt: Date.parse("2026-12-01T15:35Z"), sessionKey: expect.stringMatching(/^[a-f0-9]{64}$/) }]);
  expect(second.sessions).toHaveLength(1);
  expect(second.sessions[0].sessionKey).not.toBe(first.sessions[0].sessionKey);
  expect((await tick("2026-12-01T20:00:00Z", [])).firstTrainingAt).toBeNull();
  const account = user(1);
  const lookup = reminders.createRpeReminderStatus({
    env, config: () => true, now: time("2026-12-01T20:00:00Z"),
    readSources: async () => ({ activities, squadPlayerIds: new Set(["bound"]) }),
    rpc: async name => name === "read_performance_player_portal"
      ? { playerId: "bound", rpe: [{ activityId: training.id, rating: 7 }, { activityId: "tbd", rating: 3 }] } : [],
  });
  const status = sessionKey => request(lookup, { body: { day: training.date, playerIds: [account], sessionKey } });
  expect((await status("unknown")).status).toBe(400);
  expect((await status("untimed")).body.players[0].due).toBe(false);
  expect((await status(first.sessions[0].sessionKey)).body.players[0].due).toBe(false);
  expect((await status(second.sessions[0].sessionKey)).body.players[0].due).toBe(true);
  expect((await status("0".repeat(64))).body.players[0].due).toBe(false);
});

test("a schedule outage still wakes video, IDP and device tests without inventing a day off", async () => {
  let tick;
  const dispatch = reminders.createRpeReminderDispatch({
    env, config: () => true, readActivities: async () => { throw new Error("offline"); },
    fetchImpl: async (_, opts) => { tick = JSON.parse(opts.body); return new Response(null, { status: 200 }); },
  });
  expect((await request(dispatch, { method: "GET", operation: "rpe-reminder-dispatch", auth: "Bearer " + env.CRON_SECRET })).status).toBe(503);
  expect(tick).toEqual({ plan: null });
});
