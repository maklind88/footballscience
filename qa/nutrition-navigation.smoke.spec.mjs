import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const primary = '#workspaceList > [data-open-workspace="nutrition"]';
const pane = "#nutritionWorkspace";
const team = "22222222-3333-4444-8555-666666666666";

async function boot(page, { role = "admin", granted = true, deepLink = true, pending, withSchedule = false } = {}) {
  const { server } = await installSdpAppFixture(page, { role, canPreviewWorkspaces: role === "admin" });
  const stats = { checks: 0, reads: 0, rejectRead: false, granted };
  if (withSchedule) await page.route("**/api/app-state**", route => {
    if (route.request().method() !== "GET") return route.fallback();
    const entries = {
      "football-schedule-v1": JSON.stringify({ events: [
        { id: "first", type: "training", date: "2027-01-14", time: "10:15", title: "Confidential" },
        { id: "next", type: "match", date: "2027-01-15", time: "19:15", title: "Away vs Confidential" },
        { id: "personal", type: "training", date: "2027-01-16", time: "11:15", title: "One on one", visibility: "private" },
        { id: "cancelled", type: "match", date: "2027-01-17", time: "18:15", title: "Away", cancelled: true },
      ] }),
      "football-periodization-v2": JSON.stringify({ days: {
        "2027-01-14": { sessionType: "Activation", physicalLoad: "Low" },
      } }),
    };
    const metadata = Object.fromEntries(Object.keys(entries).map(key => [key, {
      revision: 1, organizationId: "set-pieces-org", moduleId: key.split("-")[1],
    }]));
    return route.fulfill({ json: { ok: true, entries, metadata } });
  });
  await page.route("**/api/nutrition**", async route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization?.startsWith("Bearer ")).toBe(true);
    const scope = { ok: true, actorId: server.actor.id, teamId: team };
    if (query.get("view") === "access") {
      stats.checks++;
      if (pending) await pending;
      if (!stats.granted) return route.fulfill({ status: 403, json: { ok: false } });
      return route.fulfill({ json: scope });
    }
    stats.reads++;
    if (stats.rejectRead) return route.fulfill({ status: 403, json: { ok: false } });
    return route.fulfill({ json: {
      ...scope, version: 0, today: "2027-01-14", roster: [],
      data: { d: {}, p: {}, t: {}, b: null, plans: {}, foods: [], saved: [] },
    } });
  });
  await page.goto(deepLink ? "/?workspace=nutrition" : "/?workspace=home");
  await waitForStorageHealthApp(page);
  await expect.poll(() => stats.checks).toBeGreaterThan(0);
  return stats;
}

test("An unassigned admin with More preview cannot open Nutrition, even by URL", async ({ page }) => {
  const stats = await boot(page, { granted: false });
  await expect(page).not.toHaveURL(/workspace=nutrition/);
  await expect(page.locator('[data-open-workspace="nutrition"], [data-sidebar-open="nutrition"]')).toHaveCount(0);
  await expect(page.locator(pane)).toBeEmpty();
  expect(stats.reads).toBe(0);
});

test("An assigned staff member sees Nutrition in the primary menu after verification", async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const stats = await boot(page, { role: "performance", deepLink: false, pending });
  await expect(page.locator(primary)).toHaveCount(0);
  expect(stats.reads).toBe(0);
  release();
  const entry = page.locator(primary);
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAccessibleName("Nutrition");
  await expect(entry.locator("svg circle")).toHaveCount(2);
  await entry.click();
  await expect(page.locator(pane + " #fs-nutrition-suite")).toBeVisible();
  await expect(page.locator(pane + ' .days.month [aria-current="date"]')).toHaveAttribute("data-key", "2027-01-14");
  await page.locator('#workspaceList > [data-open-workspace="home"]').click();
  await expect(page.locator(pane)).toBeEmpty();
  stats.rejectRead = true;
  await entry.click();
  await expect(entry).toHaveCount(0);
  await expect(page.locator(pane)).toBeEmpty();
  await expect(page).not.toHaveURL(/workspace=nutrition/);
});

test("A direct Nutrition link opens with the team's training context on desktop and mobile", async ({ page }) => {
  const stats = await boot(page, { withSchedule: true });
  await expect(page.locator(primary)).toHaveAttribute("aria-current", "page");
  const suite = page.locator(pane + " #fs-nutrition-suite");
  await expect(suite).toBeVisible();
  await expect(suite.locator(".daytitle")).toContainText("Activation · 10:15");
  await expect(suite.locator(".daytitle")).toContainText("Green day");
  await expect(suite.locator(".daytitle")).toContainText("MD−1");
  await expect(suite).not.toContainText("Confidential");
  await suite.locator('button.date[data-key="2027-01-16"]').click();
  // The previous public match is visible. The private training and its time stay hidden.
  await expect(suite.locator(".daytitle .context")).toHaveText("MD+1");
  await expect(suite).not.toContainText("One on one");
  await expect(suite).not.toContainText("11:15");
  await suite.locator('button.date[data-key="2027-01-17"]').click();
  await expect(suite.locator(".daytitle .context")).toHaveText("");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => suite.evaluate(node => node.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.locator(primary).scrollIntoViewIfNeeded();
    await expect(page.locator(primary)).toBeInViewport();
  }
  expect(stats.reads).toBeGreaterThan(0);
  stats.granted = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(suite).toHaveCount(0);
  await expect(page.locator(primary)).toHaveCount(0);
});
