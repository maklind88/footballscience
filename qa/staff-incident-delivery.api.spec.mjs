import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { recordIncident, recordLibraryConflict, requestIncidents } from "../src/core/staff-incidents.mjs";
import { validIncidentEvent } from "../src/core/staff-incident-contract.mjs";
const require = createRequire(import.meta.url);
const capture = require("../api/_lib/staff-incident-capture.js");
const { finishApiRequest, attachApiRequestContext } = require("../api/_lib/platform-security.js");

test("the monitor's paused Chat read stays observable without paging Staff for overload", () => {
  const actor = { id: randomUUID(), role: "coach", appMetadataRole: "coach", status: "active" };
  const signals = [], events = [], original = capture.captureStaffFailure;
  const logging = { log: console.log, warn: console.warn, error: console.error };
  const paused = { ok: false, status: 429, code: "chat_read_inactive", retryable: true };
  const { sendJson } = require("../api/_lib/supabase-admin.js");
  capture.captureStaffFailure = event => signals.push(event);
  try {
    console.log = console.warn = console.error = line => events.push(JSON.parse(line));
    for (const [method, route, status, fields, expected] of [
      ["GET", "chat", 429, paused, "paused"],
      ["GET", "chat", 429, { retryable: true }, "busy"],
      ["GET", "chat", 429, { ...paused, retryable: false }, "busy"],
      ["POST", "chat", 429, paused, "busy"],
      ["GET", "chat", 503, paused, "busy"],
      ["GET", "chat", 403, paused, "denied"],
      ["GET", "nutrition", 429, paused, "busy"],
    ]) {
      const payload = { ...fields, reason: "private-detail" };
      const req = { method, url: "/api/" + route + "?code=chat_read_inactive", headers: { "x-code": paused.code } };
      const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
      const before = signals.length;
      attachApiRequestContext(req, res, { actor });
      sendJson(res, status, payload);
      finishApiRequest(res, 503, {});
      expect(res.statusCode).toBe(status);
      expect(res.body).toEqual(payload);
      const event = events.at(-1);
      expect(event.status).toBe(status);
      if (expected === "paused") {
        expect(signals).toHaveLength(before);
        expect(event.eventType).toBe("api.request.paused");
        expect(event).not.toHaveProperty("diagnosis");
      } else {
        expect(signals).toHaveLength(before + 1);
        expect(signals.at(-1)).toMatchObject({ status, diagnosis: expected });
        expect(event).toMatchObject({ eventType: "api.request.failed", diagnosis: expected });
      }
    }
    expect(JSON.stringify([signals, events])).not.toContain("private-detail");
  } finally {
    Object.assign(console, logging);
    capture.captureStaffFailure = original;
  }
});

test("shared Staff HTTP completion sends a minimal signal once, only for known active Staff", () => {
  const actor = { id: randomUUID(), role: "coach", appMetadataRole: "coach", status: "active" };
  const signals = [], original = capture.captureStaffFailure;
  capture.captureStaffFailure = event => signals.push(event);
  try {
    for (const [identity, status, route, logLifecycle = true] of [
      [actor, 503, "chat"], [null, 503, "chat"], [{ ...actor, playerOnly: true }, 503, "idp"],
      [{ ...actor, status: "paused" }, 403, "scouting"], [{ ...actor, appMetadataRole: "admin" }, 500, "idp"],
      [actor, 200, "chat"], [actor, 500, "player-app"], [actor, 500, "chat", false],
    ]) {
      const res = {};
      attachApiRequestContext({ url: "/api/" + route, method: "GET" }, res, { actor: identity, logLifecycle });
      finishApiRequest(res, status, {});
      finishApiRequest(res, 503, {});
    }
    expect(signals).toEqual([{ actorId: actor.id, route: "/api/chat", status: 503, diagnosis: "busy" }]);
  } finally { capture.captureStaffFailure = original; }
});

