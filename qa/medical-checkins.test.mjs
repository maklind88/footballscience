import assert from "node:assert/strict";
import { test } from "node:test";
import { DateTime } from "luxon";
import checkins from "../api/_lib/medical-checkins.cjs";
import { checkinPeriod, checkinSquad, summarizeCheckins } from "../src/modules/medical/medical-checkin-period.mjs";

const teamId = "00000000-0000-4000-8000-000000000301";
const organizationId = "00000000-0000-4000-8000-000000000101";
const scope = { teamId, organizationId };
const member = (id, joined_on = null) => ({ legacy: id, player_id: "uuid-" + id, joined_on,
  squad_players: { legacy: id, display_name: "Player " + id } });
const report = (player_id, day, intensity) => ({ player_id, day, stress: 4,
  bodyReport: { version: 1, mapVersion: "athlete-v1", mode: intensity == null ? "none" : "reported",
    sensations: intensity == null ? [] : [{ id: teamId, region: "right-knee", intensity,
      view: "front", type: "soreness", note: "Not part of the summary" }] } });
const rows = [report("one", "2026-12-30", 5), report("one", "2026-12-31", 0), report("two", "2027-01-01"),
  report("two", "2026-12-28", 2), report("other", "2026-12-29", 6), report("one", "2027-01-02", 4)];
const roster = [member("two", "2026-12-31"), member("one"), member("three")];

async function run({ role = "medical", status = "active", permission = scope, method = "GET", extra = {}, data = rows,
  members = roster, failed = false } = {}) {
  const calls = [];
  const res = { setHeader(name, value) { this[name] = value; }, end(body) { this.body = JSON.parse(body); } };
  const handler = checkins.createCheckinsHandler({
    now: () => DateTime.fromISO("2027-01-01T23:35", { zone: "America/New_York" }),
    authorize: async () => permission,
    read: async (table, query) => {
      calls.push([table, query]);
      return table === "squad_roster_memberships" ? { ok: true, rows: members }
        : { ok: !failed, rows: data.slice(+query.offset, +query.offset + +query.limit) };
    },
  });
  await handler({ method }, res, { role, status }, new URLSearchParams({ view: "wellness-body-checkins", teamId, ...extra }));
  assert.equal(res["Cache-Control"], "private, no-store");
  return { calls, code: res.statusCode, body: res.body };
}

test("Check-ins only accept active authorized team reads, never player grants or client scope overrides", async () => {
  for (const opts of [{ role: "coach" }, { role: "performance" }, { status: "disabled" },
    { role: "admin", permission: null }, { permission: { ...scope, onlyPlayer: "one" } },
    { permission: { ...scope, teamId: organizationId } }, { method: "POST" }, { extra: { from: "2026-01-01" } }]) {
    const result = await run(opts);
    assert.ok([400, 403, 405].includes(result.code));
    assert.deepEqual(result.calls, []);
  }
});

test("Check-ins use one active team and omit comments, ratings, non-members and dates outside scope", async () => {
  const { code, body, calls } = await run({ role: "admin" });
  assert.equal(code, 200);
  assert.equal(body.from, "2026-12-03");
  assert.equal(body.today, "2027-01-01");
  assert.equal(calls.length, 2);
  for (const [, query] of calls) {
    assert.equal(query.organization_id, "eq." + organizationId);
    assert.equal(query.team_id, "eq." + teamId);
  }
  assert.equal(calls[0][1].status, "eq.active");
  assert.equal(calls[1][1].and, "(day.gte.2026-12-03,day.lte.2027-01-01)");
  assert.equal(calls[1][1].select, "player_id,day,bodyReport:body_report");
  assert.deepEqual(body.queue[0].days, [{ date: "2027-01-01", mode: "none", symptoms: [] }]);
  assert.deepEqual(body.queue[1].days.at(-1), { date: "2026-12-31", mode: "reported",
    symptoms: [{ region: "right-knee", intensity: 0 }] });
  assert.doesNotMatch(JSON.stringify(body), /stress|note|other|soreness|uuid-|2027-01-02/);
  assert.throws(() => checkinSquad(body, organizationId, []));
});

test("Bad and incomplete reads cannot render as missing check-ins", async () => {
  for (const opts of [{ data: [rows[0], rows[0]] }, { data: [report("one", "2027-01-01", 12)] }, { failed: true }]) {
    const result = await run(opts);
    assert.equal(result.code, 503);
    assert.equal(result.body.queue, undefined);
  }
  const { body } = await run({ data: [...Array(500).fill(rows[4]), rows[0]] });
  assert.equal(body.queue[1].days.length, 1);
});

test("Calendar weeks and months stop at the team date, retain roster order and count eligible player-days", async () => {
  const { body } = await run();
  const players = checkinSquad(body, teamId, [{id:"one"}, {id:"two"}]);
  const window = (date, mode) => checkinPeriod(date, mode, body.from, body.today);
  const week = window(body.today, "Week");
  assert.deepEqual(week, { start: "2026-12-28", end: "2027-01-01", previous: "2026-12-27", next: null });
  assert.deepEqual(window("2026-12-31", "Month"), { start: "2026-12-03", end: "2026-12-31", previous: null, next: "2027-01-01" });
  const summary = summarizeCheckins(players, week);
  assert.deepEqual(summary.players.map(m => m.playerId), ["one", "two", "three"]);
  assert.deepEqual(summary.counts, { total: 12, submitted: 3, none: 1, reported: 2, missing: 9 });
  assert.equal(summary.players[0].peak, 5);
  const day = summarizeCheckins(players, window("2026-12-31", "Day"));
  assert.equal(day.players[0].peak, 0);
  assert.deepEqual(day.counts, { total: 3, submitted: 1, none: 0, reported: 1, missing: 2 });
});
