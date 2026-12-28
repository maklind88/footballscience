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
  await expect(warning.locator("a,button")).toHaveCount(0);
  await expect(page.locator("#dataSafetyStatus")).not.toHaveAttribute("title", /private|storage/i);
  await page.evaluate(() => { window.qaSyncError = ""; window.footballScienceDataSafety.refreshStatus(); });
  await expect(warning).toBeHidden();
  await page.evaluate(() => window.footballScienceDataSafety.reportSaveIssue("football-schedule-v1", "private draft"));
  await expect(warning).toContainText("Could not save");
  await expect(warning).not.toContainText(/private|storage/i);
  const rail = await page.locator("#hubSidebar").boundingBox();
  const bounds = await warning.boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(rail.y);
  await page.screenshot({ path: info.outputPath("save-warning.png") });
  await page.evaluate(() => window.platformAuthStore.clearCurrentUser());
  await expect(warning).toHaveText("");
});

for (const workspace of ["home", "performance-room"]) {
test(`a retained library conflict is identified outside Sessions without replay or a false save in ${workspace}`, async ({ page, baseURL }) => {
  // Preview permission and access to the private storage tools are independent.
  const performance = workspace === "performance-room";
  const roomWrites = [];
  page.on("request", request => {
    if (request.method() !== "GET" && new URL(request.url()).pathname === "/api/performance-load-plan") roomWrites.push(request.method());
  });
  await start(page, baseURL, performance ? "admin" : "coach", { workspace, assignedRole: performance ? "" : "coach" });
  if (performance) await expect(page.locator("#performanceWorkspace")).toBeVisible();
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  const key = "football-session-exercise-library-v1";
  const version = title => JSON.stringify([{ id: "example", title }]);
  let value = version("initial"), revision = 5, attempts = 0;
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: { ok: true, entries: { [key]: value }, metadata: { [key]: { revision } } } });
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
  expect(attempts).toBe(1);
  expect(roomWrites).toEqual([]);
  await page.evaluate(() => window.platformAuthStore.clearCurrentUser());
  await expect(warning).toHaveText("");
});
}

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
