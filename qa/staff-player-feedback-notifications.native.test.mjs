import assert from "node:assert/strict";
import test from "node:test";
import staff from "../api/_lib/staff-player-feedback-notifications.js";

const id = (suffix) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
const actor = { id: id(1), role: "coach", status: "active" };
const subscriptionId = id(2);
const scope = { organizationId: id(3), teamId: id(4) };

test("Staff feedback opt-in uses current coaching scope and only a device identifier from the client", async () => {
  let approvedScope = scope, stored = false;
  const calls = [];
  const dependencies = {
    readScope: async (value) => {
      assert.equal(value, actor);
      return { ok: true };
    },
    resolveTeam: async (_, mode) => {
      assert.equal(mode, "read");
      return approvedScope;
    },
    rpc: async (name, args) => {
      calls.push(args);
      assert.equal(name, "staff_player_feedback_push_preference");
      assert.deepEqual(args, { p_user_id: actor.id, p_subscription_id: subscriptionId,
        p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_enabled: args.p_enabled });
      if (args.p_enabled !== null) stored = args.p_enabled;
      return stored;
    },
  };
  assert.deepEqual(await staff.getStaffPlayerFeedbackOptIn(actor, { subscriptionId }, dependencies), { ok: true, enabled: false });
  assert.deepEqual(await staff.setStaffPlayerFeedbackOptIn(actor,
    { subscriptionId, enabled: true, organizationId: id(5), teamId: id(6) }, dependencies), { ok: true, enabled: true });
  assert.deepEqual(await staff.setStaffPlayerFeedbackOptIn(actor, { subscriptionId, enabled: false }, dependencies),
    { ok: true, enabled: false });
  approvedScope = null;
  assert.equal((await staff.getStaffPlayerFeedbackOptIn(actor, { subscriptionId }, dependencies)).status, 403);
  for (const identity of [{ ...actor, role: "guest" }, { ...actor, status: "paused" }, { ...actor, playerOnly: true }]) {
    assert.equal((await staff.setStaffPlayerFeedbackOptIn(identity, { subscriptionId, enabled: true }, dependencies)).status, 403);
  }
  assert.equal((await staff.setStaffPlayerFeedbackOptIn(actor, { subscriptionId, enabled: "true" }, dependencies)).status, 400);
  assert.equal(calls.length, 3);
});

test("dispatcher rechecks a leased target, sends only generic feedback, and distinguishes provider retry and refusal", async () => {
  const claims = [null, { id: id(1), lease_token: id(101) }, { id: id(2), lease_token: id(102) },
    { id: id(3), lease_token: id(103) }, { id: id(4), lease_token: id(104) }, { id: id(5), lease_token: id(105) }];
  const sent = [], finished = [], targetReads = [];
  const result = await staff.dispatchStaffPlayerFeedback({
    limit: claims.length,
    rpc: async (name, args) => {
      if (name === "claim_staff_player_feedback_push") {
        assert.equal(args.p_limit, claims.length);
        return claims;
      }
      const claim = claims.find((item) => item?.id === args.p_delivery_id);
      assert.equal(args.p_lease_token, claim.lease_token);
      if (name === "read_staff_player_feedback_push_target") {
        targetReads.push(claim.id);
        if (claim.id === id(2)) return null;
        if (claim.id === id(5)) return { endpoint: "invalid" };
        return { endpoint: `https://push.example.test/${claim.id}`, keys: { p256dh: "synthetic", auth: "key" } };
      }
      assert.equal(name, "finish_staff_player_feedback_push");
      finished.push([claim.id, args.p_outcome]);
      return true;
    },
    sendNotification: async (target, payload, options) => {
      const delivery = new URL(target.endpoint).pathname.slice(1);
      assert.ok(targetReads.includes(delivery));
      assert.deepEqual(payload, { schema: "footballscience-staff-push-v1", kind: "player-feedback", title: "Football Science",
        body: "New player feedback in Staff.", tag: `footballscience-staff-feedback-${delivery}`, url: "/?workspace=idp" });
      assert.deepEqual(options, { topic: delivery.replaceAll("-", ""), ttl: 86400 });
      sent.push(delivery);
      if (delivery === id(3)) throw { statusCode: 429 };
      if (delivery === id(4)) throw { statusCode: 410 };
    },
  });
  assert.deepEqual(result, { sent: 1, skipped: 1, retry: 1, failed: 2, unsettled: 1 });
  assert.deepEqual(sent.sort(), [id(1), id(3), id(4)]);
  assert.deepEqual(finished.sort(), [[id(1), "sent"], [id(2), "skipped"], [id(3), "retry"], [id(4), "failed"], [id(5), "failed"]]);
});
