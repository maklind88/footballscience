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

async function openClubSeasons(page) {
  await switchWorkspace(page, "admin");
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  await expect(page.locator(`${clubsPanel} #homeSeasonPicker summary`)).toBeVisible();
  await expect(page.locator(`${clubsPanel} [data-home-season-owner]`)).toContainText("QA Team");
  await expect(page.locator("#homeSeasonPicker")).toHaveCount(1);
}

async function openHome(page, baseURL, {
  role = "admin", canRename = true, renameConflict = false, schedule = defaultSchedule, agenda = [],
  workspace = "home", savedSeasonId = "", canPreviewWorkspaces = role === "admin",
  selection = { homeSeasonId: null }, canSetHomeSeason = canPreviewWorkspaces,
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
  await page.route("**/api/admin-users?me=1", route => route.fulfill({
    json: { ok: true, user: central.actor, canPreviewWorkspaces },
  }));
  const selectionKey = `football-home-season-v1:${JSON.stringify([central.actor.id, teamId])}`;
  await page.route("**/api/app-state**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.abort();
    return route.fulfill({ json: {
      ok: true,
      entries: { [scheduleKey]: schedule },
      metadata: { [scheduleKey]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" } },
    } });
  });
  await page.addInitScript(({ scheduleKey, schedule, selectionKey, savedSeasonId }) => {
    const RealDate = Date;
    const now = new RealDate("2026-12-04T15:00:00Z").getTime();
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    localStorage.setItem(scheduleKey, schedule);
    if (savedSeasonId) localStorage.setItem(selectionKey, savedSeasonId);
  }, { scheduleKey, schedule, selectionKey, savedSeasonId });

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
      ok: true, enabled: true, timeZone: "America/New_York", date,
      entries: date === "2026-12-04" ? agenda : [],
    } });
  });
  await page.goto(`/?workspace=${workspace}`, { waitUntil: "domcontentloaded" });
  if (workspace === "home") await waitForHome(page);
  else await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "admin");
  const picker = page.locator(`${clubsPanel} #homeSeasonPicker`);
  const calendar = page.locator("#dashboardSchedulePreview");
  const matches = page.locator(".dashboard-upcoming-lineup-card");
  const seasonControl = picker.locator("summary");
  return { picker, calendar, matches, seasonControl, creations, renames, selections, selectionKey };
}

