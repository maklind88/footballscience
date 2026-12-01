import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import feedback from "../apps/player/server/idp-feedback.cjs";

const actor = { id: "a6fab77f-66aa-4dd0-84d7-b6de00107bcc", role: "guest", status: "active", playerOnly: true };
const playerId = "fixture-bound-player";
const entry = { id: "148c983c-f4b4-40bf-a236-ea39a151066d", message: "I want to work on scanning before receiving.", createdAt: "2026-12-01T14:31:00Z" };

async function request(method, options = {}) {
  const calls = [];
  const chunks = options.rawBody ?? (options.body === undefined ? [] : [JSON.stringify(options.body)]);
  const req = Object.assign(Readable.from(chunks), {
    method, url: "/api/player-app?operation=idp-feedback", headers: { authorization: "Bearer fixture" },
  });
  const responseHeaders = {};
  const res = {
    setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await feedback.createPlayerIdpFeedbackHandler({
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

test("an unconfirmed or conflicting IDP write cannot return a successful receipt", async () => {
  const body = { id: entry.id, message: entry.message };
  for (const [payload, status] of [[{ state: "conflict" }, 409], [{ state: "unavailable" }, 403],
    [{ state: "invalid" }, 400], [{ state: "saved", entry: null }, 503],
    [{ state: "saved", entry: { ...entry, message: "Unrelated receipt" } }, 503], [null, 503]]) {
    expect(await request("POST", { body, payload })).toMatchObject({ status, body: { ok: false } });
  }
  expect(await request("GET", { payload: null })).toMatchObject({ status: 403, body: { ok: false } });
});
