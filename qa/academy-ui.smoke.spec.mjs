import { test, expect } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

async function openAcademy(page) {
  await enableSelectablePlatformTheme(page);
  await page.clock.setFixedTime(new Date("2027-01-05T16:00:00Z"));
  await page.addInitScript(() => {
    if (localStorage.getItem("football-player-profiles-v1")) return;
    localStorage.setItem("football-workspace-hub-v3", JSON.stringify({ workspaceAccess: {
      academy: { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"], users: { "dev-user-mak": "edit" } },
    } }));
    const players = Array.from({ length: 7 }, (_, index) => ({
      id: "test-guest-" + index,
      name: ["A Player", "Test Guest", "Third Player", "Fourth Player", "Test Long-Name", "Day Player", "Another Guest"][index],
      primaryRole: "CB", position: "Defender", rosterType: "academy", countsInSquad: false,
    }));
    const dates = ["2027-01-05", "2027-01-07", "2027-01-08", "2027-01-09"];
    const members = players.slice(0, 6).map(({ id }, i) => ({
      playerId: id, from: dates[0],
      days: {
        [dates[0]]: { status: "available", reason: "" },
        [dates[1]]: { status: "available", reason: "" },
        [dates[2]]: { status: i >= 3 ? "available" : "unavailable", reason: i >= 3 ? "" : "Camp" },
        [dates[3]]: { status: i >= 3 ? "scheduled" : "unavailable", reason: i >= 3 ? "" : "Camp" },
      },
    }));
    // Prior bookings and times are retained on disk if a day is removed from Schedule.
    members[0].days["2027-01-06"] = { status: "scheduled", reason: "" };
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-academy-ui", selectedPlayerId: players[0].id,
      players, removedPlayerIds: [], academy: { members, calendar: { "2027-01-06": { time: "13:30", label: "Training" } } },
    }));
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedDate: dates[0], importVersion: "ncc-2026-numbers-v1",
      events: dates.map(date => ({ id: "test-" + date, date, type: "training", title: "Training", time: "11:00" })),
    }));
    localStorage.setItem("football-session-planner-v3", JSON.stringify({
      selectedDate: dates[0], sessions: {
        [dates[1]]: { id: "qa-session", date: dates[1], title: "Training", selectedBlockId: "test-block",
          blocks: [{ id: "test-block", title: "Rondo", minutes: 10, intensity: 3, diagram: "empty" }] },
      },
    }));
  });
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const root = page.locator("#academyWorkspace");
  await expect(root.locator(".academy-matrix tbody tr")).toHaveCount(6, { timeout: 25000 });
  return root;
}

test("Academy week and sessions share one date, with editable reasons and unavailable players excluded", async ({ page }) => {
  const root = await openAcademy(page);
  const action = name => root.locator(`[data-academy="${name}"]`);
  const cell = date => root.locator(`[data-academy="edit"][data-player="test-guest-0"][data-date="2027-01-${date}"]`);
  await expect(action("week")).toHaveAttribute("aria-pressed", "true");
  const unscheduled = root.locator(".academy-matrix thead th").nth(3);
  await expect(unscheduled.locator("small")).toHaveText("–");
  await expect(unscheduled.locator("button")).toHaveCount(0);
  await expect(cell("06")).toHaveClass(/academy-available/);
  await cell("06").click();
  await expect(root.locator('[data-choice="scheduled"]')).toBeDisabled();
  await page.keyboard.press("Escape");
  await cell("05").click();
  await root.locator('[data-choice="scheduled"]').click();
  await expect(cell("05")).toHaveClass(/academy-scheduled/);
  await action("sessions").click();
  const checkbox = root.locator('[data-academy-book][data-player="test-guest-0"]');
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await action("week").click();
  await expect(cell("05")).toHaveClass(/academy-available/);
  await cell("07").click();
  await root.locator('[data-choice="unavailable"]').click();
  await root.locator("[data-academy-reason]").selectOption("custom");
  await root.locator("[data-academy-custom]").fill("Camp <day> & team");
  await action("save").click();
  await expect(cell("07")).toHaveAttribute("title", /Camp <day> & team/);
  await action("sessions").click();
  await expect(checkbox).toBeDisabled();
  await action("next").click();
  await expect(root.getByText("No training sessions this week.")).toBeVisible();
  await action("today").click();
  await expect(checkbox).toBeEnabled();
  await root.locator("[data-academy-date]").fill("2027-01-09");
  await expect(checkbox).toBeDisabled();
  await root.locator("[data-academy-date]").fill("2027-01-05");
  await expect(checkbox).toBeEnabled();
});

