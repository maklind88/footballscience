import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import playerEndpoint from "../api/performance-rpe.js";
import timing from "../api/_lib/performance-rpe-schedule.js";
import plans from "../api/_lib/performance-rpe-plan.js";
import sources from "../api/_lib/performance-load-sources.js";

const { scheduledRpeOpening, scheduledActivityStart, canRateScheduledActivity } = timing;
const date = "2026-12-24";
const week = "2026-12-21";
const training = { id: "training", date, time: "09:30", type: "training", title: "Training" };
const blocks = [{ title: "Warm up", minutes: 10 }, { title: "Passing", minutes: "45" }, { title: "Game", minutes: 10 }];
const session = { date, shareWithPlayers: true, sharedActivityId: training.id, blocks };
const planner = "football-session-planner-v3";
const user = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const clock = time => Date.parse(date + "T" + time + "Z");
const scheduledEnd = clock("15:35:00");

function fixtures(events = [training], saved = session) {
  const reads = [];
  const readState = async key => {
    reads.push(key);
    if (key === "football-schedule-v1") return { value: JSON.stringify({ events }) };
    if (key === "football-player-profiles-v1") return { value: JSON.stringify({ players: [{ id: "p1", name: "Player" }] }) };
    throw new Error("Unexpected source");
  };
  const readMinutes = plans.createPlanMinutesReader({ readRecord: async key => {
    reads.push(key);
    return { ok: true, entry: { key, organizationId: "global", value: JSON.stringify({ sessions: { [date]: saved } }) } };
  } });
  return { reads, readState, readMinutes };
}

test("Staff ranges use actual local end, before any estimate, for every supported separator", async () => {
  for (const time of ["9:30 - 10:35", "09:30–10:35", "09:30 — 10:35"]) {
    const fixture = fixtures([{ ...training, time }]);
    const [event] = await sources.readRpeActivities(date, "2026-12-25", fixture);
    assert.deepEqual(fixture.reads, ["football-schedule-v1"]);
    assert.equal(scheduledActivityStart(event), clock("14:30:00"));
    assert.equal(scheduledRpeOpening(event), scheduledEnd);
    assert.equal(canRateScheduledActivity(event, scheduledEnd - 1), false);
    assert.equal(canRateScheduledActivity(event, scheduledEnd), true);
    assert.equal(canRateScheduledActivity(event, scheduledEnd + 48 * 3600000), false);
  }
  for (const time of ["9:30-9:30", "13:00-12:00", "10:60-12:00", "00:00-24:00", "09:30-12:00-14:00"]) {
    assert.ok(Number.isNaN(scheduledRpeOpening({ ...training, time })));
  }
  for (const flag of [{ private: true }, { staffOnly: true }, { visibility: " Private " }, { status: " Cancelled " },
    { playerIds: ["other"] }, { visibleToPlayers: false }]) {
    assert.ok(Number.isNaN(scheduledRpeOpening({ ...training, time: "9:30-10:35", ...flag })));
  }
  assert.equal(scheduledRpeOpening({ ...training, date: "2026-03-08", time: "1:30-3:30" }), Date.parse("2026-03-08T07:30:00Z"));
  assert.ok(Number.isNaN(scheduledRpeOpening({ ...training, date: "2026-03-08", time: "1:30-2:30" })));
  assert.ok(Number.isNaN(scheduledActivityStart({ ...training, time: "" })));
  assert.equal(scheduledRpeOpening({ ...training, time: "" }), clock("05:00:00"));
});

test("cron, regular player request and Home use the same linked shared minutes including warm-up", async () => {
  const fixture = fixtures();
  const [event] = await sources.readRpeActivities(date, "2026-12-25", fixture);
  assert.deepEqual(fixture.reads, ["football-schedule-v1", planner]);
  const portal = await sources.readPlayerPortalSources(week, "2026-12-28", fixture);
  const home = await sources.readPlayerPortalSources("1900-01-01", "9999-12-31", { ...fixture, includeHome: true, now: scheduledEnd });
  for (const item of [event, portal.activities[0], home.activities[0]]) {
    assert.equal(scheduledRpeOpening({ ...item }), scheduledEnd);
    assert.equal(scheduledActivityStart(item), clock("14:30:00"));
    assert.deepEqual(JSON.parse(JSON.stringify(item)), training);
  }
});

