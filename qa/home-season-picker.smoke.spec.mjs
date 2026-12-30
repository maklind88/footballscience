import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const teamId = "423faaf2-9a7a-4892-a851-b37516d24387";
const summerSeason = { id: "575bacf9-ddb6-4203-8e05-918e895074d8", label: "Summer 2026", startsOn: "2026-06-01", endsOn: "2026-08-24" };
const scheduleKey = "football-schedule-v1";
const defaultSchedule = JSON.stringify({
  importVersion: "ncc-2026-numbers-v1",
  selectedDate: "2026-12-04",
  selectedYear: 2026,
  selectedMonthIndex: 11,
  events: [
    { id: "summer-match", date: "2026-08-15", type: "match", title: "Summer Cup" },
    { id: "december-match", date: "2026-12-12", type: "match", title: "Winter Cup" },
  ],
});

async function waitForHome(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "home");
  await expect(page.locator('.platform-home-view :is(#homeSeasonPicker, .home-season-trigger)')).toHaveCount(0);
  await expect(page.locator("#dashboardSchedulePreview").getByRole("heading").first()).toBeVisible();
  const homeModal = page.locator("#dashboardModalRoot:not([hidden])");
  const dismiss = homeModal.locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
}

async function switchWorkspace(page, workspaceId) {
  await page.evaluate((workspaceId) => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId } }));
  }, workspaceId);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspaceId);
  if (workspaceId === "home") await waitForHome(page);
}

const clubsPanel = '#adminWorkspace [data-admin-panel="clubs"]';

const today = "2026-12-04";
function scheduleChanges() {
  return ["Team briefing", "Pitch review", "Staff meeting"].map((title, index) => ({
    kind: "schedule-change", date: "2026-12-" + (12 + index), title,
    previous: "13:30", start: "14:00", location: "Pitch 1", revision: "abc"[index].repeat(64),
  }));
}

async function installStaffFeed(page, actor, feed) {
  actor.user_metadata.teamId = teamId;
  const token = "qa-feed-" + actor.id;
  const identity = { ok: true, userId: actor.id, teamId };
  const receipts = new Set();
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      const session = ${JSON.stringify({ access_token: token, user: actor })};
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        getUser: async () => ({ data: { user: session.user }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      } }) };`,
  }));
  await page.route("**/api/notification-receipts**", route => {
    const request = route.request();
    if (request.method() === "POST") {
      for (const id of request.postDataJSON().receipts) receipts.add(id);
    }
    return route.fulfill({ json: { ...identity, receipts: [...receipts] } });
  });
  await page.route("**/api/home-notices**", route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization).toBe("Bearer " + token);
    expect(new URL(request.url()).searchParams.get("teamId")).toBeTruthy();
    return route.fulfill({ json: {
      ...identity, role: actor.app_metadata.role, today, canReflect: Boolean(feed.canReflect),
      canReadCoaches: Boolean(feed.readers),
      refreshMs: 120000, trainingRefreshMs: feed.trainingRefreshMs, partial: Boolean(feed.partial), notices: feed.notices,
    } });
  });
  if (!feed.canReflect && !feed.readers) return;
  const days = feed.days || ["2026-12-03", "2026-12-02"];
  const entries = new Map();
  const mine = new Map();
  await page.route("**/api/session-reflections**", route => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer " + token);
    const query = new URL(request.url()).searchParams;
    const date = query.get("date") || days[0];
    expect(days).toContain(date);
    if (query.has("view")) {
      expect(request.method()).toBe("GET");
      expect(query.get("view")).toBe("coaches");
      feed.reads++;
      if (!feed.readers) return route.fulfill({ status: 403, json: { ok: false } });
      return route.fulfill({ json: { ...identity, date, days: days.map(date => ({ date })), view: "coaches",
        coaches: [{ name: "Coach A", entries: [{ at: Date.parse(today), observed: "Team spacing", performance: "My feedback was clear", next: "Listen first" }] }] } });
    }
    expect(feed.canReflect).toBe(true);
    const saved = entries.get(date) || [];
    const own = mine.get(date) || [];
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      const { worked, adjust, next, scope, performance } = body;
      const personal = scope === "personal";
      expect(body).toEqual(personal ? { date, teamId, scope, revision: own.length, performance, next }
        : { date, teamId, scope: "team", revision: saved.length, worked, adjust, next });
      feed.writes.push(body);
      if (feed.rejectFirst && feed.writes.length === 1) {
        return route.fulfill({ status: 503, json: { ok: false, reason: "Save could not be confirmed." } });
      }
      if (personal) mine.set(date, [{ at: Date.parse(today), performance, next }, ...own]);
      else entries.set(date, [{ at: Date.parse(today), mine: true, worked, adjust, next }, ...saved]);
      feed.notices = feed.notices.filter(row => {
        if (row.kind !== "training-review" || row.date !== date) return true;
        if (personal) row.personalPending = false;
        else row.teamPending = false;
        return row.teamPending || row.personalPending;
      });
      return route.fulfill({ json: { ...identity, date, scope, saved: true } });
    }
    return route.fulfill({ json: {
      ...identity, date, revision: saved.length, entries: saved, personal: { revision: own.length, entries: own },
      days: days.map(day => ({ date: day, saved: entries.has(day), personalSaved: mine.has(day) })),
      notes: [{ label: "Pressing", note: "Move the line earlier" }],
    } });
  });
}

async function openClubSeasons(page) {
  await switchWorkspace(page, "admin");
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  await expect(page.locator(`${clubsPanel} #homeSeasonPicker summary`)).toBeVisible();
  await expect(page.locator(`${clubsPanel} [data-home-season-owner]`)).toContainText("QA Team");
  await expect(page.locator("#homeSeasonPicker")).toHaveCount(1);
}

async function openHome(page, baseURL, {
  role = "admin", canRename = true, renameConflict = false, schedule = defaultSchedule, agenda = [], agendaAge = {},
  workspace = "home", savedSeasonId = "", canPreviewWorkspaces = role === "admin", nowISO = "2026-12-04T15:00:00Z",
  selection = { homeSeasonId: null }, canSetHomeSeason = canPreviewWorkspaces, feed, players,
} = {}) {
  const origin = new URL(baseURL).origin;
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const central = await installSetPiecesCentralFixture(page);
  central.actor.app_metadata.role = role;
  if (role === "coach") central.actor.id = "qa-home-coach";
  if (feed) await installStaffFeed(page, central.actor, feed);
  await page.route("**/api/admin-users?me=1", route => route.fulfill({
    json: { ok: true, user: central.actor, canPreviewWorkspaces },
  }));
  const selectionKey = `football-home-season-v1:${JSON.stringify([central.actor.id, teamId])}`;
  const entries = { [scheduleKey]: schedule };
  const metadata = { [scheduleKey]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" } };
  if (players) {
    entries["football-player-profiles-v1"] = JSON.stringify({
      schemaVersion: 3, rosterVersion: "fs-player-qa", removedPlayerIds: [],
      players: players.map(p => ({ rosterType: "squad", countsInSquad: true, status: "available", ...p })),
    });
    metadata["football-player-profiles-v1"] = { revision: 2, organizationId: "set-pieces-org", moduleId: "player-profiles" };
  }
  await page.route("**/api/app-state**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.abort();
    return route.fulfill({ json: { ok: true, entries, metadata } });
  });
  await page.addInitScript(({ scheduleKey, schedule, selectionKey, savedSeasonId, nowISO }) => {
    const RealDate = Date;
    const now = new RealDate(nowISO).getTime();
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    localStorage.setItem(scheduleKey, schedule);
    if (savedSeasonId) localStorage.setItem(selectionKey, savedSeasonId);
  }, { scheduleKey, schedule, selectionKey, savedSeasonId, nowISO });

  const seasons = [{ ...summerSeason }];
  const creations = [];
  const renames = [];
  const selections = [];
  await page.route("**/api/team-seasons", (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: {
        ok: true, team: { id: teamId, name: "QA Team" }, canCreate: true, canRename, seasons,
        homeSeasonId: selection.homeSeasonId, canSetHomeSeason,
      } });
    }
    if (request.method() === "PATCH") {
      const changes = request.postDataJSON();
      if ("homeSeasonId" in changes) {
        selections.push(changes);
        if (!canSetHomeSeason || selection.reject) {
          return route.fulfill({ status: 409, json: { ok: false, reason: "The team selection could not be saved." } });
        }
        expect(changes.teamId).toBe(teamId);
        expect([null, ...seasons.map(s => s.id)]).toContain(changes.homeSeasonId);
        selection.homeSeasonId = changes.homeSeasonId;
        return route.fulfill({ json: { ok: true, teamId, homeSeasonId: selection.homeSeasonId } });
      }
      renames.push(changes);
      if (!canRename) return route.fulfill({ status: 403, json: { ok: false, reason: "You cannot rename seasons." } });
      if (renameConflict && renames.length === 1) {
        return route.fulfill({ status: 409, json: { ok: false, reason: "This name is already in use." } });
      }
      const season = seasons.find(({ id }) => id === changes.seasonId);
      if (!season) return route.fulfill({ status: 404, json: { ok: false, reason: "Season not found." } });
      season.label = changes.label;
      return route.fulfill({ json: { ok: true, season } });
    }
    if (request.method() !== "POST") return route.abort();
    const { label, startsOn, endsOn } = request.postDataJSON();
    creations.push(request.postDataJSON());
    const season = { id: "995f945e-43ac-48ce-98fd-a2d2ec3c68b0", label, startsOn, endsOn };
    seasons.push(season);
    return route.fulfill({ status: 201, json: { ok: true, season } });
  });

  await page.route("**/api/schedule-agenda?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("date");
    return route.fulfill({ json: {
      ok: true, enabled: true, timeZone: "America/New_York", date, ...agendaAge,
      entries: date === nowISO.slice(0, 10) ? agenda : [],
    } });
  });
  await page.goto(`/?workspace=${workspace}`, { waitUntil: "domcontentloaded" });
  if (workspace === "home") await waitForHome(page);
  else await page.waitForFunction(id => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === id, workspace);
  const picker = page.locator(`${clubsPanel} #homeSeasonPicker`);
  const calendar = page.locator("#dashboardSchedulePreview");
  const matches = page.locator(".dashboard-upcoming-lineup-card");
  const seasonControl = picker.locator("summary");
  return { picker, calendar, matches, seasonControl, creations, renames, selections, selectionKey };
}

