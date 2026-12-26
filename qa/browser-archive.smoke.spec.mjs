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

test("compact a large synthetic local draft through Storage health and verify after reopening", async ({ page }) => {
  const { server } = await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const writes = server.writes.length;
  await page.evaluate(async () => {
    if (!await window.footballScienceDataSafety.saveSnapshot("archive-test")) throw new Error("Missing latest");
    const scope = window.footballScienceCentralState.getReadScope();
    const db = await new Promise(resolve => {
      const r = indexedDB.open("football-science-data-safety-v1");
      r.onsuccess = () => resolve(r.result);
    });
    const key = "football-player-profiles-v1";
    const tx = db.transaction("snapshots", "readwrite");
    const photos = Array.from({ length: 30 }, (_, index) => "data:image/webp;base64," + ("AB" + index).repeat(5000));
    for (let i = 0; i < 4; i++) {
      tx.objectStore("snapshots").add({
        id: "179000000000" + i + "-aa", createdAt: new Date().toISOString(),
        schema: "football-science-backup-v1", app: "Football Science", reason: "autosave",
        storage: { [key]: JSON.stringify({ photos, note: "training 💚".repeat(180000), i }) },
        recoveryCopies: {}, recoveryState: {}, recoverySeparations: [],
        saveContext: { scope, entries: { [key]: { principalScope: scope, pendingCentralSync: true } } },
      });
    }
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
  });
  const open = async (checkOtherTab = false) => {
    await page.locator("#profileMenuButton").click();
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
    await page.getByRole("button", { name: "Inspect images and offline history" }).click();
    const action = page.locator("[data-archive-action]");
    await page.getByRole("button", { name: "Test exact recovery" }).click();
    await expect(action).toContainText("Recovery test finished.", { timeout: 45000 });
    await expect(action).toContainText("No copies changed.");
    if (checkOtherTab) {
      const other = await page.context().newPage();
      try {
        await other.goto("/medical-merge.js?private=do-not-display");
        await page.getByRole("button", { name: "Compact and verify local history" }).click();
        await expect(action).toContainText("Other Football Science windows or tabs: 1. Embedded pages: 0.");
        await expect(action).toContainText("0 converted");
        await expect(action).not.toContainText("do-not-display");
      } finally { await other.close(); }
    }
    await page.getByRole("button", { name: "Compact and verify local history" }).click();
    await expect(action).toContainText("History check finished", { timeout: 45000 });
    return action;
  };
  await expect(await open(true)).toContainText("120 embedded image occurrences · 30 new image blocks");
  await page.getByRole("button", { name: "Close storage health" }).click();
  const reopened = await open();
  await expect(reopened).toContainText("0 converted · 4 verified");
  await page.getByRole("button", { name: "Restore original storage format" }).click();
  await expect(reopened).toContainText("4 expanded · 4 verified", { timeout: 45000 });
  await page.getByRole("button", { name: "Test exact recovery" }).click();
  await expect(reopened).toContainText("4 versions reconstructed exactly in memory · 0 stored archives verified");
  expect(server.writes).toHaveLength(writes);
});
