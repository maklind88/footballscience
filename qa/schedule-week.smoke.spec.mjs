import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const training = "2027-01-14";
const weekDaySelector = date => `#scheduleWeek [data-schedule-week-date="${date}"]`;
const monthDaySelector = date => `.schedule-planner-day[data-schedule-date="${date}"]`;
const weekDay = (page, date) => page.locator(weekDaySelector(date));
const monthDay = (page, date) => page.locator(monthDaySelector(date));
const showWeek = (page) => page.locator('[data-schedule-mode="week"]').click();
const savedPlans = (page) => page.evaluate(() => {
  const { events, dayNotes, viewMode } = JSON.parse(localStorage.getItem("football-schedule-v1"));
  return { events, dayNotes, viewMode, planner: localStorage.getItem("football-session-planner-v3") };
});

async function boot(page, width = 1418, theme = "light", extraEvents = []) {
  await page.setViewportSize({ width, height: width > 600 ? 754 : 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2027-01-11T12:00:00"));
  await enableSelectablePlatformTheme(page);
  await page.addInitScript(({ theme, date, extraEvents }) => {
    if (localStorage.getItem("football-schedule-v1")) return;
    localStorage.setItem("football-platform-theme-mode-v1", theme);
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2027, selectedMonthIndex: 0, selectedDate: date, viewMode: "planner",
      importVersion: "ncc-2026-numbers-v1",
      dayNotes: { "2027-01-16": "Meet at the west entrance" },
      events: [
        { id: "a", date: "2027-01-11", type: "recovery", title: "Recovery", time: "10:30" },
        { id: "lift", date: "2027-01-12", type: "training", title: "Lift", plannerOrder: 2 },
        { id: "b", date: "2027-01-12", type: "training", title: "Training", plannerOrder: 1 },
        { id: "c", date: "2027-01-13", type: "training", title: "Pressing in pairs", time: "10:00" },
        { id: "d", date, type: "training", title: "Breaking the press", time: "10:30" },
        { id: "e", date: "2027-01-15", type: "training", title: "Match preparation", time: "09:30" },
        { id: "f", date: "2027-01-16", type: "travel", title: "Team bus", time: "13:30", note: "Meet by the lobby" },
        { id: "g", date: "2027-01-16", type: "match", title: "Orlando", time: "16:00" },
        { id: "h", date: "2027-01-17", type: "off", title: "Day off" },
        ...extraEvents,
      ],
    }));
    const players = [[15, 50], [32, 26], [32, 72], [47, 47], [67, 32], [74, 70]].map(([x, y], i) =>
      ({ id: "player-" + i, type: "blue-player", x, y, playerNumber: String(i + 1) }));
    localStorage.setItem("football-session-planner-v3", JSON.stringify({
      selectedDate: "2027-01-05",
      sessions: { [date]: { id: "session", date, title: "Breaking the press", selectedBlockId: "first", blocks: [
        { id: "first", label: "Block 1", title: "Passing warm-up", minutes: 15,
          diagram: "empty", tacticalPitchMode: "full-wide", tacticalElements: [...players,
            { id: "ball", type: "ball", x: 19, y: 50 }, { id: "visitor", type: "red-player", x: 40, y: 38 }] },
        { id: "second", label: "Block 2", title: "6v4 through the lines", minutes: 25 },
        { id: "third", label: "Block 3", title: "8v8 plus goalkeepers", minutes: 30 },
      ] } },
    }));
  }, { theme, date: training, extraEvents });
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
  await expect(monthDay(page, training)).toBeVisible();
}

async function expectInlinePair(panel, order) {
  const chips = panel.locator(".schedule-week-activity");
  await expect(chips).toHaveText(order);
  const [first, second] = await chips.evaluateAll(elements => elements.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height, font: getComputedStyle(el).fontSize };
  }));
  expect(second.x).toBeGreaterThan(first.x + first.width);
  const size = { width: first.width, height: first.height, font: first.font };
  expect(second).toMatchObject({ y: first.y, ...size });
  return size;
}