test("Coach tools respect the selected season, reminders and keyboard navigation", async ({ page, baseURL }, info) => {
  const { picker, seasonControl } = await openHome(page, baseURL, { feed: { notices: [] } });
  const search = page.getByRole("combobox", { name: "Search Football Science" });
  const results = page.locator("#coachSearchResults");
  const dialog = page.locator(".coach-tools-dialog");
  await expect(search).toBeEditable();
  await expect(search).toHaveAttribute("aria-controls", "coachSearchResults");
  await page.screenshot({ path: info.outputPath("varsam-home.png") });
  await page.locator("#homeNotifications").click();
  await expect(dialog.locator("[data-ack]")).toBeHidden();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await expect(dialog).not.toContainText("Winter Cup");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await openClubSeasons(page);
  await seasonControl.click();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(seasonControl).toContainText(summerSeason.label);
  await switchWorkspace(page, "home");
  await search.click();
  await expect(search).toBeFocused();
  await search.fill("Cup");
  await expect(dialog).toBeHidden();
  await expect(results).toHaveRole("listbox");
  await expect(results.getByRole("option")).toHaveCount(1);
  await expect(results).toContainText("Summer Cup");
  await expect(results).not.toContainText("Winter Cup");
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(results).toBeHidden();
  await search.press("Tab");
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await search.fill("Summer Cup");
  await search.press("ArrowDown");
  const option = results.getByRole("option", { selected: true });
  await expect(option).toContainText("Summer Cup");
  await expect(search).toHaveAttribute("aria-activedescendant", await option.getAttribute("id"));
  await expect(search).toBeFocused();
  await search.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(page.locator('.schedule-planner-day[data-schedule-date="2026-08-15"]')).toHaveClass(/is-selected/);
  await expect(results).toBeHidden();
  await expect(dialog).toBeHidden();
});

