import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import wellness from "../apps/player/server/wellness.cjs";

const actor = { id: "a6fab77f-66aa-4dd0-84d7-b6de00107bcc", role: "guest", status: "active", playerOnly: true };
const playerId = "current-player";
const date = "2026-11-30";
const inputs = { sleepQuality: 4, fatigue: 3, soreness: 2, stress: 5 };
const submittedAt = "2026-12-01T02:45:00Z";
const binding = { actor, playerId };

async function request(method, options = {}) {
  const calls = [];
  const req = Object.assign(Readable.from(options.body === undefined ? [] : [JSON.stringify(options.body)]), {
    method, url: "/api/player-app?operation=wellness", headers: { authorization: "Bearer fixture" },
  });
  const responseHeaders = {};
  const res = {
    setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  const handler = wellness.createWellnessHandler({
    config: () => options.config !== false,
    now: () => new Date(submittedAt),
    bind: async (auth) => {
      expect(auth).toBe("Bearer fixture");
      return options.binding ?? binding;
    },
    readRoster: async () => options.roster ?? [{ id: playerId }],
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      return options.rpc ? options.rpc() : { date, entry: null };
    },
  });
  await handler(req, res);
  expect(responseHeaders["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, body: res.body, calls };
}

test("Wellness reads and saves only the bound active player and projects no private fields", async () => {
  const read = await request("GET");
  expect(read.body).toEqual({ ok: true, date, entry: null });
  expect(read.calls).toEqual([{
    name: "access_player_daily_wellness", fields: { p_user_id: actor.id, p_player_id: playerId },
  }]);

  const saved = await request("POST", {
    body: { date, ...inputs }, rpc: () => ({ date, entry: { ...inputs, submittedAt, answeredBy: actor.id }, teamId: "private" }),
  });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ok: true, date, entry: { ...inputs, submittedAt } });
  expect(saved.calls).toEqual([{
    name: "access_player_daily_wellness", fields: {
      p_user_id: actor.id, p_player_id: playerId, p_expected_day: date,
      p_sleep_quality: 4, p_fatigue: 3, p_soreness: 2, p_stress: 5,
    },
  }]);
});

test("only complete 1–5 answers with a valid displayed date reach the database", async () => {
  for (const overrides of [{ fatigue: "3" }, { fatigue: 0 }, { stress: 6 }, { soreness: 2.5 },
    { stress: undefined }, { date: "2026-02-30" }, { playerId: "another-player" }, { organizationId: "another-org" }]) {
    const response = await request("POST", { body: { date, ...inputs, ...overrides } });
    expect(response.status).toBe(400);
    expect(response.calls).toEqual([]);
  }
});

test("Wellness fails closed for missing binding, missing Squad profile and isolated practice accounts", async () => {
  for (const [options, status] of [[{ config: false }, 503], [{ binding: { status: 401 } }, 401],
    [{ binding: { status: 403 } }, 403], [{ roster: [{ id: "other" }] }, 403]]) {
    const response = await request("POST", { body: { date, ...inputs }, ...options });
    expect(response.status).toBe(status);
    expect(response.calls).toEqual([]);
  }
  const demo = { ...binding, demo: true };
  expect(await request("GET", { binding: demo })).toMatchObject({
    status: 200, body: { practice: true, date, entry: null }, calls: [],
  });
  expect(await request("POST", { binding: demo, body: { date, ...inputs } })).toMatchObject({ status: 403, calls: [] });
});

test("midnight, duplicate differences, revoked binding and unconfirmed storage are reported reliably", async () => {
  for (const [result, status] of [[{ state: "day-changed" }, 409], [{ state: "answered" }, 409],
    [{ state: "unavailable" }, 403], [{ date, entry: null }, 503], [null, 503]]) {
    const response = await request("POST", { body: { date, ...inputs }, rpc: () => result });
    expect(response.status).toBe(status);
    expect(response.body.ok).toBe(false);
  }
});
