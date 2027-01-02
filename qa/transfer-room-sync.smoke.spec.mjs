import { expect } from "@playwright/test";
import { test } from "./helpers/live-browser-readonly.mjs";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const key = "football-transfer-room-v1";
const sessions = "football-session-planner-v3";
const stale = "Stale transfer-room data was not saved because the central state is already newer.";
test.use({ serviceWorkers: "block" });

test("Transfer Room retains a denied change across background reads and restart until access returns", async ({ page }) => {
  await page.route("**/api/**", route => route.fulfill({ json: { ok: true } }));
  const fixture = await installSetPiecesCentralFixture(page);
  const posts = [];
  let access = "edit", accept = false;
  const draft = JSON.stringify({ settings: { capBuffer: 42 } });
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      const hidden = access === "hidden";
      return route.fulfill({ json: fixture.withNews(request, {
        ok: true, entries: { [sessions]: '{"sessions":{}}', ...(!hidden && { [key]: "{}" }) },
        metadata: { [sessions]: { revision: 7, organizationId: "set-pieces-org" }, ...(!hidden && { [key]: { revision: 10 } }) },
        deniedKeys: hidden ? [key] : [], transferRoomRetry: access === "edit" ? "edit" : "none",
      }) });
    }
    const body = request.postDataJSON();
    if (body.key !== key) return route.fallback();
    posts.push({ value: body.value, baseRevision: body.baseRevision });
    if (!accept) return route.fulfill({ status: 403, json: { ok: false, reason: "You do not have edit access for transfer-room." } });
    return route.fulfill({ json: { ok: true, key, value: body.value, metadata: { revision: 11 } } });
  });
  const ready = () => page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isHydrated() && window.footballScienceDataSafety);
  const state = () => page.evaluate(({ key, manifestKey }) => ({
    entry: JSON.parse(localStorage.getItem(manifestKey)).entries[key],
    raw: window.__setPiecesNativeGet.call(localStorage, key),
  }), { key, manifestKey });
  const refresh = () => page.evaluate(() => window.footballScienceCentralState.hydrate({ fresh: true, background: true }));
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready();
  await page.evaluate(({ key, draft }) => localStorage.setItem(key, draft), { key, draft });
  await expect.poll(() => posts.length).toBe(1);
  await page.waitForFunction(() => window.footballScienceCentralState.getStatus().lastWriteError?.includes("edit access"));
  const retained = await state();
  expect(retained.raw).toBe(draft);
  expect(retained.entry).toMatchObject({ pendingCentralSync: true, pendingBaseRevision: 10 });
  for (access of ["hidden", "view"]) {
    expect(await refresh()).toBe(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await ready();
    expect(await refresh()).toBe(true);
    expect(await state()).toEqual(retained);
    expect(posts).toHaveLength(1);
  }
  access = "edit";
  accept = true;
  expect(await refresh()).toBe(true);
  await expect.poll(async () => (await state()).entry.pendingCentralSync).toBe(false);
  expect((await state()).entry.serverRevision).toBe(11);
  expect(posts).toEqual(Array(2).fill({ value: draft, baseRevision: 10 }));
});

test("Transfer Room holds a newer queued draft on denial while another module can save", async ({ page }) => {
  await page.route("**/api/**", route => route.fulfill({ json: { ok: true } }));
  const fixture = await installSetPiecesCentralFixture(page);
  const other = "football-schedule-v1";
  const first = JSON.stringify({ settings: { capBuffer: 10 } });
  const latest = JSON.stringify({ settings: { capBuffer: 20 } });
  const posts = [];
  let denyFirst, restored = false, otherRevision = 1, otherValue = "{}";
  const pending = new Promise(resolve => { denyFirst = resolve; });
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: fixture.withNews(request, {
      ok: true, entries: { [sessions]: '{"sessions":{}}', [key]: "{}", [other]: otherValue },
      metadata: { [sessions]: { revision: 7, organizationId: "set-pieces-org" },
        [key]: { revision: 10 }, [other]: { revision: otherRevision } },
      transferRoomRetry: !posts.length || restored ? "edit" : "none",
    }) });
    const body = request.postDataJSON();
    if (body.key === other) {
      otherValue = body.value;
      return route.fulfill({ json: { ok: true, key: other, value: otherValue, metadata: { revision: ++otherRevision } } });
    }
    if (body.key !== key) return route.fallback();
    posts.push([body.value, body.baseRevision]);
    if (posts.length === 1) await pending;
    if (!restored) return route.fulfill({ status: 403, json: { ok: false, reason: "Access denied" } });
    return route.fulfill({ json: { ok: true, key, value: body.value, metadata: { revision: 11 } } });
  });
  const ready = () => page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isHydrated() && window.footballScienceDataSafety);
  const stored = name => page.evaluate(({ name, manifestKey }) => ({
    raw: window.__setPiecesNativeGet.call(localStorage, name),
    entry: JSON.parse(localStorage.getItem(manifestKey)).entries[name],
  }), { name, manifestKey });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready();
  await page.evaluate(({ key, first }) => localStorage.setItem(key, first), { key, first });
  await expect.poll(() => posts.length).toBe(1);
  await page.evaluate(({ key, latest, other }) => {
    localStorage.setItem(key, latest);
    localStorage.setItem(other, '{"events":[]}');
  }, { key, latest, other });
  denyFirst();
  await expect.poll(async () => (await stored(other)).entry).toMatchObject({ serverRevision: 2, pendingCentralSync: false });
  expect(posts).toEqual([[first, 10]]);
  const retained = await stored(key);
  expect(retained).toMatchObject({ raw: latest, entry: { pendingCentralSync: true, pendingBaseRevision: 10 } });
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  expect(await stored(key)).toEqual(retained);
  expect(posts).toHaveLength(1);
  restored = true;
  expect(await page.evaluate(() => window.footballScienceCentralState.hydrate({ fresh: true }))).toBe(true);
  await expect.poll(async () => (await stored(key)).entry).toMatchObject({ pendingCentralSync: false, serverRevision: 11 });
  expect(posts).toEqual([[first, 10], [latest, 10]]);
});

