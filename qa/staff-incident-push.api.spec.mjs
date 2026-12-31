import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { createSupportPush } = require("../api/_lib/support-mac-push.js");
const workerScript = readFileSync(new URL("../footballscience-sw.js", import.meta.url), "utf8");
const ownerId = randomUUID();
const alert = { id: "a".repeat(64), priority: "high", source: "medical-team", detail: "private" };
const endpoint = "https://web.push.apple.com/synthetic";
const device = createHash("sha256").update(endpoint).digest("hex");
const origin = "https://footballscience.test";
const destination = origin + "/?workspace=admin&incidents=1";

function fixture(send) {
  const env = { VERCEL_ENV: "production", PLATFORM_PREVIEW_OWNER_USER_ID: ownerId };
  const row = { endpoint, user_id: ownerId, enabled: true, revoked_at: null, permission: "granted",
    endpoint_hash: device, auth_key: "synthetic", p256dh_key: "synthetic" };
  const entry = { key: "fs-support-mac-v1", organizationId: "staff-support:" + ownerId,
    moduleId: "home", updatedBy: ownerId, mergePolicy: "support-mac-v1", revision: 3, value: JSON.stringify({ device }) };
  const calls = [];
  const service = createSupportPush({
    env, configured: () => true, send,
    read: async () => { calls.push("preference"); return { ok: true, entry }; },
    rows: async () => { calls.push("subscription"); return { ok: true, rows: [row] }; },
  });
  const notify = (options = {}) => service.notifyIncident({ ownerId, alert, ...options });
  return { env, row, entry, calls, notify };
}

test("Staff technical alerts require current owner consent, an eligible device and a still-active case", async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; return { statusCode: 201 }; });
  for (const change of [{ priority: "normal" }, { id: "opaque" }, { test: "true" }]) {
    expect(await f.notify({ alert: { ...alert, ...change } })).toBe("unavailable");
  }
  expect(await f.notify({ ownerId: randomUUID() })).toBe("unavailable");
  f.env.VERCEL_ENV = "preview";
  expect(await f.notify()).toBe("unavailable");
  expect(f.calls).toEqual([]);
  f.env.VERCEL_ENV = "production";
  expect(await f.notify({ stillCurrent: async () => { f.calls.push("guard"); return false; } })).toBe("unavailable");
  expect(f.calls).toEqual(["preference", "subscription", "preference", "guard"]);
  for (const guard of [null, async () => "true", async () => { throw Error(); }]) {
    expect(await f.notify({ stillCurrent: guard })).toBe("unavailable");
  }
  f.row.revoked_at = new Date().toISOString();
  expect(await f.notify()).toBe("unavailable");
  f.entry.value = JSON.stringify({ device: "" });
  expect(await f.notify()).toBe("disabled");
  expect(sends).toBe(0);
});

test("the Staff push wrapper forwards an opaque topic and priority to Web Push, with no account or incident detail", async () => {
  const provider = require("web-push");
  const previous = { setVapidDetails: provider.setVapidDetails, sendNotification: provider.sendNotification };
  const credentials = ["CHAT_PUSH_VAPID_PUBLIC_KEY", "CHAT_PUSH_VAPID_PRIVATE_KEY"];
  const before = credentials.map(key => process.env[key]);
  const pushes = [];
  try {
    for (const key of credentials) process.env[key] = "synthetic";
    provider.setVapidDetails = () => {};
    provider.sendNotification = async (target, raw, options) => {
      pushes.push({ target, payload: JSON.parse(raw), options });
      return { statusCode: 201 };
    };
    const f = fixture();
    for (const change of [{}, {}, { priority: "critical" }, { test: true }]) {
      expect(await f.notify({ alert: { ...alert, ...change }, stillCurrent: async () => true })).toBe("accepted");
    }
    provider.sendNotification = async () => { throw Error("undelivered"); };
    expect(await f.notify()).toBe("unavailable");
  } finally {
    Object.assign(provider, previous);
    credentials.forEach((key, i) => {
      if (before[i] === undefined) delete process.env[key];
      else process.env[key] = before[i];
    });
  }
  expect(pushes).toHaveLength(4);
  expect(pushes[0]).toEqual(pushes[1]);
  expect(new Set(pushes.map(p => p.options.topic)).size).toBe(3);
  pushes.forEach(({ target, payload, options }, i) => {
    expect(target.endpoint).toBe(endpoint);
    expect(options.topic).toMatch(/^[0-9a-f]{32}$/);
    expect(options.topic).not.toBe(alert.id.slice(0, 32));
    expect(options.TTL).toBe(3600);
    expect(payload).toEqual({ schema: "footballscience-staff-push-v1", kind: "reminder", category: "incident",
      priority: i === 2 ? "critical" : "high", tag: "footballscience-incident-" + options.topic, ...(i === 3 && { test: true }) });
  });
});

