import { expect, test } from "@playwright/test";
import { Readable } from "node:stream";
import staff from "../api/_lib/idp-staff-player-feedback.js";
import database from "../api/_lib/idp-database.js";

const actor = { id: "4765b949-4f59-4303-9d91-1515353b0104", role: "coach", status: "active" };
const scope = { organizationId: "4765b949-4f59-4303-9d91-1515353b0105", teamId: "4765b949-4f59-4303-9d91-1515353b0106" };
const feedback = { id: "4765b949-4f59-4303-9d91-1515353b0107", message: "I want more reps scanning.", createdAt: "2026-12-01T14:30:00Z" };
const query = new URLSearchParams({ action: "player-feedback", playerId: "courage-player" });
const statusQuery = new URLSearchParams({ action: "player-feedback-status", playerId: "courage-player" });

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

test("Staff feedback status returns a boolean and acknowledges only the supplied entries in scope", async () => {
  const calls = [];
  const read = (body) => staff.handleStaffPlayerFeedback({ actor, query: statusQuery, body }, {
    readScope: async (candidate) => { expect(candidate).toEqual(actor); return { ok: true }; },
    resolveTeam: async (_, mode) => { expect(mode).toBe("read"); return scope; },
    rpc: async (name, params) => {
      calls.push({ name, params });
      return params.p_seen_ids === null;
    },
  });
  expect(await read()).toEqual({ status: 200, payload: { ok: true, hasUnread: true } });
  expect(await read({ seenIds: [feedback.id] })).toEqual({ status: 200, payload: { ok: true, hasUnread: false } });
  expect(await read({ seenIds: [feedback.id], cardVisible: true })).toEqual({ status: 200, payload: { ok: true, hasUnread: false } });
  expect(calls).toEqual([null, [feedback.id], [feedback.id]].map((seenIds, index) => ({
    name: index === 2 ? "staff_player_idp_feedback_cards_seen" : "staff_player_idp_feedback_has_unread",
    params: {
      p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId,
      p_player_id: "courage-player", p_seen_ids: seenIds,
    },
  })));
});

test("Staff feedback status rejects malformed receipt requests and fails closed", async () => {
  const read = (changes, rpc = async () => { throw new Error("RPC must not be called."); }) =>
    staff.handleStaffPlayerFeedback({ actor, query: statusQuery, ...changes }, {
      readScope: async () => ({ ok: true }), resolveTeam: async () => scope, rpc,
    });
  for (const body of [null, [], {}, { seenIds: [] }, { seenIds: 1 },
    { seenIds: ["invalid"] }, { seenIds: [` ${feedback.id}`] }, { seenIds: [[feedback.id]] },
    { seenIds: Array(51).fill(feedback.id) }, { seenIds: [feedback.id], coachId: actor.id },
    { seenIds: [feedback.id], cardVisible: false }, { seenIds: [feedback.id], cardVisible: "true" }]) {
    expect((await read({ body })).status).toBe(400);
  }
  for (const suffix of ["&action=player-feedback-status", "&playerId=another", "&teamId=outside"]) {
    expect((await read({ query: new URLSearchParams(`${statusQuery}${suffix}`) })).status).toBe(400);
  }
  expect((await read({ actor: { ...actor, playerOnly: true } })).status).toBe(403);
  expect((await read({}, async () => null)).status).toBe(403);
  expect((await read({}, async () => ({ hasUnread: true, message: feedback.message }))).status).toBe(503);
  expect((await read({}, async () => { throw Object.assign(new Error("denied"), { code: "42501" }); })).status).toBe(403);
});

test("The IDP feedback status route bounds writes and marks responses private", async () => {
  const headers = {};
  const res = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end() {} };
  const url = `/api/idp?${statusQuery}`;
  const post = (body) => Object.assign(Readable.from([body]), {
    method: "POST", url, headers: { "content-type": "application/json; charset=utf-8" },
  });
  await database.handleIdpRequest({ method: "DELETE", url }, res, actor);
  expect(res.statusCode).toBe(405);
  await database.handleIdpRequest({ method: "POST", url }, res, actor);
  expect(res.statusCode).toBe(415);
  await database.handleIdpRequest(post("null"), res, actor);
  expect(res.statusCode).toBe(400);
  await expect(database.handleIdpRequest(post(" ".repeat(4097)), res, actor)).rejects.toMatchObject({ code: "BODY_TOO_LARGE" });
  expect(headers["cache-control"]).toBe("private, no-store");
});

test("Staff reply uses the active coach and scoped parent, with no client-selected author or player", async () => {
  const query = new URLSearchParams({ action: "player-feedback-reply", playerId: "courage-player" });
  const body = { id: "4765b949-4f59-4303-9d91-1515353b0109", parentId: feedback.id, message: "Watch the run behind you." };
  const reply = { id: body.id, message: body.message, createdAt: feedback.createdAt, author: "coach" };
  const entry = { ...feedback, replies: [reply] };
  const calls = [];
  const send = (changes = {}, saved = { state: "saved", entry }) => staff.handleStaffPlayerFeedback({ actor, query, body, ...changes }, {
    readScope: async () => ({ ok: true }), resolveTeam: async (_, mode) => mode === "write" ? scope : null,
    rpc: async (name, fields) => { calls.push({ name, fields }); return saved; },
  });
  for (const changes of [{ body: { ...body, author: "player" } }, { body: { ...body, playerId: "other" } },
    { body: { ...body, parentId: null } }, { body: { ...body, message: "" } }]) expect((await send(changes)).status).toBe(400);
  expect((await send({ actor: { ...actor, role: "guest" } })).status).toBe(403);
  expect(calls).toEqual([]);
  expect(await send()).toEqual({ status: 200, payload: { ok: true, entry } });
  expect(calls).toEqual([{ name: "reply_staff_player_idp_feedback", fields: {
    p_actor_id: actor.id, p_organization_id: scope.organizationId, p_team_id: scope.teamId, p_player_id: "courage-player",
    p_parent_id: feedback.id, p_reply_id: body.id, p_message: body.message,
  } }]);
  expect((await send({}, { state: "conflict" })).status).toBe(409);
  expect((await send({}, { state: "saved", entry: feedback })).status).toBe(503);
});
