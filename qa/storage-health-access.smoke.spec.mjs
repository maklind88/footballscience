import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

test.use({ serviceWorkers: "block" });

async function start(page, baseURL, role, { verified = true, workspace = "settings", assignedRole = role } = {}) {
  const origin = new URL(baseURL).origin;
  // Only the UI assets come from the host. All identity, storage and failure data are synthetic.
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  server.actor.app_metadata.role = role;
  await page.route("**/api/admin-users?me=1", route => route.fulfill(verified
    ? { json: { ok: true, canPreviewWorkspaces: role === "admin" && workspace === "performance-room",
      user: { id: server.actor.id, role, status: "active", appMetadataRole: assignedRole,
      teamId: "team-ncc-first", clubId: "club-ncc" } } }
    : { status: 503, json: { ok: false } }));
  await page.addInitScript(() => {
    Object.defineProperty(Object.getPrototypeOf(navigator.storage), "estimate", {
      value: async () => ({ usage: 98 * 2 ** 30, quota: 100 * 2 ** 30 }),
    });
  });
  await page.goto("/?workspace=" + workspace, { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspace);
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser().role)).toBe(role);
  return server;
}

async function denied(page) {
  const trigger = page.locator('#settingsWorkspace [data-settings-action="storage"]');
  await expect(trigger).toBeHidden();
  await expect(page.locator("#dataSafetyHealthButton")).toBeDisabled();
  await expect(page.locator("#profileStorageButton")).toBeDisabled();
  await page.locator("#profileMenuButton").click();
  await expect(page.locator("#profileMenu")).toBeVisible();
  await expect(page.locator("#dataSafetyStatus")).toBeHidden();
  await expect(page.locator("#profileStorageButton")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.evaluate(async () => {
    for (const selector of ["#dataSafetyHealthButton", '[data-settings-action="storage"]', "#profileStorageButton"]) {
      document.querySelector(selector)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
    const { openStorageHealth } = await import("/src/core/storage-health-dialog.mjs");
    await openStorageHealth({ documentRef: document, getScope: () => "not-an-authority", storage: localStorage, indexedDB });
    let accessed = false;
    window.footballScienceCentralState.exportLibraryRecovery = () => { accessed = true; };
    await window.footballScienceDataSafety.exportBackup();
    await window.footballScienceDataSafety.importBackupFile({ text() { accessed = true; return "null"; } });
    if (accessed) throw new Error("Manual backup started without verified access");
  });
  await expect(page.locator("#profileBackupOptions")).toBeHidden();
  await expect(page.locator("dialog[data-storage-health]")).toHaveCount(0);
  await expect(page.locator("[data-storage-warning], [data-storage-note]")).toHaveCount(0);
}

for (const role of ["coach", "club-admin", "analyst", "performance", "scout", "medical"]) {
  test(role + " sees no storage controls or routine status", async ({ page, baseURL }) => {
    await start(page, baseURL, role);
    await denied(page);
    await expect(page.locator("#platformSaveWarning")).toBeHidden();
  });
}

test("an unverified admin session and local directory selection cannot grant access", async ({ page, baseURL }) => {
  await start(page, baseURL, "admin", { verified: false });
  await denied(page);
});

test("a profile label alone cannot grant admin rights", async ({ page, baseURL }) => {
  await start(page, baseURL, "admin", { assignedRole: "" });
  await denied(page);
});

test("switching team invalidates the grant even when the directory shows another team admin", async ({ page, baseURL }) => {
  await start(page, baseURL, "team-admin");
  await expect(page.locator('[data-settings-action="storage"]')).toBeVisible();
  await page.evaluate(() => {
    const auth = window.platformAuthStore, user = auth.getCurrentUser();
    auth.writeUsers([{ ...user, teamId: "second-team" }]);
    auth.setCurrentUser(user.id);
  });
  await denied(page);
});

for (const role of ["team-admin", "admin"]) {
  test(role + " has Settings access until a role change, including before the forecast monitor starts", async ({ page, baseURL }) => {
    await start(page, baseURL, role);
    const trigger = page.locator('[data-settings-action="storage"]');
    await trigger.click();
    const dialog = page.locator("dialog[data-storage-health]");
    await expect(dialog.locator("[data-storage-forecast]")).toHaveAttribute("data-level", "critical");
    await expect(page.locator("[data-storage-warning]")).toHaveCount(1);
    await expect(dialog.getByText("Review saved browser copies")).toHaveCount(role === "admin" ? 1 : 0);
    await page.evaluate(() => {
      const auth = window.platformAuthStore, user = auth.getCurrentUser();
      const stale = document.querySelector("[data-storage-warning] button");
      auth.writeUsers([{ ...user, role: "coach" }]);
      auth.setCurrentUser(user.id);
      stale.click();
    });
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeHidden();
    await expect(page.locator("[data-storage-warning], [data-storage-note], [data-storage-level]")).toHaveCount(0);
    await denied(page);
  });
}

async function expectWarningActions(warning, review = false) {
  const names = ["Dismiss warning", "Send to support"];
  if (review) names.push("Review changes");
  await expect(warning.locator("a, input, textarea, [data-settings-action], [aria-controls='profileBackupOptions']")).toHaveCount(0);
  await expect(warning.locator("button")).toHaveCount(names.length);
  for (const name of names) await expect(warning.getByRole("button", { name, exact: true })).toBeVisible();
}

test("a staff account gets only a safe warning for failed saves and sync, and none after recovery", async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, baseURL, "coach");
  const warning = page.locator("#platformSaveWarning");
  await expect(warning).toBeHidden();
  await page.evaluate(() => {
    const bridge = window.footballScienceCentralState;
    const original = bridge.getStatus;
    bridge.getStatus = () => ({ ...original(), lastWriteError: window.qaSyncError });
    window.qaSyncError = "private details: open Storage health";
    window.footballScienceDataSafety.refreshStatus();
  });
  await expect(warning).toBeInViewport({ ratio: 1 });
  await expect(warning).toContainText("Sync failed");
  await expect(warning).not.toContainText(/private|storage/i);
  await expectWarningActions(warning);
  await expect(page.locator("#dataSafetyStatus")).not.toHaveAttribute("title", /private|storage/i);
  const toggle = page.locator("#platformSaveWarningToggle");
  await warning.getByRole("button", { name: "Dismiss warning" }).click();
  await expect(warning).toBeHidden();
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => { window.qaSyncError = ""; window.footballScienceDataSafety.refreshStatus(); });
  await expect(toggle).toBeHidden();
  await expect(warning).toBeHidden();
  await page.evaluate(() => { window.qaSyncError = "new issue"; window.footballScienceDataSafety.refreshStatus(); });
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Dismiss warning" }).press("Escape");
  await expect(toggle).toBeFocused();
  await toggle.press("Enter");
  await expect(warning.getByRole("button", { name: "Dismiss warning" })).toBeFocused();
  await page.evaluate(() => { window.qaSyncError = ""; window.footballScienceDataSafety.refreshStatus(); });
  await page.evaluate(() => window.footballScienceDataSafety.reportSaveIssue("football-schedule-v1", "private draft"));
  await expect(warning).toContainText("Could not save");
  await expect(warning).not.toContainText(/private|storage/i);
  const rail = await page.locator("#hubSidebar").boundingBox();
  const bounds = await warning.boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(rail.y);
  await page.screenshot({ path: info.outputPath("save-warning.png") });
  await warning.getByRole("button", { name: "Dismiss warning" }).click();
  await expect(toggle).toBeVisible();
  await page.evaluate(() => window.platformAuthStore.clearCurrentUser());
  await expect(warning).toHaveText("");
  await expect(toggle).toHaveAttribute("hidden", "");
});

