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
  const fixture = await installSetPiecesCentralFixture(page);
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
      return route.fulfill({ json: fixture.withNews(route.request(), { ok: true,
        entries: Object.fromEntries(keys.filter(k => k in server.entries).map(k => [k, server.entries[k]])),
        metadata: Object.fromEntries(keys.filter(k => k in server.entries).map(k => [k, { revision: server.revision }])),
        absentKeys: keys.filter(k => !(k in server.entries)),
      }) });
    }
    const body = route.request().postDataJSON();
    if (body.key === "football-dashboard-news-seen-v1") return route.fallback();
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
      if (server.writes.length === 1) await server.beforeFirstReceipt?.();
    }
    return route.fulfill({ json: { ok: true, key: body.key, value: body.value, medicalRetry: body.medicalRetry,
      ...(body.key === key ? { revision: server.revision, merged: false } : {}),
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

for (const width of [1406, 820, 390]) {
  test(`A still-injured player can extend the same ended plan on a rest day at ${width}px`, async ({ page, baseURL }, testInfo) => {
    // The browser may use public application assets. Only the fixture may
    // handle API, authentication or mutation requests, including on reload.
    const origin = new URL(baseURL).origin;
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      return request.method() === "GET" && url.origin === origin && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width, height: 753 });
    const server = createServer();
    const players = [{ ...player, status: "injured" }, { ...player, id: "second", name: "Other player" },
      { ...player, id: "third", name: "No plan player", status: "injured" }];
    const plan = {
      id: "ended", playerId: player.id, injuryType: "Knee injury", bodyArea: "Right knee",
      startDate: "2026-09-01", endDate: "2026-10-12", duration: 6, durationUnit: "weeks",
      participation: 0, status: "unavailable", rtpPhase: "medical-restriction", createdAt: "2026-09-01T08:00:00Z",
      comment: "Private test note", clearance: { physio: true }, gates: { strength: "pass" },
      medicalBoard: { exercises: [{ id: "qa-1", title: "Test exercise", dose: "3 x 5" }] },
    };
    const injuryPlans = [plan, { ...plan, id: "old", injuryType: "Ankle injury", endDate: "2026-09-05" },
      { ...plan, id: "active", playerId: "second", endDate: "2026-11-01" },
      { ...plan, id: "archived", injuryType: "Archived injury", archivedAt: "2026-10-01T09:00:00Z" }];
    server.entries[key] = JSON.stringify({ rosterVersion: "qa-intent", selectedDate: day, players, records: [], injuryPlans });
    server.entries["football-player-profiles-v1"] = JSON.stringify({ rosterVersion: "qa-intent", players, removedPlayerIds: [] });
    await install(page, server);
    await page.goto("/?workspace=medical-team"); await ready(page);
    await page.locator("[data-medical-date-picker]").fill("2026-12-26");
    const cases = page.locator('[data-medical-ops-tab="cases"]');
    await cases.click();
    const list = page.locator(".medical-rtp-case-layout");
    const filter = list.getByRole("combobox", { name: "Case status" });
    await expect(filter.locator("option:checked")).toHaveText("All cases (3)");
    await expect(list.getByRole("button", { name: "Create plan for No plan player" })).toBeVisible();
    const row = list.locator('[data-no-plan]').filter({ hasText: player.name });
    await expect(row).toContainText("Ended 12 Oct 2026");
    await expect(list).not.toContainText("Archived injury");
    await expect.poll(() => list.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("cases.png"), fullPage: true });
    await filter.selectOption("past");
    await expect(list.locator(".medical-case-item:visible")).toHaveCount(2);
    await filter.selectOption("");
    await row.getByRole("button", { name: /Open profile/ }).click();
    const dialog = page.locator(".medical-player-dialog");
    await expect(dialog.locator('#medicalRecommendationForm [name="date"]')).toHaveValue("2026-12-26");
    await expect(dialog.locator("#medicalRecommendationForm button[type=submit]")).toBeDisabled();
    const choice = dialog.getByRole("combobox", { name: "Saved injury" });
    await expect(choice).toHaveValue("ended");
    await page.screenshot({ path: testInfo.outputPath("overview.png") });
    await choice.selectOption("old");
    await dialog.getByRole("button", { name: "Edit injury", exact: true }).click();
    const form = dialog.locator("#medicalInjuryPlanForm");
    await expect(form.locator('[name="planId"]')).toHaveValue("old");
    await expect(form.locator('[name="endDate"]')).toHaveValue("2026-09-05");
    await dialog.locator(".medical-modal-close").click();
    await row.getByRole("button", { name: /Edit injury/ }).click();
    await expect(form.locator('[name="planId"]')).toHaveValue("ended");
    const end = form.locator('[name="endDate"]');
    await expect(end).toHaveValue("2026-10-12");
    await end.fill("2026-08-31");
    await form.locator("[data-plan-next]").click();
    await expect(end).toBeVisible();
    await end.fill("2026-11-15");
    await expect(form.locator('[name="duration"]')).toHaveValue("76");
    await expect(form.locator('[name="durationUnit"]')).toHaveValue("days");
    await expect.poll(() => form.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("edit.png") });
    await form.locator("[data-plan-next]").click();
    await form.locator("[data-plan-next]").click();
    await expect(form.locator("#medicalPlanReview")).toContainText("15 Nov 2026");
    expect(server.writes).toEqual([]);
    if (width === 820) {
      // Complete the event log while the first document receipt is in flight.
      // The follow-up changes only sync metadata. Keep the strict revision check.
      let committed;
      const firstWrite = new Promise(resolve => { committed = resolve; });
      await page.route("**/api/medical**", async route => {
        if (route.request().method() === "POST") await firstWrite;
        return route.fallback();
      });
      server.beforeFirstReceipt = async () => {
        committed();
        await page.waitForFunction(key => JSON.parse(window.__setPiecesNativeGet.call(localStorage, key))
          .dataSafety?.lastDatabaseSyncStatus === "legacy", key);
      };
    }
    await form.getByRole("button", { name: "Update plan" }).click();
    const read = () => JSON.parse(server.entries[key]);
    await expect.poll(() => read().injuryPlans.find(p => p.id === "ended")?.endDate).toBe("2026-11-15");
    expect(read().injuryPlans).toHaveLength(4);
    expect(read().records).toHaveLength(0);
    expect(read().injuryPlans.find(p => p.id === "ended")).toMatchObject({
      playerId: player.id, startDate: plan.startDate, comment: plan.comment, participation: 0,
      clearance: plan.clearance, gates: plan.gates, medicalBoard: plan.medicalBoard,
    });
    // The event log may finish after the plan. Wait for both actual receipts
    // here. The interrupted-response case below reloads with a pending marker.
    await expect.poll(() => read().dataSafety?.lastDatabaseSyncStatus).toBe("legacy");
    await expectMedicalReceipt(page, server);
    if (width === 820) expect(server.writes.map(write => write.baseRevision)).toEqual([10, 11]);
    const writesBeforeReload = server.writes.length;
    await page.reload();
    await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "medical-team");
    await expect(cases).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator(".medical-case-item:visible").filter({ hasText: player.name })).toContainText("15 Nov 2026");
    await expect(row).toHaveCount(0);
    await page.locator('[data-medical-ops-tab="availability"]').click();
    await expect(page.locator(`[data-medical-roster-row="${player.id}"]`)).toContainText(player.name);
    expect(server.writes).toHaveLength(writesBeforeReload);
  });
}

