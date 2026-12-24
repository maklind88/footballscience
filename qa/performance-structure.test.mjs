import test from "node:test";
import assert from "node:assert/strict";
import { decodeSource, inspectBatch, entryIdentity, protocols } from "../src/modules/performance/performance-intake.mjs";
import { weekBalance } from "../src/modules/performance/performance-balance.mjs";
import { createWeekGps } from "../src/modules/performance/performance-week-gps.mjs";
import { results } from "../src/modules/performance/performance-register-views.mjs";
const day = "2025-08-04",
  next = "2025-08-05";
const scope = {
  today: day,
  dates: new Set([day, next]),
  players: new Set(["p"]),
  activities: new Map([
    ["a", { id: "a", type: "training", date: day }],
    ["b", { id: "b", type: "match", date: day }],
  ]),
  blocks: ["x", "y"].map((blockId) => ({ date: day, blockId, exerciseId: "one" })),
};
const base = { date: day, playerId: "p", activityId: "a" };
const read = (kind, ...items) => inspectBatch(kind, JSON.stringify(items), scope);

test("GPS file, pasted spreadsheet and direct interchange agree on identity, units and true zero", () => {
  const file = inspectBatch(
    "gps",
    '\ufeffdate;playerId;activityId;km;maxMs;sprintM;zoneSet\r\n2025-08-04;p;a;5,12;8,5;0;"Zone; 1"',
    scope,
    { km: "distanceKm" },
  ).items[0];
  const paste = inspectBatch(
    "gps",
    "date\tplayerId\tactivityId\tdistanceM\tmaxKmh\tsprintM\tzoneSet\n2025-08-04\tp\ta\t5120\t30.6\t0\tZone; 1",
    scope,
  ).items[0];
  assert.deepEqual(file, paste);
  assert.deepEqual(file.metrics, { distance: 5120, maxSpeed: 30.6, sprint: 0 });
  assert.equal(entryIdentity(file), entryIdentity(read("gps", { ...base, distanceM: 5500 }).items[0]));
  assert.equal(file.metrics.hsr, undefined);
});

test("Reject conflicting units, out-of-scope dates, invalid measurements and duplicate records", () => {
  const input = { ...base, distanceM: 100 };
  const bad = [
    { distanceKm: 1 },
    { playerId: "former" },
    { date: next },
    { date: "2025-08-01" },
    { activityId: "other" },
    { hsrM: 101 },
    { gpsMinutes: 0 },
    { maxMs: -1 },
    { accelerations: 3.1 },
    { hmlM: 101 },
    { distanceM: "NaN" },
  ];
  for (const changes of bad) assert.equal(read("gps", { ...input, ...changes }).issues.length, 1);
  assert.equal(read("gps", input, input).issues[0].row, 2);
  for (const text of [
    "",
    "a,a\n1,2",
    "a,b\n1",
    'a\n"unclosed',
    "[[]]",
    "a".repeat(160001),
    JSON.stringify(Array(501).fill(input)),
  ]) {
    assert.throws(() => decodeSource(text));
  }
  assert.throws(() => inspectBatch("gps", "date,day\nx,y", scope, { day: "date" }));
});

test("Physical tests require comparable units, protocol and side, and escape the result history", () => {
  for (const [test, [, unit]] of Object.entries(protocols)) {
    const row = { date: day, playerId: "p", test, unit, protocol: "<plate>", side: "left", value: 1 };
    const valid = read("test", row).items[0];
    assert.equal(valid.unit, unit);
    assert.equal(read("test", { ...row, unit: "wrong" }).issues.length, 1);
    assert.equal(read("test", { ...row, protocol: "" }).issues.length, 1);
    assert.notEqual(entryIdentity(valid), entryIdentity({ ...valid, side: "right" }));
    const html = results({ players: [{ id: "p" }], names: new Map([["p", "A"]]) }, "test", [
      valid,
      { ...valid, side: "right" },
    ]);
    assert.ok(html.includes("&lt;plate&gt;") && !html.includes("<plate>"));
  }
});

