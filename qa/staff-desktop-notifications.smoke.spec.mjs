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
      showNotification: async (title, options) => { window.__localBanner = { title, ...options }; },
      getNotifications: async () => [],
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

test("Reminders are an independent preference for this active team and device", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await installPushBrowserFixture(page, { initialPermission: "granted", initiallySubscribed: true });
  const requests = [];
  let reminders = false;
  await page.route("**/api/client-config?push=*", route => route.fulfill({ json: { chatPush: { enabled: true, publicKey: "AQID" } } }));
  await page.route("**/api/push-subscriptions", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true, configured: true, staffReminders: true,
      subscriptions: [anotherDevice, { id: "this-device", endpoint_hash: endpointHash }] } });
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.action === "staff-reminders-opt-in") reminders = body.enabled;
    return route.fulfill({ json: { ok: true, enabled: body.action === "staff-feedback-status" || reminders } });
  });
  await page.goto("/?workspace=home");
  await waitForStorageHealthApp(page);
  const dialog = await openDesktopNotifications(page);
  const button = dialog.getByRole("button", { name: "Reminders & updates" });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator('[data-staff-notification-action="feedback"]')).toHaveAttribute("aria-pressed", "true");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const writes = requests.filter(r => r.action.endsWith("-opt-in"));
  expect(writes).toEqual([true, false].map(enabled => ({
    action: "staff-reminders-opt-in", teamId: expect.any(String), subscriptionId: "this-device", enabled,
  })));
  expect(writes[0].teamId).toBeTruthy();
  expect(writes[0].teamId).toEqual(writes[1].teamId);
});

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
    if (body.action === "test-device") {
      // The push can arrive before the server finishes its bookkeeping.
      await page.evaluate(id => {
        const receipt = new BroadcastChannel("footballscience-chat-push-test-" + id);
        receipt.postMessage("accepted");
        receipt.close();
      }, body.testId);
    }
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
  await expect(dialog.getByRole("status")).toContainText("This browser accepted the test notification.");
  expect(actions.find(action => action.action === "test-device")).toEqual({
    action: "test-device", endpoint, testId: expect.stringMatching(/^[a-f0-9-]{36}$/),
  });

  await dialog.getByRole("button", { name: "Turn off on this device" }).click();
  await expect(dialog.getByRole("status")).toContainText("Turn on system notifications");
  expect(actions.at(-1)).toEqual({ action: "unsubscribe", endpoint });
  await expect(feedback).toHaveCount(0);
});

test("A provider response alone never confirms delivery and display can be tested without a second push", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Macintosh) Chrome/159.0.0.0 Safari/537.36" });
  });
  await installStorageHealthAppFixture(page);
  await installPushBrowserFixture(page, { initialPermission: "granted", initiallySubscribed: true });
  const ids = [];
  let requests = 0;
  await page.route("**/api/push-subscriptions", async route => {
    requests++;
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { ok: true, configured: true, subscriptions: [{ id: "here", endpoint_hash: endpointHash }] } });
    }
    const body = route.request().postDataJSON();
    if (body.action === "test-device") {
      ids.push(body.testId);
      if (ids.length === 2) await page.evaluate(([oldId, newId]) => {
        for (const [id, status] of [[oldId, "accepted"], [newId, "rejected"]]) {
          const receipt = new BroadcastChannel("footballscience-chat-push-test-" + id);
          receipt.postMessage(status);
          receipt.close();
        }
      }, ids);
    }
    return route.fulfill({ json: { ok: true, sent: 1, enabled: true } });
  });
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const dialog = await openDesktopNotifications(page);
  const status = dialog.getByRole("status");
  const testButton = dialog.getByRole("button", { name: "Send a test" });
  await expect(dialog.getByRole("button", { name: "Test display only" })).toBeVisible();
  await testButton.click();
  await expect(status).toContainText("No confirmation from this browser", { timeout: 16000 });
  const beforeDisplay = requests;
  await dialog.getByRole("button", { name: "Test display only" }).click();
  await expect(status).toContainText("Local display test only");
  expect(await page.evaluate(() => window.__localBanner)).toMatchObject({
    title: "Football Science · 🔔 Test", icon: "/assets/staff-alerts/reminder.png", badge: "/assets/football-science-mark.png",
  });
  await expect(dialog.locator("[data-staff-hint]")).toContainText("System Settings → Notifications");
  expect(ids).toHaveLength(1);
  expect(requests).toBe(beforeDisplay);
  await testButton.click();
  await expect(status).toContainText("could not display");
  expect(ids[0]).not.toEqual(ids[1]);
});

test("The Mac Dock app schedules one device test without claiming it was displayed", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await installPushBrowserFixture(page, { initialPermission: "granted", initiallySubscribed: true });
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      platform: { value: "MacIntel" }, standalone: { value: true },
      userAgent: { value: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15" },
    });
  });
  const scheduled = [];
  await page.route("**/api/push-subscriptions", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: {
      ok: true, configured: true, delayedDeviceTest: true,
      subscriptions: [anotherDevice, { id: "this-device", endpoint_hash: endpointHash }],
    } });
    const body = route.request().postDataJSON();
    if (body.action === "staff-feedback-status") return route.fulfill({ json: { ok: true, enabled: false } });
    scheduled.push(body);
    return route.fulfill({ status: 202, json: { ok: true, delaySeconds: 20 } });
  });
  await page.goto("/?workspace=home");
  await waitForStorageHealthApp(page);
  const dialog = await openDesktopNotifications(page);
  await expect(dialog.locator("[data-staff-hint]")).toContainText("app’s name and icon");
  const delayed = dialog.getByRole("button", { name: "Test in 20 seconds" });
  await delayed.click();
  await expect(dialog.getByRole("status")).toHaveText("Test scheduled for this device in 20 seconds.");
  await expect(dialog.locator("[data-staff-hint]")).toContainText("⌘Q");
  expect(scheduled).toEqual([{ action: "test-device-delayed", endpoint }]);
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
