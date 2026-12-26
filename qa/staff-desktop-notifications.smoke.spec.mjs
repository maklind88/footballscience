import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const endpoint = "https://fcm.googleapis.com/fcm/send/synthetic-device";
const endpointHash = createHash("sha256").update(endpoint).digest("hex");
const anotherDevice = { id: "other-device", endpoint_hash: "other-device-hash" };

async function installPushBrowserFixture(page, { initialPermission = "default", initiallySubscribed = false, ios = false } = {}) {
  await page.addInitScript(({ endpoint, initialPermission, initiallySubscribed, ios }) => {
    let permission = initialPermission;
    let subscribed = initiallySubscribed;
    if (ios) Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPad)" });
    window.__setStaffNotificationPermission = value => { permission = value; };
    Object.defineProperty(window, "Notification", { configurable: true, value: {
      get permission() { return permission; },
      async requestPermission() { permission = "granted"; return permission; },
    } });
    Object.defineProperty(window, "PushManager", { configurable: true, value: function PushManager() {} });
    const subscription = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "synthetic-p256dh", auth: "synthetic-auth" } }),
      async unsubscribe() { subscribed = false; return true; },
    };
    const registration = {
      scope: `${location.origin}/`,
      pushManager: {
        async getSubscription() { return subscribed ? subscription : null; },
        async subscribe() { subscribed = true; return subscription; },
      },
    };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
      async getRegistration() { return registration; },
      async register() { return registration; },
      ready: Promise.resolve(registration),
      addEventListener() {},
    } });
  }, { endpoint, initialPermission, initiallySubscribed, ios });
}

async function openDesktopNotifications(page) {
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Desktop notifications", exact: true }).click();
  return page.getByRole("dialog", { name: "Desktop notifications", exact: true });
}

test("Staff can enable and send a test to this desktop without changing another device", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await installPushBrowserFixture(page);
  let enabled = false;
  let feedbackEnabled = false;
  const actions = [];
  await page.route("**/api/client-config?push=*", route => route.fulfill({ json: { chatPush: { enabled: true, publicKey: "AQID" } } }));
  await page.route("**/api/push-subscriptions", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { ok: true, configured: true, subscriptions: [
        anotherDevice, ...(enabled ? [{ id: "this-device", endpoint_hash: endpointHash }] : []),
      ] } });
    }
    const body = route.request().postDataJSON();
    actions.push(body);
    if (body.action === "subscribe") enabled = true;
    if (body.action === "unsubscribe") enabled = false;
    if (body.action === "staff-feedback-opt-in") feedbackEnabled = body.enabled;
    if (body.action.startsWith("staff-feedback-")) return route.fulfill({ json: { ok: true, enabled: feedbackEnabled } });
    return route.fulfill({ json: { ok: true, sent: body.action === "test-device" ? 1 : 0 } });
  });

  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const dialog = await openDesktopNotifications(page);
  await expect(dialog.getByRole("button", { name: "Enable on this device" })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Send a test" })).toHaveCount(0);
  await expect(dialog.getByRole("status")).toContainText("Turn on system notifications");

  await dialog.getByRole("button", { name: "Enable on this device" }).click();
  await expect(dialog.getByRole("status")).toContainText("Enabled on this device");
  expect(actions.find(action => action.action === "subscribe")?.subscription.endpoint).toBe(endpoint);

  const feedback = dialog.getByRole("button", { name: "Player feedback" });
  await expect(feedback).toHaveAttribute("aria-pressed", "false");
  await feedback.click();
  await expect(feedback).toHaveAttribute("aria-pressed", "true");
  expect(actions.find(action => action.action === "staff-feedback-opt-in")).toEqual({
    action: "staff-feedback-opt-in", subscriptionId: "this-device", enabled: true,
  });

  await dialog.getByRole("button", { name: "Send a test" }).click();
  await expect(dialog.getByRole("status")).toContainText("Test sent to this device");
  expect(actions.find(action => action.action === "test-device")).toEqual({ action: "test-device", endpoint });

  await dialog.getByRole("button", { name: "Turn off on this device" }).click();
  await expect(dialog.getByRole("status")).toContainText("Turn on system notifications");
  expect(actions.at(-1)).toEqual({ action: "unsubscribe", endpoint });
  await expect(feedback).toHaveCount(0);
});

test("Staff sees blocked notifications and can retry status and preference checks without sending push", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await installPushBrowserFixture(page, { initialPermission: "denied", initiallySubscribed: true, ios: true });
  let statusAvailable = false;
  let preferenceStatus = 503;
  const actions = [];
  await page.route("**/api/push-subscriptions", route => {
    if (route.request().method() === "GET") {
      return statusAvailable
        ? route.fulfill({ json: { ok: true, configured: true, subscriptions: [{ id: "this-device", endpoint_hash: endpointHash }] } })
        : route.fulfill({ status: 503, json: { ok: false } });
    }
    actions.push(route.request().postDataJSON().action);
    return preferenceStatus === 200
      ? route.fulfill({ json: { ok: true, enabled: true } })
      : route.fulfill({ status: preferenceStatus, json: { ok: false } });
  });

  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const dialog = await openDesktopNotifications(page);
  const status = dialog.getByRole("status");
  const retry = dialog.getByRole("button", { name: "Check again" });
  const testButton = dialog.getByRole("button", { name: "Send a test" });
  await expect(status).toHaveText("Notifications are blocked for this site. Allow them in your browser settings.");
  await expect(testButton).toHaveCount(0);
  await expect(retry).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Enable on this device" })).toHaveCount(0);

  await dialog.getByRole("button", { name: "Close" }).click();
  await page.evaluate(() => window.__setStaffNotificationPermission("granted"));
  await openDesktopNotifications(page);
  await expect(status).toHaveText("This device could not be checked. Try again.");
  await expect(testButton).toHaveCount(0);

  statusAvailable = true;
  await retry.click();
  await expect(status).toHaveText("Enabled on this device. Player feedback settings could not be checked.");
  await expect(testButton).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Player feedback" })).toHaveCount(0);

  preferenceStatus = 200;
  await retry.click();
  await expect(status).toHaveText("Enabled on this device.");
  await expect(dialog.getByRole("button", { name: "Player feedback" })).toHaveAttribute("aria-pressed", "true");
  await expect(retry).toHaveCount(0);

  preferenceStatus = 403;
  await dialog.getByRole("button", { name: "Close" }).click();
  await openDesktopNotifications(page);
  await expect(status).toHaveText("Enabled on this device.");
  await expect(dialog.getByRole("button", { name: "Player feedback" })).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  expect(actions).toEqual(["staff-feedback-status", "staff-feedback-status", "staff-feedback-status"]);
});
