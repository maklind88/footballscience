import { test, expect } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

for (const role of ["coach", "admin"]) test("inspect local archive · " + role, async ({ page }) => {
  const { server } = await installStorageHealthAppFixture(page);
  server.actor.app_metadata.role = role;
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const writes = server.writes.length;
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const health = page.locator("dialog[data-storage-health]");
  await expect(health.getByRole("status")).not.toContainText("Checking storage");
  const inspect = health.getByRole("button", { name: "Inspect images and offline history" });
  if (role === "coach") { await expect(inspect).toHaveCount(0); return; }
  await inspect.click();
  await expect(health).toContainText("Embedded image occurrences");
  expect(server.writes).toHaveLength(writes);
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(health).not.toContainText("Embedded image occurrences");
});

test("read beyond the brief health scan without exposing content or modifying records", async ({ page }) => {
  await page.goto("/medical-merge.js");
  const report = await page.evaluate(async () => {
    const { measureArchive } = await import("/src/core/browser-archive-report.mjs");
    const db = await new Promise(resolve => {
      const r = indexedDB.open("football-science-data-safety-v1");
      r.onupgradeneeded = () => r.result.createObjectStore("snapshots", { keyPath: "id" });
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction("snapshots", "readwrite");
    for (let i = 0; i < 132; i++) tx.objectStore("snapshots").add({
      id: "private" + i, storage: { secret: "data:image/png;base64,AA==" },
      saveContext: { scope: "private", entries: { secret: { pendingCentralSync: true } } }
    });
    await new Promise(resolve => { tx.oncomplete = resolve; });
    db.close();
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (name, mode) {
      if (mode !== "readonly") throw new Error("unexpected write");
      return original.call(this, name, mode);
    };
    return measureArchive({ indexedDB, current: () => true, scope: "other" });
  });
  expect(report).toMatchObject({ rows: 132, images: 132, other: 132, flagged: 132, matching: 0, changed: 0 });
  expect(JSON.stringify(report)).not.toMatch(/private|secret|base64/);
});
