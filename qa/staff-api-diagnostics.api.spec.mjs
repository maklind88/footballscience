import { expect, test } from "@playwright/test";
import { attachApiRequestContext, finishApiRequest, guardApiRequest } from "../api/_lib/platform-security.js";
import { sendJson } from "../api/_lib/supabase-admin.js";

const staff = { id: "synthetic-actor", role: "coach" };
const response = () => ({ setHeader() {}, end(value) { this.body = JSON.parse(value); } });

function capture(run) {
  const events = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  try {
    console.log = console.warn = console.error = line => events.push(JSON.parse(line));
    run();
  } finally {
    Object.assign(console, original);
  }
  return events;
}

test("Staff failures replace the raw reason in existing logs with one controlled status classification", () => {
  const cases = [
    ["app-state", 409, "conflict"], ["session-history", 412, "conflict"], ["chat", 401, "session"],
    ["medical", 403, "denied"], ["idp", 408, "network"], ["performance-load-plan", 429, "busy"],
    ["nutrition", 502, "busy"], ["sdp", 503, "busy"], ["video-analysis", 504, "busy"],
    ["scouting", 500, "unverified"], ["game-model", 422, "unverified"],
    ["platform-readiness", 502, "busy"], ["staff-notification-dispatch", 500, "unverified"],
    ...["app-state-backup", "app-state-backup-status", "audit-log", "football-science-db", "home-notices",
      "leaderboard", "notification-receipts", "platform-identity", "platform-tenant-bootstrap", "presence",
      "push-subscriptions", "reflection-readers", "rtp", "schedule-agenda", "schedule-agenda-publish",
      "season-review", "session-reflections", "squad-ages", "support-reports", "team-seasons"]
      .map(path => [path, 503, "busy"]),
  ];
  for (const [path, status, diagnosis] of cases) {
    const req = { method: "POST", url: "/api/" + path + "?private-query", headers: { authorization: "private-auth" } };
    const res = response();
    const payload = { reason: "private-reason", diagnosis: "private-field", data: { note: "private-draft" } };
    const events = capture(() => {
      attachApiRequestContext(req, res, { actor: staff });
      sendJson(res, status, payload);
      finishApiRequest(res, status, payload);
    });
    expect(events).toHaveLength(2);
    expect(events[0]).not.toHaveProperty("diagnosis");
    expect(events[1]).toMatchObject({ eventType: "api.request.failed", status, diagnosis, route: "/api/" + path });
    expect(events[1]).not.toHaveProperty("reason");
    expect(JSON.stringify(events)).not.toContain("private-");
    expect(res.statusCode).toBe(status);
    expect(res.body).toEqual(payload);
  }
});

test("authentication guard still rejects a missing Staff session and classifies only its final failure", () => {
  const res = response();
  const events = capture(() => guardApiRequest({ url: "/api/app-state", method: "GET" }, res, { requireAuth: true }));
  expect(res.statusCode).toBe(401);
  expect(res.body).toEqual({ ok: false, reason: "You must be signed in." });
  expect(events.filter(row => row.diagnosis)).toEqual([
    expect.objectContaining({ eventType: "api.request.failed", diagnosis: "session" }),
  ]);
});

test("Player App, shared account endpoints, non-Staff actors and successful responses remain outside diagnostics", () => {
  for (const [route, actor, status = 503] of [
    ["/api/player-app", staff], ["/api/player-account-requests", staff], ["/api/admin-users", staff],
    ["/api/client-config", staff], ["/api/send-reset", staff],
    ["/api/profile-image", staff], ["/api/gameplan-player-brief", staff], ["/api/performance-rpe", staff],
    ["/api/unrecognized", staff], ["/api/idp", { ...staff, role: "guest" }], ["/api/idp", { ...staff, role: "player" }],
    ["/api/idp", { ...staff, playerOnly: true }], ["/api/chat", staff, 200],
  ]) {
    const events = capture(() => {
      const res = response();
      attachApiRequestContext({ url: route }, res, { actor });
      finishApiRequest(res, status, { reason: "existing response" });
    });
    expect(events.at(-1)).not.toHaveProperty("diagnosis");
    expect(events.at(-1).reason).toBe("existing response");
  }
});

test("silent requests remain silent and late player identity cannot enable Staff diagnostics", () => {
  for (const logLifecycle of [false, true]) {
    const req = { url: "/api/chat" };
    const res = response();
    const events = capture(() => {
      attachApiRequestContext(req, res, { logLifecycle });
      attachApiRequestContext(req, res, { actor: { ...staff, playerOnly: true } });
      attachApiRequestContext(req, res, { actor: staff });
      finishApiRequest(res, 503);
    });
    expect(events).toHaveLength(logLifecycle ? 2 : 0);
    expect(events.some(event => "diagnosis" in event)).toBe(false);
  }
});
