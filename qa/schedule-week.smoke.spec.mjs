import { expect, test } from "@playwright/test";
import { midnatt } from "./helpers/midnatt-colors.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const training = "2027-01-14";
const longDayNote = "First line\n<Gate A> & " + "entrance".repeat(60);
const weekDaySelector = date => `#scheduleWeek [data-schedule-week-date="${date}"]`;
const monthDaySelector = date => `.schedule-planner-day[data-schedule-date="${date}"]`;
const weekDay = (page, date) => page.locator(weekDaySelector(date));
const monthDay = (page, date) => page.locator(monthDaySelector(date));
const viewPicker = page => page.getByRole("combobox", { name: "Schedule view" });
const showWeek = page => viewPicker(page).selectOption("week");
const savedPlans = (page) => page.evaluate(() => {
  const { events, dayNotes, viewMode } = JSON.parse(localStorage.getItem("football-schedule-v1"));
  return { events, dayNotes, viewMode, planner: localStorage.getItem("football-session-planner-v3") };
});

async function boot(page, width = 1418, theme = "light", extraEvents = []) {
  await page.setViewportSize({ width, height: width > 600 ? 754 : 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2027-01-11T12:00:00"));
  await enableSelectablePlatformTheme(page);
  await page.addInitScript(({ theme, date, extraEvents, longDayNote }) => {
    if (localStorage.getItem("football-schedule-v1")) return;
    localStorage.setItem("football-platform-theme-mode-v1", theme);
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2027, selectedMonthIndex: 0, selectedDate: date, viewMode: "planner",
      importVersion: "ncc-2026-numbers-v1",
      dayNotes: { "2027-01-16": "Meet at the west entrance", "2027-01-01": longDayNote },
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
  }, { theme, date: training, extraEvents, longDayNote });
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
  await expect(monthDay(page, training)).toBeVisible();
}

async function expectInlinePair(page, date, order) {
  const selector = `${weekDaySelector(date)} .schedule-week-activity`;
  await expect(page.locator(selector)).toHaveText(order);
  const [first, second] = await page.evaluate(selector => Array.from(document.querySelectorAll(selector), el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height, font: getComputedStyle(el).fontSize };
  }), selector);
  expect(first.width).toBeGreaterThan(0);
  expect(second.x).toBeGreaterThan(first.x + first.width);
  const size = { width: first.width, height: first.height, font: first.font };
  expect(second).toMatchObject({ y: first.y, ...size });
}