for (const different of [false, true]) {
  test(`Transfer Room recovers a stale save with ${different ? "different plans" : "only navigation and server timestamp changes"}`, async ({ page }) => {
    await page.route("**/api/**", route => route.fulfill({ json: { ok: true } }));
    const fixture = await installSetPiecesCentralFixture(page);
    let plan = { settings: { capBuffer: 1 } };
    let revision = 10;
    const writes = [];
    await page.route("**/api/app-state**", async route => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: fixture.withNews(request, {
        ok: true, entries: { [key]: JSON.stringify(plan), [sessions]: '{"sessions":{}}' },
        metadata: { [key]: { revision }, [sessions]: { revision: 7, organizationId: "set-pieces-org" } },
      }) });
      const body = request.postDataJSON();
      if (body.key === "football-dashboard-news-seen-v1") return route.fallback();
      if (body.key !== key) return route.fulfill({ json: { ok: true, value: body.value, metadata: { revision: 1 } } });
      writes.push(body);
      return route.fulfill({ status: 409, json: { ok: false, reason: stale, currentRevision: revision } });
    });
    await page.addInitScript(sessions => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === sessions) throw new DOMException("Cache full", "QuotaExceededError");
        return original.call(this, key, value);
      };
    }, sessions);
    const ready = () => page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isHydrated() && window.footballScienceDataSafety);
    await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
    await ready();
    plan = await page.evaluate(async plan => (await import("/transfer-room-state.js")).cloneTransferRoomState(plan), plan);
    const local = { ...plan, activeTab: "squad", activeTargetProfileRecordId: "qa-target",
      updatedAt: "2026-12-10T08:09:00Z", settings: { ...plan.settings, capBuffer: 42 } };
    plan = { ...plan, updatedAt: "2026-12-10T08:10:00Z", settings: { ...plan.settings, capBuffer: different ? 99 : 42 } };
    revision++;
    await page.evaluate(({ key, local }) => localStorage.setItem(key, JSON.stringify(local)), { key, local });
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].baseRevision).toBe(10);
    const state = () => page.evaluate(({ key, manifestKey }) => ({
      entry: JSON.parse(localStorage.getItem(manifestKey)).entries[key],
      raw: window.__setPiecesNativeGet.call(localStorage, key),
      review: window.footballScienceCentralState.getTransferRoomReview(),
    }), { key, manifestKey });
    if (different) await expect.poll(async () => (await state()).review).toContain("settings");
    else await expect.poll(async () => (await state()).entry.pendingCentralSync).toBe(false);
    // A forced read as well as an ordinary page reopen must preserve real edits.
    const refresh = () => page.evaluate(() => window.footballScienceCentralState.hydrate({ fresh: true, forceApply: true }));
    expect(await refresh()).toBe(true);
    for (const reopen of [false, true]) {
      if (reopen) { await page.reload({ waitUntil: "domcontentloaded" }); await ready(); }
      const { entry, raw, review } = await state();
      expect(entry.pendingCentralSync).toBe(different);
      if (different) {
        expect(raw).toBe(JSON.stringify(local));
        expect(entry.pendingBaseRevision).toBe(10);
        expect(review).toContain("settings");
        await expect(page.locator("#dataSafetyStatus")).toHaveAttribute("title", /Transfer Room.*settings/);
      } else {
        expect(entry.serverRevision).toBe(11);
        expect(review).toBe("");
        await expect(page.locator("#dataSafetyStatus")).not.toHaveAttribute("title", /transfer.room|quota/i);
      }
    }
    expect(writes).toHaveLength(1);
  });
}
