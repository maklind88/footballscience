import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const medical = "football-medical-team-v1";
const squad = "football-player-profiles-v1";
const schedule = "football-schedule-v1";
const scouting = "football-scouting-v1";
const tasks = "football-dashboard-tasks-v1";
const keys = [squad, schedule, scouting, tasks];

async function serve(page) {
  await installSetPiecesCentralFixture(page);
  const server = { reads: [], writes: [], reject: false, absent: false, fail: false };
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      server.writes.push(body?.key || "batch");
      if (server.conflict && body?.key === squad) {
        server.base = body.metadata?.baseRevision;
        return route.fulfill({ status: 409, json: { ok: false, conflict: true, currentRevision: 12, reason: "Newer roster" } });
      }
      return route.fulfill({ json: { ok: true } });
    }
    const params = new URL(req.url()).searchParams;
    const requested = params.get("keys").split(",");
    if (requested.includes(medical)) {
      server.reads.push(params.get("homeMedical") || "full");
      if (params.has("homeMedical")) return route.fulfill({ json: {
        ok: true, entries: {}, metadata: {}, absentKeys: [], deniedKeys: [],
        homeMedical: { schema: "availability-v1", date: params.get("homeDate"), logged: 7, limited: 2 },
      } });
      if (server.reject) return route.fulfill({ json: {
        ok: true, entries: {}, metadata: {}, absentKeys: [], deniedKeys: [medical],
      } });
    }
    if (server.fail) return route.fulfill({ status: 503, json: { ok: false } });
    const payload = "x".repeat(152 * 1024);
    const records = {
      [medical]: { players: [], records: [], injuryPlans: [], rosterVersion: 1, payload },
      [squad]: { players: [], profiles: {}, payload },
      [schedule]: { days: {}, payload },
      [scouting]: { players: [], payload },
      [tasks]: { tasks: [], payload },
    };
    const present = requested.filter(key => records[key] && !server.absent);
    return route.fulfill({ json: { ok: true,
      entries: Object.fromEntries(present.map(k => [k, JSON.stringify(records[k])])),
      metadata: Object.fromEntries(present.map(k => [k, { revision: 11 }])),
      absentKeys: requested.filter(key => !present.includes(key)),
    } });
  });
  return server;
}

async function ready(page) {
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
}

test("Home reads only availability, prevents false saves, and resolves a full Medical read before opening", async ({ page }) => {
  const server = await serve(page);
  await ready(page);
  expect(server.reads).toEqual(["availability-v1"]);
  const deferred = await page.evaluate(async key => {
    const bridge = window.footballScienceCentralState;
    let blocked = 0;
    try { localStorage.setItem(key, "{}"); } catch { blocked++; }
    try { localStorage.removeItem(key); } catch { blocked++; }
    return { summary: bridge.getHomeMedical(), ready: bridge.isKeyHydrated(key), blocked,
      value: window.__setPiecesNativeGet.call(localStorage, key),
      canSync: (await bridge.syncKey(key, "{}")).ok,
      revision: bridge.getStatus().metadata[key]?.revision };
  }, medical);
  expect(deferred).toMatchObject({ summary: { logged: 7, limited: 2 }, ready: false, blocked: 2,
    value: null, canSync: false, revision: undefined });
  server.reject = true;
  expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), medical)).toBe(false);
  expect(await page.evaluate(key => window.footballScienceCentralState.isReadDeferred(key), medical)).toBe(true);
  server.reject = false;
  await page.locator('[data-open-workspace="medical-team"]').first().click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "medical-team");
  expect(await page.evaluate(key => {
    const bridge = window.footballScienceCentralState;
    return [bridge.getHomeMedical(), bridge.isKeyHydrated(key), bridge.getStatus().metadata[key]?.revision,
      JSON.parse(localStorage.getItem(key)).payload?.length, window.__setPiecesNativeGet.call(localStorage, key)];
  }, medical)).toEqual([null, true, 11, 152 * 1024, null]);
  expect(server.writes).not.toContain(medical);
});

test("verified Squad, Schedule, Scouting and Home reads stay out of disk snapshots and survive failed reads only", async ({ page }) => {
  const server = await serve(page);
  await ready(page);
  const inspect = () => page.evaluate(({ keys, manifestKey }) => {
    const bridge = window.footballScienceCentralState;
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    const snapshot = window.footballScienceDataSafety.createBackup("read-cache-check");
    return keys.map(key => [bridge.getCachedValueInfo(key).source,
      window.__setPiecesNativeGet.call(localStorage, key), Boolean(manifest.entries[key]?.pendingCentralSync),
      Object.hasOwn(snapshot.storage, key)]);
  }, { keys, manifestKey });
  const clean = keys.map(() => ["central-read-budget", null, false, false]);
  expect(await inspect()).toEqual(clean);
  const refresh = () => page.evaluate(keys => window.footballScienceCentralState.hydrate({ keys, fresh: true }), keys);
  server.fail = true;
  expect(await refresh()).toBe(false);
  expect(await inspect()).toEqual(clean);
  server.fail = false;
  server.absent = true;
  expect(await refresh()).toBe(true);
  expect(await inspect()).toEqual(keys.map(() => ["", null, false, false]));
  expect(server.writes.filter(key => keys.includes(key))).toEqual([]);
});

test("a local Medical recovery marker bypasses the Home shortcut", async ({ page }) => {
  const server = await serve(page);
  const marker = JSON.stringify({ generation: JSON.stringify(["", 0, "", ""]), readScope: "another-scope" });
  await page.addInitScript(({ key, marker }) => localStorage.setItem(key + ":medical-recovery", marker), { key: manifestKey, marker });
  await ready(page);
  expect(server.reads).toContain("full");
  expect(server.reads).not.toContain("availability-v1");
  expect(await page.evaluate(key => localStorage.getItem(key + ":medical-recovery"), manifestKey)).toBe(marker);
  expect(server.writes).not.toContain(medical);
});

test("a real edit from the memory-only Squad view remains recoverable through a conflict, force refresh and restart", async ({ page }) => {
  const server = await serve(page);
  server.conflict = true;
  await ready(page);
  const edited = await page.evaluate(key => {
    const roster = JSON.parse(localStorage.getItem(key));
    roster.players = [{ id: "test", name: "Test", coachNotes: "Unsent local change" }];
    const value = JSON.stringify(roster);
    localStorage.setItem(key, value);
    return value;
  }, squad);
  await expect.poll(() => server.base).toBe(11);
  const verify = () => page.evaluate(({ key, manifestKey, edited }) => {
    const entry = JSON.parse(localStorage.getItem(manifestKey)).entries[key];
    return [entry.pendingCentralSync, entry.pendingBaseRevision, localStorage.getItem(key) === edited,
      window.__setPiecesNativeGet.call(localStorage, key) === edited,
      window.footballScienceDataSafety.createBackup().storage[key] === edited];
  }, { key: squad, manifestKey, edited });
  expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ forceApply: true, keys: [key] }), squad)).toBe(true);
  expect(await verify()).toEqual([true, 11, true, true, true]);
  await page.reload();
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  expect(await verify()).toEqual([true, 11, true, true, true]);
});
