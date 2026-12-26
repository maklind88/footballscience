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
  const tabs = health.getByRole("button", { name: "Check open tabs" });
  if (role === "coach") { await expect(inspect).toHaveCount(0); await expect(tabs).toHaveCount(0); return; }
  await tabs.click();
  await expect(health).toContainText("Only this tab is open now");
  await expect(health).not.toContainText("Embedded image occurrences");
  await inspect.click();
  await expect(health).toContainText("Embedded image occurrences");
  expect(server.writes).toHaveLength(writes);
  await expect(health).toHaveAttribute("data-archive-review", "");
  await page.evaluate(() => {
    const user = window.platformAuthStore.getCurrentUser();
    window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user } }));
  });
  await expect(health).toContainText("Embedded image occurrences");
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(health).not.toContainText("Embedded image occurrences");
});

test("an archive session stops if the live team changes for the same admin", async ({ page }) => {
  await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const health = page.locator("dialog[data-storage-health]");
  await expect(health).not.toHaveAttribute("data-archive-review", "");
  await health.getByRole("button", { name: "Inspect images and offline history" }).click();
  await expect(health).toContainText("Embedded image occurrences");
  await page.evaluate(() => {
    const user = window.platformAuthStore.getCurrentUser();
    const previous = user.teamId;
    user.teamId = "different-team";
    try { window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user } })); }
    finally { user.teamId = previous; }
  });
  await expect(health).toContainText("Account or team changed");
  await expect(health).not.toContainText("Embedded image occurrences");
  await health.getByRole("button", { name: "Close storage health" }).click();
  await expect(page.locator("dialog[data-archive-review][open]")).toHaveCount(0);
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

test("date-limited recovery holds the last original and only archives the tested selection", async ({ page }) => {
  const { server } = await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const writes = server.writes.length;
  const date = await page.evaluate(async () => {
    if (!await window.footballScienceDataSafety.saveSnapshot("current")) throw new Error("Missing latest");
    const scope = window.footballScienceCentralState.getReadScope();
    const before = Math.floor(Date.now() / 60000) * 60000 - 86400000;
    const { openArchiveDatabase } = await import("/src/core/browser-archive-read.mjs");
    const db = await openArchiveDatabase(indexedDB, "football-science-data-safety-v1");
    const tx = db.transaction("snapshots", "readwrite");
    for (const time of [before - 3000, before - 2000, before - 1000, before]) {
      tx.objectStore("snapshots").add({ id: time + "-f", reason: "autosave", createdAt: new Date(time).toISOString(),
        schema: "football-science-backup-v1", app: "Football Science", storage: { key: String(time) },
        saveContext: { scope, entries: { key: { principalScope: scope } } } });
    }
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
    return new Date(before).toISOString().slice(0, 16);
  });
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  await page.getByRole("button", { name: "Inspect images and offline history" }).click();
  const action = page.locator("[data-archive-action]");
  const compact = action.getByRole("button", { name: "Compact and verify local history" });
  const testRecovery = action.getByRole("button", { name: "Test exact recovery" });
  await action.getByText("Limit archive by date").click();
  const when = action.getByLabel("Before (UTC)");
  await when.fill(date);
  await expect(compact).toBeDisabled();
  await testRecovery.click();
  await expect(action).toContainText("3 selected");
  await expect(action).toContainText("2 versions reconstructed exactly in memory");
  await expect(action).toContainText("1 of 1 other backups reconstructed exactly");
  await compact.click();
  await expect(action).toContainText("2 converted · 2 verified");
  await expect(compact).toBeDisabled();
  await testRecovery.click();
  await expect(action).toContainText("2 stored archives verified");
  await expect(action).toContainText("1 of 1 other backups reconstructed exactly");
  await when.fill(new Date(Date.parse(date + "Z") - 60000).toISOString().slice(0, 16));
  await expect(compact).toBeDisabled();
  expect(server.writes).toHaveLength(writes);
});

test("a second tab stays open while only rehearsed dated copies are compacted and reverified", async ({ page }) => {
  test.setTimeout(180000);
  const { server } = await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=medical-team");
  await waitForStorageHealthApp(page);
  const writes = server.writes.length;
  const date = await page.evaluate(async () => {
    if (!await window.footballScienceDataSafety.saveSnapshot("current")) throw new Error("Missing latest");
    const scope = window.footballScienceCentralState.getReadScope();
    const before = Math.floor(Date.now() / 60000) * 60000 - 86400000;
    const { openArchiveDatabase } = await import("/src/core/browser-archive-read.mjs");
    const db = await openArchiveDatabase(indexedDB, "football-science-data-safety-v1");
    const tx = db.transaction("snapshots", "readwrite");
    // Seven originals exceed the archive limit and keep legacy rotation over its 100 MiB budget.
    const large = "x".repeat(8 * 1024 * 1024 + 1000);
    for (let i = 10; i >= 0; i--) {
      const time = before - i * 1000;
      tx.objectStore("snapshots").add({ id: time + "-f", reason: "autosave", createdAt: new Date(time).toISOString(),
        schema: "football-science-backup-v1", app: "Football Science", storage: { key: i >= 4 ? large : String(time) },
        saveContext: { scope, entries: { key: { principalScope: scope } } } });
    }
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
    return new Date(before).toISOString().slice(0, 16);
  });
  const other = await page.context().newPage();
  try {
    await other.goto("/medical-merge.js");
    await page.bringToFront();
    await page.locator("#profileMenuButton").click();
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
    await page.getByRole("button", { name: "Inspect images and offline history" }).click();
    const action = page.locator("[data-archive-action]");
    await expect(action).toBeVisible({ timeout: 45000 });
    const shared = action.getByRole("button", { name: "Compact tested copies with other tabs open", exact: true });
    await expect(shared).toBeHidden();
    await action.getByText("Limit archive by date").click();
    await action.getByLabel("Before (UTC)").fill(date);
    await expect(shared).toBeHidden();
    const rehearse = async (counts) => {
      await action.getByRole("button", { name: "Test exact recovery" }).click();
      await expect(action).toContainText("Recovery test finished.", { timeout: 45000 });
      await expect(action).toContainText("10 selected");
      await expect(action).toContainText(counts);
      await expect(action).toContainText("8 of 8 other backups reconstructed exactly");
      const checksum = (await action.textContent()).match(/Recovery SHA-256 · ([a-f0-9]{64})/)?.[1];
      expect(checksum).toBeTruthy();
      return checksum;
    };
    const digest = await rehearse("2 versions reconstructed exactly in memory · 0 stored archives verified");
    await expect(shared).toBeVisible();
    await shared.click();
    await expect(action).toContainText("2 converted · 2 verified", { timeout: 45000 });
    expect(await rehearse("0 versions reconstructed exactly in memory · 2 stored archives verified")).toBe(digest);
    expect(other.isClosed()).toBe(false);
    expect(server.writes).toHaveLength(writes);
  } finally { await other.close(); }
});