async function show(payload, cold) {
  const listeners = {}, opened = [], messages = [], shown = [];
  const tab = (name, url, extra = {}) => ({
    url, visibilityState: "visible", postMessage: hint => messages.push([name, hint]),
    focus: () => messages.push("focus"), navigate: () => messages.push("navigate"), ...extra,
  });
  const pages = cold ? [] : [
    tab("editor", origin + "/?workspace=session-planner"), tab("old", destination, { visibilityState: "hidden" }),
    tab("embedded", origin + "/", { frameType: "nested" }), tab("other", "https://example.test/"),
    tab("player", origin + "/player/"),
  ];
  const self = {
    location: { origin }, addEventListener: (type, fn) => { listeners[type] = fn; },
    clients: { matchAll: async () => pages, openWindow: async url => opened.push(url) },
    registration: { showNotification: async (title, options) => shown.push({ title, ...options }) },
  };
  vm.runInNewContext(workerScript, { self, URL, importScripts() {} });
  const dispatch = async (type, event) => {
    const promises = [];
    listeners[type]({ ...event, waitUntil: job => promises.push(job) });
    await Promise.all(promises);
  };
  await dispatch("push", { data: { json: () => payload } });
  expect(shown).toHaveLength(1);
  expect(opened).toEqual([]);
  await dispatch("notificationclick", { notification: { ...shown[0], close() {} } });
  return { notification: shown[0], messages, opened };
}

test("incident pushes open a separate admin window on click, even with Staff closed or a draft in progress", async () => {
  for (const patch of [{}, { priority: "critical" }, { test: true }]) {
    const f = fixture(async (target, payload) => {
      for (const cold of [false, true]) {
        const result = await show({ ...payload, url: "https://example.test/", title: "private", body: "private" }, cold);
        expect(result.notification).toEqual({
          title: patch.test ? "Football Science · 🔔 Incident test" : "Football Science · ⚠️ Incidents",
          body: patch.test ? "Test alert received" : (patch.priority ? "Critical" : "High") + " priority · Technical action needed",
          tag: payload.tag, renotify: false, icon: "/assets/pwa/icon-192.png", badge: "/assets/football-science-mark.png",
          data: { url: destination, incident: true },
        });
        expect(result.opened).toEqual([destination]);
        expect(result.messages).toEqual(cold ? [] : [["editor", { type: "staff-incidents-changed" }]]);
      }
      return { statusCode: 201 };
    });
    expect(await f.notify({ alert: { ...alert, ...patch } })).toBe("accepted");
  }
});

test("malformed incident hints fall back to a generic reminder and never inject links or details", async () => {
  for (const patch of [{ tag: ["footballscience-incident-" + "a".repeat(32)] }, { tag: "private" }, { priority: "private" }]) {
    const result = await show({ schema: "footballscience-staff-push-v1", kind: "reminder", category: "incident",
      tag: "footballscience-incident-" + "a".repeat(32), priority: "critical", body: "private", url: destination, ...patch }, true);
    expect(result.opened).toEqual([origin + "/?workspace=home&staffNotices=1"]);
    expect(JSON.stringify(result.notification)).not.toContain("private");
  }
});
