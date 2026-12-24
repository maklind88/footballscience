import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const primary = "football-session-exercise-library-v1", backup = "football-session-exercise-library-backup-v1";
const exercises = [{ id: "test-1", title: "Example", notes: "t".repeat(1_325_000) }];
const data = {
  [primary]: JSON.stringify(exercises),
  [backup]: JSON.stringify({ schema: backup, count: 1, savedAt: "2026-12-20T08:00:00Z", exercises }),
};

async function install(page) {
  await installSetPiecesCentralFixture(page);
  const mutations = [];
  await page.route("**/api/app-state**", route => {
    const req = route.request();
    if (req.method() !== "GET") {
      if (req.postData()?.includes("football-session-exercise-library")) mutations.push(req.method());
      return route.fulfill({ json: { ok: true } });
    }
    const requested = new URL(req.url()).searchParams.get("keys")?.split(",") || Object.keys(data);
    const keys = requested.filter(key => data[key]);
    return route.fulfill({ json: { ok: true, entries: Object.fromEntries(keys.map(key => [key, data[key]])),
      metadata: Object.fromEntries(keys.map(key => [key, { revision: 7 }])), absentKeys: requested.filter(key => !data[key]) } });
  });
  await page.addInitScript(({ data, manifestKey }) => {
    if (localStorage.getItem("qa-library-installed")) return;
    localStorage.setItem(manifestKey, JSON.stringify({ entries: {} }));
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
    localStorage.setItem("qa-library-installed", "1");
  }, { data, manifestKey });
  return mutations;
}

async function inspect(page) {
  return page.evaluate(async ({ primary, backup, data }) => {
    const bridge = window.footballScienceCentralState;
    const { recovery, pending, baselines } = await bridge.exportLibraryRecovery();
    const native = key => window.__setPiecesNativeGet.call(localStorage, key);
    return { native: [primary, backup].map(key => native(key) === null ? "absent" : native(key) === data[key] ? "original" : "other"),
      projected: localStorage.getItem(primary) === data[primary], pending: pending.length,
      archived: recovery.filter(row => row.value === data[primary] && row.metadata?.backupValue === data[backup]).length,
      cached: baselines.some(row => row.value === data[primary] && row.revision === 7) };
  }, { primary, backup, data });
}

test("authorized boot moves an exact 5 MiB legacy pair once and keeps export and restart intact", async ({ page }) => {
  const mutations = await install(page);
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.footballScienceCentralState?.getLibraryStorageMaintenance?.());
  const result = await page.evaluate(() => window.footballScienceCentralState.getLibraryStorageMaintenance());
  expect(result.status).toBe("moved");
  expect(result.bytes).toBeGreaterThan(5 * 1024 * 1024);
  const expected = { native: ["absent", "absent"], projected: true, archived: 1, cached: true, pending: 0 };
  expect(await inspect(page)).toEqual(expected);
  await page.locator("#profileMenuButton").click();
  await page.locator("#dataSafetyHealthButton").click();
  await expect(page.locator("[data-storage-health]")).toContainText("Both originals are included in the library recovery export.");
  await page.getByRole("button", { name: "Close storage health" }).click();
  await page.reload();
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  expect(await inspect(page)).toEqual(expected);
  expect(mutations).toEqual([]);
});

test("an uncontrolled older tab keeps both originals until a sole-window restart", async ({ page, context }) => {
  const mutations = await install(page);
  const older = await context.newPage();
  await older.route("**/qa-older-tab", route => route.fulfill({ body: "<!doctype html><title>Open</title>", contentType: "text/html" }));
  await older.goto("/qa-older-tab");
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.footballScienceCentralState?.getLibraryStorageMaintenance?.());
  expect(await page.evaluate(() => window.footballScienceCentralState.getLibraryStorageMaintenance().status)).toBe("busy");
  expect(await inspect(page)).toMatchObject({ native: ["original", "original"], archived: 0 });
  await older.close();
  await page.reload();
  await page.waitForFunction(() => window.footballScienceCentralState?.getLibraryStorageMaintenance?.()?.status === "moved");
  expect(await inspect(page)).toMatchObject({ native: ["absent", "absent"], archived: 1 });
  expect(mutations).toEqual([]);
});
