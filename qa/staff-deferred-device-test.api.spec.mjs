import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const webPush = require("web-push");
const { scheduleDeviceTest, _private: { hashEndpoint } } = require("../api/_lib/chat-push-notifications.js");
const actor = { id: "11111111-1111-4111-8111-111111111111" };
const endpoint = "https://web.push.apple.com/staff/synthetic-installed";

async function withDevices(check) {
  const vars = {
    SUPABASE_URL: "https://staff-push.example.test",
    SUPABASE_SECRET_KEY: "synthetic-key",
    CHAT_PUSH_VAPID_PUBLIC_KEY: "synthetic-public",
    CHAT_PUSH_VAPID_PRIVATE_KEY: "synthetic-private",
  };
  const before = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  const { sendNotification, setVapidDetails } = webPush;
  const device = {
    id: "installed", user_id: actor.id, endpoint, enabled: true, revoked_at: null,
    permission: "granted", p256dh_key: "synthetic", auth_key: "synthetic",
  };
  const devices = [device, { ...device, id: "other", endpoint: "https://push.example.test/staff/other" }];
  const reads = [], deliveries = [], jobs = [], waits = [];
  const clock = Promise.withResolvers();
  const schedule = body => scheduleDeviceTest(actor, body, {
    waitUntil: promise => jobs.push(promise),
    delay: ms => { waits.push(ms); return clock.promise; },
  });
  const finish = async () => {
    clock.resolve();
    await Promise.all(jobs);
  };
  Object.assign(process.env, vars);
  webPush.setVapidDetails = () => {};
  webPush.sendNotification = async (target, payload) => {
    deliveries.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
    return { statusCode: 201 };
  };
  globalThis.fetch = async (raw, options) => {
    const url = new URL(raw);
    expect(url.origin + url.pathname).toBe(vars.SUPABASE_URL + "/rest/v1/chat_push_subscriptions");
    if (options.method === "PATCH") return Response.json([]);
    expect(options.method).toBe("GET");
    const query = Object.fromEntries(url.searchParams);
    reads.push(query);
    // Apply only filters present in the real request so missing checks cannot pass by accident.
    const rows = devices.map(row => ({ ...row, endpoint_hash: hashEndpoint(row.endpoint) }))
      .filter(row => Object.entries(query).every(([key, value]) =>
        ["select", "order", "limit"].includes(key) || value === "eq." + row[key] || value === "is." + row[key]))
      .slice(0, Number(query.limit || devices.length));
    return Response.json(rows.map(row => Object.fromEntries(query.select.split(",").map(key => [key, row[key]]))));
  };
  try {
    await check({ device, schedule, finish, reads, deliveries, jobs, waits });
  } finally {
    try {
      await finish();
    } finally {
      globalThis.fetch = previousFetch;
      Object.assign(webPush, { sendNotification, setVapidDetails });
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
}

test("A deferred Staff test waits 20 seconds and sends one neutral notification to the selected device", async () => {
  await withDevices(async ({ schedule, finish, reads, deliveries, jobs, waits }) => {
    const result = await schedule({ endpoint, body: "Private custom text", delaySeconds: 1 });
    expect(result).toMatchObject({ ok: true, status: 202, delaySeconds: 20 });
    expect(reads).toEqual([expect.objectContaining({
      select: "id", user_id: "eq." + actor.id, endpoint_hash: "eq." + hashEndpoint(endpoint), limit: "1",
    })]);
    expect(await schedule({ endpoint })).toMatchObject({ ok: false, status: 429 });
    expect(jobs).toHaveLength(1);
    expect(waits).toEqual([20000]);
    expect(deliveries).toEqual([]);
    await finish();
    expect(deliveries).toEqual([{ endpoint, payload: expect.objectContaining({
      test: true, body: "This device can receive Staff notifications.", url: "/?workspace=home",
    }) }]);
    expect(JSON.stringify(deliveries)).not.toContain("Private custom text");
  });
});

test("A deferred Staff test requires an endpoint and never falls back to another device", async () => {
  await withDevices(async ({ device, schedule, jobs, waits, deliveries }) => {
    expect(await schedule({})).toMatchObject({ ok: false, status: 400 });
    const original = { ...device };
    for (const change of [{ user_id: "another-account" }, { permission: "denied" }, { enabled: false }, { revoked_at: "2026-12-01" }]) {
      Object.assign(device, original, change);
      expect(await schedule({ endpoint })).toMatchObject({ ok: false, status: 409 });
    }
    expect(jobs).toEqual([]);
    expect(waits).toEqual([]);
    expect(deliveries).toEqual([]);
  });
});

test("Revoking the selected Staff device during the delay prevents delivery", async () => {
  await withDevices(async ({ device, schedule, finish, reads, deliveries }) => {
    expect(await schedule({ endpoint })).toMatchObject({ ok: true, status: 202 });
    device.revoked_at = "2026-12-01";
    await finish();
    expect(reads.filter(query => query.endpoint_hash === "eq." + hashEndpoint(endpoint))).toHaveLength(2);
    expect(deliveries).toEqual([]);
  });
});