test("Drills use measured, non-overlapping intervals and a matching block", () => {
  const row = { ...base, distanceM: 100, exerciseId: "one", blockId: "x", startSec: 10, endSec: 50 };
  const two = { ...row, blockId: "y", startSec: 50, endSec: 90 };
  assert.equal(read("drill", row, two).items.length, 2);
  assert.equal(read("drill", row, { ...two, startSec: 49 }).issues.length, 1);
  for (const changes of [{ exerciseId: "other" }, { activityId: "b" }, { endSec: 9 }, { gpsMinutes: 3 }]) {
    assert.equal(read("drill", { ...row, ...changes }).issues.length, 1);
  }
});

test("An incomplete week can show a partial sum but never a prescription to catch up", () => {
  const planned = { a: 5000, second: 5000, b: 10000 };
  const session = (id, type = "training", date = day) => ({ id, type, date });
  const activities = [session("a"), session("b", "match"), session("second", "training", next), session("unsaved")];
  const planning = {
    days: [{ activities }],
    teamPlayers: [{ id: "p" }],
    draft: { getTargets: (_, id) => ({ distance: planned[id] }) },
    editableActivity: (id) => id !== "unsaved",
    gps: createWeekGps({ status: "ready", rows: [{ ...base, metrics: { distance: 5200 }, comparable: ["distance"] }] }),
  };
  const dayOne = weekBalance(planning, day, { key: "distance" }).rows[0];
  assert.equal(dayOne.plan, 10000);
  assert.equal(dayOne.remaining, 4800);
  const dayTwo = weekBalance(planning, next, { key: "distance" }).rows[0];
  assert.equal(dayTwo.observed, 5200);
  assert.equal(dayTwo.remaining, null);
  assert.equal(weekBalance(planning, next, { key: "distance" }, true).rows[0].measured, 0);
});

test("Internal load ignores missing participation, missing responses and zero participation", () => {
  const ctx = {
    players: [{ id: "p" }],
    names: new Map([["p", "A"]]),
    scope,
    checkins: { phase: "ready", rpe: [{ ...base, rating: 7 }] },
  };
  for (const minutes of [undefined, 0, 30]) {
    const html = results(ctx, "exposure", [{ ...base, minutes }]);
    assert.equal(html.includes("210"), minutes === 30);
  }
});

test("Only explicit same-team links can translate external IDs. Known identities remain immutable", () => {
  const raw = JSON.stringify([{ ...base, playerId: "P1", activityId: "E1", distanceKm: 5 }]);
  const links = [
    { key: "playerId", external: "P1", id: "p" },
    { key: "activityId", external: "E1", id: "a" },
  ];
  const batch = inspectBatch("gps", raw, scope, {}, [], links);
  assert.equal(batch.items[0].playerId, "p");
  assert.equal(batch.items[0].activityId, "a");
  assert.equal(JSON.parse(raw)[0].playerId, "P1");
  assert.throws(() => inspectBatch("gps", raw, scope, {}, [], [{ key: "playerId", external: "P1", id: "other" }]));
  assert.throws(() => inspectBatch("gps", raw, scope, {}, [], [{ key: "playerId", external: "p", id: "p" }]));
});
test("Trial selection distinguishes shorter sprint time and greater jump height", () => {
  const input = {
    date: day,
    playerId: "p",
    test: "cmj",
    unit: "cm",
    protocol: "Plate A",
    value: 30,
    trial2: 35,
    trial3: 31,
  };
  assert.equal(read("test", { ...input, selection: "best" }).items[0].value, 35);
  assert.equal(read("test", { ...input, selection: "mean" }).items[0].value, 32);
  assert.equal(
    read("test", { ...input, test: "sprint30", unit: "s", selection: "best", value: 4.5, trial2: 4.4, trial3: 4.6 }).items[0]
      .value,
    4.4,
  );
  assert.equal(read("test", input).issues.length, 1);
});
test("Staff internal comparison keeps imported scores, answers and participation distinct", async () => {
  const { staffComparison } = await import("../src/modules/performance/performance-internal-load.mjs");
  const data = {
    phase: "ready",
    rpe: [{ ...base, rating: 8 }],
    wellness: [
      { ...base, score: 86 },
      { ...base, source: "player", stress: "4 / 5" },
    ],
  };
  const activity = { id: "a", date: day };
  const exposure = { phase: "ready", rows: [{ ...base, minutes: 38 }] };
  assert.equal(staffComparison(activity, data, null), null);
  const staff = staffComparison(activity, data, exposure);
  assert.equal(staff.read("p").srpe, 304);
  assert.equal(staff.read("p").stress, 4);
  assert.equal(staff.read("p").wellness, 86);
  assert.equal(staff.read("absent").srpe, null);
});