test("Home preview under Next Match reads one reminder only on confirmation and opens the shared bell", async ({ page, baseURL }, info) => {
  const data = JSON.parse(defaultSchedule);
  data.events.push(
    { id: "drill-1", date: "2026-12-13", time: "11:00", type: "training", title: "First training" },
    { id: "drill-2", date: "2026-12-14", time: "11:00", type: "training", title: "Second training" },
  );
  await openHome(page, baseURL, { schedule: JSON.stringify(data), role: "coach", feed: { notices: scheduleChanges() } });
  const card = page.locator("[data-home-notifications]");
  const bell = page.locator("#homeNotifications");
  const dialog = page.locator(".coach-tools-dialog");
  await expect(card).not.toContainText(/Since last visit/i);
  await expect(card.locator(".home-notice .home-unread-dot")).toHaveCount(3);
  await expect(card.locator(".home-notice")).toHaveCount(3);
  await page.locator(".home-coach-day").screenshot({ path: info.outputPath("notices.png") });
  await expect(card).not.toContainText(/Summer Cup|Winter Cup|First training|Second training/);
  await card.getByRole("button", { name: /Pitch review/ }).click();
  await expect(card.locator(".home-notice-detail")).toContainText(/13:30.*14:00/);
  await expect(card.locator(".home-notice-detail")).toContainText("Pitch 1");
  await expect(card.locator("[data-notice-open]")).toHaveAccessibleName(/Open Schedule/);
  await card.locator("[data-notice-back]").click();
  await expect(card.locator(".home-notice .home-unread-dot")).toHaveCount(3);
  await card.getByRole("button", { name: /Pitch review/ }).click();
  await expect(card.locator("[data-notice-read]")).toHaveAccessibleName("Confirm");
  await card.locator("[data-notice-read]").click();
  await expect(card.locator(".home-notice .home-unread-dot")).toHaveCount(2);
  await expect(bell).toHaveAttribute("data-unread");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await expect(card.locator(".home-notice")).toHaveCount(2);
  await card.getByRole("button", { name: "View all" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Staff meeting");
  await expect(dialog).not.toContainText("Pitch review");
  await dialog.locator("[data-ack]").click();
  await page.keyboard.press("Escape");
  await expect(card.getByRole("status")).toContainText("up to date");
  await expect(card.locator(".home-unread-dot")).toHaveCount(0);
  await expect(bell).not.toHaveAttribute("data-unread");
});

test("Home To-do has a clickable heading and a clear empty state at desktop and mobile widths", async ({ page, baseURL }, info) => {
  const feed = { notices: [], canReflect: true, writes: [] };
  await openHome(page, baseURL, { role: "coach", feed });
  const card = page.getByRole("region", { name: "To-do" });
  const status = card.getByRole("status");
  await expect(status).toHaveText("You’re up to date");
  await expect(card.locator("[data-todo-summary]")).toHaveText("Tasks & updates");
  await expect(card.locator(".home-unread-dot, .home-notice-count")).toHaveCount(0);
  await expect(status.locator("svg")).toBeVisible();
  await expect(status.locator("svg")).toHaveCSS("border-radius", "50%");
  await expect(status).toHaveCSS("background-image", "none");
  expect(await status.evaluate(el => getComputedStyle(el, "::before").backgroundImage)).toBe("none");
  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await expect(card.getByRole("button", { name: "View all" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Training reflections" })).toHaveCount(0);
    await card.screenshot({ path: info.outputPath("todo-clear-" + width + ".png") });
    if (width === 1180) {
      await page.evaluate(() => document.body.classList.add("is-dark-mode"));
      await expect(status).toHaveCSS("background-image", "none");
      await card.screenshot({ path: info.outputPath("todo-dark.png") });
      await page.evaluate(() => document.body.classList.remove("is-dark-mode"));
    }
    const title = await card.getByRole("heading").boundingBox();
    await page.mouse.click(title.x + 4, title.y + 4);
    const dialog = page.getByRole("dialog", { name: "Notifications" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-reflections]")).toHaveCount(0);
    await expect(dialog.locator("footer")).toBeHidden();
    await dialog.getByRole("button", { name: "Close" }).click();
  }
  feed.partial = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(status).toHaveText("Some notifications are unavailable");
  await expect(card.locator(".home-todo-clear")).toHaveCount(0);
});

const reflectionShortcut = page => page.locator("#sessionPlannerWorkspace").getByRole("button", { name: "Training reflections" });

test("Training reflections is an icon just before Print in Team and GK mode", async ({ page, baseURL }, info) => {
  const feed = { canReflect: true, notices: [] };
  await openHome(page, baseURL, { role: "coach", workspace: "session-planner", feed });
  const shortcut = reflectionShortcut(page);
  const print = page.locator("[data-session-open-reflections] + [data-session-open-print]");
  for (const width of [1470, 390]) {
    await page.setViewportSize({ width, height: 763 });
    if (width === 390) await page.getByRole("button", { name: "GK mode" }).click();
    await expect(shortcut).toHaveText("");
    await expect(shortcut.locator("svg")).toBeVisible();
    await expect(print).toHaveAccessibleName(width === 390 ? "Print goalkeeper plan" : "Print");
    const [a, b] = await Promise.all([shortcut.boundingBox(), print.boundingBox()]);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    expect(a.y).toBeCloseTo(b.y, 0);
    expect(a.height).toBeCloseTo(b.height, 0);
    expect(a.width).toBeCloseTo(b.width, 0);
    await page.locator(".session-blocks-card .session-card-head").screenshot({ path: info.outputPath("session-header-" + width + ".png") });
    await shortcut.press("Enter");
    await expect(page.getByRole("dialog", { name: "Training reflections" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(shortcut).toBeFocused();
  }
});

test("Session Planner opens training history without acknowledging Home To-do messages", async ({ page, baseURL }, info) => {
  const feed = { canReflect: true, notices: [scheduleChanges()[0]] };
  await openHome(page, baseURL, { role: "coach", feed });
  const card = page.locator("[data-home-notifications]");
  const dots = card.locator(".home-notice .home-unread-dot");
  const history = page.getByRole("dialog", { name: "Notifications" });
  for (const width of [1470, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await expect(card.getByRole("heading", { name: "To-do" })).toBeVisible();
    await expect(card.locator(".is-bell, .home-notice-count, header .home-unread-dot")).toHaveCount(0);
    await expect(card.locator("header button")).toHaveCount(1);
    await expect(card.locator("header")).not.toContainText("Reflections");
    const visible = Math.min(3, feed.notices.length);
    await expect(card.locator("[data-todo-summary]")).toHaveText(width === 1470 ? "1 update" : "12 updates");
    await expect(dots).toHaveCount(visible);
    await expect(page.locator("#homeNotifications")).toHaveAttribute("data-unread");
    await expect(card.getByRole("button", { name: /Unread/ })).toHaveCount(visible);
    await expect(dots.first()).toHaveCSS("border-radius", "50%");
    expect(await dots.evaluateAll(els => els.every(el => {
      const box = el.getBoundingClientRect();
      const row = el.closest("button").getBoundingClientRect();
      return box.width > 0 && Math.abs(box.width - box.height) < 1 &&
        box.left > row.left + row.width / 2 && box.right < row.right && box.top > row.top && box.bottom < row.bottom;
    }))).toBe(true);
    await card.screenshot({ path: info.outputPath("home-todo-" + width + ".png") });
    await expect(card.getByRole("button", { name: "Training reflections" })).toHaveCount(0);
    await switchWorkspace(page, "session-planner");
    await reflectionShortcut(page).click();
    await expect(history).toBeHidden();
    await page.locator(".home-reflections [data-close]").click();
    await switchWorkspace(page, "home");
    await expect(dots).toHaveCount(visible);
    await expect(page.locator("#homeNotifications")).toHaveAttribute("data-unread");
    if (width === 1470) {
      feed.notices = Array.from({ length: 12 }, (_, i) => ({
        ...scheduleChanges()[0], title: "Update " + i, revision: i.toString(16).repeat(64),
      }));
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForHome(page);
    }
  }
});

test("Bell only shows new items across tabs, reloads and workspace changes", async ({ page, baseURL, context }) => {
  const options = { role: "coach", feed: { notices: scheduleChanges().slice(0, 1) } };
  await openHome(page, baseURL, options);
  const second = await context.newPage();
  await openHome(second, baseURL, options);
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await expect(bell).toHaveAttribute("data-unread");
  await expect(second.locator("#homeNotifications")).toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog).toContainText("Team briefing");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(bell).toHaveAccessibleName("Notifications");
  await expect(second.locator("#homeNotifications")).not.toHaveAttribute("data-unread");
  await second.close();
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await expect(bell).not.toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Schedule", exact: true }).first().click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(bell).not.toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
});

test("Closing the bell leaves reminders below the visible part of the list unread", async ({ page, baseURL }) => {
  await openHome(page, baseURL, { role: "coach", feed: { notices: scheduleChanges() } });
  await page.setViewportSize({ width: 844, height: 225 });
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await expect(bell).toHaveAttribute("data-unread");
  await bell.press("Enter");
  const rows = dialog.locator("[data-notice-kind=schedule-change]");
  await expect(rows).toHaveCount(3);
  const title = async row => {
    const text = await row.innerText();
    return scheduleChanges().find(item => text.includes(item.title)).title;
  };
  const firstTitle = await title(rows.first());
  const last = rows.last();
  const lastTitle = await title(last);
  await expect(rows.first()).toBeInViewport();
  await expect(last).toHaveCount(1);
  await expect(last).not.toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  await bell.press("Enter");
  await expect(dialog).not.toContainText(firstTitle);
  await expect(dialog).toContainText(lastTitle);
  await dialog.locator("[data-ack]").click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
});

test("Choosing a schedule change opens its date once on Home and leaves the event in Schedule", async ({ page, baseURL }) => {
  const { calendar } = await openHome(page, baseURL, { role: "coach", feed: { notices: scheduleChanges() } });
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  const card = page.locator("[data-home-notifications]");
  await card.getByRole("button", { name: /Pitch review/ }).click();
  await card.locator("[data-notice-open]").click();
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-12-13"]')).toHaveClass(/is-selected/);
  await expect(bell).toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog).not.toContainText("Pitch review");
  await dialog.getByRole("button", { name: /Team briefing/ }).click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-12-12"]')).toHaveClass(/is-selected/);
  await expect(bell).toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.locator("[data-unread]")).toHaveCount(1);
  await dialog.getByRole("button", { name: /Staff meeting/ }).click();
  await expect(bell).not.toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await page.keyboard.press("Escape");
  await switchWorkspace(page, "schedule");
  await expect(page.locator('.schedule-planner-day[data-schedule-date="2026-12-12"]')).toContainText("Winter Cup");
});

for (const [role, kinds, sticky] of [
  ["coach", ["reflections", "idp-reviews", "availability"], ["reflections", "idp-reviews"]],
  ["medical", ["body-medical", "medical-followup", "rtp-review"], ["body-medical", "medical-followup", "rtp-review"]],
  ["performance", ["body-performance", "rpe-missing", "wellness-complete"], ["rpe-missing"]],
]) {
  test(`Home shows ${role} updates and keeps outstanding work after closing the bell`, async ({ page, baseURL }, info) => {
    const notices = kinds.map((kind, i) => ({
      kind, date: today, count: kind === "wellness-complete" ? 22 : i + 1, total: 22, revision: "def"[i].repeat(64),
    }));
    // A mismatched source must be filtered even if the server accidentally includes one.
    const foreign = role === "medical" ? "reflections" : "body-medical";
    notices.push(scheduleChanges()[0], { kind: foreign, date: today, count: 1, revision: "0".repeat(64) });
    await openHome(page, baseURL, { role, feed: { notices, canReflect: role === "coach" } });
    const card = page.locator("[data-home-notifications]");
    await expect(card.locator(".home-notice")).toHaveCount(3);
    await expect(card.locator("[data-todo-summary]")).toHaveText(role === "medical" ? "2 tasks · 2 updates" : "1 task · 3 updates");
    const unread = ["reflections", "availability", "body-medical", "body-performance", "wellness-complete", "schedule-change"];
    for (const row of await card.locator(".home-notice").all()) {
      const kind = await row.getAttribute("data-notice-kind");
      await expect(row.locator(".home-unread-dot")).toHaveCount(unread.includes(kind) ? 1 : 0);
    }
    await expect(card.locator("[data-reflections]")).toHaveCount(0);
    await card.screenshot({ path: info.outputPath(`home-${role}-notifications.png`) });
    const dialog = page.getByRole("dialog", { name: "Notifications" });
    await card.locator("[data-notices-all]").click();
    await expect(dialog.locator("[data-reflections]")).toHaveCount(0);
    await expect(dialog.locator("[data-ack]")).toBeVisible();
    await expect(dialog.locator("[data-notice-kind]")).toHaveCount(4);
    await expect(dialog.locator(`[data-notice-kind="${foreign}"]`)).toHaveCount(0);
    for (const kind of [...kinds, "schedule-change"]) {
      await expect(dialog.locator(`[data-notice-kind="${kind}"]`)).toHaveCount(1);
    }
    await expect(dialog).not.toContainText("Winter Cup");
    await dialog.locator("[data-close]").click();
    const hasUnread = role !== "performance";
    await expect(page.locator("#homeNotifications")).toHaveAccessibleName(hasUnread ? "Notifications, unread" : "Notifications");
    await expect(card.locator(".home-unread-dot")).toHaveCount(hasUnread ? 1 : 0);
    for (const kind of sticky) {
      const row = card.locator(`.home-notice[data-notice-kind="${kind}"]`);
      await expect(row).toBeVisible();
      await row.click();
      await expect(card.locator("[data-notice-back]")).toBeVisible();
      await expect(card.locator("[data-notice-read]")).toHaveCount(0);
      if (role === "performance") await expect(card.locator("[data-notice-open]")).toHaveCount(0);
      await card.locator("[data-notice-back]").click();
    }
  });
}

test("Grouped FS Player feedback previews only matched senders and preserves the player picker", async ({ page, baseURL }, info) => {
  const players = ["Avery Stone", "Lara West", "Mia Reed", "Other Player"].map((name, i) => ({ name, id: "qa-" + i, number: 11 + i }));
  const feed = { notices: [{ kind: "reflections", date: today, count: 3, playerIds: ["qa-0", "qa-1", "qa-2"], revision: "f".repeat(64) }] };
  await openHome(page, baseURL, { role: "coach", feed, players });
  await page.setViewportSize({ width: 390, height: 763 });
  const card = page.locator("[data-home-notifications]");
  const row = card.locator('[data-notice-kind="reflections"]');
  await expect(row.locator(".home-sender-photo")).toHaveCount(2);
  await expect(row.locator(".home-unread-dot")).toBeVisible();
  await expect(row).toContainText("Avery");
  await expect(row).toContainText("Lara");
  await expect(row).toContainText("+1");
  await expect(row).not.toContainText("Other");
  await card.screenshot({ path: info.outputPath("group.png") });
  await row.click();
  await expect(card.locator("[data-player-index]")).toHaveCount(3);
  await expect(card).toContainText("Mia Reed");
  await expect(card).not.toContainText("Other Player");
});

test("FS Player receipts clear only the matching sender and ignore a stale refresh", async ({ page, baseURL }) => {
  const players = [{ id: "qa-one", name: "Avery Stone" }, { id: "qa-two", name: "Mia Reed" }];
  const notice = { kind: "reflections", date: today, count: 2, playerIds: players.map(p => p.id), revision: "f".repeat(64) };
  await openHome(page, baseURL, { role: "coach", players, feed: { notices: [notice] } });
  const bell = page.locator("#homeNotifications");
  const row = page.locator('.home-notice[data-notice-kind="reflections"]');
  await expect(row).toContainText("Avery & Mia");
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let requests = 0;
  await page.route("**/api/home-notices**", async route => {
    const first = ++requests === 1;
    if (first) await delayed;
    await route.fulfill({ json: {
      ok: true, userId: "qa-home-coach", teamId, role: "coach", today,
      notices: first ? [notice] : [{ ...notice, count: 1, playerIds: ["qa-two"], revision: "e".repeat(64) }],
    } });
  });
  const read = (playerId, userId = "qa-home-coach", team = teamId) => page.evaluate(detail => {
    window.dispatchEvent(new CustomEvent("idp:player-feedback-read", { detail }));
  }, { playerId, userId, teamId: team });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  try {
    await expect.poll(() => requests).toBe(1);
    await read("qa-two", "other-coach");
    await read("qa-two", "qa-home-coach", "other-team");
    await expect(row).toContainText("Avery & Mia");
    await read("qa-one");
    await expect(row).toContainText("Mia Reed");
    await expect(bell).toHaveAttribute("data-unread");
  } finally {
    release();
  }
  await expect.poll(() => requests).toBe(2);
  await expect(row).toContainText("Mia Reed");
  await expect(bell).toHaveAttribute("data-unread");
});

for (const from of ["bell", "Home card"]) {
  test("FS Player reflection opens the correct player's feedback directly from the " + from, async ({ page, baseURL }, info) => {
    const profile = { playerId: "qa-reply", playerName: "Avery Stone", status: "active", primaryOwnerId: "qa-home-coach" };
    const players = [{ id: profile.playerId, name: profile.playerName, number: "11",
      photoUrl: from === "bell" ? "/assets/pwa/icon-192.png" : "data:image/png;base64,AAAA" }];
    const feedback = { id: "fd7eafb9-e2f4-4051-9196-5156f35a0e81", createdAt: "2026-12-01T14:30:00Z",
      message: from === "bell" ? "My runs in behind" : "My runs\n".repeat(110).trim() };
    const feed = { canReflect: true, notices: [
      { kind: "reflections", date: today, count: 1, playerIds: [profile.playerId], revision: "d".repeat(64) },
      { kind: "training-review", date: "2026-12-03", teamPending: true, personalPending: false, revision: "e".repeat(64) },
    ] };
    const writes = [];
    await openHome(page, baseURL, { role: "coach", feed, players });
    await page.setViewportSize({ width: 1180, height: 763 });
    // The IDP receipt should update the bell before the full feed responds.
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    await page.route("**/api/home-notices**", async route => {
      if (writes.length) await gate;
      return route.fallback();
    });
    await page.route("**/api/idp**", route => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      const action = query.get("action");
      if (request.method() !== "GET") writes.push([action, query.get("playerId"), request.postDataJSON()]);
      if (action === "dashboard") return route.fulfill({ json: { players: [
        { profile: { ...profile, playerId: "other", playerName: "Another player" } }, { profile },
      ] } });
      if (action === "player-feedback-status") {
        if (writes.length) feed.notices = feed.notices.filter(row => row.kind !== "reflections");
        return route.fulfill({ json: { ok: true, hasUnread: !writes.length } });
      }
      if (action === "player-feedback") return route.fulfill({ json: { feedback: query.get("playerId") === profile.playerId ? [feedback] : [] } });
      if (action === "player" && query.get("playerId") === profile.playerId) return route.fulfill({ json: { profile, focuses: [] } });
      return route.fulfill({ json: {} });
    });
    const bell = page.locator("#homeNotifications");
    await expect(bell).toHaveAttribute("data-unread");
    if (from === "bell") await bell.click();
    const parent = from === "bell" ? page.getByRole("dialog", { name: "Notifications" }) : page.locator("[data-home-notifications]");
    await expect(parent.locator('[data-notice-kind="reflections"]')).toBeVisible();
    await expect(parent.locator(".home-sender-copy")).toContainText(profile.playerName);
    await expect(parent.locator(".home-sender-tag")).toHaveText("#11");
    await expect(parent.locator(".home-unread-dot")).toHaveCount(from === "bell" ? 0 : 1);
    if (from === "bell") await expect(parent.locator("[data-unread]")).toHaveCount(1);
    await expect(parent).not.toContainText(feedback.message);
    if (from === "bell") await expect.poll(() => parent.locator(".home-sender-photo img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    else await expect(parent.locator(".home-sender-photo.is-initials strong")).toHaveText("AS");
    await parent.screenshot({ path: info.outputPath("sender.png") });
    expect(writes).toEqual([]);
    await parent.locator('[data-notice-kind="reflections"]').click();
    const dialog = page.getByRole("dialog", { name: "Player feedback" });
    await expect(dialog.getByText(profile.playerName)).toBeVisible();
    await expect(dialog.getByText(feedback.message)).toBeVisible();
    try {
      await expect.poll(() => writes).toEqual([["player-feedback-status", profile.playerId, { cardVisible: true, seenIds: [feedback.id] }]]);
      await expect(bell).not.toHaveAttribute("data-unread");
      await expect(bell).toHaveAccessibleName("Notifications");
    } finally {
      resume();
    }
    await dialog.getByRole("button", { name: "Close" }).click();
    await switchWorkspace(page, "home");
    await expect(page.locator('.home-notice[data-notice-kind="training-review"]')).toBeVisible();
    await expect(page.locator('.home-notice[data-notice-kind="reflections"]')).toHaveCount(0);
    await expect(bell).not.toHaveAttribute("data-unread");
  });
}

test("My reflection arrives on an open Home, opens from the bell and clears only on a confirmed personal save", async ({ page, baseURL }, info) => {
  const feed = { canReflect: true, days: [today], writes: [], notices: [], rejectFirst: true, trainingRefreshMs: 500 };
  await openHome(page, baseURL, { role: "coach", feed });
  const card = page.locator("[data-home-notifications]");
  const bell = page.locator("#homeNotifications");
  const task = card.locator('[data-notice-kind="training-review"]');
  await expect(card.getByRole("status")).toContainText("up to date");
  await expect(bell).not.toHaveAttribute("data-unread");
  feed.trainingRefreshMs = undefined;
  feed.notices.push({ kind: "training-review", date: today, start: "09:00", end: "10:00", time: "10:00",
    personalPending: true, teamPending: false, revision: "b".repeat(64) });
  await expect(task).toContainText("My reflection");
  await expect(task).toContainText("Today’s training · 09:00–10:00");
  await expect(card.locator("[data-todo-summary]")).toHaveText("1 task");
  await expect(bell).toHaveAttribute("data-unread");
  await card.screenshot({ path: info.outputPath("home-my-reflection.png") });
  await bell.click();
  const inbox = page.getByRole("dialog", { name: "Notifications" });
  await inbox.locator('[data-notice-kind="training-review"][data-unread]').click();
  const dialog = page.getByRole("dialog", { name: "Training reflections" });
  await expect(dialog.getByRole("combobox", { name: "Training day" })).toHaveValue(today);
  await expect(dialog.locator('[data-switch="personal"]')).toHaveAttribute("aria-pressed", "true");
  await dialog.locator('[name="performance"]').fill("Clearer cues");
  await dialog.locator('[name="next"]').fill("Give players time");
  const save = dialog.getByRole("button", { name: "Save my reflection" });
  await save.click();
  await expect(dialog.locator("[data-message]")).toContainText("Save not confirmed");
  await expect(task).toHaveCount(1);
  await expect(bell).toHaveAttribute("data-unread");
  await save.click();
  await expect(dialog.locator(".reflection-success")).toBeVisible();
  expect(feed.writes[1]).toMatchObject({ scope: "personal", date: today, teamId });
  await dialog.locator("[data-close]").click();
  await expect(task).toHaveCount(0);
  await expect(bell).not.toHaveAttribute("data-unread");
});

test("Training feedback survives dismissal, reload and failed saves until the team and personal reflections are saved", async ({ page, baseURL }, info) => {
  const date = "2026-12-03";
  const feed = { canReflect: true, writes: [], rejectFirst: true, notices: [
    { kind: "training-review", date, teamPending: true, personalPending: true, time: "13:30", start: "11:00", end: "12:30", revision: "b".repeat(64) },
  ] };
  await openHome(page, baseURL, { role: "coach", feed });
  const card = page.locator("[data-home-notifications]");
  const review = card.locator('.home-notice[data-notice-kind="training-review"]');
  const bell = page.locator("#homeNotifications");
  const notifications = page.getByRole("dialog", { name: "Notifications" });
  const reflection = page.locator(".home-reflections");
  const day = reflection.getByRole("combobox", { name: "Training day" });
  await expect(review).toBeVisible();
  await expect(review.locator(".home-unread-dot")).toHaveCount(1);
  await bell.click();
  await expect(notifications.locator("[data-ack]")).toBeHidden();
  await notifications.locator("[data-close]").click();
  await review.click();
  await expect(day).toHaveValue(date);
  await expect(reflection.locator('[data-switch="personal"]')).toHaveAttribute("aria-pressed", "true");
  await reflection.screenshot({ path: info.outputPath("training-reflection.png") });
  await reflection.locator("[data-close]").click();
  await expect(bell).toHaveAttribute("data-unread");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await review.click();
  await reflection.locator('[data-switch="team"]').click();
  await reflection.getByText(/Exercise notes/).click();
  await expect(reflection.getByText("Move the line earlier")).toBeVisible();
  const submit = reflection.locator('button[type="submit"]');
  const answers = { worked: "Early pressure", adjust: "Distances", next: "Build-up" };
  await reflection.locator('[name="worked"]').fill(answers.worked);
  await submit.click();
  expect(feed.writes).toHaveLength(0);
  await reflection.locator('[name="adjust"]').fill(answers.adjust);
  await reflection.locator('[name="next"]').fill(answers.next);
  await submit.click();
  await expect(reflection.locator("[data-message]")).toContainText("Save not confirmed");
  await expect(reflection.locator('[name="next"]')).toHaveValue(answers.next);
  await expect(review).toHaveCount(1);
  await submit.click();
  await expect(reflection.locator(".reflection-success")).toBeVisible();
  expect(feed.writes[1]).toEqual({ ...answers, scope: "team", date, teamId, revision: 0 });
  await expect(reflection.locator('[data-switch="coaches"]')).toHaveCount(0);
  await reflection.locator("[data-close]").click();
  await expect(review).toContainText("My reflection");
  await expect(bell).toHaveAttribute("data-unread");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await review.click();
  await expect(reflection.locator('[name="performance"]')).toBeVisible();
  await expect(reflection).toContainText("readers selected in Admin");
  await expect(reflection.locator("#homeReflectionForm textarea")).toHaveCount(2);
  await expect(reflection).not.toContainText("How did you see");
  await reflection.screenshot({ path: info.outputPath("my-reflection.png") });
  const thoughts = { performance: "I waited too long", next: "Coach earlier" };
  for (const [key, value] of Object.entries(thoughts)) await reflection.locator('[name="' + key + '"]').fill(value);
  await submit.click();
  await expect(reflection.locator(".reflection-success")).toBeVisible();
  expect(feed.writes[2]).toEqual({ ...thoughts, scope: "personal", date, teamId, revision: 0 });
  await reflection.locator("[data-close]").click();
  await expect(card.getByRole("status")).toContainText("up to date");
  await expect(bell).not.toHaveAttribute("data-unread");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await switchWorkspace(page, "session-planner");
  await reflectionShortcut(page).click();
  await expect(reflection.locator(".reflection-history")).toContainText(answers.worked);
  await expect(reflection).not.toContainText(thoughts.performance);
  await reflection.screenshot({ path: info.outputPath("training-history.png") });
  await day.selectOption("2026-12-02");
  await expect(reflection.locator('[name="worked"]')).toHaveValue("");
  await day.selectOption(date);
  await expect(reflection.locator(".reflection-history")).toContainText(answers.next);
  await reflection.locator('.reflection-modes [data-switch="personal"]').click();
  await expect(reflection.locator(".reflection-history")).toContainText(thoughts.performance);
  await expect(reflection.locator(".reflection-history dd")).toHaveText([thoughts.performance, thoughts.next]);
  await reflection.locator("[data-close]").click();
  await switchWorkspace(page, "home");
  await expect(review).toHaveCount(0);
});

const coachReviewShortcut = page => page.locator(".platform-nav-more-menu button").filter({ hasText: "Season Review · Coaches" });

test("The owner writes team and personal reflections in Sessions and uses Season Review for coaches", async ({ page, baseURL }) => {
  const feed = { readers: true, reads: 0, canReflect: true, writes: [], notices: [] };
  await openHome(page, baseURL, { role: "admin", feed, canPreviewWorkspaces: true });
  await switchWorkspace(page, "session-planner");
  await reflectionShortcut(page).click();
  const editor = page.getByRole("dialog", { name: "Training reflections" });
  await expect(editor.locator(".reflection-modes button")).toHaveText(["Team", "My reflection"]);
  await editor.getByRole("button", { name: "My reflection" }).click();
  await expect(editor.locator('[name="performance"]')).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(coachReviewShortcut(page)).toHaveCount(0);
  await expect(page.locator('[data-open-workspace="season-review"]')).toHaveCount(1);
  expect(feed.reads).toBe(0);
});

for (const role of ["admin", "performance"]) {
  test("Individual reflections for an authorized reader are separate and read-only · " + role, async ({ page, baseURL }, info) => {
    const feed = { readers: true, reads: 0, canReflect: role === "admin", writes: [], notices: [] };
    await openHome(page, baseURL, { role, feed, canPreviewWorkspaces: false });
    await switchWorkspace(page, "session-planner");
    const shortcut = reflectionShortcut(page);
    await expect(shortcut).toBeVisible({ visible: role === "admin" });
    if (role === "admin") {
      await shortcut.click();
      const editor = page.getByRole("dialog", { name: "Training reflections" });
      await expect(editor.locator(".reflection-modes button")).toHaveText(["Team", "My reflection"]);
      await editor.getByRole("button", { name: "Close" }).click();
    }
    await page.locator(".platform-nav-more-trigger").click();
    await expect(page.locator('[data-open-workspace="season-review"]')).toHaveCount(0);
    expect(feed.reads).toBe(0);
    await coachReviewShortcut(page).click();
    const dialog = page.getByRole("dialog", { name: "Season Review · Coaches" });
    await dialog.getByText("Coach A", { exact: false }).first().click();
    await expect(dialog.getByText("Team spacing")).toBeVisible();
    await expect(dialog.getByText("My feedback was clear")).toBeVisible();
    await expect(dialog.locator("textarea, [data-add], [type=submit], [data-switch]")).toHaveCount(0);
    await dialog.screenshot({ path: info.outputPath("reader-" + role + ".png") });
    feed.readers = false;
    if (role === "admin") await dialog.getByRole("combobox", { name: "Training day" }).selectOption("2026-12-02");
    else await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("My feedback was clear")).toHaveCount(0);
    await expect(coachReviewShortcut(page)).toHaveCount(0);
    await expect(shortcut).toBeVisible({ visible: role === "admin" });
    expect(feed.writes).toHaveLength(0);
    expect(feed.reads).toBe(role === "admin" ? 2 : 1);
  });
}

test("Home search filters in place, dismisses outside and opens the clicked match", async ({ page, baseURL }, info) => {
  await openHome(page, baseURL);
  await page.setViewportSize({ width: 1180, height: 763 });
  const search = page.locator("#coachSearch");
  const results = page.locator("#coachSearchResults");
  await page.keyboard.press("Meta+k");
  await expect(search).toBeFocused();
  await search.fill("Cup");
  await expect(results.getByRole("option")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("home-filtered-1180.png") });
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(results.getByRole("option").first()).toBeVisible();
  await search.fill("Cup");
  await search.press("ArrowDown");
  const selectedId = await search.getAttribute("aria-activedescendant");
  expect(selectedId).toBeTruthy();
  await search.press("ArrowDown");
  await expect(search).not.toHaveAttribute("aria-activedescendant", selectedId);
  await search.press("ArrowUp");
  await expect(search).toHaveAttribute("aria-activedescendant", selectedId);
  await search.fill("nonexistent fixture");
  await expect(results.getByRole("option")).toHaveCount(0);
  await search.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await search.fill("Cup");
  await expect(results.getByRole("option")).toHaveCount(2);
  await page.locator(".platform-home-hero h1").click();
  await expect(results).toBeHidden();
  await search.click();
  await search.fill("Cup");
  await results.getByRole("option").filter({ hasText: "Winter Cup" }).click();
  await expect(page.locator('.schedule-planner-day[data-schedule-date="2026-12-12"]')).toHaveClass(/is-selected/);
  await expect(search).toBeHidden();
});

test("Home search lets coaches browse categories, refine a query and open the selected result", async ({ page, baseURL }, info) => {
  const data = JSON.parse(defaultSchedule);
  data.events.push({ id: "session", date: "2026-12-08", type: "training", title: "Cup preparation", time: "10:00" });
  await openHome(page, baseURL, { schedule: JSON.stringify(data) });
  await page.setViewportSize({ width: 1470, height: 763 });
  const field = page.getByRole("combobox", { name: "Search Football Science" });
  const filters = page.getByRole("group", { name: "Search in" });
  const results = page.locator("#coachSearchResults");
  await field.click();
  const matches = filters.getByRole("button", { name: "Matches" });
  await matches.click();
  await expect(matches).toHaveAttribute("aria-pressed", "true");
  await matches.hover();
  const selectedColors = await matches.evaluate(button => {
    const style = getComputedStyle(button);
    return [style.backgroundColor, style.color];
  });
  await filters.getByRole("button", { name: "All" }).hover();
  await expect(matches).toHaveCSS("background-color", selectedColors[0]);
  await expect(matches).toHaveCSS("color", selectedColors[1]);
  await matches.hover();
  await expect(field).toBeFocused();
  await expect(results.getByRole("option")).toHaveText([/Winter Cup/, /Summer Cup/]);
  await expect(results.getByRole("option", { selected: true })).toContainText("Winter Cup");
  await page.screenshot({ path: info.outputPath("home-search-matches.png") });
  await field.fill("Cup");
  await filters.getByRole("button", { name: "Sessions" }).click();
  await expect(field).toHaveValue("Cup");
  await expect(results.getByRole("option")).toHaveText([/Cup preparation.*10:00/]);
  await field.press("Escape");
  await expect(filters).toBeHidden();
  await field.click();
  await expect(filters.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  await field.press("Tab");
  await expect(filters.getByRole("button", { name: "All" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(filters.getByRole("button", { name: "Players" })).toHaveAttribute("aria-pressed", "true");
  await expect(field).toBeFocused();
  await filters.getByRole("button", { name: "Sessions" }).click();
  await field.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "session-planner");
  await expect(page.locator('[data-session-date="2026-12-08"]')).toHaveClass(/is-active|is-selected/);
});

test("Clubs & teams can switch Home seasons, show all dates and create a cross-year season", async ({ page, baseURL }, info) => {
  const { picker, calendar, matches, seasonControl, creations, selections } = await openHome(page, baseURL);
  await expect(matches).toContainText("Winter Cup");
  await expect(calendar.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await openClubSeasons(page);
  await expect(seasonControl).toContainText("All seasons");
  await expect(picker.locator(".home-season-trigger svg")).toBeVisible();
  await page.screenshot({ path: info.outputPath("admin-seasons.png") });

  await seasonControl.click();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(seasonControl).toContainText(summerSeason.label);
  await switchWorkspace(page, "home");
  await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
  await expect(page.locator(".dashboard-presentation-date")).toHaveText(["Mon 24 Aug 2026", "Mon 24 Aug 2026"]);
  await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(calendar.getByRole("button", { name: "Go to today" })).toBeDisabled();
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-08-15"]')).toHaveAccessibleName(/Summer Cup/);
  await expect(matches).not.toContainText("Winter Cup");

  await openClubSeasons(page);
  await seasonControl.click();
  await picker.getByRole("button", { name: "All seasons", exact: true }).click();
  await expect(seasonControl).toContainText("All seasons");
  await switchWorkspace(page, "home");
  await expect(matches).toContainText("Winter Cup");
  const today = calendar.getByRole("button", { name: "Go to today" });
  await expect(today).toBeEnabled();
  await today.click();
  await expect(calendar.getByRole("button", { name: "Friday, 4 December 2026" })).toHaveClass(/is-today/);

  await page.setViewportSize({ width: 390, height: 720 });
  await openClubSeasons(page);
  await seasonControl.click();
  await page.screenshot({ path: info.outputPath("admin-seasons-mobile.png") });
  await picker.getByRole("button", { name: "New season" }).click();
  const dialog = page.getByRole("dialog", { name: "New season" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Season name").fill("2027–28");
  await dialog.getByLabel("Start date").fill("2027-08-15");
  await dialog.getByLabel("End date").fill("2027-07-01");
  await dialog.getByRole("button", { name: "Create season" }).click();
  await expect(dialog.getByRole("alert")).toContainText("the end date on or after the start date");
  expect(creations).toHaveLength(0);
  await dialog.getByLabel("End date").fill("2028-05-22");
  await dialog.getByRole("button", { name: "Create season" }).click();
  await expect(dialog).toBeHidden();
  await expect(seasonControl).toContainText("2027–28");
  expect(creations).toEqual([{ teamId, label: "2027–28", startsOn: "2027-08-15", endsOn: "2028-05-22" }]);
  expect(selections).toEqual([
    { teamId, homeSeasonId: summerSeason.id },
    { teamId, homeSeasonId: null },
    { teamId, homeSeasonId: "995f945e-43ac-48ce-98fd-a2d2ec3c68b0" },
  ]);
  await switchWorkspace(page, "home");
  await expect(calendar.getByRole("heading", { name: "August 2027" })).toBeVisible();
  await expect(page.locator(".dashboard-presentation-date")).toHaveText(["Sun 15 Aug 2027", "Sun 15 Aug 2027"]);
  await expect(calendar.getByRole("button", { name: "Previous month" })).toBeDisabled();

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await expect(calendar.getByRole("heading", { name: "August 2027" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await openClubSeasons(page);
  await expect(seasonControl).toContainText("2027–28");
});

test("Clubs & teams renames the selected season without changing dates or the active Home filter", async ({ page, baseURL }) => {
  const { picker, calendar, matches, seasonControl, creations, renames } = await openHome(page, baseURL, { renameConflict: true });
  const rename = picker.getByRole("button", { name: "Rename season", exact: true });
  await openClubSeasons(page);
  await seasonControl.click();
  await expect(rename).toBeHidden();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(seasonControl).toContainText(summerSeason.label);
  await switchWorkspace(page, "home");
  await expect(calendar.getByRole("heading", { name: "August" })).toBeVisible();
  await expect(matches).not.toContainText("Winter Cup");

  await page.setViewportSize({ width: 390, height: 720 });
  await openClubSeasons(page);
  await seasonControl.click();
  const range = await picker.getByRole("button", { name: /Summer 2026/ }).locator("small").textContent();
  await expect(rename).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await rename.click();
  const dialog = page.getByRole("dialog", { name: "Rename season", exact: true });
  const name = dialog.getByLabel("Season name");
  const save = dialog.getByRole("button", { name: "Save name", exact: true });
  await expect(dialog).toBeInViewport();
  await expect(save).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect(name).toHaveValue(summerSeason.label);
  await expect(dialog.getByLabel("Start date")).toBeHidden();
  await expect(dialog.getByLabel("End date")).toBeHidden();
  await name.fill("  Summer Series  ");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("This name is already in use.");
  await expect(seasonControl).toContainText(summerSeason.label);
  await expect(name).toHaveValue("  Summer Series  ");
  await expect(save).toBeEnabled();
  const request = { teamId, seasonId: summerSeason.id, label: "Summer Series" };
  expect(renames).toEqual([request]);

  await save.click();
  await expect(dialog).toBeHidden();
  await expect(seasonControl).toContainText("Summer Series");
  expect(renames).toEqual([request, request]);
  expect(creations).toEqual([]);

  await switchWorkspace(page, "home");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-08-15"]')).toHaveAccessibleName(/Summer Cup/);
  await expect(matches).not.toContainText("Winter Cup");
  await openClubSeasons(page);
  await expect(seasonControl).toContainText("Summer Series");
  await seasonControl.click();
  await expect(picker.getByRole("button", { name: /Summer Series/ }).locator("small")).toHaveText(range);
  await picker.getByRole("button", { name: "All seasons", exact: true }).click();
  await expect(seasonControl).toContainText("All seasons");
  await seasonControl.click();
  await expect(rename).toBeHidden();
  await switchWorkspace(page, "home");
  await expect(matches).toContainText("Winter Cup");
});

test("direct Admin launch shows the server team and respects canRename=false", async ({ page, baseURL }) => {
  const { picker, seasonControl, calendar, renames, selectionKey } = await openHome(page, baseURL, {
    workspace: "admin", canRename: false,
  });
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  await expect(picker.locator("[data-home-season-owner]")).toContainText("QA Team");
  await expect(seasonControl).toContainText("All seasons");
  await seasonControl.click();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(seasonControl).toContainText(summerSeason.label);
  await seasonControl.click();
  await expect(picker.getByRole("button", { name: "New season", exact: true })).toBeVisible();
  await expect(picker.getByRole("button", { name: "Rename season", exact: true })).toBeHidden();
  expect(renames).toEqual([]);
  expect(await page.evaluate((key) => localStorage.getItem(key), selectionKey)).toBe(summerSeason.id);
  await switchWorkspace(page, "home");
  await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
});

test("An Admin selection reaches a different coach on Home and clearing it refreshes their open calendar", async ({ page, browser, baseURL }) => {
  const selection = { homeSeasonId: null };
  const { picker, seasonControl } = await openHome(page, baseURL, { selection, workspace: "admin" });
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  await expect(picker.locator("[data-home-season-owner]")).toContainText("QA Team");
  await seasonControl.click();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(seasonControl).toContainText(summerSeason.label);

  const coach = await browser.newPage({ baseURL, serviceWorkers: "block" });
  try {
    const { calendar, matches, selections } = await openHome(coach, baseURL, { selection, role: "coach", canRename: false });
    await expect(coach.locator(".home-season-trigger")).toBeHidden();
    await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
    await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
    await expect(matches).not.toContainText("Winter Cup");
    await coach.locator("#coachSearch").fill("Cup");
    await expect(coach.locator("#coachSearchResults").getByRole("option")).toHaveText([/Summer Cup/]);
    await coach.keyboard.press("Escape");

    await seasonControl.click();
    await picker.getByRole("button", { name: "All seasons", exact: true }).click();
    await expect(seasonControl).toContainText("All seasons");
    await coach.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(calendar.getByRole("heading", { name: "December 2026" })).toBeVisible();
    await expect(matches).toContainText("Winter Cup");
    expect(selections).toEqual([]);
  } finally {
    await coach.close();
  }
});

test("A rejected team change keeps the confirmed Home season", async ({ page, baseURL }) => {
  const selection = { homeSeasonId: summerSeason.id, reject: true };
  const { picker, calendar, seasonControl, selections } = await openHome(page, baseURL, { selection });
  await openClubSeasons(page);
  await expect(seasonControl).toContainText(summerSeason.label);
  await seasonControl.click();
  await picker.getByRole("button", { name: "All seasons", exact: true }).click();
  const error = picker.locator(".home-season-load-error");
  await expect(error).toBeVisible();
  await expect(error).toContainText("The team selection could not be saved.");
  expect(selections).toEqual([{ teamId, homeSeasonId: null }]);
  await expect(seasonControl).toContainText(summerSeason.label);
  await switchWorkspace(page, "home");
  await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
});

for (const role of ["coach", "admin"]) {
  test(`${role} without Admin access follows the team selection over their old local preference`, async ({ page, baseURL }) => {
    const selection = { homeSeasonId: null };
    const { calendar, matches, selectionKey, selections } = await openHome(page, baseURL, {
      selection, role, canPreviewWorkspaces: false, canRename: false, savedSeasonId: summerSeason.id,
    });
    await expect(page.locator(".home-season-trigger")).toBeHidden();
    await expect(calendar.getByRole("heading", { name: "December 2026" })).toBeVisible();
    await expect(matches).toContainText("Winter Cup");
    await page.locator("#coachSearch").fill("Cup");
    const results = page.locator("#coachSearchResults");
    await expect(results.getByRole("option")).toHaveCount(2);
    await expect(results).toContainText("Summer Cup");
    await expect(results).toContainText("Winter Cup");
    expect(await page.evaluate((key) => localStorage.getItem(key), selectionKey)).toBe(summerSeason.id);
    await page.keyboard.press("Escape");
    selection.homeSeasonId = summerSeason.id;
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForHome(page);
    await expect(calendar.getByRole("heading", { name: "August 2026" })).toBeVisible();
    await expect(matches).not.toContainText("Winter Cup");
    expect(selections).toEqual([]);
  });
}

for (const [city, timezoneId, zone, label, now, range, next] of [
  ["NY", "America/New_York", "EST", "Eastern Time", "09:00", "09:30–10:00", "11:00–12:00"],
  ["LA", "America/Los_Angeles", "PST", "Pacific Time", "06:00", "06:30–07:00", "08:00–09:00"],
]) {
  test.describe("Home activity time · " + city, () => {
    test.use({ timezoneId });

    test("The banner, timeline and activity details agree on device time", async ({ page, baseURL }, info) => {
      await openHome(page, baseURL, { role: "coach", nowISO: "2027-01-04T14:00:00Z", agenda: [
        { title: "Building A walkthrough", start: "09:30", end: "10:00", audience: "TEAM" },
        { title: "WMSP Open House", start: "11:00", end: "12:00", audience: "TEAM" },
      ] });
      const rows = page.locator(".home-timeline .home-row");
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText(range.slice(0, 5));
      await expect(page.locator(".home-banner .home-feature-info")).toContainText(range);
      await expect(page.locator(".home-now")).toContainText("Now · " + now);
      await rows.first().click();
      const dialog = page.locator(".home-activity");
      const time = dialog.locator(".home-activity-time");
      const original = time.locator(".home-schedule-time");
      await expect(time).toBeVisible();
      await expect(time.locator(".home-local-range")).toContainText(range);
      for (const value of [zone, label, "30 min"]) await expect(time).toContainText(value);
      await expect(time).not.toContainText("America/");
      if (city === "LA") {
        await expect(original).toBeVisible();
        await expect(original).toContainText("09:30–10:00");
        await expect(original).toContainText("EST");
      } else {
        await expect(original).toBeHidden();
      }
      for (const [width, height] of [[1180, 763], [390, 800]]) {
        await page.setViewportSize({ width, height });
        expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await dialog.screenshot({ path: info.outputPath(`time-${city}-${width}.png`) });
      }
      const jump = dialog.getByRole("button", { name: /Next activity/ });
      await expect(jump).toContainText(next.slice(0, 5));
      await jump.click();
      await expect(dialog.getByRole("heading")).toHaveText("WMSP Open House");
      await expect(time.locator(".home-local-range")).toContainText(next);
      await expect(time).toContainText(zone);
      await expect(time).toContainText("60 min");
      if (city === "LA") await expect(original).toContainText("11:00–12:00");
    });
  });
}

test("Home shows the last complete programme and its age only in the timeline", async ({ page, baseURL }) => {
  await openHome(page, baseURL, { role: "coach", agenda: [
    { title: "Video review", start: "11:00", end: "12:30", audience: "STAFF" },
  ], agendaAge: { freshForMs: 0, capturedMs: Date.parse("2026-12-04T14:00:00Z"), remainingMs: 82800000 } });
  const timeline = page.locator(".home-timeline");
  await expect(timeline.getByRole("status")).toContainText(/Sync delayed.*09:00/);
  await expect(timeline.locator(".home-row")).toContainText("Video review");
  await expect(page.locator(".home-feature")).not.toContainText("Video review");
  await timeline.getByRole("button", { name: "Next day" }).click();
  await expect(timeline).not.toContainText("Video review");
  await expect(timeline.getByRole("status")).toContainText("Sync delayed");
});

test("Home activity time updates an open dialog after the device changes timezone", async ({ page, baseURL }) => {
  const device = await page.context().newCDPSession(page);
  await device.send("Emulation.setTimezoneOverride", { timezoneId: "America/New_York" });
  await openHome(page, baseURL, { role: "coach", agenda: [
    { title: "Training", start: "11:00", end: "12:30", audience: "TEAM" },
  ] });
  await page.locator(".home-row").click();
  const range = page.locator(".home-activity .home-local-range");
  await expect(range).toContainText("11:00–12:30 EST");
  await device.send("Emulation.setTimezoneOverride", { timezoneId: "America/Chicago" });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(range).toContainText("10:00–11:30 CST");
  await expect(page.locator(".home-schedule-time")).toContainText("11:00–12:30 EST");
  await expect(page.locator(".home-timeline-head .home-zone")).toHaveText("CST");
  await expect(page.locator(".home-row .home-timing")).toContainText("10:00");
  await expect(page.locator(".home-activity [data-home-close]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".home-row")).toBeFocused();
  await expect(range).toBeHidden();
});

const easternTest = test.extend({ timezoneId: "America/New_York" });

easternTest("Home aligns single-title fixtures and shows only the published club slots in Day Schedule", async ({ page, baseURL }, info) => {
  const events = [
    { id: "training", date: "2026-12-04", type: "training", title: "Training" },
    { id: "lift", date: "2026-12-04", type: "training", title: "Lift" },
    { id: "idp", date: "2026-12-04", type: "training", title: "IDP" },
    { id: "game", date: "2026-12-12", type: "match", title: "Orlando" },
  ];
  const schedule = JSON.stringify({ ...JSON.parse(defaultSchedule), events });
  await openHome(page, baseURL, { schedule, agenda: [
    { title: "Preseason Trip (IMG)", start: null, end: null, audience: "TEAM" },
    { title: "NCC Training", start: "11:00", end: "12:30", audience: "TEAM", location: "Pitch 1" },
    { title: "Lift on field", start: "14:30", end: "15:30", audience: "TEAM", location: "Locker room" },
    { title: "IDP on field", start: "14:30", end: "15:00", audience: "TEAM" },
  ] });
  const rows = page.locator(".home-timeline .home-row");
  await expect(rows).toHaveText([
    /Preseason Trip \(IMG\).*All day/s, /NCC Training.*11:00.*90 min/s,
    /Lift on field.*14:30.*60 min/s, /IDP on field.*14:30.*30 min/s,
  ]);
  await expect(rows.nth(1).locator(".is-pitch svg")).toBeVisible();
  await expect(rows.nth(2).locator(".is-lift svg")).toBeVisible();
  await expect(rows.nth(3).locator(".is-idp svg")).toBeVisible();
  await expect(rows.nth(1).locator(".home-copy small")).toHaveText("Pitch 1");
  await expect(page.locator(".home-banner .home-feature-place")).toHaveText("Pitch 1");
  await expect(rows.nth(2).locator(".home-copy small")).toHaveText("Locker room");
  await expect(rows.nth(3).locator(".home-copy small")).toHaveCount(0);
  await expect(page.locator(".home-day-list")).not.toContainText(/Team agenda|NCC Schedule/);
  await rows.nth(2).click();
  const dialog = page.locator(".home-activity");
  await expect(dialog.locator("header .is-lift svg")).toBeVisible();
  await expect(dialog.locator(".home-event-location")).toHaveText("Locker room");
  await expect(dialog.locator(".home-day-hops .is-idp svg")).toBeVisible();
  const time = dialog.locator(".home-activity-time");
  await expect(time).toContainText("14:30–15:30");
  await expect(time).toContainText("60 min");
  await dialog.getByRole("button", { name: /Next activity/ }).click();
  await expect(dialog.locator("header .is-idp svg")).toBeVisible();
  await expect(dialog.locator(".home-event-location")).toHaveCount(0);
  await expect(dialog.locator(".home-day-hops .is-lift svg")).toBeVisible();
  await expect(time).toContainText("14:30–15:00");
  await expect(time).toContainText("30 min");
  await expect(dialog.getByRole("button", { name: /Next activity/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const banner = page.locator(".dashboard-match-banner");
  await expect(banner.locator("strong")).toHaveText(["NCC", "TBD", "Orlando"]);
  for (const width of [1418, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const offset = await banner.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const clock = node.querySelector(".dashboard-match-time").getBoundingClientRect();
      return Math.abs(clock.left + clock.width / 2 - box.left - box.width / 2);
    });
    expect(offset).toBeLessThan(1);
    await banner.screenshot({ path: info.outputPath("home-single-" + width + ".png") });
    await page.locator(".home-feature").screenshot({ path: info.outputPath("home-date-" + width + ".png") });
  }
});

test("Home shows opponent crests in Fixtures and falls back to a shield if a crest fails", async ({ page, baseURL }, info) => {
  const events = ["Louisville", "Orlando - NCC", "NCC - Carolina Ascent", "Playoff"].map((title, i) => ({
    id: "match-" + i, date: "2026-12-" + (12 + i), type: "match", title,
  }));
  await openHome(page, baseURL, { schedule: JSON.stringify({ ...JSON.parse(defaultSchedule), events }) });
  const banner = page.locator(".dashboard-match-banner");
  const opponent = banner.locator(".dashboard-match-title");
  const logo = opponent.locator("img");
  await expect(logo).toHaveAttribute("src", /racing-louisville\.svg$/);
  await expect(banner).toHaveCSS("background-image", /229, 239, 250.*238, 234, 244/);
  await expect.poll(() => logo.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(opponent.locator(".dashboard-match-shield")).toBeHidden();
  await banner.screenshot({ path: info.outputPath("louisville.png") });

  await logo.evaluate((img) => { img.src = "data:image/png,broken"; });
  await expect(logo).toBeHidden();
  await expect(opponent.locator(".dashboard-match-shield")).toBeVisible();
  await expect(opponent.locator(".dashboard-match-shield")).toHaveText("LOU");
  await expect(banner).toHaveCSS("background-image", /229, 239, 250.*238, 234, 244/);
  await banner.screenshot({ path: info.outputPath("shield.png") });

  await page.locator(".dashboard-match-history summary").click();
  const fixtures = page.locator(".dashboard-match-fixture");
  await expect(fixtures).toHaveCount(4);
  await expect(fixtures.last().locator(".dashboard-match-shield")).toHaveText("✦");
  await expect.poll(() => fixtures.locator("img").evaluateAll((images) => images.filter((img) => img.naturalWidth).length)).toBe(3);
  await page.locator(".dashboard-match-history-menu").screenshot({ path: info.outputPath("fixtures.png") });
  await fixtures.nth(1).click();
  await expect(banner.locator("strong")).toHaveText(["Orlando", "TBD", "NCC"]);
  await expect(banner.locator(".dashboard-match-team").first().locator("img")).toHaveAttribute("src", /orlando-pride\.svg$/);
  await expect(banner).toHaveCSS("background-image", /240, 234, 249.*229, 239, 250/);
  await page.evaluate(() => document.body.classList.add("is-dark-mode"));
  await expect(banner).toHaveCSS("background-image", /57, 46, 83.*39, 60, 86/);
});

easternTest("Home keeps empty agenda days clear while the overview opens the planned training date", async ({ page, baseURL }, info) => {
  const schedule = JSON.parse(defaultSchedule);
  schedule.events = [
    { id: "first", date: "2026-12-04", type: "training", title: "Training", time: "10:00", note: "Pitch 1" },
    { id: "second", date: "2026-12-07", type: "training", title: "Training", time: "09:00" },
    { id: "game", date: "2026-12-12", type: "match", title: "NCC - Boston", time: "15:00" },
  ];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { calendar } = await openHome(page, baseURL, { schedule: JSON.stringify(schedule), agenda: [
    { title: "Technical Staff Meeting", start: "08:15", end: "08:45", audience: "STAFF" },
    { title: "Team Meeting", start: "09:00", end: "09:25", audience: "TEAM" },
    { title: "Training", start: "10:00", end: "11:15", audience: "TEAM" },
    { title: "Team lunch", start: "12:00", end: "12:45", audience: "TEAM" },
    { title: "Set pieces review", start: "13:30", end: "14:00", audience: "TEAM" },
  ] });
  const day = page.locator(".home-timeline");
  await expect(day.locator(".home-row")).toHaveCount(5);
  await expect(day.locator(".home-check")).toHaveCount(2);
  await expect(day.locator(".is-next")).toContainText("Training");
  await expect(day.locator(".home-now")).toHaveText("Now · 10:00");
  await page.screenshot({ path: info.outputPath("home-timeline.png"), fullPage: true });
  await calendar.locator('[data-dashboard-select-schedule-date="2026-12-07"]').click();
  await expect(day).toContainText("No scheduled activities");
  await expect(day.locator(".home-row")).toHaveCount(0);
  await expect(page.locator(".home-banner")).toContainText("09:00");
  await page.locator(".home-banner").getByRole("button", { name: "Open session" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "session-planner");
  await expect(page.locator('[data-session-date="2026-12-07"]')).toHaveClass(/is-active|is-selected/);
  expect(errors).toEqual([]);
});
