import { test, expect } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

test.use({ serviceWorkers: "block" });
const key = "football-schedule-v1";
const manifest = "football-data-safety-v1";

// Actual Staff boot, permissions, storage hooks, read batches and sync queue.
// Only static resources from the selected build are permitted through the network.
async function start(page, baseURL, scenario) {
  const origin = new URL(baseURL).origin;
  if (scenario === "quota") await page.addInitScript(({ key, manifest }) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (window.__blockReceipt && name === manifest &&
          JSON.parse(value).entries[key]?.pendingCentralSync === false) {
        window.__rejectedReceipt = true;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return set.call(this, name, value);
    };
  }, { key, manifest });
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  const actor = server.actor.id;
  server.actor.app_metadata.role = "coach";
  await page.route("**/api/admin-users?me=1", route => route.fulfill({ json: {
    ok: true, user: { id: actor, role: "coach", status: "active", appMetadataRole: "coach",
      teamId: "team-ncc-first", clubId: "club-ncc" },
  } }));
  let value = JSON.stringify({ selectedDate: "2026-12-30", events: [] });
  const counts = { writes: 0, reads: 0, proofs: 0 };
  counts.signals = [];
  await page.route("**/api/support-reports?incidents=1", route => {
    const req = route.request();
    expect(req.method()).toBe("POST");
    const record = req.postDataJSON();
    if (record.source === "schedule") counts.signals.push(record);
    return route.fulfill({ json: { ok: true } });
  });
  let armed = false;
  await page.route("**/api/app-state**", async route => {
    const req = route.request(), params = new URL(req.url()).searchParams;
    const keys = params.get("keys")?.split(",") || [];
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      // Keep normal background writes in the isolated fixture. A synthetic 403
      // for every other module would itself raise an independent warning.
      if (body.key !== key) return route.fallback();
      expect(body.value).toContain("synthetic-event");
      counts.writes++;
      if (scenario === "denied") return route.fulfill({ status: 403, json: { reason: "confidential string" } });
      value = body.value;
      return route.abort("failed");
    }
    if (!keys.includes(key)) return route.fulfill({ json: { ok: true, entries: {}, metadata: {} } });
    counts.reads++;
    if (armed && !counts.writes && scenario === "read" && counts.scoped++ === 0)
      return route.fulfill({ status: 503, json: { ok: false } });
    if (counts.writes) {
      if (keys.length !== 1 || params.get("fresh") !== "1" || req.headers()["x-footballscience-fresh-state"] !== "1")
        return route.fulfill({ status: 400, json: { ok: false } });
      counts.proofs++;
      if (scenario === "quota") await page.evaluate(() => { window.__blockReceipt = true; });
      if (scenario === "concurrent") {
        await page.evaluate(({ key, manifest }) => {
          const state = JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifest));
          state.entries[key].writes++;
          window.__setPiecesNativeSet.call(localStorage, manifest, JSON.stringify(state));
        }, { key, manifest });
      }
    }
    return route.fulfill({ json: { ok: true, entries: { [key]: value }, absentKeys: [], deniedKeys: [],
      metadata: { [key]: { revision: counts.writes ? 8 : 7, updatedBy: actor, organizationId: "set-pieces-org",
        moduleId: "schedule" } } } });
  });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await page.waitForFunction(() => window.footballScienceCentralState.isHydrated());
  armed = true;
  counts.scoped = 0;
  return counts;
}

const snapshot = page => page.evaluate(({ key, manifest }) => {
  const record = JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifest)).entries[key];
  const status = window.footballScienceCentralState.getStatus();
  return { pending: record?.pendingCentralSync, revision: record?.serverRevision, writes: record?.writes,
    local: window.__setPiecesNativeGet.call(localStorage, key)?.includes("synthetic-event"),
    code: status.writeDiagnosis, failed: Boolean(status.lastWriteError) };
}, { key, manifest });