test("Schedule can dismiss a sync warning, send a private support report and see a new failure", async ({ page, baseURL }, info) => {
  await page.clock.install();
  await start(page, baseURL, "coach", { workspace: "schedule" });
  const requests = [];
  const incidents = [];
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("**/api/support-reports**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const entry = {
      method: request.method(), path: url.pathname + url.search,
      authenticated: request.headers().authorization === "Bearer qa-set-pieces-token-set-pieces-coach",
      body: request.postDataJSON(),
    };
    if (url.search === "?incidents=1") {
      incidents.push(entry);
      return route.fulfill({ json: { ok: true } });
    }
    requests.push(entry);
    if (requests.length === 1) {
      await hold;
      return route.abort();
    }
    if (requests.length === 2) return route.fulfill({ json: { ok: true } }); // Missing receipt.
    const id = (requests.length === 3 ? "abcd1234" : "efab9876").repeat(8);
    const report = { id, issues: request.postDataJSON().issues, createdAt: new Date().toISOString() };
    return route.fulfill({ json: { ok: true, report } });
  });
  await page.evaluate(() => {
    const bridge = window.footballScienceCentralState;
    const original = bridge.getStatus;
    bridge.getStatus = () => ({ ...original(), lastWriteError: window.qaSyncError });
    window.qaSyncError = "private details: sample@example.test";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async () => { window.qaUsedClipboard = true; },
    } });
    window.footballScienceDataSafety.refreshStatus();
  });
  await page.clock.runFor(220);
  const warning = page.locator("#platformSaveWarning");
  const toggle = page.locator("#platformSaveWarningToggle");
  const dismiss = warning.getByRole("button", { name: "Dismiss warning" });
  const send = warning.getByRole("button", { name: "Send to support", exact: true });
  const sent = warning.getByRole("button", { name: "Sent to support", exact: true });
  await expectWarningActions(warning);
  await expect(warning).toContainText(/support/i);
  await warning.screenshot({ path: info.outputPath("sync-warning.png") });
  expect(requests).toHaveLength(0);
  expect(incidents).toHaveLength(0);
  await send.evaluate(button => { button.click(); button.click(); });
  await expect.poll(() => requests.length).toBe(1);
  await expect(warning.locator("button:disabled")).toHaveCount(1);
  await expect(sent).toHaveCount(0);
  expect(requests[0]).toEqual({
    method: "POST", path: "/api/support-reports", authenticated: true,
    body: { requestId: expect.stringMatching(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i), issues: ["sync"] },
  });
  release();
  await expect(send).toBeEnabled();
  await expect(warning.locator(".save-warning-feedback")).not.toBeEmpty();
  await send.click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(send).toBeEnabled();
  await expect(sent).toHaveCount(0);
  await send.click();
  await expect(sent).toBeDisabled();
  await expect(warning).toContainText("ABCD1234");
  expect(requests).toEqual([requests[0], requests[0], requests[0]]);
  await dismiss.click();
  await page.evaluate(() => {
    window.qaSyncError = "another private detail";
    window.footballScienceDataSafety.refreshStatus();
  });
  await page.clock.runFor(220);
  await expect(warning).toBeHidden();
  await expect(toggle).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#homeNotifications")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("sync-minimized.png") });
  await page.getByRole("combobox", { name: "Schedule view" }).selectOption("week");
  await expect(page.locator("#scheduleWeek")).toBeVisible();
  await toggle.click();
  await expect(warning).toContainText("Sync failed");
  await expect(sent).toBeDisabled();
  await expect(warning).toContainText("ABCD1234");
  await expect(warning.locator("textarea")).toHaveCount(0);
  expect(await page.evaluate(() => window.qaUsedClipboard)).toBeFalsy();
  await expect(warning).toBeInViewport({ ratio: 1 });
  await dismiss.click();
  await expect(warning).toBeHidden();
  await page.evaluate(() => window.footballScienceDataSafety.reportSaveIssue("football-schedule-v1", "private draft"));
  await page.clock.runFor(220);
  await expect.poll(() => incidents).toEqual([{
    method: "POST", path: "/api/support-reports?incidents=1", authenticated: true,
    body: { eventId: expect.any(String), source: "schedule", diagnosis: "unverified", status: "attention" },
  }]);
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/sav/i);
  await expect(warning).not.toContainText(/private|draft|ABCD1234/);
  await expect(send).toBeEnabled();
  expect(requests).toHaveLength(3);
  await send.click();
  await expect(sent).toBeDisabled();
  await expect(warning).toContainText("EFAB9876");
  expect(requests).toHaveLength(4);
  expect(incidents).toHaveLength(1);
  expect(requests[3].body).toEqual({ requestId: expect.any(String), issues: ["save", "sync"] });
  expect(requests[3].body.requestId).not.toBe(requests[0].body.requestId);
  await expect(page.locator("#scheduleWeek")).toBeVisible();
});

