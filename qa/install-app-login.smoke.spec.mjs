import { expect, test } from "@playwright/test";
import { platformInstallAppPreferenceStorageKey } from "../src/core/install-app-controller.mjs";

test.use({ serviceWorkers: "block" });

const iphoneSafariUserAgent =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1";

async function openSignedOutLogin(page) {
  await page.addInitScript(() => {
    window.__footballScienceQaForceCentralState = true;
    window.addEventListener("beforeinstallprompt", (event) => {
      if (event.isTrusted) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, { capture: true });
  });
  await page.route("**/api/**", (route) => route.abort("blockedbyclient"));
  await page.route("**/api/client-config", (route) =>
    route.fulfill({ json: { ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key" } }));
  await page.route("**/npm/@supabase/supabase-js@2/**", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      async getSession() { return { data: { session: null }, error: null }; },
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
    } }) };`,
  }));

  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady);
  await expect(page.locator("#loginScreen")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  return page.locator("#platformInstallLoginSurface");
}

async function expectCompactInstallAction(surface, subtitle) {
  await expect(surface.getByRole("button")).toHaveCount(1);
  const action = surface.locator(".platform-install-login-action");
  await expect(action).toBeVisible();
  await expect(action).toContainText("Football Science app");
  await expect(action).toHaveAccessibleName(new RegExp(subtitle, "i"));
  await expect(action).toHaveAttribute("type", "button");
  const bounds = await action.boundingBox();
  expect(bounds.height).toBeLessThanOrEqual(80);
  return action;
}

test("Chromium login only offers the app when a native install prompt is available", async ({ page }) => {
  await page.setViewportSize({ width: 470, height: 756 });
  const surface = await openSignedOutLogin(page);

  await expect(surface).toBeHidden();
  await expect(surface).toBeEmpty();

  await page.evaluate(() => {
    window.__qaInstallCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.__qaInstallCalls += 1; };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });

  const install = await expectCompactInstallAction(surface, "Install app");
  await install.click();
  await expect.poll(() => page.evaluate(() => window.__qaInstallCalls)).toBe(1);
  await expect(surface).toBeHidden();
  await expect.poll(() => page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key) || "{}").installedAt, platformInstallAppPreferenceStorageKey)).toBeTruthy();
  await expect(page.locator("#loginScreen")).toBeVisible();
});

test.describe("iPhone Safari login", () => {
  test.use({ userAgent: iphoneSafariUserAgent, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("offers one Home Screen action and returns keyboard focus after the guide closes", async ({ page }) => {
    const surface = await openSignedOutLogin(page);
    const install = await expectCompactInstallAction(surface, "Add to Home Screen");
    await install.focus();
    await install.press("Enter");

    const guide = page.getByRole("dialog", { name: "Add to Home Screen" });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole("listitem").filter({ hasText: "Share" }).first()).toBeVisible();
    await expect(guide.getByRole("listitem").filter({ hasText: "Add to Home Screen" }).first()).toBeVisible();
    await expect.poll(() => guide.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(guide).toBeHidden();
    await expect(install).toBeFocused();
  });
});
