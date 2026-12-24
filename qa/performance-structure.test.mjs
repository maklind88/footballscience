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
};
const base = { date: day, playerId: "p", activityId: "a" };
const read = (kind, ...items) => inspectBatch(kind, JSON.stringify(items), scope);

test("Register has no GPS or drill input or extra metric fields", () => {
  for (const kind of ["gps", "drill"]) assert.throws(() => read(kind, base));
  for (const key of ["distanceM", "hsrM", "maxKmh", "sprintM"]) {
    assert.throws(() => read("exposure", { ...base, minutes: 40, [key]: 10 }));
    assert.throws(() => read("test", { ...base, [key]: 10 }));
  }
});
test("Participation files preserve zero and reject invalid or duplicate entries", () => {
  const row = { ...base, minutes: 0 };
  assert.equal(read("exposure", row).items[0].minutes, 0);
  assert.equal(read("exposure", row, row).issues[0].row, 2);
  for (const invalid of [{ minutes: -1 }, { minutes: 1441 }, { date: next }, { activityId: "x" }, { playerId: "outsider" }])
    assert.equal(read("exposure", { ...row, ...invalid }).issues.length, 1);
  for (const text of [
    "",
    "a,a\n1,2",
    "a,b\n1",
    'a\n"unclosed',
    "[[]]",
    "a".repeat(160001),
    JSON.stringify(Array(501).fill(row)),
  ]) {
    assert.throws(() => decodeSource(text));
  }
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
  const raw = JSON.stringify([{ ...base, playerId: "P1", activityId: "E1", minutes: 5 }]);
  const links = [
    { key: "playerId", external: "P1", id: "p" },
    { key: "activityId", external: "E1", id: "a" },
  ];
  const batch = inspectBatch("exposure", raw, scope, {}, links);
  assert.equal(batch.items[0].playerId, "p");
  assert.equal(batch.items[0].activityId, "a");
  assert.equal(JSON.parse(raw)[0].playerId, "P1");
  assert.throws(() => inspectBatch("exposure", raw, scope, {}, [{ key: "playerId", external: "P1", id: "other" }]));
  assert.throws(() => inspectBatch("exposure", raw, scope, {}, [{ key: "playerId", external: "p", id: "p" }]));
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

test("Participation preflight catches cross-file duplicates without returning raw input", async () => {
  const { checkSources } = await import("../src/modules/performance/performance-preflight.mjs");
  const file = { raw: JSON.stringify([{ ...base, minutes: 46 }]) };
  const preview = await checkSources("exposure", [file, file, { raw: "[]" }], scope, {}, [base]);
  assert.equal(preview[0].existing, 1);
  assert.match(preview[1].issues[0].message, /Same record/);
  assert.ok(preview[2].issues.length);
  assert.doesNotMatch(JSON.stringify(preview), /playerId|minutes/);
  await assert.rejects(checkSources("exposure", Array(21).fill(file), scope), /20 files/);
  await assert.rejects(checkSources("exposure", [file], scope, {}, [], AbortSignal.abort()), { name: "AbortError" });
});