for (const workspace of ["home", "performance-room"]) {
test(`a retained library conflict is identified outside Sessions without replay or a false save in ${workspace}`, async ({ page, baseURL }) => {
  // Preview permission and access to the private storage tools are independent.
  const performance = workspace === "performance-room";
  const roomWrites = [];
  page.on("request", request => {
    if (request.method() !== "GET" && new URL(request.url()).pathname === "/api/performance-load-plan") roomWrites.push(request.method());
  });
  const fixture = await start(page, baseURL, performance ? "admin" : "coach", { workspace, assignedRole: performance ? "" : "coach" });
  const incidents = [];
  await page.route("**/api/support-reports?incidents=1", route => {
    if (route.request().method() !== "POST") return route.fallback();
    const event = route.request().postDataJSON();
    if (event.source === "exercise-library" && event.diagnosis === "conflict") incidents.push(event);
    return route.fulfill({ json: { ok: true } });
  });
  if (performance) await expect(page.locator("#performanceWorkspace")).toBeVisible();
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  const key = "football-session-exercise-library-v1";
  const version = title => JSON.stringify([{ id: "example", title }]);
  let value = version("initial"), revision = 5, attempts = 0;
  let deniedRead = false, freshReads = 0;
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      if (request.headers()["x-footballscience-fresh-state"] === "1") freshReads++;
      if (deniedRead) return route.fulfill({ json: { ok: true, entries: {}, deniedKeys: [key] } });
      return route.fulfill({ json: fixture.withNews(request, { ok: true, entries: { [key]: value }, metadata: { [key]: { revision } } }) });
    }
    if (request.postDataJSON().key !== key) return route.fallback();
    attempts++;
    return route.fulfill({ status: 409, json: { ok: false, reason: "private conflict detail", currentRevision: revision, conflicts: ["example"] } });
  });
  const refresh = () => page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
  await refresh();
  value = version("team"); revision++;
  const result = await page.evaluate(([key, before, after]) =>
    window.footballScienceCentralState.saveLibrary(key, before, after), [key, version("initial"), version("local")]);
  expect(result).toMatchObject({ conflict: true, locallySaved: true, centrallySaved: false });
  const repeated = await page.evaluate(([key, before, after]) =>
    window.footballScienceCentralState.saveLibrary(key, before, after), [key, version("initial"), version("local")]);
  expect(repeated).toMatchObject({ saved: false, conflict: true, locallySaved: true, centrallySaved: false });
  const warning = page.locator("#platformSaveWarning");
  await expect(warning).toContainText("Exercise Library");
  for (let i = 0; i < 3; i++) await refresh();
  await page.evaluate(async () => {
    await window.footballScienceCentralState.syncKey("football-schedule-v1", "[]");
    window.footballScienceDataSafety.refreshStatus();
  });
  await expect(warning).toContainText("Exercise Library");
  await expect(warning).not.toContainText(/private|example|storage health/i);
  const read = () => page.evaluate(async key => {
    const bridge = window.footballScienceCentralState;
    const rows = (await bridge.exportLibraryRecovery()).pending;
    return { pending: rows.length, local: rows[0]?.change.records[0].after.title, team: JSON.parse(bridge.getLibrarySaveState(key).value)[0].title };
  }, key);
  expect(await read()).toEqual({ pending: 1, local: "local", team: "team" });
  await expect.poll(() => incidents.length).toBe(1);
  const first = incidents[0];
  expect(first).toEqual({ source: "exercise-library", diagnosis: "conflict", eventId: expect.any(String), status: "attention", evidence: "record-409" });
  expect(first.eventId).not.toBe(await page.evaluate(async () =>
    (await window.footballScienceCentralState.exportLibraryRecovery()).pending[0].change.id));
  if (!performance) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(page);
    await refresh();
    await expect(warning).toContainText("Exercise Library");
    expect(incidents).toEqual([first]);
    expect(await read()).toEqual({ pending: 1, local: "local", team: "team" });
  }
  const review = warning.getByRole("button", { name: "Review changes" });
  const dialog = page.getByRole("dialog", { name: "Exercise Library", exact: true });
  const compare = dialog.getByRole("button", { name: "Keep team version" });
  const archive = dialog.getByRole("button", { name: "Archive local edit" });
  const close = dialog.getByRole("button", { name: "Close" });
  const otherFailure = async active => page.evaluate(active => {
    const bridge = window.footballScienceCentralState;
    window.originalStatus ||= bridge.getStatus;
    bridge.getStatus = () => ({ ...window.originalStatus(), lastWriteError: active ? "private separate failure" : "" });
    window.footballScienceDataSafety.refreshStatus();
  }, active);
  await otherFailure(true);
  await expect(warning).toContainText("Sync failed");
  await expect(warning).not.toContainText("private");
  await expectWarningActions(warning, true);
  await warning.getByRole("button", { name: "Dismiss warning" }).click();
  await expect(warning).toBeHidden();
  await page.locator("#platformSaveWarningToggle").click();
  await expect(review).toBeVisible();
  expect(await read()).toEqual({ pending: 1, local: "local", team: "team" });
  expect(attempts).toBe(1);
  const firstReads = freshReads;
  await review.click();
  await expect(dialog).toContainText("On this device · local");
  await expect(dialog).toContainText("Team · team");
  await expect(dialog.locator("input,pre")).toHaveCount(0);
  await expect(dialog.getByText(/Use my retained version/)).toHaveCount(0);
  expect(freshReads).toBeGreaterThan(firstReads);
  await compare.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await close.click();
  expect(await read()).toEqual({ pending: 1, local: "local", team: "team" });
  if (!performance) {
    await page.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      let archived = 0;
      IDBObjectStore.prototype.add = function(...args) {
        if (this.name === "recovery" && args[0]?.reason === "explicit-library-review" && ++archived === 2) {
          IDBObjectStore.prototype.add = add;
          this.transaction.abort();
          return;
        }
        return add.apply(this, args);
      };
    });
    // Simulate a second copy left by a version without repeat protection.
    await page.evaluate(async () => {
      const { createLibrarySaveStore } = await import("/src/modules/exercise-library/library-save-store.mjs");
      const store = createLibrarySaveStore();
      const [row] = await store.list(window.footballScienceCentralState.getReadScope());
      await store.putPending({ ...row, change: { ...row.change, id: "legacy-copy" } });
      await store.close();
    });
    await refresh();
    await review.click();
    await expect(dialog).toContainText("2 identical local copies");
    await compare.click();
    await archive.click();
    await expect(dialog).toContainText("Could not confirm the local archive");
    expect(await read()).toEqual({ pending: 2, local: "local", team: "team" });
    expect(await page.evaluate(async () => (await window.footballScienceCentralState.exportLibraryRecovery()).recovery
      .filter(row => row.reason === "explicit-library-review").length)).toBe(0);
    await close.click();
  }
  if (performance) {
    await page.locator("#profileMenuButton").click();
    await page.getByRole("menuitem", { name: "Review Exercise Library" }).click();
    await compare.click();
    value = version("newer"); revision++;
    await archive.click();
    await expect(dialog).toContainText("Reopen the review");
    await close.click();
    expect((await read()).pending).toBe(1);
    deniedRead = true;
    await review.click();
    await expect(dialog).toContainText("Could not verify");
    await expect(dialog).not.toContainText("On this device");
    await expect(compare).toHaveCount(0);
    await close.click();
    deniedRead = false;
    await refresh();
  }
  await review.click();
  await compare.click();
  const beforeConfirm = freshReads;
  expect(incidents).toEqual([first]);
  await archive.click();
  await expect(dialog).toContainText("archived on this device");
  await expect.poll(() => incidents.filter(event => event.eventId === first.eventId && event.status === "resolved")).toEqual([
    { eventId: first.eventId, source: first.source, diagnosis: first.diagnosis, status: "resolved" },
  ]);
  expect(freshReads).toBeGreaterThan(beforeConfirm);
  await close.click();
  await expect(warning).not.toContainText("Exercise Library");
  await expect(warning).toContainText("Sync failed");
  await expectWarningActions(warning);
  await expect(page.locator("#profileLibraryReview")).toBeHidden();
  await otherFailure(false);
  await expect(warning).toBeHidden();
  expect(await read()).toMatchObject({ pending: 0, team: performance ? "newer" : "team" });
  expect(await page.evaluate(async () => (await window.footballScienceCentralState.exportLibraryRecovery()).recovery
    .filter(row => row.reason === "explicit-library-review").map(row => row.change.records[0].after.title))).toEqual(performance ? ["local"] : ["local", "local"]);
  if (!performance) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(page);
    expect(await page.evaluate(async () => (await window.footballScienceCentralState.exportLibraryRecovery()).recovery
      .filter(row => row.reason === "explicit-library-review").map(row => row.change.records[0].after.title))).toEqual(["local", "local"]);
  }
  await refresh();
  await expect(warning).toBeHidden();
  expect(attempts).toBe(1);
  expect(roomWrites).toEqual([]);
  await page.evaluate(() => window.platformAuthStore.clearCurrentUser());
  await expect(warning).toHaveText("");
});
}