test("server signals are production-only, bounded by source and cannot recurse through the support endpoint", async () => {
  const ownerId = randomUUID(), actorId = randomUUID();
  const env = { VERCEL_ENV: "production", VERCEL: "1", PLATFORM_PREVIEW_OWNER_USER_ID: ownerId };
  const jobs = [], records = [];
  const opts = { now: 0, env, waitUntil: p => jobs.push(p), persist: row => { records.push(row); return { ok: true }; } };
  const signal = { actorId, route: "/api/medical", status: 503, diagnosis: "busy" };
  for (const route of ["/api/support-reports", "/api/app-state", "/api/admin-users", "/api/player-app"]) {
    capture.captureStaffFailure({ ...signal, route }, opts);
  }
  capture.captureStaffFailure(signal, { ...opts, env: { ...env, VERCEL_ENV: "preview" } });
  capture.captureStaffFailure({ ...signal, actorId: "system" }, opts);
  capture.captureStaffFailure({ ...signal, status: 400 }, opts);
  expect(jobs).toHaveLength(0);
  for (let i = 0; i < 10; i++) capture.captureStaffFailure(signal, opts);
  capture.captureStaffFailure(signal, { ...opts, now: 900001 });
  await Promise.all(jobs);
  expect(records).toHaveLength(2);
  expect(records[0].body.eventId).not.toBe(records[1].body.eventId);
  for (const row of records) {
    expect(validIncidentEvent(row.body)).toBe(true);
    expect(row.body).toEqual({ source: "medical-team", status: "attention", diagnosis: "busy", eventId: expect.any(String) });
  }
  capture.captureStaffFailure({ ...signal, route: "/api/idp" }, { ...opts, persist: () => { throw Error(); } });
  await expect(jobs.at(-1)).resolves.toBeDefined();
});

test("the production request lifecycle retains Staff reports for each supported route without awaiting storage", async () => {
  const key = Symbol.for("@vercel/request-context");
  const original = globalThis[key], jobs = [], records = [];
  const routes = [
    "app-state-backup", "app-state-backup-status", "audit-log", "chat", "football-science-db", "game-model",
    "home-notices", "idp", "leaderboard", "medical", "notification-receipts", "nutrition", "performance-load-plan",
    "platform-identity", "platform-readiness", "platform-tenant-bootstrap", "presence", "push-subscriptions",
    "reflection-readers", "rtp", "schedule-agenda", "schedule-agenda-publish", "scouting", "sdp",
    "season-review", "session-history", "session-reflections", "squad-ages", "team-seasons", "video-analysis",
  ];
  try {
    globalThis[key] = { get: () => ({ waitUntil: job => jobs.push(job) }) };
    const env = { VERCEL_ENV: "production", VERCEL: "1", PLATFORM_PREVIEW_OWNER_USER_ID: randomUUID() };
    for (const route of routes) {
      capture.captureStaffFailure({ actorId: randomUUID(), route: "/api/" + route, status: 500, diagnosis: "unverified" },
        { env, persist: row => { records.push(row.body); return { ok: true }; } });
    }
    expect(records).toHaveLength(0);
    expect(jobs).toHaveLength(routes.length);
    await Promise.all(jobs);
    expect(records).toHaveLength(routes.length);
    expect(records.every(event => validIncidentEvent(event) && event.status === "attention")).toBe(true);
  } finally {
    if (original === undefined) delete globalThis[key];
    else globalThis[key] = original;
  }
});

function client() {
  const listeners = {}, events = [], timers = new Map();
  let id = 0;
  const win = {
    crypto: { randomUUID }, navigator: { onLine: true }, AbortSignal,
    addEventListener: (key, listener) => { listeners[key] = listener; },
    clearTimeout: key => timers.delete(key), setTimeout: (fn, ms) => { timers.set(++id, { fn, ms }); return id; },
    platformAuthStore: {
      getCurrentUser: () => ({ id: "one", role: "coach", status: "active" }),
      getAccessToken: async () => "synthetic",
    },
    footballScienceCentralState: { getReadScope: () => "scope" },
    fetch: async (path, opts) => { events.push({ path, event: JSON.parse(opts.body) }); return Response.json({ ok: true }); },
  };
  async function next() {
    const key = timers.keys().next().value;
    if (!key) return;
    const task = timers.get(key);
    timers.delete(key);
    task.fn();
    await new Promise(resolve => setImmediate(resolve));
    return task.ms;
  }
  return { win, events, listeners, timers, next };
}

