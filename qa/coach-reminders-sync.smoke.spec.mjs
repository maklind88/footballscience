import { expect, test } from "@playwright/test";
import { platformDefaultTeamId as teamId } from "../src/core/app-runtime-constants.mjs";
import { installSetPiecesCentralFixture, qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const scheduleKey = "football-schedule-v1";
const eventTitle = "QA private match reminder";
const eventId = "qa-private-match";
const receiptPattern = /^[a-f0-9]{64}$/;

async function openDevice(page, baseURL, account, token, path = "/?workspace=home") {
  const origin = new URL(baseURL).origin;
  // Only local static files may reach the network. No real sessions or team writes.
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const fixture = await installSetPiecesCentralFixture(page, { viewport: { width: 1418, height: 754 } });
  fixture.actor.user_metadata.teamId = teamId;
  if (account.profile) {
    fixture.actor.app_metadata.role = account.role;
    await page.route("**/api/idp**", route => {
      const { profile } = account;
      const action = new URL(route.request().url()).searchParams.get("action");
      if (route.request().method() !== "GET") return route.abort();
      return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses: [], interventions: [] } });
    });
  }
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      const session = ${JSON.stringify({ access_token: token, user: fixture.actor })};
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        getUser: async () => ({ data: { user: session.user }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      } }) };`,
  }));
  await page.route("**/api/app-state**", route => {
    if (route.request().method() !== "GET") return route.abort();
    return route.fulfill({ json: {
      ok: true, entries: { [scheduleKey]: account.schedule },
      metadata: { [scheduleKey]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" } },
    } });
  });
  await page.addInitScript(({ key, schedule }) => localStorage.setItem(key, schedule),
    { key: scheduleKey, schedule: account.schedule });
  await page.route("**/api/home-notices**", route => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.origin).toBe(origin);
    expect(url.pathname).toBe("/api/home-notices");
    expect(request.method()).toBe("GET");
    expect(url.searchParams.get("teamId")).toBe(teamId);
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    account.noticeReads.add(token);
    return route.fulfill({ json: {
      ok: true, userId: qaCoach.id, teamId, role: fixture.actor.app_metadata.role, canReflect: false,
      today: account.date, notices: account.notices ?? [{ kind: "schedule-change", date: account.date, start: "14:00", previous: "13:30",
        title: eventTitle, revision: "a".repeat(64) }],
    } });
  });
  await page.route("**/api/notification-receipts**", route => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.origin).toBe(origin);
    expect(url.pathname).toBe("/api/notification-receipts");
    expect(decodeURIComponent(url.search)).not.toContain(eventId);
    expect(decodeURIComponent(url.search)).not.toContain(eventTitle);
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (request.method() === "GET") {
      account.reads.add(token);
    } else {
      expect(request.method()).toBe("POST");
      const body = request.postDataJSON();
      expect(body).toEqual({ teamId, receipts: [expect.stringMatching(receiptPattern)] });
      account.writes.push(token);
      account.receipts.add(body.receipts[0]);
    }
    return route.fulfill({ json: { ok: true, userId: qaCoach.id, teamId, receipts: [...account.receipts] } });
  });
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated()
    && document.body.dataset.activeWorkspace === "home");
  await expect.poll(() => account.reads.has(token)).toBe(true);
  await expect.poll(() => account.noticeReads.has(token)).toBe(true);
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  return { bell: page.locator("#homeNotifications"), dialog: page.getByRole("dialog", { name: "Notifications" }) };
}

test("New Staff notices appear at top right without taking focus or marking anything read", async ({ page, baseURL }) => {
  const date = new Date().toISOString().slice(0, 10);
  const account = { date, schedule: JSON.stringify({ events: [] }), receipts: new Set(), reads: new Set(),
    noticeReads: new Set(), writes: [], notices: [] };
  const { bell, dialog } = await openDevice(page, baseURL, account, "qa-first");
  const banner = page.locator(".staff-arrival");
  await expect(page.locator("[data-home-notifications] .home-todo-clear")).toBeVisible();
  await expect(banner).toHaveCount(0);
  await bell.focus();
  account.notices = [{ kind: "training-review", personalPending: true, date, revision: "c".repeat(64) }];
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(banner).toContainText("Training reflection reminder");
  await expect(banner.locator(".staff-alert-name")).toHaveText("Football Science · Training");
  await expect(banner.locator('[data-alert-kind="training"] svg')).toBeVisible();
  await expect(banner.locator(".staff-alert-logo img")).toBeVisible();
  await expect(bell).toBeFocused();
  const rect = await banner.boundingBox();
  expect(rect.y).toBeLessThan(32);
  expect(rect.x + rect.width).toBeGreaterThan(page.viewportSize().width - 32);
  await banner.getByRole("button", { name: "Dismiss banner" }).click();
  await expect(banner).toHaveCount(0);
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  expect(account.writes).toEqual([]);
  account.notices.push({ kind: "schedule-change", date, start: "14:00", previous: "13:30",
    title: "Private meeting", revision: "a".repeat(64) });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(banner.locator(".staff-alert-title")).toHaveText("Team calendar updated");
  await expect(banner.locator(".staff-alert-name")).toHaveText("Football Science · Schedule");
  await expect(banner.locator('[data-alert-kind="schedule"] svg')).toBeVisible();
  await expect(banner).not.toContainText("Private meeting");
  await banner.screenshot({ path: test.info().outputPath("schedule-banner.png"), animations: "disabled" });
  expect(account.writes).toEqual([]);
  account.notices.push({ kind: "reflections", count: 1, date, revision: "d".repeat(64) });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(banner).toContainText("New player feedback");
  await expect(banner.locator('[data-alert-kind="feedback"] svg')).toBeVisible();
  await expect(banner).toBeInViewport({ ratio: 1 });
  await banner.screenshot({ path: test.info().outputPath("feedback-banner.png"), animations: "disabled" });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() => document.body.classList.add("is-dark-mode"));
  await expect(banner).toBeInViewport({ ratio: 1 });
  await expect(banner).toHaveCSS("background-color", "rgb(36, 40, 46)");
  await banner.screenshot({ path: test.info().outputPath("narrow-dark-banner.png"), animations: "disabled" });
  await banner.locator("[data-open-notices]").click();
  await expect(dialog).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test("A reminder push opens the Staff bell once without replaying old notices", async ({ page, baseURL }) => {
  const date = new Date().toISOString().slice(0, 10);
  const account = { date, schedule: JSON.stringify({ events: [] }), receipts: new Set(), reads: new Set(),
    noticeReads: new Set(), writes: [], notices: [{ kind: "training-review", personalPending: true, date, revision: "c".repeat(64) }] };
  const { dialog } = await openDevice(page, baseURL, account, "qa-first", "/?workspace=home&staffNotices=1");
  await expect(dialog).toBeVisible();
  await expect(page).not.toHaveURL(/staffNotices/);
  await expect(page.locator(".staff-arrival")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.reload();
  await expect(page.locator("#homeNotifications")).toHaveAccessibleName("Notifications, unread");
  await expect(dialog).not.toBeVisible();
});

async function expectRead({ bell, dialog }) {
  await expect(bell).toHaveAccessibleName("Notifications");
  await expect(bell).not.toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await dialog.getByRole("button", { name: "Close" }).click();
}

for (const role of ["coach", "admin"]) test(`Home opens the assigned ${role}'s Player Board and removes a decided proposal`, async ({ page, baseURL }) => {
  const date = new Date().toISOString().slice(0, 10);
  const profile = { playerId: "qa-player", playerName: "QA Player", ownerId: qaCoach.id, status: "active", position: "CB" };
  const notice = { kind: "idp-training", date, time: "10:00", playerId: profile.playerId, revision: "d".repeat(64) };
  const account = { date, schedule: JSON.stringify({ events: [] }), receipts: new Set(), reads: new Set(), noticeReads: new Set(),
    writes: [], profile, role, notices: [notice, notice] };
  const { bell, dialog } = await openDevice(page, baseURL, account, "qa-idp");
  const row = page.locator('#dashboardGrid [data-notice-kind="idp-training"]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("IDP exercise ready");
  await expect(row).toContainText("Today · 10:00 · Review on Player Board");
  await expect(bell).toHaveAttribute("data-unread", "");
  await expect(page.locator("[data-todo-summary]")).toHaveText("1 task");
  await row.click();
  const board = page.locator('[data-idp-profile-player="qa-player"] [data-idp-profile-view="player-board"]');
  await expect(board).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Individual exercise bank" })).toBeVisible();
  await bell.click();
  await expect(dialog.locator('[data-notice-kind="idp-training"]')).toHaveCount(1);
  account.notices = [];
  const nextRead = page.waitForResponse(response => response.url().includes("/api/home-notices?"));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("fs:idp-training-changed")));
  await nextRead;
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await expect(bell).not.toHaveAttribute("data-unread");
  expect(account.writes).toEqual([]);
});