async function ordinaryExerciseEdits(page) {
  return page.evaluate(async () => {
    const { createExerciseLibraryStateAdapter } = await import("/src/modules/exercise-library/exercise-library-state.mjs");
    const { createSessionPlannerBlockHelpers } = await import("/src/modules/session-planner/session-planner-block-helpers.mjs");
    const normalizeTacticalFrames = frames => frames ?? [];
    const adapter = (actor, second) => createExerciseLibraryStateAdapter({
      ...createSessionPlannerBlockHelpers({ normalizeTacticalFrames }), normalizeTacticalFrames,
      getUserId: () => actor, getNow: () => new Date(Date.UTC(2026, 11, 31, 10, 0, second)).toISOString(),
      createStableId: prefix => prefix + actor,
    });
    const base = adapter("initial", 0).createExercise({ id: "fixture", title: "Original", minutes: 10 });
    const changed = (actor, second, patch) => ({ ...base, ...patch, updatedBy: actor,
      updatedAt: new Date(Date.UTC(2026, 11, 31, 10, 0, second)).toISOString(),
      versions: adapter(actor, second).appendVersion(base, "Edited") });
    return [base, changed("first", 1, { title: "Renamed" }), changed("second", 2, { objective: "Updated" })]
      .map(row => JSON.stringify([row]));
  });
}

