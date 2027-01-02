import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const key = "football-medical-team-v1";
const server = JSON.stringify({ records: [], players: [], rosterVersion: "qa", payload: "x".repeat(2_800_000) });

async function setup(page, prepare) {
  const fixture = await installSetPiecesCentralFixture(page);
  const writes = [];
  await page.route("**/api/app-state**", route => {
    const request = route.request();
    if (request.method() !== "GET") {
      if (request.postDataJSON().key === "football-dashboard-news-seen-v1") return route.fallback();
      if (request.postData()?.includes(key)) writes.push(request.method());
      return route.fulfill({ json: { ok: true } });
    }
    const requested = new URL(request.url()).searchParams.get("keys")?.split(",") || [key];
    const present = requested.includes(key);
    return route.fulfill({ json: fixture.withNews(request, { ok: true, entries: present ? { [key]: server } : {},
      metadata: present ? { [key]: { revision: 14 } } : {}, absentKeys: requested.filter(name => name !== key) }) });
  });
  await page.addInitScript(({ key, manifestKey, server, prepare }) => {
    if (!localStorage.getItem("qa-read-installed")) {
      localStorage.setItem("qa-read-installed", "1");
      localStorage.setItem(manifestKey, JSON.stringify({ entries: { [key]: { serverRevision: 14, pendingCentralSync: false } } }));
      if (prepare) localStorage.setItem(key, server);
    }
    const set = Storage.prototype.setItem;
    window.__cacheAttempts = 0;
    Storage.prototype.setItem = function(name, value) {
      if (this === localStorage && name === key) window.__cacheAttempts++;
      return set.call(this, name, value);
    };
  }, { key, manifestKey, server, prepare });
  return writes;
}

const inspect = page => page.evaluate(key => {
  const bridge = window.footballScienceCentralState;
  return { native: window.__setPiecesNativeGet.call(localStorage, key)?.length ?? 0,
    available: JSON.parse(localStorage.getItem(key))?.payload?.length, source: bridge.getCachedValueInfo(key).source };
}, key);

test("an old 5.33 MiB confirmed Medical read is released, remains readable and is not re-created at restart", async ({ page }) => {
  const writes = await setup(page, true);
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  const expected = { native: 0, available: 2_800_000, source: "central-read-budget" };
  await expect.poll(() => inspect(page)).toEqual(expected);
  await page.reload();
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  expect(await inspect(page)).toEqual(expected);
  expect(await page.evaluate(() => window.__cacheAttempts)).toBe(0);
  expect(writes).toEqual([]);
});

test("an earlier Medical cache is retained when scope, edits, recovery, other windows or native bytes are uncertain", async ({ page }) => {
  await page.route("**/qa-medical-read", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Test</title>" }));
  await page.goto("/qa-medical-read");
  const results = await page.evaluate(async ({ key, manifestKey }) => {
    const { releaseMedicalReadCache } = await import("/src/core/medical-read-cache.mjs");
    const blocked = [];
    for (const reason of ["draft", "pendingCentralSync", "localWritePrepared", "newer", "foreign", "other tab",
      "replacement", "changed scope", "error", "malformed", "recovery", "unauthorized", "confirmed write failure"]) {
      const entry = { principalScope: reason === "foreign" ? "other" : "qa", serverRevision: reason === "newer" ? 15 : 14 };
      if (["pendingCentralSync", "localWritePrepared"].includes(reason)) entry[reason] = true;
      const manifest = { entries: { [key]: entry }, localSaveIssues: reason === "confirmed write failure" ? [
        { key, scope: "qa", medicalWrite: true, message: `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.` }
      ] : [] };
      if (reason === "error") Object.assign(manifest, { lastKey: key, lastError: "unknown" });
      let current = reason !== "unauthorized", native = "verified", removed = false;
      const win = { indexedDB: { databases: async () => reason === "draft" ? [{ name: "football-science-medical-drafts-v1" }] : [] },
        navigator: { locks: { request: async (_, __, fn) => fn(true) }, serviceWorker: { register: async () => ({
          active: { postMessage(_, [port]) {
            if (reason === "replacement") native = "edited";
            if (reason === "changed scope") current = false;
            port.postMessage({ exclusive: reason !== "other tab" });
          } },
        }) } } };
      await releaseMedicalReadCache({ win, key, scope: "qa", value: "verified", revision: 14, isCurrent: () => current,
        read: name => name === key ? native : name === manifestKey ? (reason === "malformed" ? "{}" : JSON.stringify(manifest))
          : reason === "recovery" ? "marked" : null,
        remove: () => { removed = true; }, useMemory: () => { removed = true; } });
      if (removed) blocked.push(reason);
    }
    return blocked;
  }, { key, manifestKey });
  expect(results).toEqual([]);
});
