import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import feedback from "../apps/player/server/idp-feedback.cjs";
import observationSeen from "../apps/player/server/idp-observation-seen.cjs";

import platformSecurity from "../api/_lib/platform-security.js";

test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());

const actor = { id: "a6fab77f-66aa-4dd0-84d7-b6de00107bcc", role: "guest", status: "active", playerOnly: true };
const playerId = "fixture-bound-player";
const entry = { id: "148c983c-f4b4-40bf-a236-ea39a151066d", message: "I want to work on scanning before receiving.", createdAt: "2026-12-01T14:31:00Z" };

async function request(method, options = {}) {
  const calls = [];
  const chunks = options.rawBody ?? (options.body === undefined ? [] : [JSON.stringify(options.body)]);
  const req = Object.assign(Readable.from(chunks), {
    method, url: `/api/player-app?operation=${options.observation ? "idp-observation-seen" : "idp-feedback"}${options.search || ""}`,
    headers: { authorization: "Bearer fixture" },
  });
  const responseHeaders = {};
  const res = {
    setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  const handler = options.observation ? observationSeen.createObservationSeenHandler : feedback.createPlayerIdpFeedbackHandler;
  await handler({
    config: () => options.config !== false,
    bind: async (auth) => {
      expect(auth).toBe("Bearer fixture");
      return options.binding ?? { actor, playerId };
    },
    readRoster: async () => options.roster ?? [{ id: playerId }],
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      if (Object.hasOwn(options, "payload")) return options.payload;
      const row = { ...entry, auth_user_id: actor.id, staffOnly: "private" };
      return method === "GET" ? [row] : { state: "saved", entry: row };
    },
  })(req, res);
  expect(responseHeaders["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, body: res.body, calls };
}

test("player IDP feedback is fetched and saved only for the authenticated binding", async () => {
  const read = await request("GET");
  expect(read.status).toBe(200);
  expect(read.body).toEqual({ ok: true, entries: [entry] });
  expect(read.calls).toEqual([{ name: "read_player_idp_feedback", fields: { p_user_id: actor.id, p_player_id: playerId } }]);
  const saved = await request("POST", { body: { id: entry.id, message: `  ${entry.message}\n` } });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ok: true, entry });
  expect(saved.calls).toEqual([{ name: "submit_player_idp_feedback", fields: {
    p_user_id: actor.id, p_player_id: playerId, p_feedback_id: entry.id, p_message: entry.message,
  } }]);
});

test("Leadership history binds the account, rejects mixed scopes and fails closed on unrelated content", async () => {
  const goalId = "99999999-2222-4222-a222-222222222222";
  const search = "&goalId=" + goalId;
  const context = { kind:"goal",goalId,weekStart:"2026-12-28",available:true };
  const row = { ...entry,leadership:true,context };
  const response = await request("GET",{ search,payload:[{...row,private:"omit"}] });
  expect(response.body.entries).toEqual([row]);
  expect(response.calls).toEqual([{ name:"read_player_leadership_feedback",fields:{
    p_user_id:actor.id,p_player_id:playerId,p_goal_id:goalId,
  } }]);
  for (const payload of [null,[row,entry],[{...row,context:{...context,goalId:entry.id}}]]) {
    expect((await request("GET",{ search,payload })).status).toBe(403);
  }
  for (const invalid of [search + search,search + "&sharedAt=x","&goalId=x","&goalId="]) {
    expect((await request("GET",{search:invalid})).status).toBe(400);
  }
  expect((await request("POST",{ search,body:{id:entry.id,message:"Question"} })).status).toBe(400);
});

test("player IDP feedback rejects invalid text, identity overrides, and oversized bodies", async () => {
  for (const body of [{ id: "invalid", message: entry.message }, { id: entry.id, message: "   \n" },
    { id: entry.id, message: "x".repeat(1201) }, { id: entry.id, message: "text\0more" },
    { id: entry.id, message: entry.message, playerId: "other" }]) {
    const response = await request("POST", { body });
    expect(response.status).toBe(400);
    expect(response.calls).toEqual([]);
  }
  const oversized = await request("POST", { rawBody: ["a".repeat(8193)] });
  expect(oversized.status).toBe(413);
  expect(oversized.calls).toEqual([]);
});

test("player IDP feedback requires an active, non-practice linkage for a live write", async () => {
  for (const [options, status] of [[{ config: false }, 503], [{ binding: { status: 401 } }, 401],
    [{ binding: { status: 403 } }, 403], [{ roster: [{ id: "other" }] }, 403],
    [{ binding: { actor, playerId, demo: true } }, 403]]) {
    expect(await request("POST", { ...options, body: { id: entry.id, message: entry.message } }))
      .toMatchObject({ status, calls: [] });
  }
  expect(await request("GET", { binding: { actor, playerId, demo: true } })).toMatchObject({
    status: 200, body: { ok: true, entries: [], practice: true }, calls: [],
  });
});

test("only the coach card display timestamp is disclosed on a player's reflection", async () => {
  const staffSeenAt = "2026-12-01T16:03:12Z";
  const response = await request("GET", {
    payload: [{ ...entry, staffSeenAt, readerId: "private-reader", readAt: "legacy-read" }],
  });
  expect(response.body).toEqual({ ok: true, entries: [{ ...entry, staffSeenAt }] });
  expect((await request("GET", { payload: [{ ...entry, staffSeenAt: "invalid" }] })).body)
    .toEqual({ ok: true, entries: [entry] });
});