test("Exercise Library opens six retained conflicts without new reports and archives only explicitly selected copies", async ({ page, baseURL }) => {
  await start(page, baseURL, "coach", { workspace: "home" });
  const key = "football-session-exercise-library-v1";
  const [base, mine] = (await ordinaryExerciseEdits(page)).map(text => JSON.parse(text)[0]);
  const events = [], writes = [];
  const value = JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ ...base, id: "drill-" + i, title: "Team " + i })));
  await page.route("**/api/support-reports?incidents=1", route => {
    if (route.request().method() !== "POST") return route.fallback();
    const event = route.request().postDataJSON();
    if (event.source === "exercise-library") events.push(event);
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/app-state**", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: {
      ok: true, entries: { [key]: value }, metadata: { [key]: { revision: 6 } },
    } });
    if (route.request().postDataJSON().key !== key) return route.fallback();
    writes.push("unexpected library write");
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  const originals = await page.evaluate(async ({ key, base, mine }) => {
    const { createLibrarySaveStore } = await import("/src/modules/exercise-library/library-save-store.mjs");
    const { createLibraryChange } = await import("/src/modules/exercise-library/library-save-protocol.mjs");
    const store = createLibrarySaveStore(), scope = window.footballScienceCentralState.getReadScope();
    for (let i = 0; i < 7; i++) {
      const id = "drill-" + (i % 6), after = { ...mine, id };
      if (i === 6) {
        after.updatedAt = "2026-12-31T10:00:06.000Z";
        after.versions = [{ ...mine.versions[0], id: "another-snapshot", createdAt: after.updatedAt }];
      }
      const change = createLibraryChange(key, [{ ...base, id }], [after], crypto.randomUUID());
      await store.putPending({ key, scope, change, baseRevision: 5, createdAt: Date.now() });
    }
    const originals = (await store.list(scope)).map(row => row.change);
    await store.close();
    return originals;
  }, { key, base, mine });
  const snapshot = () => page.evaluate(async () => {
    const { pending, recovery } = await window.footballScienceCentralState.exportLibraryRecovery();
    // The export is in IndexedDB key order. Compare against the journal's insertion order.
    return { pending: pending.sort((a, b) => a.order - b.order).map(r => r.change),
      archived: recovery.filter(r => r.reason === "explicit-library-review").map(r => r.change) };
  });
  const review = page.locator("#platformSaveWarning").getByRole("button", { name: "Review changes" });
  const dialog = page.getByRole("dialog", { name: "Exercise Library", exact: true });
  for (let cycle = 0; cycle < 2; cycle++) {
    if (cycle) {
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForStorageHealthApp(page);
    }
    await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
    await review.click();
    await expect(dialog.getByRole("button", { name: "Keep team version" })).toHaveCount(6);
    await expect(dialog).toContainText("2 attempts with the same edit");
    expect(await snapshot()).toEqual({ pending: originals, archived: [] });
    expect(events).toEqual([]);
    if (!cycle) await dialog.getByRole("button", { name: "Close" }).click();
  }
  await dialog.locator("section").filter({ hasText: "2 attempts" }).getByRole("button", { name: "Keep team version" }).click();
  await dialog.getByRole("button", { name: "Archive local edit" }).click();
  await expect(dialog).toContainText("archived on this device");
  const result = await snapshot();
  expect(result.pending).toEqual(originals.slice(1, 6));
  expect(result.archived).toHaveLength(2);
  expect(result.archived).toEqual(expect.arrayContaining([originals[0], originals[6]]));
  expect(writes).toEqual([]);
  expect(events.filter(e => e.status !== "resolved")).toEqual([]);
});