for (const [width, theme] of [[1418, "light"], [390, "dark"], [320, "light"]]) {
  test(`Schedule Week keeps activities on the left and the selected day free of training details at ${width}px`, async ({ page }, info) => {
    await boot(page, width, theme);
    const week = page.locator("#scheduleWeek");
    const before = await savedPlans(page);
    const controls = page.locator("#scheduleWorkspace .schedule-actions").locator("select[data-schedule-view], .schedule-stepper button, .schedule-date-jump-button");
    const positions = () => controls.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    await expect(viewPicker(page)).toHaveValue("month");
    const monthPositions = await positions();
    expect(monthPositions).toHaveLength(5);
    expect(new Set(monthPositions.map(box => box.y)).size).toBe(1);
    expect(monthPositions.every(box => box.height >= 40 && box.x >= 0 && box.right <= width)).toBe(true);
    await showWeek(page);
    await expect(viewPicker(page)).toHaveValue("week");
    expect(await positions()).toEqual(monthPositions);
    await expect(page.locator("#schedulePlannerGrid")).toBeHidden();
    await expect(week.locator("[data-schedule-week-date]")).toHaveCount(7);
    const today = week.locator('.schedule-week-row[aria-current="date"] .schedule-week-date b');
    await expect(today).toHaveText("11");
    const palette = theme === "dark" ? midnatt : { action: [0, 102, 204], actionText: [255, 255, 255] };
    await expect.poll(() => today.evaluate(el => {
      const { backgroundColor, color } = getComputedStyle(el);
      return [backgroundColor, color].map(value => value.match(/[\d.]+/g)?.map(Number));
    })).toEqual([palette.action, palette.actionText]);
    await expect(week.locator(".schedule-week-agenda h2")).toHaveText("11\u201317 January");
    await expect(weekDay(page, training)).toHaveAttribute("aria-pressed", "true");
    const pair = weekDay(page, "2027-01-12");
    const order = ["Training", "Lift"];
    await expectInlinePair(page, "2027-01-12", order);
    const matchDay = weekDay(page, "2027-01-16");
    await expect(week.locator(".schedule-week-days")).not.toContainText(/\d{1,2}:\d{2}/);
    await expect(matchDay.locator(".schedule-week-entry")).toHaveText(["Team bus", "Orlando"]);
    await expect(matchDay.locator(".schedule-week-summary")).not.toContainText("Note");
    await expect(week.getByRole("button", { name: "Day note for Saturday 16 January" })).toBeVisible();
    const detail = week.locator("#scheduleWeekDetail");
    await expect(detail.locator("time")).toHaveAttribute("datetime", training);
    await expect(detail).toHaveText("Thursday 14 January");
    await expect(week).not.toContainText(/Passing warm-up|6v4 through the lines|8v8 plus goalkeepers|Open session/);
    await expect(week.locator(".session-visual-board, .schedule-week-picture, [data-schedule-open-session-date]")).toHaveCount(0);
    await expect(weekDay(page, training).locator(".schedule-week-summary")).toHaveText("Breaking the press");
    await expect(weekDay(page, training).locator(".schedule-week-tag")).toHaveText("MD-2");
    expect((await page.locator(".schedule-hero-card").boundingBox()).height).toBeLessThanOrEqual(136);
    if (width > 600) {
      expect((await week.boundingBox()).height).toBeLessThan(720);
      await expect(detail.locator("time")).toBeInViewport();
    }
    for (const panel of [page.locator(".schedule-hero-card"), week]) {
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("schedule-week.png"), animations: "disabled", fullPage: true });
    await pair.click();
    await expect(detail).toHaveText("Tuesday 12 January");
    await matchDay.click();
    await expect(detail).toHaveText("Saturday 16 January");
    await expect(detail.locator("[data-schedule-agenda]")).toHaveAttribute("data-schedule-agenda", "2027-01-16");
    await expect(matchDay.locator(".schedule-week-activity")).toHaveText(["Team bus", "Orlando"]);
    await weekDay(page, training).click();
    expect(await savedPlans(page)).toEqual(before);
    await expect(detail).toHaveText("Thursday 14 January");
  });
}

for (const [width, theme] of [[1418, "light"], [320, "dark"]]) {
  test("Week previews day notes without selecting or changing the day at " + width + "px", async ({ page }, info) => {
    await boot(page, width, theme);
    const before = await savedPlans(page);
    await showWeek(page);
    const week = page.locator("#scheduleWeek");
    const note = week.getByRole("button", { name: "Day note for Saturday 16 January" });
    const tip = week.getByRole("tooltip");
    await expect(week.locator(".schedule-planner-note-indicator")).toHaveCount(1);
    // A refresh can replace the days. Find and measure them in the same browser turn.
    const daysHeight = () => week.evaluate(root => root.querySelector(".schedule-week-days").getBoundingClientRect().height);
    await expect(week.locator(".schedule-week-days")).toBeVisible();
    const height = await daysHeight();
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThan(600);
    await note.hover();
    await expect(tip).toHaveText("Meet at the west entrance");
    expect(await daysHeight()).toBe(height);
    await expect(tip).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("week-note.png"), animations: "disabled" });
    await weekDay(page, training).hover();
    await expect(tip).toBeHidden();
    await weekDay(page, "2027-01-16").focus();
    await page.keyboard.press("Tab");
    await expect(note).toBeFocused();
    await expect(note).toHaveAccessibleDescription("Meet at the west entrance");
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
    await note.click();
    const dialog = week.getByRole("dialog", { name: "Day note" });
    await expect(viewPicker(page)).toBeDisabled();
    const field = dialog.getByRole("textbox");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Meet at the west entrance");
    await expect(tip).toBeHidden();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("week-editor.png"), animations: "disabled" });
    await field.fill("Discard this draft");
    await field.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(viewPicker(page)).toBeEnabled();
    await expect(note).toBeFocused();
    await expect(weekDay(page, training)).toHaveAttribute("aria-pressed", "true");
    await viewPicker(page).selectOption("month");
    await expect(tip).toHaveCount(0);
    expect(await savedPlans(page)).toEqual(before);
  });
}

