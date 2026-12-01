import { expect, test } from "@playwright/test";
import staff from "../api/_lib/idp-staff-player-feedback.js";
import database from "../api/_lib/idp-database.js";

const actor = { id: "4765b949-4f59-4303-9d91-1515353b0104", role: "coach", status: "active" };
const scope = { organizationId: "4765b949-4f59-4303-9d91-1515353b0105", teamId: "4765b949-4f59-4303-9d91-1515353b0106" };
const feedback = { id: "4765b949-4f59-4303-9d91-1515353b0107", message: "I want more reps scanning.", createdAt: "2026-12-01T14:30:00Z" };
const query = new URLSearchParams({ action: "player-feedback", playerId: "courage-player" });

test("Staff feedback resolves only the trusted team and projects only player feedback fields", async () => {
  const calls = [];
  const nativeScope = { ok: true };
  const response = await staff.handleStaffPlayerFeedback({ actor, query }, {
    readScope: async (candidate) => { expect(candidate).toEqual(actor); return nativeScope; },
    resolveTeam: async (platform, mode) => { expect(platform).toBe(nativeScope); expect(mode).toBe("read"); return scope; },
    rpc: async (name, params) => {
      calls.push({ name, params });
      return [{ ...feedback, teamId: "hidden-team", userId: "hidden-user" }];
    },
  });
  expect(calls).toEqual([{ name: "read_staff_player_idp_feedback", params: {
    p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_player_id: "courage-player",
  } }]);
  expect(response).toEqual({ status: 200, payload: { ok: true, feedback: [feedback] } });
});

test("Staff feedback rejects untrusted scopes, other roles and malformed upstream data", async () => {
  const native = { readScope: async () => ({ ok: true }), resolveTeam: async () => scope };
  const read = (changes, dependencies = {}) => staff.handleStaffPlayerFeedback({ actor, query, ...changes }, { ...native, ...dependencies });
  const noRpc = { rpc: async () => { throw new Error("RPC must not be called."); } };
  for (const role of ["guest", "performance", "analyst", "medical"]) {
    expect((await read({ actor: { ...actor, role } }, noRpc)).status).toBe(403);
  }
  expect((await read({ actor: { ...actor, status: "disabled" } }, noRpc)).status).toBe(403);
  expect((await read({ actor: { ...actor, playerOnly: true } }, noRpc)).status).toBe(403);
  expect((await read({}, { ...noRpc, resolveTeam: async () => null })).status).toBe(403);
  for (const raw of ["action=player-feedback", "playerId=one&playerId=two", "playerId=p1&teamId=outside"]) {
    expect((await read({ query: new URLSearchParams(raw) }, noRpc)).status).toBe(400);
  }
  expect((await read({}, { rpc: async () => { throw Object.assign(new Error("denied"), { code: "42501" }); } })).status).toBe(403);
  expect((await read({}, { rpc: async () => null })).status).toBe(403);
  expect((await read({}, { rpc: async () => [{ ...feedback, message: "" }] })).status).toBe(503);
});

test("The IDP feedback route is read-only and non-cacheable", async () => {
  const headers = {};
  const res = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end() {} };
  await database.handleIdpRequest({ method: "POST", url: `/api/idp?${query}` }, res, actor);
  expect(res.statusCode).toBe(405);
  expect(headers["cache-control"]).toBe("private, no-store");
});