test("Exercise Library retries a revision race once without triggering a false report or review", async ({ page, baseURL }) => {
  await start(page, baseURL, "coach", { workspace: "home" });
  const key = "football-session-exercise-library-v1";
  const [base, mine] = await ordinaryExerciseEdits(page);
  const attempts = [], events = [];
  await page.route("**/api/support-reports?incidents=1", route => {
    if (route.request().method() !== "POST") return route.fallback();
    const e = route.request().postDataJSON();
    if (e.source === "exercise-library") events.push(e);
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/app-state**", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: {
      ok: true, entries: { [key]: base }, metadata: { [key]: { revision: 5 } },
    } });
    const body = route.request().postDataJSON();
    if (body.key !== key) return route.fallback();
    attempts.push(body);
    if (attempts.length === 1) return route.fulfill({ status: 409, json: { ok: false, currentRevision: 6 } });
    return route.fulfill({ json: { ok: true, key, value: mine, metadata: { revision: 7 }, libraryChange: { id: body.libraryChange.id } } });
  });
  await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
  const result = await page.evaluate(args => window.footballScienceCentralState.saveLibrary(...args), [key, base, mine]);
  expect(attempts.map(a => a.baseRevision)).toEqual([5, 6]);
  expect(attempts[1].libraryChange).toEqual(attempts[0].libraryChange);
  expect(result).toMatchObject({ centrallySaved: true, pending: false, conflicts: [] });
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  await page.waitForTimeout(350); // The diagnostic queue flushes asynchronously after the response.
  expect(events).toEqual([]);
});

test("Exercise Library sends merge capability with the new edit and confirms both independent changes", async ({ page, baseURL }) => {
  await start(page, baseURL, "coach", { workspace: "home" });
  const key = "football-session-exercise-library-v1";
  const [base, mine, theirs] = await ordinaryExerciseEdits(page);
  let value = base;
  const writes = [];
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({
      json: { ok: true, entries: { [key]: value }, metadata: { [key]: { revision: value === base ? 5 : 7 } } },
    });
    const body = req.postDataJSON();
    if (body.key !== key) return route.fallback();
    writes.push(body);
    // Isolated server transport, applying the same protocol as the API.
    const merged = await page.evaluate(async ([current, change]) => {
      const protocol = await import("/src/modules/exercise-library/library-save-protocol.mjs");
      return protocol.applyLibraryChange(current, change);
    }, [value, body.libraryChange]);
    if (!merged.ok) return route.fulfill({ status: 409, json: { ...merged, currentRevision: 6 } });
    value = merged.value;
    return route.fulfill({ json: { ok: true, key, value, metadata: { revision: 7 }, libraryChange: { id: body.libraryChange.id } } });
  });
  const refresh = () => page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
  await refresh();
  value = theirs;
  const result = await page.evaluate(args => window.footballScienceCentralState.saveLibrary(...args), [key, base, mine]);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ libraryFieldMerge: 1, libraryChange: { fieldMerge: 1 } });
  expect(result).toMatchObject({ centrallySaved: true, cached: true, pending: false, conflicts: [] });
  expect(JSON.parse(value)[0]).toMatchObject({ title: "Renamed", objective: "Updated",
    versions: [{ createdBy: "first" }, { createdBy: "second" }] });
  await refresh();
  expect(await page.evaluate(key => window.footballScienceCentralState.getLibrarySaveState(key).value, key)).toBe(value);
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  expect(writes).toHaveLength(1);
});

async function startAfterHomeReceipt(page, baseURL) {
  await page.clock.install();
  await start(page, baseURL, "coach", { workspace: "home" });
  await page.clock.fastForward(16000);
  // The first Home news acknowledgement clears the global sync error on success.
  // Let it settle before simulating a new status.
  await page.waitForFunction(() => {
    const manifest = JSON.parse(localStorage.getItem("football-data-safety-v1") || "{}");
    return manifest.entries?.["football-dashboard-news-seen-v1"]?.pendingCentralSync === false;
  });
}