for (const [width, theme] of [[1418, "light"], [390, "dark"], [320, "light"]]) {
  test(`Schedule Week shows real activities and opens the selected training at ${width}px`, async ({ page }, info) => {
    await boot(page, width, theme);
    const week = page.locator("#scheduleWeek");
    const before = await savedPlans(page);
    await showWeek(page);
    await expect(page.locator("#schedulePlannerGrid")).toBeHidden();
    await expect(week.locator("[data-schedule-week-date]")).toHaveCount(7);
    await expect(weekDay(page, training)).toHaveAttribute("aria-pressed", "true");
    const pair = weekDay(page, "2027-01-12");
    const order = ["Training", "Lift"];
    const size = await expectInlinePair(pair, order);
    const matchDay = weekDay(page, "2027-01-16");
    await expect(matchDay.locator(".schedule-week-entry")).toHaveText(["Team bus 13:30", "Orlando 16:00"]);
    await expect(matchDay.locator(".schedule-week-summary > small")).toHaveText("Note");
    await expect(week).toContainText("Passing warm-up");
    await expect(week).toContainText("6v4 through the lines");
    await expect(week).toContainText("8v8 plus goalkeepers");
    await expect(week.locator(".session-visual-board")).toBeVisible();
    await expect(week.locator('.schedule-week-picture [role="button"]')).toHaveCount(0);
    await expect(week.locator(".session-tactical-blue-player").first()).not.toHaveCSS("border-color",
      await week.locator(".session-tactical-red-player").first().evaluate(el => getComputedStyle(el).borderColor));
    await expect(weekDay(page, training)).toContainText("70 min");
    expect((await page.locator(".schedule-hero-card").boundingBox()).height).toBeLessThanOrEqual(136);
    if (width > 600) {
      expect((await week.boundingBox()).height).toBeLessThan(720);
      await expect(week.locator("[data-schedule-open-session-date]")).toBeInViewport();
    }
    for (const panel of [page.locator(".schedule-hero-card"), week]) {
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("schedule-week.png"), animations: "disabled", fullPage: true });
    const detail = week.locator("#scheduleWeekDetail");
    await pair.click();
    expect(await expectInlinePair(detail, order)).toEqual(size);
    await detail.screenshot({ path: info.outputPath("week-pair.png"), animations: "disabled" });
    await matchDay.click();
    await expect(detail.locator(".schedule-week-entry")).toHaveText(["Team bus 13:30 Meet by the lobby", "Orlando 16:00"]);
    await expect(detail.locator(".schedule-week-activity")).toHaveText(["Team bus", "Orlando"]);
    await expect(week).toContainText("Orlando");
    await expect(week).toContainText("Team bus");
    await expect(week).toContainText("Meet at the west entrance");
    await expect(week).not.toContainText("Passing warm-up");
    await expect(week.locator("[data-schedule-open-session-date]")).toHaveCount(0);
    await weekDay(page, training).click();
    expect(await savedPlans(page)).toEqual(before);
    await week.locator(`[data-schedule-open-session-date="${training}"]`).click();
    await expect(page.locator(`.session-date-strip .is-active[data-session-date="${training}"]`)).toBeVisible();
  });
}

// Read styles in the same task as the lookup so a redraw cannot detach the chips.
const activityColors = (page, selector) => page.evaluate(selector =>
  Array.from(document.querySelectorAll(selector), chip => ({
    title: (chip.querySelector("strong") || chip).textContent.trim(),
    text: getComputedStyle(chip).color,
    background: getComputedStyle(chip).backgroundColor,
    marker: getComputedStyle(chip, "::before").backgroundColor,
  })), selector);

