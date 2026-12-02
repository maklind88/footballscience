import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture, qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

const hubKey = "football-workspace-hub-v3";
const lastActiveKey = "football-workspace-last-active-local-v1";
const centralHub = { activeWorkspaceId: "game-simulator", sidebarCollapsed: false, profile: { name: "Synthetic central profile" },
  workspaceAccess: { schedule: { view: ["admin", "coach"], edit: ["admin", "coach"] } } };

async function fixture(page, { absent = false, deny = false } = {}) {
  await installSetPiecesCentralFixture(page);
  const server = { value: absent ? null : JSON.stringify(centralHub), revision: absent ? 0 : 10, writes: [], deny };
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true,
      entries: server.value === null ? {} : { [hubKey]: server.value },
      metadata: server.value === null ? {} : { [hubKey]: { revision: server.revision } },
      absentKeys: server.value === null ? [hubKey] : [],
    } });
    const body = route.request().postDataJSON();
    if (body.key !== hubKey) return route.fulfill({ json: { ok: true } });
    server.writes.push(body);
    if (server.deny) return route.abort("failed");
    if (body.baseRevision !== server.revision) return route.fulfill({ status: 409, json: { ok: false, currentRevision: server.revision } });
    server.value = body.value; server.revision++;
    return route.fulfill({ json: { ok: true, key: hubKey, value: server.value, metadata: { revision: server.revision } } });
  });
  return server;
}
async function ready(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
}
async function drain(page) {
  // Observe the 120 ms central write debounce and deferred render timers.
  await page.waitForTimeout(500);
}

for (const absent of [false, true]) {
test(`shell boot, navigation and sidebar changes never save shared settings (central absent: ${absent})`, async ({ page }) => {
  const server = await fixture(page, { absent });
  const original = server.value;
  // Central reads already remove legacy device navigation from the local projection.
  const { activeWorkspaceId, ...sharedSettings } = centralHub;
  const localProjection = absent ? null : JSON.stringify(sharedSettings);
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await drain(page);
  expect(server.writes).toEqual([]);
  await page.locator('[data-open-workspace="schedule"]').first().click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  expect(await page.evaluate(key => sessionStorage.getItem(key), lastActiveKey)).toBe("schedule");
  await page.goBack();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await page.goForward();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.reload({ waitUntil: "domcontentloaded" }); await ready(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(page.locator("#hubShell")).toHaveAttribute("data-sidebar-mode", "collapsed");
  await page.evaluate(() => window.footballScienceCentralState.hydrate({ fresh: true }));
  await drain(page);
  await expect(page.locator("#hubShell")).toHaveAttribute("data-sidebar-mode", "collapsed");
  expect(server.writes).toEqual([]);
  expect(server.value).toBe(original);
  expect(await page.evaluate(key => localStorage.getItem(key), hubKey)).toBe(localProjection);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1"))?.entries?.[key]?.pendingCentralSync === true, hubKey)).toBe(false);
});
}

for (const absent of [false, true]) {
for (const failFirstSave of [false, true]) {
test(`explicit Admin access settings still save across reload (failed request: ${failFirstSave}, initial absent: ${absent})`, async ({ page }) => {
  const server = await fixture(page, { absent, deny: failFirstSave });
  const admin = { ...qaCoach, role: "admin", status: "active" };
  await page.route("**/api/admin-users**", (route) => route.fulfill({ json: new URL(route.request().url()).searchParams.has("me")
    ? { ok: true, user: admin, canPreviewWorkspaces: true }
    : { ok: true, users: [admin], roles: ["admin", "coach"] } }));
  const isCoachScheduleHidden = (value) => {
    const access = JSON.parse(value || "{}").workspaceAccess?.schedule;
    return access?.view?.includes("coach") === false && access?.edit?.includes("coach") === false;
  };
  await page.goto("/?workspace=admin", { waitUntil: "domcontentloaded" }); await ready(page);
  const permissions = page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Permissions" });
  await expect(permissions).toBeVisible();
  await permissions.click();
  await page.locator('[data-admin-permission-panel="workspace"] > summary').click();
  const form = page.locator("#adminAccessForm");
  await form.locator('select[name="schedule::coach"]').selectOption("none");
  await form.getByRole("button", { name: "Save access" }).click();
  await expect.poll(() => server.writes.length).toBeGreaterThan(0);
  if (failFirstSave) {
    await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1"))?.entries?.[key]?.pendingCentralSync, hubKey)).toBe(true);
    expect(isCoachScheduleHidden(server.value)).toBe(false);
    server.deny = false;
    await page.reload({ waitUntil: "domcontentloaded" }); await ready(page);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
  }
  await expect.poll(() => isCoachScheduleHidden(server.value)).toBe(true);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1"))?.entries?.[key]?.pendingCentralSync, hubKey)).toBe(false);
  expect(JSON.parse(server.value).activeWorkspaceId).toBeUndefined();
  const count = server.writes.length;
  await page.reload({ waitUntil: "domcontentloaded" }); await ready(page); await drain(page);
  expect(isCoachScheduleHidden(await page.evaluate(key => localStorage.getItem(key), hubKey))).toBe(true);
  expect(server.writes).toHaveLength(count);
});
}
}