test("generic library failures share the ordinary cooldown, independent of rejected operations", async () => {
  const h = client();
  for (let i = 0; i < 10; i++) recordIncident(h.win, "scope", "football-session-exercise-library-v1", "conflict");
  await h.next(); await h.next();
  expect(h.events).toHaveLength(1);
  expect(h.events[0].event).not.toHaveProperty("evidence");
  await recordLibraryConflict(h.win, "scope", randomUUID());
  await h.next();
  expect(h.events).toHaveLength(2);
  expect(h.events[1].event.evidence).toBe("record-409");
});

test("ten fresh windows report one opaque library ID while independent edits and resolutions get through", async () => {
  const id = randomUUID(), other = randomUUID(), ids = new Set();
  for (let i = 0; i < 10; i++) {
    const h = client();
    for (const edit of [id, id, other, "import-private"]) await recordLibraryConflict(h.win, "scope", edit);
    await h.next(); await h.next(); await h.next();
    expect(h.events).toHaveLength(2);
    const e = h.events[0].event;
    expect(e).toEqual({ source: "exercise-library", diagnosis: "conflict", status: "attention", eventId: expect.any(String), evidence: "record-409" });
    expect(JSON.stringify(h.events)).not.toContain(id);
    expect(e.eventId).not.toBe(h.events[1].event.eventId);
    ids.add(e.eventId);
    await recordLibraryConflict(h.win, "scope", id, true);
    await recordLibraryConflict(h.win, "scope", id);
    await h.next();
    expect(h.events[2].event).toEqual({ eventId: e.eventId, source: e.source, diagnosis: e.diagnosis, status: "resolved" });
  }
  expect(ids.size).toBe(1);
  const h = client();
  const earlier = recordLibraryConflict(h.win, "scope", id);
  h.win.footballScienceCentralState.getReadScope = () => "different";
  await earlier; await h.next();
  expect(h.events).toEqual([]);
});

test("incident telemetry cannot outlive a changed Staff scope or send private values", async () => {
  const { win, listeners, events, next } = client();
  win.navigator.onLine = false;
  recordIncident(win, "scope", "football-schedule-v1", "quota");
  await next();
  win.footballScienceCentralState.getReadScope = () => "another";
  listeners["platform:user-change"]();
  win.navigator.onLine = true;
  listeners.online();
  await next();
  expect(events).toEqual([]);
  recordIncident(win, "another", "private value", "private");
  recordIncident(win, "another", "chat", "denied", "receipt");
  await next();
  await expect(requestIncidents(win, () => true)).rejects.toThrow();
  expect(events).toEqual([]);
  win.platformAuthStore.getAccessToken = async () => {
    win.footballScienceCentralState.getReadScope = () => "last";
    return "synthetic";
  };
  recordIncident(win, "another", "schedule", "busy");
  await next();
  expect(events).toEqual([]);
});

test("duplicate offline diagnostics coalesce without touching storage and recovery is linked only to its own case", async () => {
  const { win, events, listeners, next } = client();
  win.navigator.onLine = false;
  const receipt = {};
  for (let i = 0; i < 10; i++) recordIncident(win, "scope", "schedule", "quota", null, receipt);
  await next();
  expect(events).toHaveLength(0);
  win.navigator.onLine = true;
  listeners.online();
  await next();
  recordIncident(win, "scope", "schedule", "busy", "local-receipt", receipt);
  await next();
  expect(events).toHaveLength(2);
  expect(events[1].event).toEqual({ ...events[0].event, status: "recovered", recovery: "local-receipt" });
  expect(events.every(row => row.path === "/api/support-reports?incidents=1")).toBe(true);
});

test("a rejected or rate-limited diagnostic neither loops nor starts a save or a notification", async () => {
  const { win, next, timers } = client();
  let calls = 0;
  win.fetch = async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "Retry-After": "120" } });
  };
  recordIncident(win, "scope", "schedule", "network");
  await next();
  await next();
  expect(calls).toBe(1);
  expect([...timers.values()][0].ms).toBeGreaterThan(110000);
});