test("Week right-click adds a shared note to an empty day without changing the selected day", async ({ page }) => {
  await boot(page);
  await showWeek(page);
  await page.locator("#scheduleNextMonthButton").click();
  const date = "2027-01-24";
  const day = weekDay(page, date);
  const before = await savedPlans(page);
  const dialog = page.getByRole("dialog", { name: "Day note" });
  const field = dialog.getByRole("textbox");
  const detail = page.locator("#scheduleWeekDetail time");
  await expect(day.locator(".schedule-week-summary")).toBeEmpty();
  await expect(detail).toHaveAttribute("datetime", "2027-01-21");
  await day.click({ button: "right" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const text = "Meet at the east entrance";
  await field.fill(text);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(detail).toHaveAttribute("datetime", "2027-01-21");
  const note = page.getByRole("button", { name: "Day note for Sunday 24 January" });
  await note.hover();
  await expect(page.getByRole("tooltip")).toHaveText(text);
  expect(await savedPlans(page)).toEqual({ ...before, dayNotes: { ...before.dayNotes, [date]: text } });
  await day.click({ button: "right" });
  await expect(field).toHaveValue(text);
  await field.press("Escape");
  await viewPicker(page).selectOption("month");
  await monthDay(page, date).locator("[data-open-schedule-day-note]").click();
  await expect(field).toHaveValue(text);
});

test("Week opens a note from an activity or keyboard and cancels without creating it", async ({ page }) => {
  await boot(page, 320, "dark");
  await showWeek(page);
  const before = await savedPlans(page);
  const day = weekDay(page, "2027-01-12");
  const dialog = page.getByRole("dialog", { name: "Day note" });
  const field = dialog.getByRole("textbox");
  await day.getByText("Lift", { exact: true }).click({ button: "right" });
  await expect(field).toBeFocused();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await field.fill("Unsaved draft");
  await field.press("Escape");
  await expect(day).toBeFocused();
  await day.press("Shift+F10");
  await expect(field).toHaveValue("");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(weekDay(page, training)).toHaveAttribute("aria-pressed", "true");
  expect(await savedPlans(page)).toEqual(before);
});

test("Week edits the same day note as Month without changing the selected day, activities or plan", async ({ page }) => {
  await boot(page);
  const before = await savedPlans(page);
  const date = "2027-01-16";
  const note = page.getByRole("button", { name: "Day note for Saturday 16 January" });
  const dialog = page.getByRole("dialog", { name: "Day note" });
  const field = dialog.getByRole("textbox");
  const updated = "Meet at <Gate B> & check in\nBring kit";
  await showWeek(page);
  await note.click();
  await field.fill(updated);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#scheduleWeekDetail time")).toHaveAttribute("datetime", training);
  await note.hover();
  await expect(page.getByRole("tooltip")).toHaveText(updated);
  expect(await savedPlans(page)).toEqual({ ...before, dayNotes: { ...before.dayNotes, [date]: updated } });
  await viewPicker(page).selectOption("month");
  await monthDay(page, date).locator("[data-open-schedule-day-note]").click();
  await expect(field).toHaveValue(updated);
  await field.fill("Back at the west entrance");
  await field.press("Control+Enter");
  await showWeek(page);
  await note.press("Enter");
  await expect(field).toHaveValue("Back at the west entrance");
  await field.fill(before.dayNotes[date]);
  await field.press("Meta+Enter");
  await expect(dialog).toBeHidden();
  expect(await savedPlans(page)).toEqual(before);
});

test("Week confirms clearing a note and allows undo without changing the day", async ({ page }) => {
  await boot(page);
  const before = await savedPlans(page);
  await showWeek(page);
  const note = page.getByRole("button", { name: "Day note for Saturday 16 January" });
  await note.click();
  const dialog = page.getByRole("dialog", { name: "Day note" });
  const confirm = page.locator("[data-platform-confirm-layer]");
  await dialog.getByRole("button", { name: "Clear" }).click();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog.getByRole("textbox")).toHaveValue(before.dayNotes["2027-01-16"]);
  expect(await savedPlans(page)).toEqual(before);
  await dialog.getByRole("textbox").fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await confirm.getByRole("button", { name: "Clear note" }).click();
  await expect(note).toHaveCount(0);
  expect((await savedPlans(page)).dayNotes["2027-01-16"]).toBeUndefined();
  await page.locator("#schedulePlannerFeedbackPortal [data-schedule-undo]").click();
  await expect(note).toBeVisible();
  await expect(weekDay(page, training)).toHaveAttribute("aria-pressed", "true");
  expect(await savedPlans(page)).toEqual(before);
});

// Read styles in the same task as the lookup so a redraw cannot detach the chips.
const activityColors = (page, selector) => page.evaluate(selector =>
  Array.from(document.querySelectorAll(selector), chip => ({
    title: (chip.querySelector("strong") || chip).textContent.trim(),
    text: getComputedStyle(chip).color,
    background: getComputedStyle(chip).backgroundColor,
    marker: getComputedStyle(chip, "::before").backgroundColor,
  })), selector);

for (const theme of ["light", "dark"]) {
  test(`Week rows alone use Month colors for each activity in ${theme} mode`, async ({ page }) => {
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
      await expect(page.locator("#scheduleWeekDetail .schedule-week-activity")).toHaveCount(0);
    }
  });
}

