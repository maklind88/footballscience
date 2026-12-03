import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import handlers from "../api/_lib/medical-wellness-policy.cjs";

const { createMedicalWellnessInboxHandler, createMedicalWellnessPolicyHandler } = handlers;
const actor = { id: "00000000-0000-4000-8000-000000000003", status: "active" };
const otherTeam = "00000000-0000-4000-8000-000000000302";
const teamId = "00000000-0000-4000-8000-000000000301";
const organizationId = "00000000-0000-4000-8000-000000000101";
const fn = "access_medical_wellness_policy";

async function call(create, { method = "GET", view = "wellness-body-policy", team = teamId, role = "medical", rpc, data, offset } = {}) {
  const query = new URLSearchParams({ view });
  if (method === "GET") query.set("teamId", team);
  if (offset != null) query.set("offset", offset);
  const req = Object.assign(Readable.from(data ? [JSON.stringify(data)] : []), {
    method, headers: { "content-type": "application/json" },
  });
  const headers = new Map();
  let result;
  const res = { setHeader(key, value) { headers.set(key.toLowerCase(), value); }, end(body) { result = JSON.parse(body); } };
  await create({
    readScope: async () => ({ ok: true, actor, scope: { memberships: [{ role }], teams: [{ id: teamId }] } }),
    resolveTeam: async ({ scope }) => ({
      actor: { ...actor, role: scope.memberships[0].role }, teamId: scope.teams[0].id, organizationId,
    }),
    rpc,
  })(req, res, actor, query);
  return { status: res.statusCode, body: result, headers };
}

test("reads policy only for the Medical membership covering the selected team and accepts a scoped revision", async () => {
  const denied = () => assert.fail("Unauthorized request to the RPC");
  assert.equal((await call(createMedicalWellnessPolicyHandler, { role: "performance", rpc: denied })).status, 403);
  assert.equal((await call(createMedicalWellnessPolicyHandler, { team: otherTeam, rpc: denied })).status, 403);
  const data = { teamId, revision: 1, alerts: { increasingBy: 2 }, context: { "left-knee": ["deceleration"] } };
  const saved = await call(createMedicalWellnessPolicyHandler, { method: "PUT", data, rpc: async (operation, args) => {
    assert.equal(operation, fn);
    assert.equal(args.p_expected_revision, 1);
    assert.equal(args.p_actor_id, actor.id);
    assert.equal(args.p_team_id, teamId);
    return { revision: 2, ...args.p_policy };
  } });
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get("cache-control"), "private, no-store");
  assert.equal(saved.body.policy.alerts.increasingBy, 2);
  assert.equal((await call(createMedicalWellnessPolicyHandler, { method: "PUT", data: { ...data,
    context: { "left-knee": ["not-a-movement"] } }, rpc: denied })).status, 400);
  assert.equal((await call(createMedicalWellnessPolicyHandler, { method: "PUT", data,
    rpc: async () => ({ state: "conflict" }) })).status, 409);
});

test("the inbox collapses reasons per date and person, skipping handled items and stripping report content", async () => {
  const makeRow = (date, suffix) => ({ date, bodyReport: { sensations: [
    { id: `fake-${suffix}`, region: "left-knee", type: "sharp-pain", status: "new", intensity: 7, note: "Secret" },
    { id: `other-${suffix}`, region: "left-calf", type: "tingling", status: "new", intensity: 6 },
  ] } });
  const payload = { firstDay: "2026-11-27", lastDay: "2026-12-03", nextOffset: 12,
    groups: [{ playerId: "fixture", displayName: "Test Athlete", handled: ["2026-12-02"], linkedDays: ["2026-12-03"],
      reports: [makeRow("2026-12-02", "handled"), makeRow("2026-12-03", "active")] }] };
  const response = await call(createMedicalWellnessInboxHandler, { view: "wellness-body-inbox",
    rpc: async (operation) => operation === fn ? { revision: 1, alerts: { new: true, linkedInjury: true }, context: {} } : payload });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.entries, [
    { date: "2026-12-03", playerId: "fixture", playerName: "Test Athlete", reasons: ["new", "linked-injury"] },
  ]);
  assert.doesNotMatch(JSON.stringify(response.body), /Secret|left-knee|intensity|sharp-pain/);
});
