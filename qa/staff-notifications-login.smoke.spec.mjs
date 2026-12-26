import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

test.use({ serviceWorkers: "block" });

const endpoint = "https://notifications.example.test/this-browser";
const device = { id: "this-device", endpoint_hash: createHash("sha256").update(endpoint).digest("hex") };

async function fixture(page, baseURL, permission = "default", { registered = permission === "granted", beforeCheck } = {}) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  const session = { access_token: "qa-access", refresh_token: "qa-refresh", user: server.actor };
  await page.route("**/api/client-config", route => route.request().method() === "POST"
    ? route.fulfill({ json: { ok: true, session } }) : route.fallback());
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({
    contentType: "text/javascript",
    body: `let current = null;
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session: current } }),
        onAuthStateChange(fn) {
          window.qaRefresh = () => fn("TOKEN_REFRESHED", current = { ...current, access_token: "qa-renewed" });
          window.qaEndSession = () => fn("SIGNED_OUT", current = null);
          window.qaAuthChanged = fn;
        },
        async setSession() {
          current = ${JSON.stringify(session)};
          await window.qaAuthChanged("SIGNED_IN", current);
          return { data: { session: current } };
        }
      } }) };`,
  }));

  let enabled = registered;
  const calls = { checks: 0, writes: [] };
  await page.addInitScript(({ endpoint, permission }) => {
    window.qaPermissionRequests = 0;
    Object.defineProperty(window, "Notification", { configurable: true, value: {
      get permission() { return permission; },
      async requestPermission() { window.qaPermissionRequests++; return permission = "granted"; },
    } });
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} });
    const device = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: "synthetic-key", auth: "synthetic-auth" } }) };
    let subscription = permission === "granted" ? device : null;
    const registration = { scope: location.origin + "/", pushManager: {
      getSubscription: async () => subscription, subscribe: async () => (subscription = device),
    } };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
      getRegistration: async () => registration, register: async () => registration,
      ready: Promise.resolve(registration), addEventListener() {},
    } });
  }, { endpoint, permission });
  await page.route("**/api/client-config?push=*", route => route.fulfill({ json: { chatPush: { enabled: true, publicKey: "AQID" } } }));
  await page.route("**/api/push-subscriptions", async route => {
    if (route.request().method() === "GET") {
      calls.checks++;
      await beforeCheck?.();
      const subscriptions = [{ id: "other-device", endpoint_hash: "another-browser" }];
      if (enabled) subscriptions.push(device);
      return route.fulfill({ json: { ok: true, configured: true, subscriptions } });
    }
    const { action } = route.request().postDataJSON();
    calls.writes.push(action);
    if (action === "subscribe") enabled = true;
    return route.fulfill({ json: { ok: true, enabled: false } });
  });
  const signIn = async () => {
    await expect(page.locator("#loginScreen")).toBeVisible();
    await page.locator("#loginUsername").fill(server.actor.email);
    await page.locator("#loginPassword").fill("synthetic-password");
    await page.locator('#loginForm button[type="submit"]').click();
    await waitForStorageHealthApp(page);
  };
  await page.goto("/?workspace=medical-team", { waitUntil: "domcontentloaded" });
  await signIn();
  return { calls, signIn, dialog: page.getByRole("dialog", { name: "Desktop notifications", exact: true }) };
}

// Watch through the deferred login check instead of asserting absence on the first frame.
async function expectNoPrompt(dialog) {
  await expect(dialog.waitFor({ state: "visible", timeout: 2000 })).rejects.toMatchObject({ name: "TimeoutError" });
}

test("Staff gets one invitation per password login until this device is enabled", async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { calls, signIn, dialog } = await fixture(page, baseURL);
  await dialog.screenshot({ path: info.outputPath("invitation.png") });
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toBeHidden();
  await page.evaluate(() => window.qaRefresh());
  await expectNoPrompt(dialog);
  await page.evaluate(() => window.qaEndSession());
  await signIn();
  const enable = dialog.getByRole("button", { name: "Enable on this device" });
  await expect(enable).toBeEnabled();
  expect(await page.evaluate(() => window.qaPermissionRequests)).toBe(0);
  expect(calls.writes).toEqual([]);
  await enable.click();
  await expect(dialog.getByRole("button", { name: "Send a test" })).toBeEnabled();
  await dialog.screenshot({ path: info.outputPath("enabled.png") });
  expect(await page.evaluate(() => window.qaPermissionRequests)).toBe(1);
  expect(calls.writes).toContain("subscribe");
});

test("Staff with a matching registered subscription skips the invitation", async ({ page, baseURL }) => {
  const { calls, dialog } = await fixture(page, baseURL, "granted");
  await expect.poll(() => calls.checks).toBeGreaterThan(0);
  await expectNoPrompt(dialog);
  expect(await page.evaluate(() => window.qaPermissionRequests)).toBe(0);
});

test("Blocked staff sees browser settings guidance and can recheck without a native prompt", async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
  const { calls, dialog } = await fixture(page, baseURL, "denied");
  await expect(dialog).toContainText(/browser settings/i);
  await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
  expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth && d.offsetWidth <= innerWidth)).toBe(true);
  const fill = button => button.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(await fill(dialog.getByRole("button", { name: "Check again" }))).not.toEqual(
    await fill(dialog.getByRole("button", { name: "Not now" })),
  );
  await dialog.screenshot({ path: info.outputPath("blocked.png") });
  await expect(dialog.getByRole("button", { name: "Enable on this device" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog).toContainText(/browser settings/i);
  expect(await page.evaluate(() => window.qaPermissionRequests)).toBe(0);
  expect(calls.writes).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("Permission alone does not count as a registered device", async ({ page, baseURL }) => {
  const { dialog } = await fixture(page, baseURL, "granted", { registered: false });
  await expect(dialog.getByRole("button", { name: "Enable on this device" })).toBeEnabled();
  expect(await page.evaluate(() => window.qaPermissionRequests)).toBe(0);
});

test("Signing out while the login check is pending cancels the invitation", async ({ page, baseURL }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { calls, dialog } = await fixture(page, baseURL, "default", { beforeCheck: () => gate });
  await expect.poll(() => calls.checks).toBeGreaterThan(0);
  await page.evaluate(() => window.qaEndSession());
  release();
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expectNoPrompt(dialog);
  expect(calls.writes).toEqual([]);
});
