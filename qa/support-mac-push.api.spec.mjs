import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const { createSupportPush } = createRequire(import.meta.url)("../api/_lib/support-mac-push.js");
const ownerId = randomUUID();
const endpoint = "https://web.push.apple.com/synthetic-owner";
const hash = value => createHash("sha256").update(value).digest("hex");
const report = { id: hash("support-test"), issues: ["libraryReview"], createdAt: new Date().toISOString() };

function setup(url = endpoint) {
  const device = hash(url);
  const db = {
    env: { VERCEL_ENV: "production", PLATFORM_PREVIEW_OWNER_USER_ID: ownerId },
    record: null, queries: [], pushes: [], configured: true, response: 201,
    subscription: { user_id: ownerId, endpoint: url, endpoint_hash: device, auth_key: "synthetic-auth",
      p256dh_key: "synthetic-key", enabled: true, permission: "granted", revoked_at: null },
  };
  const service = createSupportPush({
    env: db.env, configured: () => db.configured,
    read: async (key, organizationId) => {
      expect([key, organizationId]).toEqual(["fs-support-mac-v1", "staff-support:" + ownerId]);
      return { ok: true, entry: db.record && { ...db.record } };
    },
    write: async (row, revision) => {
      expect(revision).toBe(db.record?.revision ?? 0);
      db.record = { ...row };
      return { ok: true, entry: db.record };
    },
    rows: async (table, query) => {
      db.queries.push({ table, query });
      await db.onQuery?.();
      return { ok: true, rows: [{ ...db.subscription }] };
    },
    send: async (target, payload, options) => {
      db.pushes.push({ target, payload, options });
      return { statusCode: db.response };
    },
  });
  db.pref = (action, selected = device) => service.preference({ ownerId, device: selected, action });
  db.notify = (data = report) => service.notify({ ownerId, report: data });
  return db;
}

test("Mac alerts bind only the owner's chosen device and send no report or account details", async () => {
  const db = setup();
  expect(await db.notify()).toBe("disabled");
  expect(await db.pref("enable")).toBe(true);
  expect(db.record).toMatchObject({ updatedBy: ownerId, organizationId: "staff-support:" + ownerId,
    value: JSON.stringify({ device: hash(endpoint) }) });
  expect(await db.pref("disable", hash("other"))).toBe(false);
  expect(await db.pref("status")).toBe(true);
  expect(await db.notify()).toBe("accepted");
  expect(await db.notify({ ...report, issues: ["test"] })).toBe("accepted");
  for (const lookup of db.queries) expect(lookup).toMatchObject({ table: "chat_push_subscriptions",
    query: { user_id: "eq." + ownerId, endpoint_hash: "eq." + hash(endpoint) } });
  const topic = report.id.slice(0, 32);
  const payload = { schema: "footballscience-staff-push-v1", kind: "support", tag: "footballscience-support-" + topic };
  expect(db.pushes).toEqual([payload, { ...payload, test: true }].map(body => ({
    target: { endpoint, keys: { auth: "synthetic-auth", p256dh: "synthetic-key" } },
    payload: body, options: { topic, ttl: 3600 },
  })));
  db.response = 410;
  expect(await db.notify()).toBe("unavailable");
  db.configured = false;
  expect(await db.notify()).toBe("unavailable");
  expect(db.pushes).toHaveLength(3);
});

test("Non-production environments and a changed owner cannot bind or notify", async () => {
  for (const change of [{ VERCEL_ENV: "preview" }, { PLATFORM_PREVIEW_OWNER_USER_ID: randomUUID() }]) {
    const db = setup();
    Object.assign(db.env, change);
    await expect(db.pref("enable")).rejects.toThrow();
    expect(await db.notify()).toBe("unavailable");
    expect(db.record).toBeNull();
    expect(db.queries).toEqual([]);
    expect(db.pushes).toEqual([]);
  }
});

test("Mac alerts recheck revocation, ownership, permission and the exact Apple endpoint before sending", async () => {
  for (const patch of [{ revoked_at: new Date().toISOString() }, { enabled: false }, { permission: "denied" },
    { user_id: randomUUID() }, { endpoint_hash: hash("other") }, { endpoint: endpoint + "-other" }]) {
    const db = setup();
    await db.pref("enable");
    Object.assign(db.subscription, patch);
    expect(await db.pref("status")).toBe(false);
    expect(await db.notify()).toBe("unavailable");
    expect(db.pushes).toEqual([]);
  }
  const other = setup("https://web.push.apple.com.invalid/synthetic");
  await expect(other.pref("enable")).rejects.toThrow();
  expect(other.record).toBeNull();
  expect(other.pushes).toEqual([]);
});

test("Invalid private bindings and a disable during subscription lookup stop delivery", async () => {
  for (const patch of [{ updatedBy: randomUUID() }, { organizationId: "global" }, { value: '{"device":"invalid"}' }]) {
    const db = setup();
    await db.pref("enable");
    Object.assign(db.record, patch);
    await expect(db.notify()).rejects.toThrow();
    expect(db.pushes).toEqual([]);
  }
  const db = setup();
  await db.pref("enable");
  db.onQuery = () => db.pref("disable");
  expect(await db.notify()).toBe("unavailable");
  expect(await db.notify()).toBe("disabled");
  expect(db.pushes).toEqual([]);
});