test("Repeated drill intervals keep their own revisions and contribute one mean per player", () => {
  const block = { ...scope.blocks[0], title: "Rondo", minutes: 10, revision: 1 };
  const local = { ...scope, players: new Set(["p", "q"]), blocks: [block] };
  const ctx = {
    players: [{ id: "p" }, { id: "q" }],
    names: new Map([
      ["p", "A"],
      ["q", "B"],
    ]),
    blocks: [block],
    scope: local,
  };
  const one = { ...base, blockId: "x", exerciseId: "one", intervalId: "1", startSec: 0, endSec: 60, distanceM: 100 };
  const two = { ...one, intervalId: "2", startSec: 60, endSec: 180, distanceM: 140 };
  const three = { ...one, playerId: "q", distanceM: 50 };
  const readRows = (items, saved = []) => inspectBatch("drill", JSON.stringify(items), local, {}, saved);
  const saved = readRows([one, two, three]).items;
  assert.equal(saved.length, 3);
  assert.equal(readRows([{ ...two, startSec: 59 }], saved).issues.length, 1);
  assert.equal(readRows([{ ...two, endSec: 190 }], saved).issues.length, 0);
  const html = results(ctx, "drill", saved);
  // A has 240 m over 3 min, B has 50 m over 1 min. Equal player weights.
  assert.match(html, /<td>2<\/td><td>3<\/td><td>145<\/td><td>65<\/td>/);
  for (const update of [{ revision: 2 }, { minutes: 20 }, { exerciseId: "other" }]) {
    const changed = results({ ...ctx, blocks: [{ ...block, ...update }] }, "drill", saved);
    assert.match(changed, /Check block/);
    assert.doesNotMatch(changed, /Avg m\/min/);
  }
});

test("Preflight checks a sequence of connector extracts without returning raw records", async () => {
  const { checkSources } = await import("../src/modules/performance/performance-preflight.mjs");
  const interval = { ...base, blockId: "x", exerciseId: "one", startSec: 0, endSec: 60, distanceM: 100 };
  const input = (row) => ({ raw: JSON.stringify([row]) });
  const items = [
    input(interval),
    input({ ...interval, blockId: "y", startSec: 59 }),
    input({ ...interval, playerId: "unknown" }),
  ];
  async function* connector() {
    for (const item of items) yield item;
  }
  const checks = await checkSources("drill", connector(), scope);
  assert.deepEqual(
    checks.map((c) => c.issues.length),
    [1, 1, 1],
  );
  assert.match(checks[0].issues[0].message, /Overlapping/);
  assert.doesNotMatch(JSON.stringify(checks), /unknown|playerId|distanceM/);
  const file = input({ ...base, distanceM: 100 });
  const gps = await checkSources("gps", [file, file, { raw: "[]" }], scope, {}, [base]);
  assert.equal(gps[0].existing, 1);
  assert.match(gps[1].issues[0].message, /Same record/);
  assert.ok(gps[2].issues.length);
  await assert.rejects(checkSources("gps", Array(21).fill(file), scope), /20 files/);
  await assert.rejects(checkSources("gps", [file], scope, {}, [], AbortSignal.abort()), { name: "AbortError" });
});

test("A double training day requires an explicit link from Session Planner", () => {
  const local = { ...scope, activities: new Map(scope.activities) };
  local.activities.set("evening", { date: day, id: "evening", type: "training" });
  const row = { ...base, blockId: "x", exerciseId: "one", distanceM: 100, startSec: 0, endSec: 90 };
  const readOne = () => inspectBatch("drill", JSON.stringify([row]), local);
  assert.equal(readOne().items.length, 0);
  local.blocks = [{ ...scope.blocks[0], linkedActivityId: "evening" }];
  assert.equal(readOne().items.length, 0);
  row.activityId = "evening";
  assert.equal(readOne().items.length, 1);
});
