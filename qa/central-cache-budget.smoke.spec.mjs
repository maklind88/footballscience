import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const sessions = "football-session-planner-v3", medical = "football-medical-team-v1";
const keys = [sessions, medical];

test("large clean reads reserve edit space without losing an existing copy or reporting a quota failure", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  let revision = 10;
  const writes = [];
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() !== "GET") {
      if (keys.includes(req.postDataJSON().key)) writes.push(req.method());
      return route.fulfill({ json: { ok: true } });
    }
    const requested = new URL(req.url()).searchParams.get("keys")?.split(",") || keys;
    const payload = "x".repeat(revision === 10 ? 10 : 96 * 1024);
    const entries = {
      [sessions]: JSON.stringify({ sessions: {}, payload }),
      [medical]: JSON.stringify({ players: [], records: [], injuryPlans: [], rosterVersion: 1, payload }),
    };
    const served = keys.filter(key => requested.includes(key));
    return route.fulfill({ json: { ok: true,
      entries: Object.fromEntries(served.map(key => [key, entries[key]])),
      metadata: Object.fromEntries(served.map(key => [key, { revision }])),
      absentKeys: requested.filter(key => !keys.includes(key)),
    } });
  });
  await page.addInitScript(keys => {
    const set = Storage.prototype.setItem;
    window.__qaDenied = true;
    window.__qaAttempts = 0;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && keys.includes(key)) {
        if (window.__qaDenied) throw new DOMException("Synthetic quota", "QuotaExceededError");
        window.__qaAttempts++;
      }
      return set.call(this, key, value);
    };
  }, keys);
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  const refresh = async () => {
    expect(await page.evaluate(keys => window.footballScienceCentralState.hydrate({ keys, fresh: true }), keys)).toBe(true);
  };
  await refresh();
  expect(await page.evaluate(() => window.footballScienceCentralState.isMedicalCacheFull())).toBe(true);
  const inspect = () => page.evaluate(({ keys, manifestKey }) => {
    const bridge = window.footballScienceCentralState;
    const backup = window.footballScienceDataSafety.createBackup("budget-check");
    const reports = JSON.parse(localStorage.getItem(manifestKey)).localSaveIssues || [];
    return keys.map(key => {
      const cache = bridge.getCachedValueInfo(key);
      return { source: cache.source, durable: cache.durable, serverBacked: cache.serverBacked,
        visible: JSON.parse(localStorage.getItem(key)).payload?.length, scoped: cache.readScope === bridge.getReadScope(),
        onDisk: window.__setPiecesNativeGet.call(localStorage, key) !== null, inBackup: Object.hasOwn(backup.storage, key),
        fallback: bridge.getStatus().cacheFallbackKeys.includes(key), issue: reports.some(row => row.key === key) };
    });
  }, { keys, manifestKey });

  revision++;
  await page.evaluate(() => {
    window.__qaDenied = false;
    localStorage.setItem("qa-reserve", "a".repeat(3 * 1024 * 1024));
  });
  await refresh();
  expect(await inspect()).toEqual(keys.map(() => ({ source: "central-read-budget", durable: false,
    serverBacked: true, visible: 96 * 1024, scoped: true, onDisk: false, inBackup: false, fallback: false, issue: false })));
  expect(await page.evaluate(() => window.__qaAttempts)).toBe(0);
  expect(await page.evaluate(() => window.footballScienceCentralState.isMedicalCacheFull())).toBe(false);
  expect(await page.evaluate(() => window.footballScienceCentralState.getMedicalReadAvailability())).toBe("online");
  await page.locator("#profileMenuButton").click();
  await page.locator("#dataSafetyHealthButton").click();
  await expect(page.locator("[data-storage-health]")).toContainText("Medical Room loaded from the server. This copy stays in memory");
  await page.getByRole("button", { name: "Close storage health" }).click();

  await page.evaluate(() => localStorage.removeItem("qa-reserve"));
  revision++;
  await refresh();
  for (const row of await inspect()) expect(row).toMatchObject({
    source: "central-hydration", durable: true, serverBacked: true, onDisk: true, inBackup: true, issue: false,
  });
  // Once a native generation exists the proactive policy never evicts it.
  expect(await page.evaluate(() => window.footballScienceCentralState.getMedicalReadAvailability())).toBe("local");
  await page.evaluate(() => localStorage.setItem("qa-reserve", "a".repeat(3 * 1024 * 1024)));
  revision++;
  await refresh();
  for (const row of await inspect()) expect(row).toMatchObject({ durable: true, onDisk: true, inBackup: true });
  expect(writes).toEqual([]);
});

test("a new local read identifies an old quota report without confirming historical edits or hiding new failures", async ({ page }) => {
  const fixture = await installSetPiecesCentralFixture(page);
  await page.route("**/api/app-state**", route => route.request().method() !== "GET" ? route.fallback() :
    route.fulfill({ json: fixture.withNews(route.request(), {
    ok: true, entries: { [medical]: JSON.stringify({ records: [], players: [], rosterVersion: 1 }) },
    metadata: { [medical]: { revision: 12 } },
  }) }));
  await page.goto("/?workspace=home");
  const ready = () => page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  await ready();
  const report = await page.evaluate(({ key, manifestKey }) => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    const message = `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`;
    const issue = { id: "older", message, key, scope: window.footballScienceCentralState.getReadScope(), source: "write", cacheSeparated: true };
    Object.assign(manifest, { lastKey: key, localSaveIssues: [issue], lastError: message, lastErrorIssueId: issue.id });
    localStorage.setItem(manifestKey, JSON.stringify(manifest));
    return issue;
  }, { key: medical, manifestKey });
  await page.reload();
  await ready();
  const status = page.locator("#dataSafetyStatus");
  await expect(status).toHaveText("Medical · Check earlier save");
  await expect(status).not.toHaveClass(/is-backed-up/);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).localSaveIssues, manifestKey)).toEqual([report]);
  await page.evaluate(({ key, message }) => window.footballScienceDataSafety.reportSaveIssue(key, message), report);
  await expect(status).toHaveText("Medical Room · Save failed");
  await expect(status).toHaveClass(/is-error/);
});
