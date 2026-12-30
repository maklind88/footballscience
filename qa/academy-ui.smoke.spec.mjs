import { test, expect } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

async function openAcademy(page, extraTraining = []) {
  await enableSelectablePlatformTheme(page);
  await page.clock.setFixedTime(new Date("2027-01-05T16:00:00Z"));
  await page.addInitScript(extraTraining => {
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
      events: [...dates, ...extraTraining].map(date => ({ id: "test-" + date, date, type: "training", title: "Training", time: "11:00" })),
    }));
    localStorage.setItem("football-session-planner-v3", JSON.stringify({
      selectedDate: dates[0], sessions: {
        [dates[1]]: { id: "qa-session", date: dates[1], title: "Training", selectedBlockId: "test-block",
          blocks: [{ id: "test-block", title: "Rondo", minutes: 10, intensity: 3, diagram: "empty" }] },
      },
    }));
  }, extraTraining);
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const root = page.locator("#academyWorkspace");
  await expect(root.locator(".academy-matrix tbody tr")).toHaveCount(6, { timeout: 25000 });
  return root;
}

// Require seven whole columns between the pinned names and the far edge.
async function expectDates(root, first) {
  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(Date.parse(first) + index * 86400000).toISOString().slice(0, 10));
  await expect.poll(() => root.locator(".academy-week-scroll").evaluate(pane => {
    const viewport = pane.getBoundingClientRect();
    const player = pane.querySelector("thead th:first-child").getBoundingClientRect();
    const left = Math.max(viewport.left, player.right);
    return [...pane.querySelectorAll("thead th[data-date]")].filter(cell => {
      const rect = cell.getBoundingClientRect();
      // Column widths are fractional, while scrollLeft can round to whole pixels.
      return rect.left >= left - 1.5 && rect.right <= viewport.right + 1.5;
    }).map(cell => cell.dataset.date);
  })).toEqual(days);
}

async function wheelDays(page, root, count) {
  const pane = root.locator(".academy-week-scroll");
  const width = await pane.locator("thead th[data-date]").first().evaluate(cell => cell.getBoundingClientRect().width);
  await pane.hover();
  await page.mouse.wheel(Math.round(width * count), 0);
}

test("Week scrolls by individual dates, keeps players pinned and edits the newly revealed training day", async ({ page }, info) => {
  await page.setViewportSize({ width: 1470, height: 766 });
  const root = await openAcademy(page, ["2027-01-11"]);
  const range = root.locator(".academy-date [data-academy-range]");
  const player = root.locator(".academy-matrix tbody tr").first().locator("th");
  await expectDates(root, "2027-01-04");
  await root.screenshot({ path: info.outputPath("week.png") });
  const left = (await player.boundingBox()).x;
  // Observe the gesture itself so a return to the initial dates cannot pass
  // before the wheel event has moved the grid.
  const motion = await root.locator(".academy-week-scroll").evaluateHandle(pane => {
    const start = pane.scrollLeft;
    const width = pane.querySelector("thead th[data-date]").getBoundingClientRect().width;
    const sample = { days: 0 };
    pane.addEventListener("scroll", () => { sample.days = (pane.scrollLeft - start) / width; }, { once: true });
    return sample;
  });
  await wheelDays(page, root, 0.25);
  await expect.poll(() => motion.evaluate(sample => sample.days)).toBeCloseTo(0.25, 1);
  await motion.dispose();
  await expectDates(root, "2027-01-04");
  await wheelDays(page, root, 0.75);
  await expectDates(root, "2027-01-05");
  await wheelDays(page, root, 1.3);
  await expectDates(root, "2027-01-06");
  await expect(range).toHaveText(/6\s*[–-]\s*12 Jan 2027/);
  await root.screenshot({ path: info.outputPath("january-6.png") });
  expect((await player.boundingBox()).x).toBeCloseTo(left, 0);

  const cell = root.locator('[data-academy="edit"][data-player="test-guest-0"][data-date="2027-01-11"]');
  await cell.click();
  await expect(root.getByRole("dialog")).toContainText("Monday 11 January");
  await root.locator('[data-choice="scheduled"]').click();
  await expect(cell).toHaveClass(/academy-scheduled/);
  await expectDates(root, "2027-01-06");
  await expect(root.locator('[data-player="test-guest-0"][data-date="2027-01-09"]')).toHaveClass(/academy-unavailable/);
  const column = await root.locator('thead th[data-date="2027-01-11"]').evaluate(th => th.cellIndex);
  await expect(root.locator(".academy-matrix tfoot tr:last-child > *").nth(column)).toHaveText("1");
  await root.getByRole("button", { name: "Next week" }).click();
  await expectDates(root, "2027-01-13");
  await root.getByRole("button", { name: "Previous week" }).click();
  await expectDates(root, "2027-01-06");
  await wheelDays(page, root, -1.75);
  await expectDates(root, "2027-01-04");
  await wheelDays(page, root, -5);
  await expectDates(root, "2026-12-30");
  await root.locator('[data-academy="today"]').click();
  await expectDates(root, "2027-01-04");
});

