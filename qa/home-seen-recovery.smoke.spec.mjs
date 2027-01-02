import { test, expect } from "@playwright/test";
import { qaCoach, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";
const key = "football-dashboard-notification-seen-v1";
const earlier = "2026-12-08T11:00:00.000Z";
const seen = "2026-12-08T12:00:00.000Z";
const later = "2026-12-08T13:00:00.000Z";
const conflict = "Central app-state revision changed before save.";
test.use({ serviceWorkers: "block" });

for (const mode of ["other device ahead", "other coach ahead", "another conflict"]) {
  test(`Home notification read status recovers safely when ${mode}`, async ({ page }) => {
    await page.route("**/api/**", route => route.fulfill({ json: { ok: true } }));
    await installStorageHealthAppFixture(page);
    let remote = { [qaCoach.id]: earlier, colleague: earlier };
    let revision = 10;
    const writes = [];
    await page.route("**/api/app-state**", async route => {
      const req = route.request();
      if (req.method() === "GET") return route.fulfill({ json: {
        ok: true, entries: { [key]: JSON.stringify(remote) }, metadata: { [key]: { revision } },
      } });
      const body = req.postDataJSON();
      // Let the underlying Staff fixture acknowledge the separate news receipt.
      if (body.key === "football-dashboard-news-seen-v1") return route.fallback();
      if (body.key !== key) return route.fulfill({ json: { ok: true, value: body.value, metadata: { revision: 1 } } });
      writes.push(body);
      if (writes.length === 1 || mode === "another conflict") {
        remote = { [qaCoach.id]: mode === "other device ahead" ? later : earlier, colleague: later, newCoach: seen };
        revision++;
        return route.fulfill({ status: 409, json: { ok: false, currentRevision: revision, reason: conflict } });
      }
      expect(body.baseRevision).toBe(11);
      remote = JSON.parse(body.value);
      revision++;
      return route.fulfill({ json: { ok: true, key, value: body.value, metadata: { revision } } });
    });
    const ready = async () => {
      await waitForStorageHealthApp(page);
      await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated());
    };
    const pending = () => page.evaluate(({ key, manifestKey }) =>
      JSON.parse(localStorage.getItem(manifestKey)).entries[key]?.pendingCentralSync, { key, manifestKey });
    await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
    await ready();
    const draft = { ...remote, [qaCoach.id]: seen };
    await page.evaluate(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), { key, draft });
    await expect.poll(() => writes.length).toBe(mode === "other device ahead" ? 1 : 2);
    const blocked = mode === "another conflict";
    if (blocked) await expect(page.locator("#dataSafetyStatus")).toHaveAttribute("title", conflict);
    await expect.poll(pending).toBe(blocked);
    if (!blocked) {
      await page.reload({ waitUntil: "domcontentloaded" });
      await ready();
    } else {
      await page.evaluate(() => window.footballScienceCentralState.hydrate({ forceApply: true, fresh: true }));
    }
    const actual = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
    expect(actual).toEqual(blocked ? draft :
      { [qaCoach.id]: mode === "other device ahead" ? later : seen, colleague: later, newCoach: seen });
    expect(await pending()).toBe(blocked);
    expect(writes).toHaveLength(mode === "other device ahead" ? 1 : 2);
  });
}
