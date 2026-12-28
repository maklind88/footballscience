import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { createStaffNotificationDispatch } = require("../api/staff-notification-dispatch.js");
const { sendStaffPlayerFeedbackPush } = require("../api/_lib/chat-push-notifications.js");

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    getHeader(name) { return this.headers[name]; },
    end(value) { this.body = JSON.parse(value); },
  };
}

test("only the production cron identity can dispatch Staff feedback", async () => {
  const env = { CRON_SECRET: "synthetic-staff-cron", VERCEL_ENV: "production" };
  let runs = 0;
  const handle = createStaffNotificationDispatch({
    reminders: async ({ sendNotification }) => {
      expect(sendNotification).toBe(sendStaffPlayerFeedbackPush);
      return { sent: 2 };
    },
    env, configured: () => true, dispatch: async ({ sendNotification }) => {
      expect(sendNotification).toBe(sendStaffPlayerFeedbackPush);
      runs++;
      return { sent: 1, skipped: 0, retry: 0, failed: 0, unsettled: 0 };
    },
  });
  const request = (method, authorization) => ({
    method, url: "/api/staff-notification-dispatch", headers: { authorization }, socket: { remoteAddress: "127.0.0.1" },
  });
  for (const [method, authorization, expected] of [
    ["GET", "", 401], ["GET", "Bearer staff-user-session", 401], ["POST", "Bearer synthetic-staff-cron", 405],
  ]) {
    const res = response();
    await handle(request(method, authorization), res);
    expect(res.statusCode).toBe(expected);
  }
  env.VERCEL_ENV = "preview";
  const preview = response();
  await handle(request("GET", "Bearer synthetic-staff-cron"), preview);
  expect(preview.statusCode).toBe(401);
  expect(runs).toBe(0);

  env.VERCEL_ENV = "production";
  const prod = response();
  await handle(request("GET", "Bearer synthetic-staff-cron"), prod);
  expect(prod.statusCode).toBe(200);
  expect(prod.headers["Cache-Control"]).toBe("no-store");
  expect(prod.body).toEqual({ ok: true, sent: 1, skipped: 0, retry: 0, failed: 0, unsettled: 0, reminders: { sent: 2 } });
  expect(runs).toBe(1);
  expect(JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url))).crons)
    .toContainEqual({ path: "/api/staff-notification-dispatch", schedule: "* * * * *" });
});

test("Staff automatic dispatch only accepts supported browser push providers", async () => {
  await expect(sendStaffPlayerFeedbackPush({ endpoint: "https://unrecognized.example.test/path" }, {}, { ttl: 60, topic: "event" }))
    .rejects.toMatchObject({ statusCode: 400 });
  await expect(sendStaffPlayerFeedbackPush({ endpoint: "https://account@fcm.googleapis.com/path" }, {}, { ttl: 60, topic: "event" }))
    .rejects.toMatchObject({ statusCode: 400 });
});
