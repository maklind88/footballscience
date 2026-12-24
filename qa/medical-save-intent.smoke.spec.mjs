import { test, expect } from "@playwright/test";
import { openMedicalReportSection } from "./helpers/medical-report-navigation.mjs";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const key = "football-medical-team-v1";
const day = "2026-10-23";
const player = { id: "qa-intent-player", name: "Synthetic Intent Player", position: "Forward",
  rosterType: "squad", countsInSquad: true, status: "available" };

function createServer() {
  return {
    revision: 10, writes: [], reads: [],
    entries: {
      [key]: JSON.stringify({ rosterVersion: "qa-intent", players: [{ ...player, name: "Earlier Squad Name" }],
        records: [], injuryPlans: [] }),
      "football-player-profiles-v1": JSON.stringify({ rosterVersion: "qa-intent", players: [player], removedPlayerIds: [] }),
      "football-schedule-v1": JSON.stringify({ events: [{ id: "qa-training", date: day, type: "training", title: "Training" }] }),
    },
  };
}

async function install(page, server, { denied = false, quota = false } = {}) {
  await page.clock.setFixedTime(new Date(`${day}T16:00:00Z`));
  await installSetPiecesCentralFixture(page);
  if (denied || quota) await page.addInitScript(({ key, denied }) => {
    const set = Storage.prototype.setItem, open = IDBFactory.prototype.open;
    Storage.prototype.setItem = function(name, value) {
      if (this === localStorage && name === key) throw new DOMException(
        `Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`, "QuotaExceededError");
      return set.call(this, name, value);
    };
    if (!denied) return;
    IDBFactory.prototype.open = function(name, ...args) {
      if (name === "football-science-medical-drafts-v1") throw new DOMException("Synthetic recovery denied", "SecurityError");
      return open.call(this, name, ...args);
    };
  }, { key, denied });
  // The real Medical UI/runtime and sync client run against synthetic HTTP only.
  await page.route("**/api/medical**", route => route.fulfill({ json: { ok: true, enabled: false, localDev: true } }));
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() === "GET") {
      const keys = new URL(route.request().url()).searchParams.get("keys")?.split(",") || Object.keys(server.entries);
      if (keys.includes(key)) server.reads.push(page);
      return route.fulfill({ json: { ok: true,
        entries: Object.fromEntries(keys.filter(k => k in server.entries).map(k => [k, server.entries[k]])),
        metadata: Object.fromEntries(keys.filter(k => k in server.entries).map(k => [k, { revision: server.revision }])),
        absentKeys: keys.filter(k => !(k in server.entries)),
      } });
    }
    const body = route.request().postDataJSON();
    if (body.key === key) {
      server.writes.push(body);
      if (denied) return route.fulfill({ status: 503, json: { ok: false } });
      if (quota) expect(body.medicalRetry).toMatchObject({
        id: expect.any(String), protocol: "medical-recovery-retry-v1", baseRevision: body.baseRevision,
      });
      if (body.baseRevision !== server.revision) return route.fulfill({ status: 409,
        json: { ok: false, currentRevision: server.revision } });
      server.entries[key] = body.value;
      server.revision++;
    }
    return route.fulfill({ json: { ok: true, key: body.key, value: body.value, medicalRetry: body.medicalRetry,
      metadata: { revision: server.revision } } });
  });
}

async function ready(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
  await page.getByRole("button", { name: "Medical", exact: true }).click();
  await expect(page.locator(`[data-medical-roster-row="${player.id}"]`)).toContainText(player.name);
}

async function expectNoMedicalIssue(page) {
  await expect.poll(() => page.evaluate(({ key, manifestKey }) => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    const entry = manifest.entries[key];
    return {
      pending: Boolean(entry?.pendingCentralSync || entry?.localWritePrepared),
      issues: (manifest.localSaveIssues || []).filter(issue => issue.key === key),
    };
  }, { key, manifestKey })).toEqual({ pending: false, issues: [] });
  await expect(page.locator("#dataSafetyStatus")).not.toHaveClass(/is-error/);
}