test("Week routes horizontal gestures on the legend and leaves vertical and zoom gestures alone", async ({ page }) => {
  const root = await openAcademy(page);
  const legend = root.locator(".academy-key");
  await expectDates(root, "2027-01-04");
  const width = await root.locator("thead th[data-date]").first().evaluate(cell => cell.getBoundingClientRect().width);
  await legend.hover();
  await page.mouse.wheel(Math.round(width * 0.7), 0);
  await expectDates(root, "2027-01-05");
  const results = await legend.evaluate(node => [
    { deltaX: 4, deltaY: 120 }, { deltaX: 170, ctrlKey: true }, { deltaX: 150, metaKey: true },
  ].map(init => node.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init }))));
  expect(results).toEqual([true, true, true]);
  await expectDates(root, "2027-01-05");
  await root.locator('[data-academy="sessions"]').click();
  await root.locator('[data-academy="week"]').click();
  await expectDates(root, "2027-01-05");
});

test("Week keeps scrolling past month edges and preserves the visible dates on resize", async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const root = await openAcademy(page);
  await expectDates(root, "2027-01-04");
  for (let step = 1; step <= 12; step++) {
    await wheelDays(page, root, 3);
    await expectDates(root, new Date(Date.UTC(2027, 0, 4 + 3 * step)).toISOString().slice(0, 10));
  }
  await page.setViewportSize({ width: 390, height: 845 });
  await expectDates(root, "2027-02-09");
  const name = root.locator(".academy-matrix tbody .academy-person strong").first();
  await expect(name).toBeInViewport();
  const x = (await name.boundingBox()).x;
  await wheelDays(page, root, -1.3);
  await expectDates(root, "2027-02-08");
  expect((await name.boundingBox()).x).toBeCloseTo(x, 0);
  // A layout transition can briefly collapse the pane without a ResizeObserver delivery.
  await root.locator(".academy-week-scroll").evaluate(async pane => {
    pane.style.width = "0px";
    pane.getBoundingClientRect();
    pane.style.removeProperty("width");
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expectDates(root, "2027-02-08");
  await page.screenshot({ path: info.outputPath("mobile.png") });
  await page.setViewportSize({ width: 1380, height: 845 });
  await expectDates(root, "2027-02-08");
  await root.locator("[data-academy-date]").fill("2027-01-07");
  await expectDates(root, "2027-01-04");
});

test("Academy week and sessions share one date, with editable reasons and unavailable players excluded", async ({ page }) => {
  const root = await openAcademy(page);
  const action = name => root.locator(`[data-academy="${name}"]`);
  const cell = date => root.locator(`[data-academy="edit"][data-player="test-guest-0"][data-date="2027-01-${date}"]`);
  await expect(action("week")).toHaveAttribute("aria-pressed", "true");
  const unscheduled = root.locator('.academy-matrix thead th[data-date="2027-01-06"]');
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
    await expectDates(root, "2027-01-04");
    await expect(root.locator(".academy-matrix td:not([inert]) [data-academy=edit]")).toHaveCount(42);
    await expect(root.locator(".academy-matrix thead th:not([inert]) :is(.academy-long-time, .academy-short-time):visible")).toHaveCount(4);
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
