import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

for (const status of [200, 401]) {
  test(`startup handles an unfinished ${status} profile response without losing the HTTP decision`, async ({ page }) => {
    await page.clock.install();
    const { actor } = await installSetPiecesCentralFixture(page);
    await page.addInitScript(status => {
      const fetch = window.fetch.bind(window);
      const trace = window.__profileStream = { reads: 0, aborted: 0 };
      window.fetch = async (path, options) => {
        if (path !== "/api/admin-users?me=1") return fetch(path, options);
        if (++trace.reads > 1) {
          return status === 401 ? new Response("{}", { status }) : fetch(path, options);
        }
        // Headers arrive immediately. The body never ends until fetch is aborted.
        return new Response(new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode('{"user":'));
            options.signal.addEventListener("abort", () => {
              trace.aborted++;
              stream.error(options.signal.reason);
            }, { once: true });
          },
        }), { status });
      };
    }, status);
    await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__profileStream.reads === 1);
    await expect(page.locator("#hubShell")).toBeHidden();
    await page.clock.fastForward(8_001);
    expect(await page.evaluate(() => window.__profileStream.aborted)).toBe(1);
    await expect(page.locator(".platform-boot-screen")).toBeHidden();
    if (status === 401) {
      await expect(page.locator("#loginScreen")).toBeVisible();
      await expect(page.locator("#hubShell")).toBeHidden();
      expect(await page.evaluate(() => window.__profileStream.reads)).toBe(2);
      expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser())).toBeNull();
    } else {
      await expect(page.locator("#hubShell")).toBeVisible();
      await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated());
      expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser()?.id)).toBe(actor.id);
    }
  });
}

test("a broken 200 response body cannot acknowledge a write", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  await page.goto("/?workspace=home");
  await expect(page.locator("#hubShell")).toBeVisible();
  const result = await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (path, options) => path !== "/api/audit-log" ? fetch(path, options) :
      new Response(new ReadableStream({ start(stream) { stream.error(new TypeError("Disconnected")); } }));
    return window.footballScienceAudit.record({ action: "qa-test" });
  });
  expect(result).toEqual({ ok: false, reason: expect.any(String) });
});