async function expectMedicalReceipt(page, server) {
  // Check the value the app reads before a refresh could repair a stale cache.
  await expect.poll(async () => {
    const saved = await page.evaluate(key => ({
      value: localStorage.getItem(key),
      revision: window.footballScienceCentralState.getStatus().metadata[key]?.revision,
    }), key);
    return saved.revision === server.revision && saved.value === server.entries[key];
  }).toBe(true);
  await expectNoMedicalIssue(page);
  await expect(page.getByRole("button", { name: "Open Recovery", exact: true })).toHaveCount(0);
}

async function refreshMedical(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key)).toBe(true);
}

test("a large verified Medical read stays out of localStorage during passive roster and participation updates", async ({ page }) => {
  const server = createServer();
  const baseline = JSON.stringify({ rosterVersion: "qa-intent", players: [{ ...player, photo: "x".repeat(2_800_000) }],
    records: [{ id: "qa-old", playerId: player.id, date: "2026-10-21", participation: 50,
      actualParticipation: "not-logged", createdAt: "2026-10-21T10:00:00Z" }], injuryPlans: [] });
  server.entries[key] = baseline;
  await install(page, server);
  await page.addInitScript(key => {
    localStorage.setItem("qa-reserve", "b".repeat(1_600_000));
    const set = Storage.prototype.setItem;
    window.__medicalWrites = [];
    Storage.prototype.setItem = function(name, value) {
      if (this === localStorage && name === key) window.__medicalWrites.push(value.length);
      return set.call(this, name, value);
    };
  }, key);
  await page.goto("/?workspace=home");
  await refreshMedical(page);
  const inspect = () => page.evaluate(key => ({
    source: window.footballScienceCentralState.getCachedValueInfo(key).source,
    nativeLength: window.__setPiecesNativeGet.call(localStorage, key)?.length ?? null, writes: window.__medicalWrites,
  }), key);
  const expected = { source: "central-read-budget", nativeLength: null, writes: [] };
  expect(await inspect()).toEqual(expected);
  await ready(page);
  expect(await inspect()).toEqual(expected);
  await page.reload();
  await ready(page);
  await refreshMedical(page);
  expect(await inspect()).toEqual(expected);
  await expectNoMedicalIssue(page);
  expect(server.writes).toEqual([]);
  expect(server.entries[key]).toBe(baseline);
});

test("Home and Medical do not save roster or historical changes when the Medical cache is full", async ({ page }) => {
  const server = createServer();
  const medicalOnly = { id: "qa-medical-only", name: "Synthetic Former Player", position: "Defender" };
  const baseline = JSON.stringify({ rosterVersion: "qa-intent", players: [player, medicalOnly],
    records: [{ id: "qa-old", playerId: medicalOnly.id, date: "2026-10-21", participation: 50,
      actualParticipation: "not-logged", createdAt: "2026-10-21T10:00:00Z" }], injuryPlans: [] });
  server.entries[key] = baseline;
  await install(page, server, { quota: true });
  await page.goto("/?workspace=home");
  await expect(page.locator(".home-coach-day")).toBeVisible();
  await refreshMedical(page);
  await expect.poll(() => page.evaluate(() => window.footballScienceCentralState.isMedicalCacheFull())).toBe(true);
  await expectNoMedicalIssue(page);
  await ready(page);
  await expectNoMedicalIssue(page);
  await page.reload(); await ready(page);
  await refreshMedical(page);
  await expectNoMedicalIssue(page);
  await expect(page.getByRole("button", { name: "Open Recovery", exact: true })).toHaveCount(0);
  expect(server.writes).toEqual([]);
  expect(server.entries[key]).toBe(baseline);
});

