import assert from "node:assert/strict";
import test from "node:test";
import medicalPlayer from "../apps/player/server/medical-participation.cjs";
import staff from "../api/_lib/medical-player-participation.js";
import { renderMedicalParticipationSharing, shareMedicalParticipation }
  from "../src/modules/medical/medical-player-participation.mjs";

const playerId = "own-player";
const actorId = "00000000-0000-4000-8000-000000000004";
const date = "2026-12-01";
const updatedAt = "2026-12-01T18:00:00.000Z";
const recommendation = { date, percent: 50 };
const roster = async () => [{ id: playerId }];

function response() {
  return {
    headers: new Map(),
    setHeader(key, value) { this.headers.set(key, value); },
    end(body) { this.payload = JSON.parse(body); },
  };
}

test("Player read uses only the verified account and returns the day and level", async () => {
  const bind = async (auth) => auth ? { actor: { id: actorId, role: "guest" }, playerId } : { status: 401 };
  const sent = [];
  const handler = medicalPlayer.createMedicalParticipationHandler({
    config: () => ({}), bind, readRoster: roster,
    rpc: async (...args) => {
      sent.push(args);
      return { ...recommendation, internalNote: "never returned", status: "never returned" };
    },
  });
  const ok = response();
  await handler({
    method: "GET", headers: { authorization: "Bearer fake" },
    query: { playerId: "other-player", percent: 100, date: "yesterday" },
  }, ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(ok.payload, { ok: true, recommendation });
  assert.deepEqual(sent, [["read_player_medical_participation", { p_user_id: actorId, p_player_id: playerId }]]);

  const deny = response();
  await handler({ method: "GET", headers: {} }, deny);
  assert.equal(deny.statusCode, 401);
  const post = response();
  await handler({ method: "POST", headers: {} }, post);
  assert.equal(post.statusCode, 405);
  assert.equal(sent.length, 1);
});

test("Medical publishes only a complete explicit approval on an active Squad member", async () => {
  const body = { date, playerId, operation: "publish", recordId: "manual-one", recordUpdatedAt: updatedAt, percent: 50 };
  const actor = { id: actorId, status: "active", role: "medical" };
  const sent = [];
  const rpc = async (...args) => { sent.push(args); return "published"; };
  const ok = response();
  await staff.handleMedicalParticipationShare(ok, actor, body, { readRoster: roster, rpc });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(sent, [["manage_player_medical_participation", {
    p_actor_id: actorId, p_day: date, p_operation: "publish", p_player_id: playerId,
    p_record_id: "manual-one", p_record_updated_at: updatedAt, p_percent: 50,
  }]]);
  for (const [acting, input, status] of [
    [{ ...actor, role: "coach" }, body, 403],
    [{ ...actor, role: "performance" }, body, 403],
    [{ ...actor, status: "inactive" }, body, 403],
    [actor, { ...body, playerId: "not-on-roster" }, 403],
    [actor, { ...body, recordUpdatedAt: null }, 400],
    [actor, { ...body, percent: 71 }, 400],
  ]) {
    const denied = response();
    await staff.handleMedicalParticipationShare(denied, acting, input, { readRoster: roster, rpc });
    assert.equal(denied.statusCode, status);
  }
  assert.equal(sent.length, 1);
});

test("Staff action renders the saved level for today and submits no other Medical fields", async () => {
  const player = { id: playerId };
  const now = new Date("2026-12-02T01:00:00.000Z");
  const record = { ...recommendation, id: "manual-one", playerId, participation: 50, updatedAt, comment: "private" };
  const input = { player, record, date, escapeHtml: String, now };
  const html = renderMedicalParticipationSharing(input);
  assert.match(html, /Share 50% with player/);
  assert.match(html, /Withdraw from player/);
  assert.doesNotMatch(html, /private/);
  assert.equal(renderMedicalParticipationSharing({ ...input, date: "2026-12-02" }), "");
  assert.doesNotMatch(renderMedicalParticipationSharing({ ...input, record: { ...record, source: "injury-plan" } }), /Share 50%/);

  const status = { textContent: "" };
  const sent = [];
  const control = {
    disabled: false,
    dataset: { medicalParticipationAction: "publish", recordId: record.id, recordUpdatedAt: updatedAt, percent: "50" },
    closest: () => ({
      dataset: { playerId, date },
      querySelector: () => status,
      querySelectorAll: () => [control],
    }),
  };
  await shareMedicalParticipation(control, {
    platformAuthStore: { getCurrentUser: () => ({ role: "medical" }) },
    footballScienceMedicalDatabase: { record: async (body) => { sent.push(body); return { ok: true }; } },
  });
  assert.deepEqual(sent, [{
    action: "playerParticipationShare", operation: "publish", playerId, date, recordId: record.id,
    recordUpdatedAt: updatedAt, percent: 50,
  }]);
  assert.equal(control.disabled, false);
  assert.match(status.textContent, /shared with the player/);
});
