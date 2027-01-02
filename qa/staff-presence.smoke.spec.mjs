import { test, expect } from "@playwright/test";
import { fixture, owner, coach, peer, paused } from "./helpers/admin-permission-fixture.mjs";

test.use({ serviceWorkers: "block", viewport: { width: 1470, height: 763 }, timezoneId: "UTC" });

async function directory(page, baseURL) {
  const { server } = await fixture(page, baseURL);
  const calls = { pulses: [], reads: 0, status: 200, empty: false };
  await page.route("**/api/presence**", route => {
    const request = route.request();
    if (!new URL(request.url()).searchParams.has("directory")) {
      if (request.method() === "POST") calls.pulses.push(request.postDataJSON());
      return route.fulfill({ json: { ok: true, entries: [] } });
    }
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization).toBe("Bearer qa-set-pieces-token-" + owner);
    calls.reads++;
    const now = Date.now();
    const current = { active: true, lastActivityAt: now - 3000, activeUntil: now + 117000 };
    return route.fulfill({ status: calls.status, json: { ok: true, ownerId: owner, now, entries: calls.empty ? [] : [
      { ...current, userId: coach, workspaceId: "session-planner", tab: "Planner" },
      { ...current, userId: paused, workspaceId: "schedule", tab: "Week" },
      { userId: peer, active: false, lastActivityAt: now - 720000, workspaceId: "schedule", tab: "Week" },
    ] } });
  });
  const nav = id => page.locator('[data-admin-section="' + id + '"]').click();
  await nav("users");
  const container = page.locator("[data-admin-user-directory]");
  const row = name => container.locator(".admin-user-row").filter({ hasText: name });
  const filter = container.locator('[data-presence-filter="active"]');
  const search = container.getByRole("searchbox", { name: "Search users" });
  await expect(filter).toHaveText("Active now 1");
  return { nav, container, row, filter, search, calls, server };
}

test("Staff accounts separates access, active view, last activity and sign-in. Search and Edit stay independent", async ({ page, baseURL }) => {
  const { container, row, filter, search, calls, server } = await directory(page, baseURL);
  const jordan = row("Jordan Coach");
  await expect(jordan.locator(".admin-directory-status")).toHaveText("Enabled");
  await expect(jordan.locator("[data-view]")).toHaveText("Sessions · Planner");
  await expect(row("Robin Coach").locator("[data-activity]")).toHaveText("Last active 12 min ago");
  await expect(row("Former").locator(".admin-directory-status")).toHaveText("Paused");
  await expect(row("Former")).not.toContainText("Active now");
  await expect(row("Sam Analyst").locator("[data-activity]")).toHaveText("No activity recorded");
  await expect(container).not.toContainText("Schedule");
  await expect(row("Player")).toHaveCount(0);
  await jordan.getByRole("button", { name: /Activity details/ }).click();
  const times = jordan.locator(".staff-presence-times");
  await expect(times.locator("dd").first()).not.toHaveText("Unavailable");
  await expect(times.locator("dd").last()).toContainText(/9 Nov 2026.*09:32/);
  await expect(page.locator("#adminUserForm")).not.toBeVisible();
  await expect.poll(() => calls.pulses.some(p => p.workspaceId === "admin" && p.tab === "Staff accounts" && p.focused === true)).toBe(true);
  expect(Object.keys(calls.pulses.at(-1)).sort()).toEqual(["activityAgeMs", "focused", "sequence", "status", "tab", "tabId", "workspaceId"]);
  expect(JSON.stringify(calls.pulses)).not.toContain("Jordan");
  await filter.click();
  await expect(container.locator(".admin-user-row:visible")).toHaveCount(1);
  await search.fill("Robin");
  await expect(container.locator("[data-admin-user-empty]")).toBeVisible();
  await container.locator('[data-presence-filter="all"]').click();
  await expect(row("Robin Coach")).toBeVisible();
  await search.fill("active");
  await expect(container.locator(".admin-user-row:visible")).toHaveCount(1);
  await expect(jordan).toBeVisible();
  await search.fill("Jordan");
  await expect(jordan).toBeVisible();
  await jordan.getByRole("button", { name: "Edit" }).click();
  await expect(page.locator("#adminUserForm")).toBeVisible();
  expect(server.writes).toHaveLength(0);
});

test("A stale or denied response clears the private view without hiding accounts or losing search", async ({ page, baseURL }) => {
  const { nav, row, container, search, calls, filter } = await directory(page, baseURL);
  await filter.click();
  await search.fill("Jordan");
  await page.context().setOffline(true);
  await expect(container.locator("[data-presence-as-of]")).toHaveText("Activity unavailable");
  await expect(container).not.toContainText("Sessions · Planner");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Jordan");
  await expect(row("Jordan").locator(".admin-edit-user-button")).toBeEnabled();
  calls.empty = true;
  await page.context().setOffline(false);
  await expect(filter).toHaveText("Active now 0");
  await expect(row("Jordan").locator("[data-activity]")).toContainText("Last sign-in");
  await nav("permissions");
  calls.status = 403;
  await nav("users");
  await expect(container.locator("[data-presence-bar], .staff-presence-toggle, .staff-presence-times")).toHaveCount(0);
  await expect(row("Jordan").locator(".admin-directory-status")).toHaveText("Enabled");
});

test("Activity and Edit do not overlap or overflow on narrow screens", async ({ page, baseURL }) => {
  const { row, container } = await directory(page, baseURL);
  const jordan = row("Jordan");
  await jordan.locator(".staff-presence-toggle").click();
  for (const width of [1470, 840, 390, 320]) {
    await page.setViewportSize({ width, height: 843 });
    await expect(jordan.locator(".staff-presence-times")).toBeVisible();
    await expect.poll(() => container.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const toggle = await jordan.locator(".staff-presence-toggle").boundingBox();
    const edit = await jordan.locator(".admin-edit-user-button").boundingBox();
    expect(toggle.x + toggle.width <= edit.x + 1 || toggle.y >= edit.y + edit.height - 1).toBe(true);
    expect(edit.x + edit.width).toBeLessThanOrEqual(width + 1);
    if (width === 1470 || width === 390) await page.screenshot({ path: test.info().outputPath("directory-" + width + ".png") });
  }
});

test("A delayed directory reply cannot restore the owner's view after switching users", async ({ page, baseURL }) => {
  const { nav, row } = await directory(page, baseURL);
  await row("Jordan").locator(".staff-presence-toggle").click();
  await expect(row("Jordan").locator(".staff-presence-times")).toContainText("9 Nov 2026");
  await nav("permissions");
  await expect(row("Jordan").locator(".staff-presence-times")).not.toContainText("9 Nov 2026");
  let release, started;
  const request = new Promise(resolve => { started = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("**/api/presence?directory=1", async route => {
    started();
    await hold;
    await route.fallback();
  });
  await nav("users");
  await request;
  const done = page.waitForResponse(res => res.url().endsWith("/api/presence?directory=1"));
  try {
    await page.evaluate(id => window.platformAuthStore.setCurrentUser(id), coach);
    await expect(page.locator("[data-presence-bar],.staff-presence-times")).toHaveCount(0);
  } finally { release(); }
  await done;
  await expect(page.locator("[data-presence-bar],.staff-presence-times,[data-admin-presence-signin]")).toHaveCount(0);
  await expect(page.locator("#adminWorkspace")).not.toContainText("Sessions · Planner");
});