test("opening Medical with denied cache and recovery storage does not fabricate unsaved clinical work", async ({ page }) => {
  const server = createServer();
  await install(page, server, { denied: true });
  const dialogs = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  await page.goto("/?workspace=medical-team"); await ready(page);
  await openMedicalReportSection(page, "History");
  for (const tab of ["Reports", "Availability"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
  }
  await expect(page.getByRole("button", { name: "Open Recovery", exact: true })).toHaveCount(0);
  expect(server.writes).toEqual([]);
  await page.reload({ timeout: 10000 }); await ready(page);
  expect(dialogs).toEqual([]);
  expect(server.writes).toEqual([]);
});

async function verifyMedicalSaves({ page, browser, baseURL }, quota = false) {
  const server = createServer();
  await install(page, server, { quota });
  await page.goto("/?workspace=medical-team"); await ready(page);
  if (quota) await expect.poll(() => page.evaluate(() => window.footballScienceCentralState.isMedicalCacheFull())).toBe(true);
  expect(server.writes).toEqual([]);
  await page.locator(`[data-medical-quick-recommend="${player.id}"][data-medical-quick-participation="25"]`).click();
  await expect.poll(() => JSON.parse(server.entries[key]).records?.some(row => row.playerId === player.id && row.participation === 25)).toBe(true);
  if (quota) await expectMedicalReceipt(page, server);
  await page.locator(`[data-medical-roster-row="${player.id}"] .medical-roster-player-cell`).click();
  await page.locator('[data-medical-modal-tab="plan"]').click();
  const form = page.locator("#medicalInjuryPlanForm");
  await form.locator('[name="injuryType"]').fill("Synthetic test plan");
  await form.locator('[name="duration"]').fill("8");
  await form.locator("[data-plan-next]").click();
  await form.locator('[name="participation"]').selectOption("0");
  await form.locator("[data-plan-next]").click();
  await form.locator('button[type="submit"]').click();
  await expect.poll(() => JSON.parse(server.entries[key]).injuryPlans?.some(plan =>
    plan.playerId === player.id && plan.injuryType === "Synthetic test plan" && plan.participation === 0)).toBe(true);
  // A failed browser cache write must never create a replay marker for older bytes.
  if (quota) await expectMedicalReceipt(page, server);
  else await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1"))?.entries?.[key]?.pendingCentralSync, key)).toBe(false);
  expect(server.revision).toBeGreaterThan(10);
  const writesBeforeReload = server.writes.length;

  const verify = async target => {
    const value = await target.evaluate(async () => {
      const state = (await import("/src/modules/medical/medical-runtime-accessors.mjs")).ensureMedicalState();
      return { records: state.records, injuryPlans: state.injuryPlans };
    });
    expect(value.records).toEqual(expect.arrayContaining([expect.objectContaining({ playerId: player.id, participation: 25 })]));
    expect(value.injuryPlans).toEqual(expect.arrayContaining([expect.objectContaining({ playerId: player.id, injuryType: "Synthetic test plan", participation: 0 })]));
    if (quota) await expectNoMedicalIssue(target);
  };
  await page.reload(); await ready(page); await verify(page);
  const freshContext = await browser.newContext({ baseURL });
  try {
    const fresh = await freshContext.newPage();
    await install(fresh, server);
    await fresh.goto("/?workspace=medical-team"); await ready(fresh); await verify(fresh);
    expect(server.reads).toContain(fresh);
    if (quota) expect(server.writes).toHaveLength(writesBeforeReload);
  } finally { await freshContext.close(); }
}

test("a recommendation and Medical Plan are acknowledged and readable in a fresh independent session", async ({ page, browser, baseURL }) => {
  await verifyMedicalSaves({ page, browser, baseURL });
});

test("a full Medical cache accepts central receipts for recommendation and Medical Plan without stale replay", async ({ page, browser, baseURL }) => {
  await verifyMedicalSaves({ page, browser, baseURL }, true);
});