test("a retained Period conflict after restart requires matching team and newer revision", async ({ page, baseURL }) => {
  await startAfterHomeReceipt(page, baseURL);
  const seed = async (owner, revision) => page.evaluate(([owner, revision]) => {
    const key = "football-periodization-v2", bridge = window.footballScienceCentralState;
    const scope = bridge.getReadScope();
    window.verifiedStatus ||= bridge.getStatus;
    bridge.getStatus = () => ({ ...window.verifiedStatus(), lastFetchedScope: scope, metadata: { [key]: { revision } } });
    const manifest = JSON.parse(localStorage.getItem("football-data-safety-v1"));
    manifest.lastCentralError = "Stale periodization data was not saved because the central state is already newer.";
    manifest.entries[key] = { principalScope: owner ? scope : "another team", pendingCentralSync: true, pendingBaseRevision: 9 };
    localStorage.setItem("football-data-safety-v1", JSON.stringify(manifest));
    window.footballScienceDataSafety.refreshStatus();
  }, [owner, revision]);
  const warning = page.locator("#platformSaveWarning");
  const update = async (owner, revision) => {
    await seed(owner, revision);
    // refreshStatus is debounced. Never assert a negative against the previous frame.
    await page.clock.runFor(220);
    await expect(warning).toContainText("Sync failed");
  };
  await update(false, 10);
  await expect(warning).not.toContainText("Period has a newer team version");
  await update(true, 9);
  await expect(warning).not.toContainText("Period has a newer team version");
  await update(true, 10);
  await expect(warning).toContainText("Period has a newer team version");
  await expectWarningActions(warning);
});

test("library conflict review from Account is scoped and closes if the team changes", async ({ page, baseURL }) => {
  await start(page, baseURL, "admin", { workspace: "home" });
  const key = "football-session-exercise-library-folders-v1";
  const folder = name => JSON.stringify([{ id: "folder", name }]);
  let writes = 0;
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { ok: true, entries: { [key]: folder("Team folder") }, metadata: { [key]: { revision: 5 } } } });
    }
    if (route.request().postDataJSON().key !== key) return route.fallback();
    writes++;
    return route.fulfill({ status: 409, json: { ok: false, conflicts: ["folder"], currentRevision: 5 } });
  });
  await page.evaluate(async ([key, before, after]) => {
    const bridge = window.footballScienceCentralState;
    await bridge.hydrate({ keys: [key], fresh: true });
    await bridge.saveLibrary(key, before, after);
  }, [key, folder("Initial"), folder("Local folder")]);
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Review Exercise Library" }).click();
  const dialog = page.getByRole("dialog", { name: "Exercise Library", exact: true });
  await expect(dialog).toContainText("On this device · Local folder");
  await dialog.getByRole("button", { name: "Keep team version" }).click();
  await page.evaluate(() => {
    const auth = window.platformAuthStore, user = auth.getCurrentUser();
    const stale = document.querySelector("dialog[data-library-conflicts] section button:last-child");
    auth.writeUsers([{ ...user, teamId: "second-team" }]);
    auth.setCurrentUser(user.id);
    stale.click();
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#profileLibraryReview")).toBeHidden();
  expect(writes).toBe(1);
  expect(await page.evaluate(async () => (await window.footballScienceCentralState.exportLibraryRecovery()).pending.length)).toBe(0);
});

for (const competing of [false, true]) {
test(`Period editor keeps the next note while saving (competing team edit: ${competing})`, async ({ page, baseURL }) => {
  const key = "football-periodization-v2";
  await start(page, baseURL, "coach", { workspace: "periodization" });
  let release;
  const firstResponse = new Promise(resolve => { release = resolve; });
  const writes = [];
  let revision = 7, value = JSON.stringify({ days: {} });
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: { ok: true, entries: { [key]: value }, metadata: { [key]: { revision } } } });
    }
    const body = request.postDataJSON();
    if (body.key !== key) return route.fallback();
    writes.push(body.baseRevision);
    if (writes.length === 1) await firstResponse;
    if (body.baseRevision !== revision) return route.fulfill({ status: 409, json: {
      ok: false, currentRevision: revision, reason: "Stale periodization data was not saved because the central state is already newer.",
    } });
    value = body.value;
    const receipt = { ok: true, key, value, merged: false, revision: ++revision, metadata: { revision } };
    if (competing) { revision++; value = JSON.stringify({ days: { another: { sessionNotes: "team" } } }); }
    await route.fulfill({ json: receipt });
  });
  const pending = () => page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1")).entries[key]?.pendingCentralSync, key);
  const warning = page.locator("#platformSaveWarning");
  try {
    await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key);
    await page.locator(".periodization-day-card[data-periodization-date]").first().click();
    await page.locator("[data-periodization-edit-selected]").click();
    await page.locator('[data-edit-section="blocks"] summary').click();
    const notes = page.locator('textarea[data-periodization-field="sessionNotes"]').first();
    await notes.fill("first edit");
    await notes.blur();
    await expect.poll(() => writes.length).toBe(1);
    await notes.fill("second edit");
    await notes.blur();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), key)).toContain("second edit");
    expect(await pending()).toBe(true);
    release();
    await expect.poll(() => writes).toEqual([7, 8]);
    if (competing) {
      await expect(warning).toContainText("Period has a newer team version");
      await page.evaluate(async () => {
        await window.footballScienceCentralState.syncKey("football-schedule-v1", "[]");
        window.footballScienceDataSafety.refreshStatus();
      });
      await expect(warning).toContainText("Period has a newer team version");
      expect(value).toContain("team");
      expect(await pending()).toBe(true);
    } else {
      await expect.poll(pending).toBe(false);
      expect(value).toContain("second edit");
      await expect(warning).toBeHidden();
    }
    await expect(notes).toHaveValue("second edit");
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toContain("second edit");
  } finally { release(); }
});
}

