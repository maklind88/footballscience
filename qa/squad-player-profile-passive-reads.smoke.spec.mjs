import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const key = "football-player-profiles-v1";
const ageKey = "football-player-profile-age-cache-v1";
const raw = JSON.stringify({
  schemaVersion: 2, rosterVersion: "qa-read", selectedPlayerId: "qa-first",
  players: ["first", "second"].map((name) => ({
    id: "qa-" + name, name: "QA " + name, position: "Defender", primaryRole: "CB",
    rosterType: "squad", countsInSquad: true, coachNotes: "Original data".repeat(8000),
  })),
});

test("Browsing a centrally loaded Squad with no available roster storage does not create edits", async ({ page }) => {
  const { server } = await installStorageHealthAppFixture(page);
  await page.addInitScript(({ key }) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("QA full", "QuotaExceededError");
      return setItem.call(this, name, value);
    };
  }, { key });
  await page.route("**/api/app-state**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const requested = new URL(route.request().url()).searchParams.get("keys")?.split(",") ?? [];
    const metadata = { revision: 12, organizationId: server.actor.app_metadata.organizationId, moduleId: "player-profiles" };
    return route.fulfill({ json: {
      ok: true, entries: { [key]: raw }, metadata: { [key]: metadata },
      absentKeys: requested.filter((name) => name !== key),
    } });
  });
  await page.route("**/api/squad-ages", (route) => route.fulfill({ json: {
    ok: true, players: [{ profileId: "qa-second", birthDate: "2000-03-05" }],
  } }));
  await page.goto("/?workspace=player-profiles", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated?.());
  const row = page.locator('[data-player-profile-select="qa-second"]');
  await expect(row).toBeVisible();
  await row.click();
  const modal = page.locator(".squad-profile-modal");
  await expect(modal).toBeVisible();
  await expect(modal).toContainText("QA second");
  await modal.locator(".squad-profile-modal-close").click();
  await expect(modal).toHaveCount(0);
  const result = await page.evaluate(({ key, ageKey, raw }) => {
    const bridge = window.footballScienceCentralState;
    const manifest = JSON.parse(localStorage.getItem("football-data-safety-v1") || "{}");
    return {
      serverBacked: bridge.getCachedValueInfo(key).serverBacked,
      unchanged: localStorage.getItem(key) === raw,
      pending: Boolean(manifest.entries?.[key]?.pendingCentralSync),
      disk: window.__setPiecesNativeGet.call(localStorage, key),
      ages: window.__setPiecesNativeGet.call(localStorage, ageKey),
    };
  }, { key, ageKey, raw });
  expect(result).toEqual({ serverBacked: true, unchanged: true, pending: false, disk: null, ages: null });
  expect(server.writes.some((write) => write.key === key)).toBe(false);
});
