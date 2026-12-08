import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.use({ serviceWorkers: "block" });

async function prepareSignedOutBoot(page) {
  await page.addInitScript(() => {
    window.__footballScienceQaForceCentralState = true;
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

  let releaseAuth;
  const authGate = new Promise((resolve) => { releaseAuth = resolve; });
  await page.route("**/platform-auth-boot.js*", async (route) => {
    await authGate;
    await route.continue();
  });
  return releaseAuth;
}

for (const { label, width, theme, motion } of [
  { label: "uses the light policy on a dark system", width: 390, theme: "light", motion: "no-preference" },
  { label: "uses the dark palette with the selectable theme", width: 1440, theme: "dark", motion: "no-preference" },
  { label: "keeps the ball still with reduced motion", width: 390, theme: "dark", motion: "reduce" },
]) {
  test(`football boot loader ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: motion });
    if (theme === "dark") await enableSelectablePlatformTheme(page);
    const releaseAuth = await prepareSignedOutBoot(page);
    const screen = page.locator(".platform-boot-screen");
    const login = page.locator("#loginScreen");

    try {
      // The auth script blocks DOMContentLoaded. The initial UI must work before it arrives.
      await page.goto("/?workspace=home", { waitUntil: "commit" });
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
      await expect(screen).toBeVisible();
      await expect(screen).toHaveAttribute("role", "status");
      await expect(screen).toContainText("Loading Football Science");
      await expect(login).toBeHidden();

      const pitch = screen.locator(".platform-boot-pitch");
      await expect(pitch).toHaveAttribute("aria-hidden", "true");
      await expect(pitch).toBeInViewport({ ratio: 1 });
      const ball = pitch.locator(".platform-boot-ball-motion");
      await expect(ball).toHaveCSS("animation-name", motion === "reduce" ? "none" : "platform-boot-pass");
      await expect(ball).not.toHaveCSS("animation-iteration-count", "infinite");

      const color = await screen.evaluate((element) => getComputedStyle(element).backgroundColor);
      const channels = (color.match(/\d+/g) || []).slice(0, 3).map(Number);
      expect(channels).toHaveLength(3);
      const average = channels.reduce((sum, channel) => sum + channel, 0) / 3;
      if (theme === "dark") expect(average).toBeLessThan(100);
      else expect(average).toBeGreaterThan(200);
    } finally {
      releaseAuth();
    }

    await expect(login).toBeVisible();
    await expect(login.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    await expect(screen).toBeHidden();
  });
}
