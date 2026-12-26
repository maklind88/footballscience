import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";
import { dashboardNewsSeenStorageKey, dashboardNewsVersion } from "../src/modules/home/dashboard-runtime-controller.mjs";

test.use({ serviceWorkers: "block" });

async function openHome(page, percent, theme) {
  await page.clock.install();
  await page.context().route(/^https?:\/\//, route => {
    const host = new URL(route.request().url()).hostname;
    return ["127.0.0.1", "localhost"].includes(host) ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  await page.addInitScript(({ percent, theme }) => {
    localStorage.setItem("football-platform-theme-mode-v1", theme);
    window.qaUsage = percent;
    window.qaMeasurements = 0;
    // WebKit can recreate the StorageManager wrapper between reads. Keep
    // the synthetic estimate on this page's prototype across those reads.
    Object.defineProperty(Object.getPrototypeOf(navigator.storage), "estimate", { value: async () => {
      window.qaMeasurements++;
      if (window.qaUsage === null) throw new Error("QA estimate unavailable");
      return { usage: window.qaUsage * 2 ** 30, quota: 100 * 2 ** 30 };
    } });
  }, { percent, theme });
  await page.goto("/?workspace=home");
  await waitForStorageHealthApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
  // Home acknowledges news for a new synthetic account. Wait for that
  // one startup request before advancing to the scheduled measurement.
  await page.clock.runFor(2500);
  await expect.poll(() => server.writes.map(row => row.key)).toEqual([dashboardNewsSeenStorageKey]);
  expect(JSON.parse(server.writes[0].value)).toEqual({ [server.actor.id]: dashboardNewsVersion });
  return server;
}

async function snapshots(page) {
  return page.evaluate(async () => {
    const { openArchiveDatabase, readStore } = await import("/src/core/browser-archive-read.mjs");
    const db = await openArchiveDatabase(indexedDB, "football-science-data-safety-v1");
    try {
      const rows = await readStore(db, "snapshots", store => store.getAll());
      return rows.map(row => JSON.stringify(row));
    } finally { db.close(); }
  });
}

for (const [percent, level, theme] of [[84, "warning", "light"], [96, "critical", "dark"]]) {
  test("automatic storage alert respects existing saves and clears on recovery · " + level, async ({ page }, info) => {
    if (theme === "dark") await page.setViewportSize({ width: 390, height: 844 });
    const server = await openHome(page, percent, theme);
    await expect.poll(async () => (await snapshots(page)).length).toBeGreaterThan(0);
    const saved = await snapshots(page);
    const writes = server.writes.length;
    const banner = page.locator("[data-storage-warning]");
    const profile = page.locator("#profileMenuButton");
    const note = page.locator("#dataSafetyHealthButton [data-storage-note]");
    const sync = page.locator("#dataSafetyStatus");
    const dialog = page.getByRole("dialog", { name: "Storage health", exact: true });
    const forecast = dialog.locator("[data-storage-forecast]");
    const close = dialog.getByRole("button", { name: "Close storage health" });
    await page.clock.fastForward(15000);
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("data-level", level);
    await expect(banner).toContainText(percent + "%");
    await expect(profile).toHaveAttribute("data-storage-level", level);
    await expect(profile).toHaveAttribute("aria-describedby", /storageForecastNote/);
    const review = banner.getByRole("button", { name: "Review storage" });
    await expect(review).toBeInViewport({ ratio: .99 });
    await page.screenshot({ path: info.outputPath("home-" + level + ".png") });
    await review.click();
    await expect(forecast).toHaveAttribute("data-level", level);
    await expect(forecast).toBeVisible();
    await expect(forecast).toContainText((100 - percent) + " GiB left");
    await expect(forecast.locator("meter")).toHaveAttribute("aria-valuetext", percent + "% used");
    await page.screenshot({ path: info.outputPath("forecast-" + level + ".png") });
    await close.click();
    await profile.click();
    await expect(note).toBeVisible();
    await expect(sync).toBeVisible();
    await expect(sync).not.toContainText(/storage|quota|forecast/i);
    await page.evaluate(() => { window.qaUsage = 35; });
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
    await expect(forecast).toHaveAttribute("data-level", "ok");
    await close.click();
    await expect(banner).toBeHidden();
    await expect(profile).not.toHaveAttribute("data-storage-level", /warning|critical/);
    await expect(page.locator("#dataSafetyHealthButton")).toHaveAttribute("aria-describedby", "dataSafetyStatus");
    await expect(note).toBeHidden();
    expect(server.writes).toHaveLength(writes);
    expect(await snapshots(page)).toEqual(expect.arrayContaining(saved));
  });
}

test("a growing history warns early below the quota threshold", async ({ page }) => {
  await openHome(page, 42, "light");
  await page.evaluate(async () => {
    const { storageOutlook } = await import("/src/core/storage-forecast-store.mjs");
    const now = Date.now();
    for (const days of [2, 1]) {
      const current = { time: now - days * 86400000, usage: (42 - days * 4) * 2 ** 30, quota: 100 * 2 ** 30 };
      await storageOutlook({ indexedDB, current, record: () => true });
    }
  });
  await page.clock.fastForward(15000);
  const banner = page.locator("[data-storage-warning]");
  await expect(banner).toHaveAttribute("data-level", "warning");
  await expect(banner).toContainText("15 days left");
  await banner.getByRole("button", { name: "Review storage" }).click();
  const forecast = page.getByRole("dialog", { name: "Storage health" }).locator("[data-storage-forecast]");
  await expect(forecast).toHaveAttribute("data-level", "warning");
  await expect(forecast).toContainText("58 GiB left");
  await expect(forecast).toContainText("4 GiB per day");
});

for (const [percent, level] of [[25, "ok"], [null, "unknown"]]) {
  test("healthy and unavailable quota have distinct states without a false alarm · " + level, async ({ page }) => {
    await openHome(page, percent, "light");
    await page.clock.fastForward(15000);
    await expect.poll(() => page.evaluate(() => window.qaMeasurements)).toBeGreaterThan(0);
    const profile = page.locator("#profileMenuButton");
    await expect(page.locator("[data-storage-warning]")).toBeHidden();
    await expect(profile).not.toHaveAttribute("data-storage-level", /warning|critical/);
    await profile.click();
    await expect(page.locator("#dataSafetyHealthButton [data-storage-note]")).toBeHidden();
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
    const forecast = page.getByRole("dialog", { name: "Storage health" }).locator("[data-storage-forecast]");
    await expect(forecast).toBeVisible();
    await expect(forecast).toHaveAttribute("data-level", level);
    await expect(forecast).not.toContainText(/NaN|Infinity|QA estimate unavailable/);
    await expect(forecast.locator("meter")).toHaveCount(percent === null ? 0 : 1);
  });
}