for (const theme of ["light", "dark"]) {
  test(`Week rows and details use Month colors for each activity in ${theme} mode`, async ({ page }) => {
    await boot(page, 1418, theme, [
      { id: "idp", date: "2027-01-13", type: "training", title: "IDP" },
      { id: "meeting", date: "2027-01-15", type: "meeting", title: "Meeting" },
      { id: "other", date: "2027-01-15", type: "other", title: "Photos", color: "rose" },
    ]);
    await page.locator("#schedulePlannerGrid").evaluate(grid => Promise.allSettled(
      grid.getAnimations({ subtree: true }).filter(a => a instanceof CSSTransition).map(a => a.finished)
    ));
    const month = new Map();
    for (let i = 11; i <= 17; i++) {
      const date = "2027-01-" + i;
      const entries = await activityColors(page, `${monthDaySelector(date)} [data-planner-event-id]`);
      expect(entries.length).toBeGreaterThan(0);
      month.set(date, entries);
    }
    const colors = [...month.values()].flat();
    expect(new Set(colors.map(activity => activity.marker)).size).toBe(9);
    expect(colors.find(activity => activity.title === "Photos").marker).toBe("rgb(194, 84, 119)");
    await showWeek(page);
    for (const [date, expected] of month) {
      const row = weekDay(page, date);
      await row.click();
      expect(await activityColors(page, `${weekDaySelector(date)} .schedule-week-activity`)).toEqual(expected);
      expect(await activityColors(page, "#scheduleWeekDetail .schedule-week-activity")).toEqual(expected);
    }
  });
}

test("Reordering in Month updates Week and shows each activity once in the day detail", async ({ page }) => {
  await boot(page);
  const date = "2027-01-12";
  const row = weekDay(page, date);
  const month = monthDay(page, date);
  for (const order of [["Training", "Lift"], ["Lift", "Training"]]) {
    await expect(month.locator("[data-planner-event-id]")).toHaveText(order);
    const before = await savedPlans(page);
    await showWeek(page);
    await row.click();
    const detail = page.locator("#scheduleWeekDetail");
    const size = await expectInlinePair(row, order);
    expect(await expectInlinePair(detail, order)).toEqual(size);
    expect((await detail.innerText()).match(/\b(?:Training|Lift)\b/g)).toEqual(order);
    await expect(page.locator("#scheduleWeekDetail .schedule-week-blocks")).toHaveCount(0);
    await expect(page.locator(`[data-schedule-open-session-date="${date}"]`)).toBeVisible();
    expect(await savedPlans(page)).toEqual(before);
    if (order[0] === "Training") {
      await page.locator('[data-schedule-mode="month"]').click();
      await month.getByRole("button", { name: "Lift", exact: true }).press("Alt+ArrowLeft");
    }
  }
});

test("Week keeps month edits isolated, handles New Year, Today and date jump, and returns to the selected month", async ({ page }) => {
  await boot(page);
  const before = await savedPlans(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await monthDay(page, training).locator(".schedule-planner-date").click();
  await page.keyboard.press(modifier + "+c");
  await showWeek(page);
  await page.keyboard.press("Delete");
  await weekDay(page, "2027-01-17").click();
  await page.keyboard.press(modifier + "+v");
  await expect(page.locator("[data-platform-confirm-layer]")).toBeHidden();
  await page.getByRole("button", { name: "Go to date", exact: true }).click();
  await page.locator("#scheduleDateJump").getByRole("button", { name: /\b1 January 2027$/ }).click();
  await expect(weekDay(page, "2027-01-01")).toHaveAttribute("aria-pressed", "true");
  await expect(weekDay(page, "2027-01-01")).toBeFocused();
  await expect(weekDay(page, "2027-01-01").locator(".schedule-week-summary")).toHaveText("");
  await weekDay(page, "2027-01-03").click();
  await expect(page.locator("#scheduleWeekDetail time")).toHaveAttribute("datetime", "2027-01-03");
  await expect(page.locator("#scheduleWeekDetail h3")).toHaveCount(0);
  await weekDay(page, "2027-01-01").click();
  await expect(weekDay(page, "2026-12-28")).toBeVisible();
  await expect(weekDay(page, "2027-01-03")).toBeVisible();
  await page.locator("#scheduleNextMonthButton").click();
  await expect(weekDay(page, "2027-01-08")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#schedulePrevMonthButton").click();
  await expect(weekDay(page, "2027-01-01")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#scheduleTodayButton").click();
  await expect(weekDay(page, "2027-01-11")).toHaveAttribute("aria-pressed", "true");
  await weekDay(page, "2027-01-16").click();
  await page.locator('[data-schedule-mode="month"]').click();
  await expect(page.locator("#scheduleWeek")).toBeHidden();
  await expect(monthDay(page, "2027-01-16")).toHaveClass(/is-selected/);
  await expect(monthDay(page, "2027-01-16")).toContainText("Orlando");
  expect(await savedPlans(page)).toEqual(before);
});