test("Staff only retries the interrupted scoped read, without a write", async ({ page, baseURL }) => {
  const counts = await start(page, baseURL, "read");
  const result = await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
  expect(result).toBe(true);
  expect(counts).toMatchObject({ scoped: 2, writes: 0 });
  await expect.poll(() => counts.signals).toEqual([{
    eventId: expect.any(String), source: "schedule", diagnosis: "busy", status: "recovered", recovery: "read-retry",
  }]);
});

for (const scenario of ["lost", "concurrent", "denied", "quota"]) {
  test("Staff validates a missing Schedule response without resubmission · " + scenario, async ({ page, baseURL }) => {
    const counts = await start(page, baseURL, scenario);
    const before = await page.evaluate(async ({ key, manifest }) => {
      const state = (await import("/src/core/platform-runtime-accessors.mjs")).readScheduleState();
      state.events = [{ id: "synthetic-event", date: "2026-12-30", time: "10:00", title: "Synthetic", type: "training" }];
      localStorage.setItem(key, JSON.stringify(state));
      const entry = JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifest)).entries[key];
      return { generation: entry.writes, revision: entry.serverRevision, base: entry.pendingBaseRevision };
    }, { key, manifest });
    await expect.poll(() => counts.writes).toBe(1);
    expect(before.base).toBe(7);
    if (scenario === "lost") {
      await expect.poll(() => snapshot(page)).toMatchObject({ pending: false, revision: 8, local: true, failed: false });
    } else {
      await expect.poll(() => snapshot(page)).toMatchObject({ pending: true, local: true, failed: true,
        writes: before.generation + (scenario === "concurrent" ? 1 : 0),
        code: scenario === "concurrent" ? "network" : scenario });
      if (scenario === "quota") {
        expect(await page.evaluate(() => window.__rejectedReceipt)).toBe(true);
        expect((await snapshot(page)).revision).toBe(before.revision);
        await expect(page.locator("#platformSaveWarning")).toContainText("Local storage is full");
        await expect.poll(() => counts.signals).toEqual([{
          eventId: expect.any(String), source: "schedule", diagnosis: "quota", status: "attention",
        }]);
        // A queued ready event can retry the local receipt but never POST it again.
        await page.evaluate(() => {
          window.__rejectedReceipt = false;
          window.dispatchEvent(new CustomEvent("footballscience:central-state-ready"));
        });
        await expect.poll(async () => counts.writes > 1 ? "replayed" :
          await page.evaluate(() => window.__rejectedReceipt)).toBe(true);
        expect(await snapshot(page)).toMatchObject({ pending: true, local: true, code: "quota" });
        await page.evaluate(() => {
          window.__blockReceipt = false;
          window.dispatchEvent(new CustomEvent("footballscience:central-state-ready"));
        });
        await expect.poll(() => snapshot(page)).toMatchObject({
          pending: false, local: true, revision: 8, writes: before.generation, failed: false,
        });
      }
      if (scenario === "denied") {
        const warning = page.locator("#platformSaveWarning");
        await expect(warning).toContainText("Access denied");
        await expect(warning).not.toContainText("confidential");
        // Let the queued 120 ms manifest retry from startup run if it exists.
        await page.waitForTimeout(375);
      }
    }
    expect(counts).toMatchObject({ proofs: scenario === "denied" ? 0 : 1, writes: 1 });
    const recovery = { lost: "receipt", quota: "local-receipt" }[scenario];
    await expect.poll(() => counts.signals.at(-1)).toEqual({
      eventId: counts.signals[0]?.eventId || expect.any(String), source: "schedule",
      diagnosis: ["denied", "quota"].includes(scenario) ? scenario : "network",
      status: recovery ? "recovered" : "attention", ...(recovery && { recovery }),
    });
    expect(counts.signals).toHaveLength(scenario === "quota" ? 2 : 1);
    expect(new Set(counts.signals.map(signal => signal.eventId)).size).toBe(1);
  });
}