test("Bell receipts follow the signed-in coach across active devices and a fresh sign-in", async ({ page, browser, baseURL }) => {
  test.slow(); // Three independent app starts with no shared cookies or browser storage.
  const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const schedule = JSON.stringify({
    importVersion: "ncc-2026-numbers-v1", selectedDate: date,
    selectedYear: Number(date.slice(0, 4)), selectedMonthIndex: Number(date.slice(5, 7)) - 1,
    events: [
      { id: eventId, date, time: "14:00", type: "match", title: "QA regular match" },
      { id: "qa-training", date, time: "10:00", type: "training", title: "QA regular training" },
    ],
  });
  const account = { schedule, date, receipts: new Set(), reads: new Set(), noticeReads: new Set(), writes: [] };
  const second = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const fresh = await browser.newContext({ baseURL, serviceWorkers: "block" });
  try {
    const first = await openDevice(page, baseURL, account, "qa-first");
    const otherPage = await second.newPage();
    const other = await openDevice(otherPage, baseURL, account, "qa-second");
    await expect(first.bell).toHaveAccessibleName("Notifications, unread");
    await expect(other.bell).toHaveAccessibleName("Notifications, unread");
    expect(account.writes).toEqual([]);
    await first.bell.click();
    await expect(first.dialog).toContainText(eventTitle);
    await expect(first.dialog).toContainText("14:00");
    await expect(first.dialog).not.toContainText(/QA regular (match|training)/);
    await first.dialog.getByRole("button", { name: "Close" }).click();
    await expect(first.bell).not.toHaveAttribute("data-unread");
    await expect.poll(() => account.writes).toEqual(["qa-first"]);

    account.reads.delete("qa-second");
    await otherPage.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => account.reads.has("qa-second")).toBe(true);
    await expectRead(other);
    await expectRead(await openDevice(await fresh.newPage(), baseURL, account, "qa-fresh"));
    expect(account.writes).toEqual(["qa-first"]);
  } finally {
    await second.close();
    await fresh.close();
  }
});
