import { expect, test } from "@playwright/test";
import { button, exercise, openRoom } from "./helpers/performance-lift.mjs";

// Model a dropped request separately from a real HTTP response (including
// denials). Only fixture traffic is intercepted. Writes must never be replayed.
async function interrupt(page, kind) {
  await page.addInitScript(mode => {
    const original = window.fetch.bind(window);
    window.liftReads = [];
    window.fetch = async (path, options = {}) => {
      const url = new URL(typeof path === "string" ? path : path.url, location.href);
      const profile = url.pathname === "/api/admin-users" && url.searchParams.has("me");
      const central = url.pathname === "/api/app-state";
      if (url.pathname === "/api/performance-load-plan" && mode === "denied") {
        return new Response("{}", { status: 403 });
      }
      if ((profile || central) && options.method === "GET" && !window.restoreLiftReads) {
        window.liftReads.push(profile ? "profile" : "sync");
        if (mode === "slow" && central) {
          window.pendingTeamRead ||= new Promise(resolve => { window.completeTeamRead = resolve; });
          await window.pendingTeamRead;
        }
        if (mode === "transport") throw new TypeError("Failed to fetch");
        if (mode === "missing" || mode === "denied" || (mode === "team" && central)) {
          return new Response("{}", { status: 503 });
        }
      }
      return original(path, options);
    };
  }, kind);
}

test("a dropped profile and team read still allow staff to open only Lift", async ({ page }) => {
  await interrupt(page, "transport");
  const { room, lift } = await openRoom(page, { board: true });
  await expect(button(lift, "Program library")).toBeVisible();
  await expect(button(room, "Overview")).toHaveCount(0);
  await expect(room.getByLabel("Lift calendar")).toBeHidden();
  await expect(room.locator("[data-lift-calendar-notice]")).toBeHidden();
  await button(lift, "Open program for Alex Example").click();
  await expect(room.getByLabel("Lift calendar")).toBeVisible();
  await expect(room.locator("[data-lift-calendar-notice]")).toBeVisible();
  expect(await page.evaluate(() => window.liftReads)).toEqual(expect.arrayContaining(["profile", "sync"]));
});

test("when profile and team reads fail, the Lift link still uses verified server data and publishes once", async ({ page }) => {
  await interrupt(page, "missing");
  const { room, lift, mock } = await openRoom(page, { board: true });
  await expect(button(lift, "Create program")).toBeVisible();
  await expect(button(room, "Overview")).toHaveCount(0);
  await expect(room.locator("[data-lift-calendar-notice]")).toBeHidden();
  await expect(page.locator("#platformSaveWarning")).toBeVisible();
  expect(await page.evaluate(() => window.liftReads)).toContain("sync");
  await button(lift, "Create program").click();
  await lift.getByLabel("Program name").fill("Library test");
  await exercise(lift, "Step up");
  await button(lift, "Save program").click();
  await expect(lift.getByRole("status")).toContainText("saved to the program library");
  await button(lift, "Program library").click();
  const dialog = lift.getByRole("dialog");
  await button(dialog, /Library test/).click();
  await dialog.getByRole("combobox", { name: "Player", exact: true }).selectOption("two");
  await button(dialog, "Prepare draft").click();
  await expect(lift.getByRole("status")).toContainText("unsaved draft");
  await expect(room.locator("[data-lift-calendar-notice]")).toBeVisible();
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("status")).toContainText("Published to FS Player for Blair Example");
  expect(mock.writes).toHaveLength(1);
  expect(mock.writes[0]).toMatchObject({ action: "publish", title: "Library test", playerId: "two" });
  expect(mock.otherPerformanceRequests).toEqual([]);
});

test("a slow team read never blocks staff Lift and restores the calendar on the board", async ({ page }) => {
  await interrupt(page, "slow");
  const { room, lift, mock } = await openRoom(page, { role: "performance", board: true });
  const notice = room.locator("[data-lift-calendar-notice]");
  await expect(button(lift, "Program library")).toBeVisible();
  await expect(notice).not.toHaveAttribute("hidden");
  await page.evaluate(() => window.completeTeamRead());
  await expect(notice).toHaveAttribute("hidden");
  await expect(button(lift, "Create program")).toBeVisible();
  await button(lift, "Open program for Alex Example").click();
  await expect(room.getByLabel("Lift calendar")).toBeVisible();
  await expect(notice).toBeHidden();
  expect(mock.calls.sort()).toEqual(["2026-11-23", "2026-11-30"]);
});

test("an owner can start Lift during a team outage and keep the editor through central recovery", async ({ page }) => {
  await interrupt(page, "team");
  const { lift, mock } = await openRoom(page, { board: true });
  await button(lift, "Create program").click();
  await lift.getByLabel("Program name").fill("Keep my draft");
  await exercise(lift, "Step up");
  await page.evaluate(async () => {
    window.restoreLiftReads = true;
    await window.footballScienceCentralState.hydrate({ fresh: true });
  });
  await expect(page.locator("#platformSaveWarning")).toBeHidden();
  await expect(lift.getByLabel("Program name")).toHaveValue("Keep my draft");
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Step up");
  expect(mock.writes).toEqual([]);
});

test("no roster or editor is exposed if the Lift API denies access during an outage", async ({ page }) => {
  await interrupt(page, "denied");
  const { room, lift } = await openRoom(page, { board: true });
  await expect(lift.getByRole("alert")).toContainText("Lift access is unavailable");
  await expect(button(lift, "Program library")).toHaveCount(0);
  await expect(room.getByText("Alex Example")).toHaveCount(0);
});
