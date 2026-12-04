import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

const teamId = "423faaf2-9a7a-4892-a851-b37516d24387";
const scheduleKey = "football-schedule-v1";
const schedule = JSON.stringify({
  importVersion: "ncc-2026-numbers-v1",
  selectedDate: "2026-12-04",
  selectedYear: 2026,
  selectedMonthIndex: 11,
  events: [
    { id: "summer-match", date: "2026-08-15", type: "match", title: "Summer Cup" },
    { id: "december-match", date: "2026-12-12", type: "match", title: "Winter Cup" },
  ],
});

test("Home can switch seasons, show all dates and create a cross-year season", async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  await installSetPiecesCentralFixture(page);
  await page.route("**/api/app-state**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.abort();
    return route.fulfill({ json: {
      ok: true,
      entries: { [scheduleKey]: schedule },
      metadata: { [scheduleKey]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" } },
    } });
  });
  await page.addInitScript(({ scheduleKey, schedule }) => {
    const RealDate = Date;
    const now = new RealDate("2026-12-04T15:00:00Z").getTime();
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    localStorage.setItem(scheduleKey, schedule);
  }, { scheduleKey, schedule });

  const seasons = [{ id: "575bacf9-ddb6-4203-8e05-918e895074d8", label: "Summer 2026", startsOn: "2026-06-01", endsOn: "2026-08-24" }];
  const creations = [];
  await page.route("**/api/team-seasons", (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: { ok: true, team: { id: teamId, name: "QA Team" }, canCreate: true, seasons } });
    }
    if (request.method() !== "POST") return route.abort();
    const { label, startsOn, endsOn } = request.postDataJSON();
    creations.push(request.postDataJSON());
    const season = { id: "995f945e-43ac-48ce-98fd-a2d2ec3c68b0", label, startsOn, endsOn };
    seasons.push(season);
    return route.fulfill({ status: 201, json: { ok: true, season } });
  });

  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  const picker = page.locator("#homeSeasonPicker");
  const calendar = page.locator("#dashboardSchedulePreview");
  const matches = page.locator(".dashboard-upcoming-lineup-card");
  const seasonControl = picker.getByText("All seasons", { exact: true }).first();
  const homeModal = page.locator("#dashboardModalRoot:not([hidden])");
  await expect(seasonControl).toBeVisible();
  const dismiss = homeModal.locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  await expect(matches).toContainText("Winter Cup");
  await expect(calendar.getByRole("heading", { name: "December" })).toBeVisible();

  await seasonControl.click();
  await picker.getByRole("button", { name: /Summer 2026/ }).click();
  await expect(calendar.getByRole("heading", { name: "August" })).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(calendar.getByRole("button", { name: "Go to today" })).toBeDisabled();
  await expect(calendar.locator('[data-dashboard-select-schedule-date="2026-08-15"]')).toHaveAccessibleName(/Summer Cup/);
  await expect(matches).not.toContainText("Winter Cup");
  await expect(page.locator("#dashboardDate")).toContainText("Friday 4 December");

  await picker.locator("summary").click();
  await picker.getByRole("button", { name: "All seasons", exact: true }).click();
  await expect(matches).toContainText("Winter Cup");
  await expect(calendar.getByRole("button", { name: "Go to today" })).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 720 });
  await picker.locator("summary").click();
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
  await expect(picker.locator("summary")).toContainText("2027–28");
  expect(creations).toEqual([{ teamId, label: "2027–28", startsOn: "2027-08-15", endsOn: "2028-05-22" }]);
  await expect(calendar.getByRole("heading", { name: "August" })).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Previous month" })).toBeDisabled();

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(picker.locator("summary")).toContainText("2027–28");
  await expect(calendar.getByRole("heading", { name: "August" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
