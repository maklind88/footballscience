import { test, expect } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

test.use({ serviceWorkers: "block" });

async function prepareIncidents(page, baseURL) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  await installSdpAppFixture(page);
  await page.addLocatorHandler(page.locator('#platformInstallPromptHost [data-install-app-action="dismiss"]'),
    button => button.click());
}

test("Incident priority groups open cases, keeps single-case handling and separates Mac alert tests", async ({ page, baseURL }, info) => {
  await prepareIncidents(page, baseURL);
  const rows = Array.from({ length: 8 }, (_, i) => {
    const time = new Date(Date.UTC(2026, 11, 1, 12, i)).toISOString();
    return {
      id: String(i + 1).repeat(64), status: "attention", createdAt: time, updatedAt: time,
      source: i < 6 ? "session-planner" : "schedule", diagnosis: i < 6 ? "runtime" : i === 6 ? "quota" : "offline",
    };
  });
  const patches = [], tests = [];
  let deny = false;
  await page.route("**/api/support-reports**", route => {
    const request = route.request(), query = new URL(request.url()).searchParams.get("incidents");
    if (query === "summary") return route.fulfill({ json: { ok: true, count: 2, critical: 1 } });
    if (query !== "1") return route.fulfill({ json: { ok: true, reports: [] } });
    if (deny) return route.fulfill({ status: 403, json: { ok: false } });
    if (request.method() === "POST") {
      tests.push(request.postDataJSON());
      return route.fulfill({ json: { ok: true, macPush: tests.length === 1 ? "accepted" : "unavailable" } });
    }
    if (request.method() === "PATCH") {
      const body = request.postDataJSON();
      patches.push(body);
      rows.find(row => row.id === body.id).status = "closed";
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, incidents: rows } });
  });
  await page.setViewportSize({ width: 1165, height: 764 });
  await page.goto("/?workspace=admin&incidents=1", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  const panel = page.locator(".staff-incident-center");
  const groups = panel.locator("[data-incident-row]");
  await expect(groups).toHaveCount(3);
  await expect(panel.locator("[data-incident-filter=attention] span")).toHaveText("8");
  await expect(groups.first()).toHaveAttribute("data-priority", "critical");
  await expect(groups.first()).toContainText("Technical action required");
  await expect(groups.first()).toContainText("6 cases within 1h");
  await expect(groups.nth(1)).toHaveAttribute("data-priority", "high");
  await expect(groups.nth(2)).toHaveAttribute("data-priority", "normal");
  await expect(groups.nth(2)).not.toContainText("Technical action required");
  await panel.screenshot({ path: info.outputPath("priority.png") });
  await groups.first().locator("summary").click();
  await expect(groups.first().locator("[data-incident-case]")).toHaveCount(5);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await panel.screenshot({ path: info.outputPath("priority-narrow.png") });
  await page.evaluate(() => {
    window.qaIncidentUpdates = 0;
    window.addEventListener("staff:incident-update", () => { window.qaIncidentUpdates++; });
  });
  await panel.locator('[data-incident-case] [data-incident-handle="' + rows[0].id + '"]').click();
  await expect(panel.locator("[data-incident-filter=attention] span")).toHaveText("7");
  await expect(panel.locator("[data-priority=critical]")).toHaveCount(0);
  await expect(panel.locator("[data-priority=high]")).toHaveCount(2);
  await expect(panel).toContainText("5 cases within 1h");
  await panel.locator("[data-incident-filter=closed]").click();
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toHaveAttribute("data-priority", "low");
  await expect(groups.first()).toContainText("#11111111");
  await expect(groups.first()).toContainText("Marked handled by an administrator.");
  const send = panel.getByRole("button", { name: "Send test alert" });
  await send.click();
  await expect(panel).toContainText("Apple accepted the test");
  await send.click();
  await expect(panel).toContainText("Mac notification not confirmed");
  expect(tests).toEqual([{ testAlert: expect.any(String) }, { testAlert: expect.any(String) }]);
  expect(patches).toEqual([{ id: rows[0].id }]);
  deny = true;
  await panel.locator("[data-incident-refresh]").click();
  await expect(panel).toContainText("Incidents unavailable");
  await expect(send).toBeHidden();
  await expect(groups).toHaveCount(0);
  expect(await page.evaluate(() => window.qaIncidentUpdates)).toBe(1);
});

test("Exercise Library shows one open group across priorities and separates open reports from the hourly peak", async ({ page, baseURL }, info) => {
  await prepareIncidents(page, baseURL);
  // The first eleven reports belong to critical clusters of ten. The last
  // three share a smaller cluster of five with two earlier reports.
  const rows = [3, 18, 20, 22, 24, 26, 28, 30, 32, 61, 70, 112, 116, 119].map((minute, i) => {
    const time = new Date(Date.UTC(2026, 11, 30, 21, 14 + minute)).toISOString();
    return { id: (i + 1).toString(16).repeat(64), createdAt: time, updatedAt: time,
      source: "exercise-library", diagnosis: "conflict", status: "attention" };
  });
  const patches = [];
  await page.route("**/api/support-reports**", route => {
    const request = route.request(), query = new URL(request.url()).searchParams.get("incidents");
    if (query === "summary") return route.fulfill({ json: { ok: true, count: 1, critical: 1 } });
    if (query !== "1") return route.fulfill({ json: { ok: true, reports: [] } });
    if (request.method() === "PATCH") {
      const body = request.postDataJSON();
      patches.push(body);
      rows.find(row => row.id === body.id).status = "closed";
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, incidents: rows } });
  });
  await page.setViewportSize({ width: 1165, height: 764 });
  await page.goto("/?workspace=admin&incidents=1", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  const panel = page.locator(".staff-incident-center");
  const group = panel.locator("[data-incident-row]");
  await expect(panel.locator("[data-incident-filter=attention] span")).toHaveText("14");
  await expect(group).toHaveCount(1);
  await expect(group).toHaveAttribute("data-priority", "critical");
  await expect(group).toHaveAttribute("data-incident-row", rows[10].id);
  await expect(group).toContainText("14 open reports");
  await expect(group).toContainText("Peak of 10 cases within 1h");
  await panel.screenshot({ path: info.outputPath("one-library-group.png") });
  await group.locator("summary").click();
  const cases = group.locator("[data-incident-case]");
  await expect(cases).toHaveCount(13);
  await expect(cases.filter({ hasText: "High" })).toHaveCount(3);
  expect(await group.locator("[data-incident-handle]").evaluateAll(buttons =>
    buttons.map(button => button.dataset.incidentHandle).sort())).toEqual(rows.map(row => row.id).sort());
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const last = rows.at(-1);
  const action = group.locator('[data-incident-handle="' + last.id + '"]');
  await action.focus();
  await action.press("Enter");
  await expect(group).toContainText("13 open reports");
  await expect(group).toContainText("Peak of 10 cases within 1h");
  await expect(group.locator("summary")).toBeFocused();
  await expect(cases.first()).toBeVisible();
  expect(patches).toEqual([{ id: last.id }]);
  await panel.locator("[data-incident-filter=closed]").click();
  await expect(group).toHaveAttribute("data-incident-row", last.id);
  await expect(group).toContainText("Review completed or marked handled.");
  await expect(group).not.toContainText("open reports");
});