test("ambiguous training, incomplete, unshared, deleted or mismatched plans preserve conservative defaults", async () => {
  const fallback = clock("16:30:00");
  for (const change of [
    { sharedActivityId: "other" }, { shareWithPlayers: false }, { date: "2026-12-23" }, { deleted: true },
    { blocks: [{ title: "New Exercise", minutes: 10 }] }, { blocks: [...blocks, { title: "Game" }] },
    { blocks: [...blocks, { title: "Other", minutes: 5, private: true }] }, { blocks: [{ title: "Game", minutes: [5] }] },
  ]) {
    const [event] = await sources.readRpeActivities(date, "2026-12-25", fixtures([training], { ...session, ...change }));
    assert.equal(scheduledRpeOpening(event), fallback);
  }
  for (const extra of [{ ...training, id: "pm", time: "17:00" }, { ...training, id: "off", type: "off" }]) {
    const fixture = fixtures([training, extra]);
    const [event] = await sources.readRpeActivities(date, "2026-12-25", fixture);
    assert.deepEqual(fixture.reads, ["football-schedule-v1"]);
    assert.equal(scheduledRpeOpening(event), fallback);
  }
  const [missing] = await sources.readRpeActivities(date, "2026-12-25", {
    ...fixtures(), readMinutes: async () => { throw new Error("Unavailable"); },
  });
  assert.equal(scheduledRpeOpening(missing), fallback);
});

test("a cached duration is revision-checked on every reuse and discarded after withdrawal", async () => {
  let revision = 1, fullReads = 0, metadataReads = 0;
  const fixture = fixtures();
  fixture.readMinutes = plans.createPlanMinutesReader({
    readRecord: async key => {
      fullReads++;
      const record = { ...session, shareWithPlayers: revision === 1 };
      return { ok: true, entry: { key, revision, hash: "hash" + revision, organizationId: "global",
        value: JSON.stringify({ sessions: { [date]: record } }) } };
    },
    readRows: async (table, params) => {
      metadataReads++;
      assert.equal(table, "platform_app_state_records");
      assert.equal(params.select, "organization_id,state_key,removed,revision,value_hash");
      assert.equal(params.state_key, "eq." + planner);
      return { ok: true, rows: [{ organization_id: "global", state_key: planner, removed: false, revision, value_hash: "hash" + revision }] };
    },
  });
  const read = async () => scheduledRpeOpening((await sources.readRpeActivities(date, "2026-12-25", fixture))[0]);
  assert.equal(await read(), scheduledEnd);
  assert.equal(await read(), scheduledEnd);
  assert.equal(fullReads, 1);
  revision++;
  assert.equal(await read(), clock("16:30:00"));
  assert.equal(fullReads, 2);
  assert.equal(metadataReads, 2);
});

test("FS Player cannot submit early, and GET and POST both permit the exact end of a shared training", async () => {
  let now = scheduledEnd - 1;
  const writes = [];
  const handler = playerEndpoint.createRpeResponseHandler({
    standalone: true, now: () => new Date(now),
    readActor: async () => ({ id: user, role: "guest", status: "active", playerOnly: true }),
    readSources: (from, end, options) => sources.readPlayerPortalSources(from, end, { ...fixtures(), ...options, now }),
    readRows: async () => ({ ok: false }),
    rpc: async (name, fields) => {
      if (name === "read_performance_player_portal") return { playerId: "p1", demo: false, wellness: [], rpe: [] };
      if (name === "read_performance_scheduled_rpe") return [];
      if (name === "read_performance_own_week") return { playerId: "p1", plans: [], gps: [] };
      if (name === "read_courage_player_profile_modules") return { playerId: "p1", gps: [] };
      writes.push({ name, fields });
      return "saved";
    },
  });
  const request = async method => {
    const body = { week, activityId: training.id, activityDate: date, rating: 8, rpeMinutes: 1 };
    const req = Object.assign(Readable.from(method === "POST" ? [JSON.stringify(body)] : []), {
      method, url: "/api/performance-rpe?week=" + week, headers: { authorization: "Bearer test" },
    });
    const response = { setHeader() {}, end(text) { this.body = JSON.parse(text); } };
    await handler(req, response);
    return response;
  };
  assert.deepEqual((await request("GET")).body.rpe, []);
  assert.equal((await request("POST")).statusCode, 404);
  assert.deepEqual(writes, []);
  now++;
  assert.deepEqual((await request("GET")).body.rpe.map(item => item.activityId), [training.id]);
  assert.equal((await request("POST")).statusCode, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, "submit_performance_scheduled_rpe");
  assert.equal(writes[0].fields.p_player_id, "p1");
  assert.equal(writes[0].fields.p_activity_date, date);
});