test.describe("Scoped Medical recovery", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(async ({ page, baseURL }) => {
    // Never send identity, API requests or writes outside the test, even when
    // checking the public JS bundle against the synthetic server.
    const origin = new URL(baseURL).origin;
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      return request.method() === "GET" && url.origin === origin && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
  });

  test("Medical reload after a lost response verifies the same edit without reordering plans or posting again", async ({ page }) => {
    const server = createServer();
    await install(page, server);
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    let accepted;
    await page.route("**/api/app-state**", async route => {
      const request = route.request();
      if (request.method() !== "POST" || request.postDataJSON().key !== key || accepted) return route.fallback();
      accepted = request.postDataJSON();
      expect(accepted.baseRevision).toBe(server.revision);
      server.writes.push(accepted);
      server.entries[key] = accepted.value;
      server.revision++;
      await hold;
      await route.abort("failed");
    });
    await page.goto("/?workspace=medical-team");
    await ready(page);
    try {
      await page.evaluate(({ key, day }) => {
        const value = JSON.parse(localStorage.getItem(key));
        value.injuryPlans = ["2026-09-01", "2026-10-01"].map((startDate, index) => ({
          id: "unconfirmed-" + index, playerId: value.players[0].id, startDate, endDate: day, injuryType: "QA",
        }));
        localStorage.setItem(key, JSON.stringify(value));
      }, { key, day });
      await expect.poll(() => server.writes.length).toBe(1);
      const pending = () => page.evaluate(({ key, manifestKey }) =>
        JSON.parse(localStorage.getItem(manifestKey)).entries[key].pendingCentralSync, { key, manifestKey });
      expect(await pending()).toBe(true);
      await page.reload();
      await ready(page);
      await refreshMedical(page);
      await expect.poll(pending).toBe(false);
      await expectNoMedicalIssue(page);
      expect(server.writes).toHaveLength(1);
      expect(server.entries[key]).toBe(accepted.value);
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).injuryPlans.map(p => p.id), key))
        .toEqual(["unconfirmed-0", "unconfirmed-1"]);
    } finally {
      release();
    }
  });

  for (const phase of ["read", "write"]) {
    test(`Medical keeps a newer pending generation during a recovery ${phase}`, async ({ page }) => {
      const server = createServer();
      await install(page, server);
      await page.goto("/?workspace=medical-team");
      await ready(page);
      await refreshMedical(page);
      const body = JSON.parse(server.entries[key]);
      body.records.push({ id: "first", playerId: player.id, date: day, participation: 50, updatedAt: day + "T13:00:00Z" });
      // Simulate another tab. These native writes intentionally do not enqueue
      // work in this tab. Its receipt must never clear the other tab's marker.
      const stage = writes => page.evaluate(({ key, manifestKey, body, writes }) => {
        const manifest = JSON.parse(localStorage.getItem(manifestKey)) || { entries: {} };
        manifest.entries[key] = {
          ...manifest.entries[key], principalScope: window.footballScienceCentralState.getReadScope(),
          pendingBaseRevision: 10, serverRevision: 10, pendingCentralSync: true, localWritePrepared: false,
          writes, updatedAt: "2026-10-23T16:00:00Z", hash: "same-short-hash",
        };
        window.__setPiecesNativeSet.call(localStorage, key, JSON.stringify(body));
        window.__setPiecesNativeSet.call(localStorage, manifestKey, JSON.stringify(manifest));
      }, { key, manifestKey, body, writes });
      await stage(1);
      if (phase === "read") {
        server.entries[key] = JSON.stringify(body);
        server.revision++;
      }
      let replaced = false;
      await page.route("**/api/app-state**", async route => {
        const request = route.request();
        if (!replaced && (phase === "read"
          ? request.method() === "GET" && new URL(request.url()).searchParams.get("keys")?.split(",").includes(key)
          : request.method() === "POST" && request.postDataJSON().key === key)) {
          replaced = true;
          if (phase === "write") body.records[0].participation = 75;
          await stage(2);
        }
        await route.fallback();
      });
      await refreshMedical(page);
      expect(replaced).toBe(true);
      const result = await page.evaluate(({ key, manifestKey }) => ({
        entry: JSON.parse(localStorage.getItem(manifestKey)).entries[key],
        stored: JSON.parse(window.__setPiecesNativeGet.call(localStorage, key)),
      }), { key, manifestKey });
      expect(result.entry).toMatchObject({ pendingCentralSync: true, writes: 2, pendingBaseRevision: 10, serverRevision: 10 });
      expect(result.stored).toEqual(body);
      expect(server.writes).toHaveLength(phase === "read" ? 0 : 1);
      expect(JSON.parse(server.entries[key]).records[0].participation).toBe(50);
    });
  }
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
