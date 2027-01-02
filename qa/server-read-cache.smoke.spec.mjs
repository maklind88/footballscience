import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const key = "football-medical-team-v1";

test("Home distinguishes a full Medical read cache from a rejected Medical edit after reload", async ({ page }) => {
  const fixture = await installSetPiecesCentralFixture(page);
  const writes = [];
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: fixture.withNews(req, {
      ok: true, entries: { [key]: JSON.stringify({ records: [], players: [], rosterVersion: 1 }) },
      metadata: { [key]: { revision: 12 } },
    }) });
    const body = req.postDataJSON();
    if (body.key === "football-dashboard-news-seen-v1") return route.fallback();
    if (body.key === key) writes.push(body);
    return route.fulfill({ json: { ok: true, key: body.key, value: body.value, metadata: { revision: 1 } } });
  });
  await page.addInitScript(key => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException(
        `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`, "QuotaExceededError");
      return set.call(this, name, value);
    };
  }, key);
  const refresh = async () => {
    await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
    expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.footballScienceCentralState.isMedicalCacheFull())).toBe(true);
  };
  const reports = () => page.evaluate(({ key, manifestKey }) =>
    (JSON.parse(localStorage.getItem(manifestKey)).localSaveIssues || []).filter(issue => issue.key === key), { key, manifestKey });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await refresh();
  expect(await reports()).toEqual([]);
  // An older client queued an edit against a full cache without writing
  // any new local generation. Refreshing it must not create a save error.
  await page.evaluate(({ key, manifestKey }) => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    manifest.entries[key] = { writes: 0, size: 0, hash: "", updatedAt: "", deletedAt: "",
      pendingCentralSync: true, principalScope: window.footballScienceCentralState.getReadScope(),
      pendingBaseRevision: 11, serverRevision: 12 };
    localStorage.setItem(manifestKey, JSON.stringify(manifest));
  }, { key, manifestKey });
  await refresh();
  expect(await reports()).toEqual([]);
  await page.evaluate(({ key, manifestKey }) => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    const message = `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`;
    const issue = { id: "previous", message, key, scope: window.footballScienceCentralState.getReadScope(), source: "write" };
    Object.assign(manifest, { lastKey: key, localSaveIssues: [issue], lastError: message, lastErrorIssueId: issue.id });
    localStorage.setItem(manifestKey, JSON.stringify(manifest));
  }, { key, manifestKey });
  await page.reload({ waitUntil: "domcontentloaded" });
  await refresh();
  const status = page.locator("#dataSafetyStatus");
  await expect(status).toHaveText("Medical · Online only");
  await expect(status).not.toHaveClass(/is-backed-up/);
  expect(await reports()).toMatchObject([{ id: "previous" }]);
  await page.evaluate(({ key, manifestKey }) => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    manifest.localSaveIssues[0].cacheSeparated = true;
    localStorage.setItem(manifestKey, JSON.stringify(manifest));
  }, { key, manifestKey });
  await page.reload({ waitUntil: "domcontentloaded" });
  await refresh();
  await expect(status).toHaveText("Medical · Online only");
  expect(await reports()).toMatchObject([{ id: "previous", cacheSeparated: true }]);
  // A scoped read fires the partial event while hydration is still active.
  // No unrelated save or snapshot should be needed to settle the status.
  await page.evaluate(() => {
    const safety = window.footballScienceDataSafety;
    const refresh = safety.refreshStatus;
    window.__settledReads = 0;
    safety.refreshStatus = () => {
      if (!window.footballScienceCentralState.getStatus().hydrating) window.__settledReads++;
      refresh();
    };
  });
  await refresh();
  expect(await page.evaluate(() => window.__settledReads)).toBeGreaterThan(0);
  await expect(status).toHaveText("Medical · Online only");
  expect(await page.evaluate(key => {
    try { localStorage.setItem(key, '{"records":[{"id":"qa"}]}'); }
    catch (error) { return error.name; }
  }, key)).toBe("QuotaExceededError");
  await refresh();
  await expect(status).toHaveText("Medical Room · Save failed");
  await expect(status).toHaveClass(/is-error/);
  expect(await reports()).toMatchObject([{ source: "write", cacheSeparated: true, medicalWrite: true }]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await refresh();
  await expect(status).toHaveText("Medical Room · Save failed");
  await page.locator("#profileMenuButton").click();
  await page.locator("#dataSafetyHealthButton").click();
  await expect(page.getByText("Medical Room · A local save failed because browser storage was full.")).toBeVisible();
  expect(writes).toEqual([]);
});