for (const width of [390, 1280]) {
  test(`a save warning leaves the workspace clickable and preserves typing at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 740 });
    await start(page, baseURL, "coach", { workspace: "my-profile" });
    const warning = page.locator("#platformSaveWarning");
    const field = page.locator('#profileForm input[name="firstName"]');
    await field.fill("Draft");
    await page.evaluate(() => window.footballScienceDataSafety.reportSaveIssue("football-schedule-v1", "synthetic"));
    await expect(warning).toContainText("Could not save");
    await expect(field).toBeFocused();
    await page.keyboard.type(" kept");
    await expect(field).toHaveValue("Draft kept");
    const bounds = await warning.boundingBox();
    const content = await page.locator("#hubShell .platform-content").boundingBox();
    expect(content.y + content.height).toBeLessThanOrEqual(bounds.y + 1);
    // Exercise the real bottom control without submitting the form.
    await page.locator('#profileForm button[type="submit"]').click({ trial: true });
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Dismiss warning" }).click();
    await expect(field).toHaveValue("Draft kept");
  });
}

test("sync loading is pending only for the owner and never hides a write failure", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1418, height: 756 });
  await startAfterHomeReceipt(page, baseURL);
  const warning = page.locator("#platformSaveWarning");
  const install = page.locator("#platformInstallPromptHost .is-prompt");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeinstallprompt", { cancelable: true })));
  await expect(install).toBeVisible();
  await page.evaluate(() => {
    const bridge = window.footballScienceCentralState;
    const original = bridge.getStatus;
    bridge.getStatus = () => ({ ...original(), lastWriteError: window.qaSyncError || "" });
  });
  const refresh = (own, failed = false) => page.evaluate(({ own, failed }) => {
    const manifest = JSON.parse(localStorage.getItem("football-data-safety-v1"));
    manifest.lastCentralError = "Central sync is loading.";
    manifest.entries["qa-wait"] = { pendingCentralSync: true, principalScope:
      own ? window.footballScienceCentralState.getReadScope() : "other team" };
    localStorage.setItem("football-data-safety-v1", JSON.stringify(manifest));
    window.qaSyncError = failed ? "synthetic failure" : "";
    window.footballScienceDataSafety.refreshStatus();
  }, { own, failed });
  await refresh(true);
  await page.clock.runFor(220);
  await expect(warning).toHaveAttribute("role", "status");
  await expect(warning).toContainText("Sync pending");
  await expect(warning.locator("p")).toBeInViewport({ ratio: 1 });
  const close = warning.getByRole("button", { name: "Dismiss warning" });
  await expect(close).toBeInViewport({ ratio: 1 });
  expect((await close.boundingBox()).height).toBeGreaterThanOrEqual(24);
  if (await page.evaluate(() => matchMedia("(pointer: fine)").matches)) {
    expect((await warning.boundingBox()).height).toBeLessThanOrEqual(29);
  }
  const content = await page.locator("#hubShell .platform-content").boundingBox();
  expect(content.y + content.height).toBeLessThanOrEqual((await warning.boundingBox()).y + 1);
  await expect(install).toBeHidden();
  await expect(warning).not.toContainText(/failed|support/i);
  await close.click();
  await refresh(true, true);
  await page.clock.runFor(220);
  await expect(warning).toBeVisible();
  await expect(warning).toHaveAttribute("role", "alert");
  await expect(warning).toContainText("Sync failed");
  await expectWarningActions(warning);
  await warning.getByRole("button", { name: "Dismiss warning" }).click();
  await expect(install).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("football-data-safety-v1"))
    .entries["qa-wait"].pendingCentralSync)).toBe(true);
  await refresh(false);
  await page.clock.runFor(220);
  await expect(warning).toBeHidden();
  await expect(page.locator("#platformSaveWarningToggle")).toBeHidden();
  await expect(install).toBeVisible();
});

test("offline warnings require pending work for this account and storage pressure alone stays silent", async ({ page, baseURL }) => {
  await page.clock.install();
  await start(page, baseURL, "coach", { workspace: "home" });
  await page.clock.fastForward(16000);
  await expect(page.locator("[data-storage-warning], [data-storage-note], [data-storage-level]")).toHaveCount(0);
  const warning = page.locator("#platformSaveWarning");
  const update = async (offline, own) => {
    await page.evaluate(({ offline, own }) => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: !offline });
      const manifest = JSON.parse(localStorage.getItem("football-data-safety-v1"));
      manifest.entries["qa-offline"] = { pendingCentralSync: true, principalScope:
        own ? window.footballScienceCentralState.getReadScope() : "other team" };
      localStorage.setItem("football-data-safety-v1", JSON.stringify(manifest));
      window.dispatchEvent(new Event(offline ? "offline" : "online"));
    }, { offline, own });
    await page.clock.runFor(220);
  };
  await update(false, true);
  await expect(warning).toBeHidden();
  await update(true, false);
  await expect(warning).toBeHidden();
  await update(true, true);
  await expect(warning).toHaveText(/Offline/);
  await update(false, true);
  await expect(warning).toBeHidden();
});