test("Coach tools respect the selected season, reminders and keyboard navigation", async ({ page, baseURL }, info) => {
  const { picker, seasonControl } = await openHome(page, baseURL);
  const search = page.getByRole("combobox", { name: "Search Football Science" });
  const results = page.locator("#coachSearchResults");
  const dialog = page.locator(".coach-tools-dialog");
  await expect(search).toBeEditable();
  await expect(search).toHaveAttribute("aria-controls", "coachSearchResults");
  await page.screenshot({ path: info.outputPath("varsam-home.png") });
  await page.locator("#homeNotifications").click();
  await expect(dialog).toContainText("Winter Cup");
  await dialog.locator("[data-ack]").click();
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
  await openHome(page, baseURL, { schedule: JSON.stringify(data) });
  const card = page.locator("[data-home-notifications]");
  const bell = page.locator("#homeNotifications");
  const dialog = page.locator(".coach-tools-dialog");
  await expect(card).not.toContainText(/Since last visit/i);
  await expect(card.locator(".home-notice-count")).toHaveText("3");
  await expect(card.locator(".home-notice")).toHaveCount(3);
  await page.locator(".home-coach-day").screenshot({ path: info.outputPath("notices.png") });
  await expect(card).not.toContainText("Summer Cup");
  await card.getByRole("button", { name: /First training/ }).click();
  await card.locator("[data-notice-back]").click();
  await expect(card.locator(".home-notice-count")).toHaveText("3");
  await card.getByRole("button", { name: /First training/ }).click();
  await card.getByRole("button", { name: "Mark as read" }).click();
  await expect(card.locator(".home-notice-count")).toHaveText("2");
  await expect(bell).toHaveAttribute("data-unread");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHome(page);
  await expect(card.locator(".home-notice")).toHaveCount(2);
  await card.getByRole("button", { name: "View all" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Second training");
  await expect(dialog).not.toContainText("First training");
  await dialog.locator("[data-ack]").click();
  await page.keyboard.press("Escape");
  await expect(card.getByRole("status")).toContainText("up to date");
  await expect(bell).not.toHaveAttribute("data-unread");
});

test("Bell only shows new items across tabs, reloads and workspace changes", async ({ page, baseURL, context }) => {
  await openHome(page, baseURL);
  const second = await context.newPage();
  await openHome(second, baseURL);
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await expect(bell).toHaveAttribute("data-unread");
  await expect(second.locator("#homeNotifications")).toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog).toContainText("Winter Cup");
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
  const data = JSON.parse(defaultSchedule);
  data.events.push(
    { id: "training-1", date: "2026-12-13", type: "training", title: "First training" },
    { id: "training-2", date: "2026-12-14", type: "training", title: "Last training" },
  );
  await openHome(page, baseURL, { schedule: JSON.stringify(data) });
  await page.setViewportSize({ width: 844, height: 225 });
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await bell.press("Enter");
  await expect(dialog.getByText("Winter Cup", { exact: true })).toBeInViewport();
  const last = dialog.getByRole("button", { name: /Last training/ });
  await expect(last).toHaveCount(1);
  await expect(last).not.toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  await bell.press("Enter");
  await expect(dialog).not.toContainText("Winter Cup");
  await expect(dialog).toContainText("Last training");
  await dialog.locator("[data-ack]").click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
});

test("Choosing a bell reminder opens its date once and leaves the event in Schedule", async ({ page, baseURL }) => {
  await openHome(page, baseURL);
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await bell.click();
  await dialog.getByRole("button", { name: /Winter Cup/ }).click();
  const day = page.locator('.schedule-planner-day[data-schedule-date="2026-12-12"]');
  await expect(day).toHaveClass(/is-selected/);
  await expect(day).toContainText("Winter Cup");
  await expect(bell).not.toHaveAttribute("data-unread");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
});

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

test("Home aligns single-title fixtures and shows only the published club slots in Day Schedule", async ({ page, baseURL }, info) => {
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
  await expect(rows.nth(2).locator(".home-copy small")).toHaveText("Locker room");
  await expect(rows.nth(3).locator(".home-copy small")).toHaveCount(0);
  await expect(page.locator(".home-day-list")).not.toContainText(/Team agenda|NCC Schedule/);
  await rows.nth(2).click();
  const dialog = page.locator(".home-activity");
  await expect(dialog.locator("header .is-lift svg")).toBeVisible();
  await expect(dialog.locator(".home-event-location")).toHaveText("Locker room");
  await expect(dialog.locator(".home-day-hops .is-idp svg")).toBeVisible();
  await expect(dialog).toContainText("14:30–15:30 · 60 min");
  await dialog.getByRole("button", { name: /Next activity/ }).click();
  await expect(dialog.locator("header .is-idp svg")).toBeVisible();
  await expect(dialog.locator(".home-event-location")).toHaveCount(0);
  await expect(dialog.locator(".home-day-hops .is-lift svg")).toBeVisible();
  await expect(dialog).toContainText("14:30–15:00 · 30 min");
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
  await expect.poll(() => logo.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(opponent.locator(".dashboard-match-shield")).toBeHidden();
  await banner.screenshot({ path: info.outputPath("louisville.png") });

  await logo.evaluate((img) => { img.src = "data:image/png,broken"; });
  await expect(logo).toBeHidden();
  await expect(opponent.locator(".dashboard-match-shield")).toBeVisible();
  await expect(opponent.locator(".dashboard-match-shield")).toHaveText("LOU");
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
});

test("Home keeps empty agenda days clear while the overview opens the planned training date", async ({ page, baseURL }, info) => {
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