test("Academy adds an existing training guest and opens the planned day in Sessions", async ({ page }) => {
  const root = await openAcademy(page);
  const action = name => root.locator(`[data-academy="${name}"]`);
  await action("players").click();
  await expect(root.getByRole("button", { name: /import/i })).toHaveCount(0);
  await root.locator("[data-academy-guest]").selectOption("test-guest-6");
  await action("add").click();
  await expect(root.locator(".academy-matrix tbody tr")).toHaveCount(7);
  const planned = root.locator('[data-player="test-guest-6"][data-date="2027-01-07"]');
  await expect(planned).toHaveClass(/academy-unknown/);
  await planned.click();
  await root.locator('[data-choice="scheduled"]').click();
  await expect(planned).toHaveClass(/academy-scheduled/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(root.locator(".academy-matrix tbody tr")).toHaveCount(7);
  await expect(root.locator('[data-player="test-guest-0"][data-date="2027-01-07"]')).toHaveClass(/academy-available/);
  await expect(root.locator('[data-player="test-guest-5"][data-date="2027-01-09"]')).toHaveClass(/academy-scheduled/);
  await expect(planned).toHaveClass(/academy-scheduled/);
  await root.locator('[data-academy="day"][data-date="2027-01-07"]').click();
  await action("open").click();
  const planner = page.locator("#sessionPlannerWorkspace");
  await expect(planner.locator('[data-session-date="2027-01-07"]')).toHaveClass(/is-active/);
  await expect(planner.getByText("Academy scheduled · 1")).toBeVisible();
  await expect(planner.locator("[data-session-open-player-board]")).toBeVisible();
  await planner.locator("[data-session-open-player-board]").click();
  const board = page.locator(".session-player-board-overlay");
  await expect(board.locator('[data-session-player-board-token="test-guest-6"]')).toHaveCount(1);
  await expect(board.locator('[data-session-player-board-token="test-guest-0"]')).toHaveCount(0);
});

test("Academy retains every player and date at mobile widths and desktop in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const root = await openAcademy(page);
  for (const width of [1380, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 845 });
    await expect(root.locator(".academy-matrix [data-academy=edit]")).toHaveCount(42);
    await expect(root.locator(".academy-matrix thead .academy-long-time:visible, .academy-matrix thead .academy-short-time:visible")).toHaveCount(4);
    await expect.poll(() => root.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await root.locator('[data-academy="sessions"]').click();
    await expect(root.locator("[data-academy-book]")).toHaveCount(6);
    await expect.poll(() => root.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await root.locator('[data-academy="week"]').click();
  }
});

test("Academy saves the Squad entry centrally and a fresh browser reads the scheduled guest", async ({ page, browser }) => {
  const key = "football-player-profiles-v1";
  const date = "2027-01-07";
  const guest = { id: "guest", name: "Existing Guest", rosterType: "guest", countsInSquad: false };
  const store = {
    [key]: JSON.stringify({ schemaVersion: 3, rosterVersion: "qa-academy", players: [guest], removedPlayerIds: [] }),
    "football-schedule-v1": JSON.stringify({ selectedDate: date, events: [{ id: "day", date, type: "training", title: "Training" }] }),
  };
  const server = await useSessionsCentralFixture(page, {}, store);
  const posts = [];
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const request = route.request().postDataJSON();
    if (request.key !== key) return route.fallback();
    posts.push(request);
    server.updateSupportingEntry(key, request.value);
    return route.fulfill({ json: { ok: true, key, value: request.value, metadata: { revision: 10 + posts.length, organizationId: "set-pieces-org" } } });
  });
  await page.clock.setFixedTime(new Date(date + "T16:00:00Z"));
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const root = page.locator("#academyWorkspace");
  await expect(root.getByText(/create a training guest in Squad Room/)).toBeVisible();
  await expect(root.getByRole("button", { name: /import/i })).toHaveCount(0);
  await root.getByRole("button", { name: "Add from Training guests" }).click();
  await root.locator("[data-academy-guest]").selectOption(guest.id);
  await root.locator('[data-academy="add"]').click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].baseRevision ?? posts[0].metadata?.baseRevision).toBe(10);
  expect(JSON.parse(store[key]).academy.members[0]).toMatchObject({ playerId: guest.id, days: {} });
  await root.locator(`[data-player="guest"][data-date="${date}"]`).click();
  await root.locator('[data-choice="scheduled"]').click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].baseRevision ?? posts[1].metadata?.baseRevision).toBe(11);
  expect(JSON.parse(store[key]).academy.members[0]).toMatchObject({ playerId: guest.id, days: { [date]: { status: "scheduled" } } });
  const fresh = await browser.newPage();
  try {
    await fresh.clock.setFixedTime(new Date("2026-12-29T16:00:00Z"));
    await useSessionsCentralFixture(fresh, {}, store);
    await fresh.goto(page.url(), { waitUntil: "domcontentloaded" });
    await expect(fresh.locator(`#academyWorkspace [data-player="guest"][data-date="${date}"]`)).toHaveClass(/academy-scheduled/);
  } finally {
    await fresh.close();
  }
});
