import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
const { createSupportReportsHandler } = createRequire(import.meta.url)("../api/support-reports.js");
test.use({ serviceWorkers: "block" });

// Only the selected build's static assets leave these two isolated contexts.
// The real HTTP handler and role checks run on a private in-memory record.
test("Automatic Staff incidents cross two isolated profiles and only the verified owner can handle them", async ({ page, browser, baseURL }) => {
  const origin = new URL(baseURL).origin;
  const coach = randomUUID(), owner = randomUUID();
  let record, messages = 0;
  const received = [], queries = [], pushes = [];
  const handler = createSupportReportsHandler({
    getOwnerId: () => owner,
    readActor: async token => {
      const id = [coach, owner].find(id => token === "Bearer qa-set-pieces-token-" + id);
      if (!id) return null;
      const role = id === owner ? "admin" : "coach";
      return { id, role, appMetadataRole: role, status: "active", canPreviewWorkspaces: id === owner };
    },
    readOwner: async id => ({ id, app_metadata: { role: "admin", status: "active" } }),
    notify: async () => { messages++; },
    notifyIncident: async ({ alert, ownerId, stillCurrent }) => {
      if (await stillCurrent()) pushes.push({ alert, ownerId });
      return "unavailable";
    },
    readRecord: async () => ({ ok: true, entry: record || null }),
    writeRecord: async (row, revision) => {
      if ((record?.revision || 0) !== revision) return { ok: false, conflict: true };
      record = row;
      return { ok: true, entry: row };
    },
  });
  const open = async (client, id, path) => {
    await client.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      return url.origin === origin && req.method() === "GET" && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
    const { server } = await installSdpAppFixture(client, {
      role: id === owner ? "admin" : "coach", canPreviewWorkspaces: id === owner,
    });
    server.actor.id = id;
    await client.route("**/api/support-reports**", async route => {
      const request = route.request();
      if (!new URL(request.url()).searchParams.has("incidents"))
        return route.fulfill({ json: { ok: true, reports: [] } });
      const req = Object.assign(Readable.from([request.postData() || ""]), {
        method: request.method(), headers: request.headers(), url: request.url(),
      });
      if (req.method === "POST") received.push(request.postDataJSON());
      else queries.push({ id, method: req.method });
      const res = { setHeader() {}, end(value) { this.body = value; } };
      await handler(req, res);
      await route.fulfill({ status: res.statusCode, contentType: "application/json", body: res.body });
    });
    await client.goto(origin + path, { waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(client);
    await client.waitForFunction(() => window.footballScienceCentralState.isHydrated());
  };

  await open(page, coach, "/?workspace=home");
  await expect(page.locator("#admin-nav-incidents, .staff-incident-center, .support-inbox")).toHaveCount(0);
  let reads = 0;
  const key = "football-schedule-v1";
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() !== "GET" || new URL(req.url()).searchParams.get("keys") !== key) return route.fallback();
    if (!reads++) return route.fulfill({ status: 503, json: { reason: "private service detail" } });
    return route.fulfill({ json: { ok: true, entries: { [key]: '{"events":[]}' },
      metadata: { [key]: { revision: 5, moduleId: "schedule" } } } });
  });
  await page.evaluate(async key => {
    await window.footballScienceCentralState.hydrate({ keys: [key], fresh: true });
    for (let i = 0; i < 4; i++) window.footballScienceDataSafety.reportSaveIssue("football-scouting-v1", "private draft");
  }, key);
  await expect.poll(() => record?.revision).toBe(2);
  expect(reads).toBe(2);
  expect(received).toHaveLength(2);
  expect(JSON.stringify([record.value, received])).not.toMatch(/private|football-|events|@/);
  expect(queries).toEqual([]);
  const admin = await browser.newPage({ serviceWorkers: "block" });
  try {
    await admin.addLocatorHandler(admin.locator('#platformInstallPromptHost [data-install-app-action="dismiss"]'),
      button => button.click());
    await open(admin, owner, "/?workspace=admin&incidents=1");
    const panel = admin.locator(".staff-incident-center");
    const rows = panel.locator("[data-incident-row]");
    await expect(panel).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Scouting");
    await expect(admin.locator(".support-inbox a")).toHaveAttribute("href", "/?workspace=admin&incidents=1");
    await panel.locator("[data-incident-filter=recovered]").click();
    await expect(rows).toContainText("Schedule");
    await expect(rows).toContainText("Data loaded on a second read");
    await expect(rows.locator("button")).toHaveCount(0);
    await admin.setViewportSize({ width: 390, height: 800 });
    await panel.locator("[data-incident-filter=attention]").click();
    await expect(rows).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await panel.getByRole("button", { name: "Mark handled" }).click();
    await expect(rows).toHaveCount(0);
    await panel.locator("[data-incident-filter=closed]").click();
    await expect(rows).toContainText("Scouting");
    await panel.locator("[data-incident-refresh]").click();
    await expect(panel).not.toHaveAttribute("aria-busy", "true");
    expect(JSON.parse(record.value).map(row => row.status).sort()).toEqual(["closed", "recovered"]);
    expect(queries.every(query => query.id === owner)).toBe(true);
    expect(queries.filter(query => query.method === "PATCH")).toHaveLength(1);
    expect(messages).toBe(0);
    expect(pushes).toHaveLength(0);

    // Send a separate typed storage failure via the real diagnostic queue,
    // without filling the user's device or changing a coaching record.
    await page.bringToFront();
    await page.evaluate(async () => {
      const { recordIncident } = await import("/src/core/staff-incidents.mjs");
      const identity = window.footballScienceCentralState.getReadScope();
      for (let i = 0; i < 5; i++) recordIncident(window, identity, "schedule", "quota");
    });
    await expect.poll(() => pushes.length).toBe(1);
    expect(pushes[0]).toEqual({ alert: { id: expect.any(String), priority: "high" }, ownerId: owner });
    await admin.bringToFront();
    const bell = admin.locator("#homeNotifications");
    await bell.click();
    const technical = admin.locator(".staff-incident-alert");
    await expect(technical).toBeVisible();
    await expect(technical).toContainText("Technical action needed · 1 issue");
    await expect(technical).toHaveAttribute("href", "/?workspace=admin&incidents=1");
    await expect(bell).toHaveAttribute("data-unread", "");
    await admin.keyboard.press("Escape");
    await panel.locator("[data-incident-filter=attention]").click();
    await panel.locator("[data-incident-refresh]").click();
    await expect(rows).toHaveAttribute("data-priority", "high");
    await expect(rows).toContainText("Local storage full");
    await panel.getByRole("button", { name: /Mark handled/ }).click();
    await expect(rows).toHaveCount(0);
    await expect(technical).toHaveAttribute("hidden", "");
    expect(pushes).toHaveLength(1);
    expect(messages).toBe(0);
    await admin.evaluate(() => {
      const store = window.platformAuthStore;
      store.canPreviewWorkspaces = () => false;
      window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user: store.getCurrentUser() } }));
    });
    await expect(admin.locator(".staff-incident-center, #admin-nav-incidents, .support-inbox a, .staff-incident-alert")).toHaveCount(0);
  } finally { await admin.close(); }
});