test("Reordering in Month updates Week without repeating the activities in the day program", async ({ page }) => {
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
    await expectInlinePair(page, date, order);
    await expect(detail).toHaveText("Tuesday 12 January");
    await expect(detail.locator(".schedule-week-blocks, [data-schedule-open-session-date]")).toHaveCount(0);
    expect(await savedPlans(page)).toEqual(before);
    if (order[0] === "Training") {
      await viewPicker(page).selectOption("month");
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
  const dayNote = page.getByRole("button", { name: "Day note for Friday 1 January" });
  await dayNote.hover();
  const preview = page.locator("#scheduleWeek").getByRole("tooltip");
  await expect(preview).toHaveText(longDayNote);
  await expect(preview).toBeInViewport({ ratio: 1 });
  expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await weekDay(page, "2027-01-03").click();
  await expect(page.locator("#scheduleWeekDetail time")).toHaveAttribute("datetime", "2027-01-03");
  await expect(page.locator("#scheduleWeekDetail time")).toHaveText("Sunday 3 January");
  await expect(page.locator("#scheduleWeekDetail h3")).toHaveCount(0);
  await weekDay(page, "2027-01-01").click();
  await expect(weekDay(page, "2026-12-28")).toBeVisible();
  await expect(weekDay(page, "2027-01-03")).toBeVisible();
  await expect(page.locator(".schedule-week-agenda h2")).toHaveText("28 December \u2013 3 January");
  await page.locator("#scheduleNextMonthButton").click();
  await expect(weekDay(page, "2027-01-08")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#schedulePrevMonthButton").click();
  await expect(weekDay(page, "2027-01-01")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#scheduleTodayButton").click();
  await expect(weekDay(page, "2027-01-11")).toHaveAttribute("aria-pressed", "true");
  await weekDay(page, "2027-01-16").click();
  await viewPicker(page).selectOption("month");
  await expect(page.locator("#scheduleWeek")).toBeHidden();
  await expect(monthDay(page, "2027-01-16")).toHaveClass(/is-selected/);
  await expect(monthDay(page, "2027-01-16")).toContainText("Orlando");
  expect(await savedPlans(page)).toEqual(before);
});

for (const [width, theme] of [[1418, "light"], [320, "dark"]]) {
  test("Week team agenda refreshes only the selected detail, never the plan at " + width + "px", async ({ page }, info) => {
    const calls = [];
    let entries = [
      { start: null, end: null, title: "Community day", audience: "ORG" },
      { start: "08:00", end: "08:30", title: "Morning briefing", audience: "STAFF" },
      { start: "10:00", end: "10:20", title: "Pre-training video", audience: "TEAM" },
    ];
    await page.route("**/api/schedule-agenda**", route => {
      const req = route.request();
      const url = new URL(req.url());
      calls.push([req.method(), url.search, req.headers().authorization]);
      return route.fulfill({ json: { ok: true, enabled: true, date: url.searchParams.get("date"), entries,
        teamName: "Home", timeZone: "America/New_York" } });
    });
    await boot(page, width, theme);
    await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic"; });
    const before = await savedPlans(page);
    expect(calls).toEqual([]);
    await page.clock.install({ time: new Date("2027-01-11T12:00:00") });
    await showWeek(page);
    const agenda = page.locator("#scheduleWeekDetail [data-schedule-agenda]");
    await expect(agenda.locator("li > *")).toHaveText([
      "All day", "Community day",
      "08:00\u201308:30", "Morning briefing",
      "10:00\u201310:20", "Pre-training video",
    ]);
    await expect(agenda).not.toContainText(/Home|New York/);
    await expect(page.locator(".schedule-week-days")).not.toContainText("Morning briefing");
    expect(calls).toEqual([["GET", "?date=" + training, "Bearer synthetic"]]);
    expect(await agenda.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const detail = page.locator("#scheduleWeekDetail");
    await expect(detail.getByRole("heading")).toHaveText(["Thursday 14 January"]);
    await expect(detail).not.toContainText(/Breaking the press|Passing warm-up|70 min|Open session/);
    await expect(weekDay(page, training)).toContainText("Breaking the press");
    await page.screenshot({ path: info.outputPath("agenda.png"), animations: "disabled", fullPage: true });
    entries = [{ ...entries[1], title: "New <b>time</b>" }];
    await page.clock.fastForward(301000);
    await expect(agenda.locator("li > *")).toHaveText(["08:00\u201308:30", "New <b>time</b>"]);
    await expect(agenda).not.toContainText(/Home|New York/);
    await expect(agenda.locator("b")).toHaveCount(0);
    entries = [];
    await weekDay(page, "2027-01-16").click();
    await expect.poll(() => calls.at(-1)[1]).toBe("?date=2027-01-16");
    await expect(agenda).toBeHidden();
    await expect(detail).toHaveText("Saturday 16 January");
    await viewPicker(page).selectOption("month");
    const count = calls.length;
    await page.clock.fastForward(301000);
    expect(calls).toHaveLength(count);
    expect(await savedPlans(page)).toEqual(before);
    await expect(page.locator("#schedulePlannerGrid")).not.toContainText("Morning briefing");
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Morning briefing");
  });
}

test("Week shows the last sync with a warning, then removes withdrawn entries on recovery", async ({ page }) => {
  let delayed = true;
  await page.route("**/api/schedule-agenda**", route => {
    expect(route.request().headers()["x-agenda-display"]).toBe("delayed-v1");
    return route.fulfill({ json: { ok: true, enabled: true, date: training, timeZone: "America/New_York",
      capturedMs: Date.parse("2027-01-14T14:15:00Z"), freshForMs: delayed ? 0 : 900000, remainingMs: 80000000,
      entries: delayed ? [{ title: "Briefing", audience: "STAFF", start: "10:00", end: "10:30" }] : [] } });
  });
  await boot(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic"; });
  await page.clock.install({ time: new Date("2027-01-14T15:00:00Z") });
  await showWeek(page);
  const agenda = page.locator("#scheduleWeekDetail [data-schedule-agenda]");
  await expect(agenda.getByRole("status")).toContainText(/Sync delayed.*09:15/);
  await expect(agenda).toContainText("Briefing");
  delayed = false;
  await page.clock.fastForward(301000);
  await expect(agenda).toBeHidden();
  await expect(agenda).toBeEmpty();
});

test("Week rejects late agenda results and clears content on loss of access", async ({ page }) => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route("**/api/schedule-agenda**", async route => {
    const date = new URL(route.request().url()).searchParams.get("date");
    if (date === training) await wait;
    if (date === "2027-01-16") return route.fulfill({ status: 403, json: { ok: false } });
    return route.fulfill({ json: { ok: true, enabled: true, date, teamName: "Away", timeZone: "Europe/Stockholm", entries: [
      { start: null, end: null, title: "Briefing " + date, audience: "STAFF" },
    ] } });
  });
  await boot(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic"; });
  const started = page.waitForRequest("**/api/schedule-agenda?date=" + training);
  await showWeek(page);
  await started;
  await weekDay(page, "2027-01-15").click();
  const agenda = page.locator("#scheduleWeekDetail [data-schedule-agenda]");
  await expect(agenda).toContainText("Briefing 2027-01-15");
  release();
  await expect(agenda).not.toContainText(training);
  const denied = page.waitForResponse(r => r.url().includes("schedule-agenda") && r.status() === 403);
  await weekDay(page, "2027-01-16").click();
  await denied;
  await expect(agenda).toBeHidden();
  await expect(page.locator("#scheduleWeekDetail")).not.toContainText("Briefing");
});

test("Week clears the previous team's day on account change and can enable a new team", async ({ page }) => {
  let active = "Home";
  await page.route("**/api/schedule-agenda**", route => {
    if (!active) return route.fulfill({ json: { ok: true, enabled: false } });
    return route.fulfill({ json: { ok: true, enabled: true, date: training, teamName: active,
      timeZone: active === "Home" ? "America/New_York" : "Europe/Stockholm",
      entries: [{ title: active + " meeting", audience: "STAFF", start: null, end: null }] } });
  });
  await boot(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic"; });
  await showWeek(page);
  const agenda = page.locator("#scheduleWeekDetail [data-schedule-agenda]");
  await expect(agenda).toContainText("Home meeting");
  const switchAccount = async next => {
    active = next;
    const response = page.waitForResponse(r => r.url().includes("schedule-agenda"));
    await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
    await response;
  };
  await switchAccount("");
  await expect(agenda).toBeHidden();
  await switchAccount("Away");
  await expect(agenda).toContainText("Away meeting");
  await expect(agenda).not.toContainText(/Stockholm|New York/);
  await expect(agenda).not.toContainText("Home meeting");
});

test("Without a configured calendar Week shows only the date on the right and stops polling", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/schedule-agenda**", route => {
    calls++;
    return route.fulfill({ json: { ok: true, enabled: false } });
  });
  await boot(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic"; });
  const done = page.waitForResponse(r => r.url().includes("schedule-agenda"));
  await showWeek(page);
  await done;
  await weekDay(page, "2027-01-12").click();
  await expect(page.locator("#scheduleWeekDetail [data-schedule-agenda]")).toBeHidden();
  await expectInlinePair(page, "2027-01-12", ["Training", "Lift"]);
  await expect(page.locator("#scheduleWeekDetail")).toHaveText("Tuesday 12 January");
  expect(calls).toBe(1);
});