test("observation receipts accept only exact revisions and the authenticated binding", async () => {
  const operation = { observation: true, payload: true };
  const seen = [{ id: entry.id, revision: 2 }];
  const body = { seen };
  expect(await request("POST", { ...operation, body })).toEqual({
    status: 200, body: { ok: true }, calls: [{ name: "mark_player_idp_observations_seen", fields: {
      p_user_id: actor.id, p_player_id: playerId, p_seen: seen,
    } }],
  });
  for (const invalid of [{ seen: [] }, { seen: Array(51).fill(seen[0]) }, { seen, playerId: "other" },
    { seen: [{ id: "invalid", revision: 2 }] }, { seen: [{ id: entry.id, revision: "2" }] },
    { seen: [{ id: entry.id, revision: 0 }] }, { seen: [{ ...seen[0], seenAt: entry.createdAt }] }]) {
    expect(await request("POST", { ...operation, body: invalid })).toMatchObject({ status: 400, calls: [] });
  }
  expect(await request("GET", operation)).toMatchObject({ status: 405, calls: [] });
  expect(await request("POST", { ...operation, body, binding: { actor, playerId, demo: true } }))
    .toMatchObject({ status: 403, calls: [] });
  expect(await request("POST", { ...operation, body, payload: null })).toMatchObject({ status: 403 });
});

test("an unconfirmed or conflicting IDP write cannot return a successful receipt", async () => {
  const body = { id: entry.id, message: entry.message };
  for (const [payload, status] of [[{ state: "conflict" }, 409], [{ state: "unavailable" }, 403],
    [{ state: "invalid" }, 400], [{ state: "saved", entry: null }, 503],
    [{ state: "saved", entry: { ...entry, message: "Unrelated receipt" } }, 503], [null, 503]]) {
    expect(await request("POST", { body, payload })).toMatchObject({ status, body: { ok: false } });
  }
  expect(await request("GET", { payload: null })).toMatchObject({ status: 403, body: { ok: false } });
});

const video = { kind: "video", clipId: "968a0a9f-f783-44de-b503-8641af64d234", sharedAt: "2026-12-01T14:00:00.123Z", offsetMs: 14321 };
const weekStart = "2026-11-30";

test("a reflection carries one validated context and a matching receipt", async () => {
  for (const context of [video, { kind: "goal", goalId: video.clipId, weekStart }, { kind: "week", weekStart }]) {
    const body = { id: entry.id, message: entry.message, context };
    const full = { ...entry, context: { ...context, available: true } };
    const result = await request("POST", { body, payload: { state: "saved", entry: full } });
    expect(result.body).toEqual({ ok: true, entry: full });
    expect(result.calls).toEqual([{ name: "submit_player_idp_reflection", fields: {
      p_user_id: actor.id, p_player_id: playerId, p_context: context, p_parent_id: null,
      p_feedback_id: entry.id, p_message: entry.message,
    } }]);
    expect((await request("POST", { body })).status).toBe(503);
    expect((await request("POST", { body, payload: { state: "missing" } })).status).toBe(409);
  }
  for (const context of [null, {}, { ...video, title: "forged" }, { ...video, offsetMs: 120001 },
    { ...video, offsetMs: 2.5 }, { ...video, sharedAt: "today" }, { ...video, clipId: [video.clipId] },
    { kind: "goal", weekStart }, { kind: "week", weekStart: "2026-11-31" }, { kind: "week", weekStart: "2026-12-01" }]) {
    expect(await request("POST", { body: { id: entry.id, message: entry.message, context } })).toMatchObject({ status: 400, calls: [] });
  }
});

test("a clip history is scoped by exact publication and a reply confirms its own author and parent", async () => {
  const search = "&" + new URLSearchParams({ clipId: video.clipId, sharedAt: video.sharedAt });
  const reply = { id: actor.id, message: "What about the next run?", author: "player", createdAt: entry.createdAt };
  const full = { ...entry, context: { ...video, available: false }, replies: [reply] };
  const data = { ...full, context: { ...full.context, title: "Withdrawn", url: "private" }, replies: [{ ...reply, actorId: "secret" }] };
  const read = await request("GET", { search, payload: [data] });
  expect(read.calls).toEqual([{ name: "read_player_video_reflections", fields: {
    p_user_id: actor.id, p_player_id: playerId, p_clip_id: video.clipId, p_shared_at: video.sharedAt,
  } }]);
  expect(read.body.entries).toEqual([full]);
  expect((await request("GET", { search: "&clipId=" + video.clipId })).status).toBe(400);
  const body = { id: reply.id, parentId: entry.id, message: reply.message };
  expect((await request("POST", { body, payload: { state: "saved", entry: full } })).body).toEqual({ ok: true, entry: full });
  expect((await request("POST", { body: { ...body, context: video } })).status).toBe(400);
  expect((await request("POST", { body: { ...body, parentId: video.clipId }, payload: { state: "saved", entry: full } })).status).toBe(503);
});

test("an active profile removed from the squad keeps its history without access to the clip", async () => {
  const roster = [{ id: playerId, countsInSquad: false }];
  const body = { id: entry.id, message: entry.message, context: video };
  expect(await request("POST", { roster, body })).toMatchObject({ status: 403, calls: [] });
  const payload = [{ ...entry, context: { ...video, title: "Hidden clip", available: true } }];
  expect((await request("GET", { roster, payload })).body.entries).toEqual([{ ...entry, context: { ...video, available: false } }]);
  expect((await request("POST", { roster, body: { id: entry.id, message: entry.message } })).status).toBe(200);
});
