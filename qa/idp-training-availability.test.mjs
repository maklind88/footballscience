import test from "node:test";
import assert from "node:assert/strict";
import { trainingParticipation } from "../api/_lib/idp-training-availability.js";
import { medicalClearanceRoles, medicalLoadGateOptions } from "../src/modules/medical/medical-options.mjs";

const date = "2027-01-12";
const dayAfter = "2027-01-13";
const player = { id: "a", status: "available" };
const full = { playerId: player.id, date, status: "full", participation: 100, updatedAt: date + "T09:00:00Z" };
const plan = {
  playerId: player.id, startDate: date, endDate: dayAfter, updatedAt: date + "T08:00:00Z",
  status: "full", participation: 100, clearance: Object.fromEntries(medicalClearanceRoles.map(({ key }) => [key, true])),
  gates: Object.fromEntries(medicalLoadGateOptions.map(({ key }) => [key, "pass"])),
};

function project(medical, roster = [player], activities = [{ date }], ids = roster.map(p => p.id)) {
  return trainingParticipation({
    medical, squad: new Map(roster.map(p => [p.id, p])), activities, people: ids.map(player_id => ({ player_id })),
  });
}

test("An unavailable source fails closed and a missing daily recommendation remains unconfirmed", async () => {
  for (const state of [null, {}, { records: {} }, { records: [], injuryPlans: {} }]) {
    assert.equal(await project(state), null);
  }
  assert.deepEqual(await project({ records: [] }), new Map());
  assert.deepEqual(await project({ records: [{ ...full, date: dayAfter }] }), new Map());
});

test("Non-clinical Squad absences take precedence even with a full training recommendation", async () => {
  for (const status of ["national-team", "vacation", "personal", "suspended", "loan", "unavailable", "unknown"]) {
    const result = await project({ records: [full] }, [{ ...player, status }]);
    assert.equal(result.get(date + "/a"), "hold", status);
  }
  for (const status of ["injured", "managed", "rehab"]) {
    const roster = [{ ...player, status }];
    assert.equal((await project({ records: [] }, roster)).get(date + "/a"), "hold", status);
    assert.equal((await project({ records: [full] }, roster)).get(date + "/a"), "full", status);
  }
});

test("A restricted or uncleared active plan cannot be bypassed by a newer full entry", async () => {
  for (const changes of [
    { clearance: {} }, { clearance: { ...plan.clearance, doctor: false } }, { gates: {} },
    { gates: { ...plan.gates, gpsLoad: "monitor" } }, { participation: 75 }, { status: "modified" },
  ]) {
    const results = await project({ records: [full], injuryPlans: [{ ...plan, ...changes }] }, [player],
      [{ date: "2027-01-11" }, { date }, { date: dayAfter }, { date: "2027-01-14" }]);
    assert.deepEqual([...results], [[date + "/a", "hold"], [dayAfter + "/a", "hold"]]);
  }
  const signedOff = await project({ records: [], injuryPlans: [plan] });
  assert.equal(signedOff.get(date + "/a"), "full");
});

test("The most recent dated recommendation governs, with archived plans and records excluded", async () => {
  const restricted = { ...full, participation: 50, status: "controlled", updatedAt: date + "T10:00:00Z" };
  const medical = { records: [full, restricted], injuryPlans: [plan] };
  assert.equal((await project(medical)).get(date + "/a"), "hold");
  restricted.archivedAt = date + "T11:00:00Z";
  medical.injuryPlans = [{ ...plan, status: "unavailable", deletedAt: date + "T11:30:00Z" }];
  assert.equal((await project(medical)).get(date + "/a"), "full");
  for (const patch of [{ status: "monitor" }, { participation: 0 }, { status: "rehab" }, { participation: undefined }]) {
    assert.equal((await project({ records: [{ ...full, ...patch }] })).get(date + "/a"), "hold");
  }
});

test("Exact identity and activity scope only, with no note, diagnosis, private identifier or plan in the result", async () => {
  const roster = [{ ...player, medicalPlayerId: "m1" }, { id: "b" }, { id: "c" }];
  const medical = {
    players: [{ id: "m2", profileId: "b", name: "private" }],
    records: [{ ...full, playerId: "m1", comment: "private" }, { ...full, playerId: "c" }],
    injuryPlans: [{ ...plan, playerId: "m2", status: "rehab", injuryType: "private", coachNote: "private" }],
  };
  assert.deepEqual([...(await project(medical, roster, [{ date, playerIds: ["a", "b"] }]))],
    [[date + "/a", "full"], [date + "/b", "hold"]]);
  assert.deepEqual([...(await project(medical, roster, [{ date }], ["b"]))], [[date + "/b", "hold"]]);
  roster[1].medicalPlayerId = "m1";
  const ambiguous = await project(medical, roster);
  assert.equal(ambiguous.get(date + "/a"), "hold");
  assert.equal(ambiguous.get(date + "/b"), "hold");
});
