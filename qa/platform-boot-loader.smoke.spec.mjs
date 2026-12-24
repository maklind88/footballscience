import { expect, test } from "@playwright/test";
import { midnattColor } from "./helpers/midnatt-colors.mjs";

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

for (const { label, width, height = 840, theme, motion } of [
  { label: "defaults to light on a dark system", width: 390, theme: "light", motion: "no-preference" },
  { label: "uses the dark palette with the selectable theme", width: 1440, theme: "dark", motion: "no-preference" },
  { label: "fits a short landscape screen", width: 640, height: 320, theme: "light", motion: "no-preference" },
  { label: "keeps the circle still with reduced motion", width: 320, theme: "dark", motion: "reduce" },
]) {
  test(`football boot loader ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: motion });
    if (theme === "dark") await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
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
      const ring = pitch.locator("svg");
      await expect(ring).toBeInViewport({ ratio: 1 });
      await expect(ring.locator(".platform-boot-trail")).toHaveCount(2);
      await expect(screen.locator(".platform-boot-science")).toBeInViewport({ ratio: 1 });
      const box = await ring.boundingBox();
      expect(box.width).toBeCloseTo(box.height, 0);
      expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
      const orbit = ring.locator(".platform-boot-orbit");
      if (motion === "reduce") {
        expect(await screen.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
      } else {
        await expect(orbit).toHaveCSS("animation-name", "platform-boot-turn");
        const looping = await screen.evaluate(el => el.getAnimations({ subtree: true })
          .filter(animation => animation.playState === "running" && animation.effect.getTiming().iterations === Infinity)
          .map(animation => animation.animationName).sort());
        expect(looping).toEqual(["platform-boot-pulse", "platform-boot-trail", "platform-boot-trail", "platform-boot-turn"]);
        const turns = await orbit.evaluate(el => {
          const [animation] = el.getAnimations();
          animation.pause();
          const duration = animation.effect.getTiming().duration;
          // A slow sign-in should still show the same motion on the fourth lap.
          const points = [0, .25, .5, 3.25, 3.5].map(fraction => {
            animation.currentTime = duration * fraction;
            const dot = el.querySelector("circle[cx='100']").getBoundingClientRect();
            return { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 };
          });
          animation.play();
          return points;
        });
        expect(turns[0].x).toBeCloseTo(box.x + box.width, 0);
        expect(turns[1].y).toBeCloseTo(box.y + box.height, 0);
        expect(turns[2].x).toBeCloseTo(box.x, 0);
        expect(turns[3].y).toBeCloseTo(turns[1].y, 0);
        expect(turns[4].x).toBeCloseTo(turns[2].x, 0);
      }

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
    await expect.poll(() => login.locator(".platform-auth-logo").evaluate(img => img.naturalWidth)).toBe(900);
    await expect(login.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    if (theme === "dark") {
      await expect(login).toHaveCSS("background-color", midnattColor("page"));
      await expect(login.locator(".login-card")).toHaveCSS("background-color", midnattColor("surface"));
      const submit = login.getByRole("button", { name: "Sign in", exact: true });
      await expect(submit).toHaveCSS("background-color", midnattColor("action"));
      await expect(submit).toHaveCSS("color", midnattColor("actionText"));
    }
    await expect(screen).toBeHidden();
    expect(await screen.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  });
}
