import { expect, test } from "@playwright/test";
import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const menuName = "Planner quick actions";
const dateButton = (page, date) => page.locator(`.schedule-planner-date[data-schedule-date="${date}"]`);
const day = (page, date) => page.locator(`.schedule-planner-day[data-schedule-date="${date}"]`);

async function openSchedule(page, mode = "light") {
  await enableSelectablePlatformTheme(page);
  await page.addInitScript((theme) => {
    localStorage.setItem("football-platform-theme-mode-v1", theme);
    if (localStorage.getItem("football-schedule-v1")) return;
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2027,
      selectedMonthIndex: 0,
      selectedDate: "2027-01-01",
      viewMode: "planner",
      importVersion: "ncc-2026-numbers-v1",
      dayNotes: { "2027-01-06": "Staff note" },
      events: [
        { id: "existing", date: "2027-01-06", type: "off", title: "Existing plan" },
        { id: "recovery", date: "2027-01-07", type: "recovery", title: "Recovery" },
        { id: "combined", date: "2027-01-09", type: "training", title: "Training/IDP" },
      ],
    }));
  }, mode);
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
  await expect(dateButton(page, "2027-01-05")).toBeVisible();
}

for (const [width, height, mode] of [[1418, 754, "light"], [320, 540, "dark"]]) {
  test(`Planner quick actions fit near the viewport edge at ${width}px in ${mode} mode`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await openSchedule(page, mode);
    let rightmostVisible;
    await expect.poll(async () => {
      rightmostVisible = await page.locator(".schedule-planner-day").evaluateAll((rows) => {
        return rows.flatMap((row) => {
          const { top, right, width, height } = row.getBoundingClientRect();
          if (top < innerHeight * .66 || top > innerHeight * .8 ||
              !row.contains(document.elementFromPoint(right - 10, top + height / 2))) return [];
          return [{ date: row.dataset.scheduleDate, top, right, width, height }];
        }).sort((a, b) => b.right - a.right || b.top - a.top)[0];
      });
      return Boolean(rightmostVisible);
    }).toBe(true);
    await day(page, rightmostVisible.date).click({
      button: "right", position: { x: rightmostVisible.width - 10, y: rightmostVisible.height / 2 },
    });
    const menu = page.getByRole("menu", { name: menuName });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText(["Training", "Lift", "IDP", "Match", "Travel", "Other", "Add note", "Paste here"]);
    await expect(menu.getByRole("menuitem", { name: "Lift" }).locator("span")).toHaveCSS(
      "background-color", mode === "dark" ? "rgb(107, 213, 153)" : "rgb(37, 129, 71)"
    );
    await expect(menu.getByRole("menuitem", { name: "IDP", exact: true }).locator("span")).toHaveCSS(
      "background-color", mode === "dark" ? "rgb(142, 220, 245)" : "rgb(55, 141, 182)"
    );
    const box = await menu.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(11);
    expect(box.y).toBeGreaterThanOrEqual(11);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 11);
    expect(box.y + box.height).toBeLessThanOrEqual(height - 11);
    await expect(menu.getByRole("menuitem", { name: "Paste here" })).toBeDisabled();
    await page.screenshot({ path: info.outputPath("planner-quick-actions.png"), animations: "disabled" });
    await menu.getByRole("menuitem", { name: "Other" }).click();
    const editor = page.getByRole("dialog", { name: "Add event" });
    await expect(editor.getByRole("textbox", { name: "Event name" })).toBeFocused();
    const editorBox = await editor.boundingBox();
    expect(editorBox.x).toBeGreaterThanOrEqual(11);
    expect(editorBox.y).toBeGreaterThanOrEqual(11);
    expect(editorBox.x + editorBox.width).toBeLessThanOrEqual(width - 11);
    expect(editorBox.y + editorBox.height).toBeLessThanOrEqual(height - 11);
    await expect(editor.getByRole("radio", { name: "Slate" })).toBeChecked();
    await page.keyboard.press("Shift+Tab");
    await expect(editor.getByRole("button", { name: "Save" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(editor.getByRole("textbox", { name: "Event name" })).toBeFocused();
    await editor.getByRole("radio", { name: "Teal" }).check();
    await page.screenshot({ path: info.outputPath("planner-other-editor.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(dateButton(page, rightmostVisible.date)).toBeFocused();
  });
}

test("Planner calendar opens directly and selects a day without confirmation across years", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.clock.setFixedTime(new Date("2027-01-03T12:00:00Z"));
  await openSchedule(page);
  const jump = page.getByRole("button", { name: "Go to date", exact: true });
  const panel = page.getByRole("dialog", { name: "Go to date" });
  const grid = panel.getByRole("grid");
  const month = page.locator(".schedule-planner-month h3").first();
  const captureEvents = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-schedule-v1")).events);
  const eventsBefore = await captureEvents();

  await jump.press("Enter");
  await expect(grid).toHaveAccessibleName("January 2027");
  await expect(grid.getByRole("button", { name: /\b1 January 2027$/ })).toBeFocused();
  await expect(panel.getByRole("button", { name: "Go", exact: true })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(grid.getByRole("button", { name: /\b2 January 2027$/ })).toBeFocused();
  await panel.getByRole("button", { name: "Next calendar month" }).click();
  await expect(grid).toHaveAccessibleName("February 2027");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(jump).toBeFocused();
  await expect(day(page, "2027-01-01")).toHaveClass(/is-selected/);

  await jump.click();
  await panel.getByRole("spinbutton", { name: "Year", exact: true }).fill("2028");
  await panel.getByRole("combobox", { name: "Month", exact: true }).selectOption("1");
  await expect(grid).toHaveAccessibleName("February 2028");
  await expect(day(page, "2027-01-01")).toHaveClass(/is-selected/);
  await grid.getByRole("button", { name: /29 February 2028$/ }).click();
  await expect(panel).toBeHidden();
  await expect(month).toHaveText("February");
  await expect(day(page, "2028-02-29")).toHaveClass(/is-selected/);
  await expect(dateButton(page, "2028-02-29")).toBeFocused();

  await jump.click();
  await page.keyboard.press("ArrowRight");
  await expect(grid).toHaveAccessibleName("March 2028");
  await expect(grid.getByRole("button", { name: /\b1 March 2028$/ })).toBeFocused();
  for (let attempt = 0; attempt < 3; attempt++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(day(page, "2028-03-04")).toHaveClass(/is-selected/);
  await expect(month).toHaveText("February");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(day(page, "2027-01-03")).toHaveClass(/is-selected/);
  expect(await captureEvents()).toEqual(eventsBefore);
});

test("Planner calendar fits a small dark viewport and supports direct selection and dismissal", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 540 });
  await openSchedule(page, "dark");
  const jump = page.getByRole("button", { name: "Go to date", exact: true });
  const panel = page.getByRole("dialog", { name: "Go to date" });
  await jump.click();
  await expect(jump).toHaveAttribute("aria-expanded", "true");
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(540);
  await page.screenshot({ path: info.outputPath("planner-date-jump.png"), animations: "disabled" });
  await expect(panel.getByRole("grid").getByRole("button")).toHaveCount(42);
  await page.getByRole("heading", { name: "Schedule", exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(jump).toHaveAttribute("aria-expanded", "false");
  await expect(day(page, "2027-01-01")).toHaveClass(/is-selected/);
  await jump.click();
  await panel.getByRole("grid").getByRole("button").last().click();
  await expect(panel).toBeHidden();
  await expect(day(page, "2027-02-07")).toHaveClass(/is-selected/);
});

test("Planner quick actions support keyboard focus, add, note and confirmed paste", async ({ page }) => {
  await openSchedule(page);
  const source = dateButton(page, "2027-01-05");
  const target = dateButton(page, "2027-01-06");
  const menu = page.getByRole("menu", { name: menuName });
  await source.press("Shift+F10");
  const training = menu.getByRole("menuitem", { name: "Training" });
  await expect(training).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Lift" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "IDP", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Match" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Add note" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(source).toBeFocused();
  await expect(day(page, "2027-01-05").locator("[data-planner-event-id]")).toHaveCount(0);

  await source.press("Shift+F10");
  await page.keyboard.press("Enter");
  await expect(day(page, "2027-01-05").getByRole("button", { name: "Training" })).toBeVisible();
  await expect(source).toBeFocused();
  await source.press("Control+c");
  await target.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Edit note" }).click();
  const noteDialog = page.getByRole("dialog", { name: "Day note" });
  await expect(noteDialog.getByRole("textbox")).toHaveValue("Staff note");
  await noteDialog.getByRole("button", { name: "Close", exact: true }).click();
  await target.press("Shift+F10");
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Paste here" })).toBeFocused();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await expect(day(page, "2027-01-06")).toContainText("Existing plan");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(day(page, "2027-01-06")).toContainText("Existing plan");
});

test("Planner deletion shows the club crest without visiting Home", async ({ page }) => {
  await openSchedule(page);
  await expect(page.locator("#dashboardClubLogoImage")).toBeHidden();
  const plan = day(page, "2027-01-06").getByRole("button", { name: "Existing plan" });
  await plan.click();
  await expect(plan).toHaveAttribute("aria-pressed", "true");
  await plan.press("Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete plan?" });
  await expect(dialog).toBeVisible();
  const mark = dialog.locator("[data-platform-confirm-club-mark]");
  await expect(mark).toHaveAttribute("title", "North Carolina Courage logo");
  const crest = mark.locator("[data-platform-confirm-logo]");
  await expect(crest).toBeVisible();
  await expect(crest).toHaveAttribute("src", /\/team-logos\/north-carolina-courage\.svg$/);
  await expect.poll(() => crest.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(plan).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(plan).toBeVisible();
});

test("Planner adds Lift and saves, copies and edits an Other event without changing Recovery", async ({ page }) => {
  await openSchedule(page);
  const source = dateButton(page, "2027-01-05");
  const target = dateButton(page, "2027-01-07");
  const sourceDay = day(page, "2027-01-05");
  const targetDay = day(page, "2027-01-07");
  const menu = page.getByRole("menu", { name: menuName });
  await source.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Lift" }).click();
  const lift = sourceDay.getByRole("button", { name: "Lift" });
  await expect(lift).toHaveClass(/is-lift/);
  await expect(lift).toHaveCSS("background-color", "rgb(220, 241, 226)");

  await source.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Other" }).click();
  const editor = page.getByRole("dialog", { name: "Add event" });
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toBeVisible();
  const name = editor.getByRole("textbox", { name: "Event name" });
  await name.fill("Team photos");
  await editor.getByRole("radio", { name: "Violet" }).check();
  await name.press("Enter");
  const other = sourceDay.getByRole("button", { name: "Team photos" });
  await expect(other).toHaveClass(/is-other/);
  await expect(other).toHaveAttribute("style", "--schedule-other-color:#8b5cc7");

  await other.click();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await other.press("Control+c");
  await target.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Paste here" }).click();
  const copied = targetDay.getByRole("button", { name: "Team photos" });
  await expect(copied).toHaveAttribute("style", "--schedule-other-color:#8b5cc7");
  await expect(targetDay.getByRole("button", { name: "Recovery" })).toHaveClass(/is-recovery/);

  await copied.dblclick();
  const edit = page.getByRole("dialog", { name: "Edit event" });
  await expect(edit.getByRole("radio", { name: "Violet" })).toBeChecked();
  await edit.getByRole("textbox", { name: "Event name" }).fill("Training photos");
  await edit.getByRole("radio", { name: "Green" }).check();
  await edit.getByRole("button", { name: "Save" }).click();
  const changed = targetDay.getByRole("button", { name: "Training photos" });
  await expect(changed).toHaveAttribute("style", "--schedule-other-color:#38844e");

  await page.reload();
  await expect(changed).toHaveAttribute("style", "--schedule-other-color:#38844e");
  await expect(other).toHaveAttribute("style", "--schedule-other-color:#8b5cc7");
  await expect(targetDay.getByRole("button", { name: "Recovery" })).toHaveClass(/is-recovery/);
  await changed.press("F2");
  await expect(edit.getByRole("textbox", { name: "Event name" })).toBeFocused();
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toHaveCount(0);
});

test("Planner quick add appends a light-blue IDP without recoloring Training/IDP", async ({ page }) => {
  await openSchedule(page);
  const date = "2027-01-09";
  const row = day(page, date);
  const combined = row.getByRole("button", { name: "Training/IDP", exact: true });
  const idp = row.getByRole("button", { name: "IDP", exact: true });
  await dateButton(page, date).press("Shift+F10");
  await page.getByRole("menu", { name: menuName }).getByRole("menuitem", { name: "IDP", exact: true }).click();
  await expect(row.locator("[data-planner-event-id]")).toHaveText(["Training/IDP", "IDP"]);
  await expect(idp).toHaveCSS("background-color", "rgb(216, 239, 251)");
  await page.reload();
  await expect(combined).toHaveClass(/is-training/);
  await expect(idp).toHaveClass(/is-idp/);
});

test("Planner quick add appends Lift after Training and manual reordering persists", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await openSchedule(page, "dark");
  const source = dateButton(page, "2027-01-05");
  const sourceDay = day(page, "2027-01-05");
  const menu = page.getByRole("menu", { name: menuName });
  for (const action of ["Training", "Lift"]) {
    await source.press("Shift+F10");
    await menu.getByRole("menuitem", { name: action, exact: true }).click();
  }
  const order = sourceDay.locator("[data-planner-event-id]");
  const lift = sourceDay.getByRole("button", { name: "Lift", exact: true });
  const training = sourceDay.getByRole("button", { name: "Training", exact: true });
  await expect(lift).toHaveCSS("background-color", midnattColor("success", .11));
  await expect(lift).toHaveCSS("color", midnattColor("success"));
  await expect(order).toHaveText(["Training", "Lift"]);
  const [liftBox, trainingBox] = await Promise.all([lift.boundingBox(), training.boundingBox()]);
  await page.mouse.move(liftBox.x + liftBox.width / 2, liftBox.y + liftBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(trainingBox.x + trainingBox.width * .25, trainingBox.y + trainingBox.height / 2, { steps: 9 });
  await expect(training).toHaveAttribute("data-planner-insert", "before");
  await page.mouse.up();
  await expect(order).toHaveText(["Lift", "Training"]);
  await expect(page.locator("[data-planner-insert]")).toHaveCount(0);

  await page.reload();
  await expect(order).toHaveText(["Lift", "Training"]);
  await lift.press("Alt+ArrowRight");
  await expect(order).toHaveText(["Training", "Lift"]);
  await expect(lift).toBeFocused();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(order).toHaveText(["Lift", "Training"]);

  await expect(day(page, "2027-01-06").getByRole("button", { name: "Existing plan", exact: true })).toBeVisible();
  const targetDay = day(page, "2027-01-07");
  const [sourceBox, targetBox] = await Promise.all([lift.boundingBox(), targetDay.boundingBox()]);
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 9 });
  await expect(targetDay).toHaveClass(/is-drop-target/);
  await page.mouse.up();
  await expect(order).toHaveText(["Training"]);
  await expect(targetDay.getByRole("button", { name: "Lift", exact: true })).toHaveClass(/is-lift/);
});

test("Planner adds one activity to Cmd-marked dates without adding duplicates", async ({ page }) => {
  await openSchedule(page);
  const first = dateButton(page, "2027-01-05");
  const second = dateButton(page, "2027-01-07");
  const excluded = dateButton(page, "2027-01-06");
  const menu = page.getByRole("menu", { name: menuName });
  await first.click();
  await second.click({ modifiers: ["Meta"] });
  await excluded.click({ modifiers: ["Meta"] });
  await excluded.click({ modifiers: ["Meta"] });
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(excluded).toHaveAttribute("aria-pressed", "false");
  await first.press("Shift+F10");
  await expect(menu).toContainText("2 days selected");
  await menu.getByRole("menuitem", { name: "Lift", exact: true }).click();
  for (const date of ["2027-01-05", "2027-01-07"]) {
    await expect(day(page, date).getByRole("button", { name: "Lift", exact: true })).toBeVisible();
  }
  await expect(day(page, "2027-01-07").locator("[data-planner-event-id]")).toHaveText(["Recovery", "Lift"]);
  await expect(day(page, "2027-01-06")).not.toContainText("Lift");
  await second.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Lift", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lift", exact: true })).toHaveCount(2);

  await second.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Other", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Add event" });
  await expect(editor).toContainText("2 days selected");
  await editor.getByRole("textbox", { name: "Event name" }).fill("Team photos");
  await editor.getByRole("radio", { name: "Green" }).check();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Team photos", exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Team photos", exact: true })).toHaveCount(0);
});

test("Planner modifier-drag marks a block of days across months and keeps earlier marks", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await openSchedule(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const first = dateButton(page, "2027-01-02");
  const from = dateButton(page, "2027-01-04");
  const to = dateButton(page, "2027-02-06");
  const selected = page.locator('.schedule-planner-date[aria-pressed="true"]');
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.keyboard.down(modifier);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  const preview = page.locator(".schedule-planner-day.is-date-drag-preview");
  await expect(preview).toHaveCount(6);
  await page.mouse.up();
  await page.keyboard.up(modifier);

  await expect(preview).toHaveCount(0);
  expect(await selected.evaluateAll((nodes) => nodes.map((node) => node.dataset.scheduleDate))).toEqual([
    "2027-01-02", "2027-01-04", "2027-01-05", "2027-01-06", "2027-02-04", "2027-02-05", "2027-02-06",
  ]);
  await from.press("Shift+F10");
  const menu = page.getByRole("menu", { name: menuName });
  await expect(menu).toContainText("7 days selected");
  await menu.getByRole("menuitem", { name: "IDP", exact: true }).click();
  await expect(page.locator("#schedulePlannerGrid").getByRole("button", { name: "IDP", exact: true })).toHaveCount(7);
  await expect(day(page, "2027-01-03")).not.toContainText("IDP");
});

test("Escape cancels an in-progress Planner date drag without clearing existing marks", async ({ page }) => {
  await openSchedule(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const first = dateButton(page, "2027-01-02");
  const from = dateButton(page, "2027-01-04");
  const to = dateButton(page, "2027-01-07");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.keyboard.down(modifier);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  const preview = page.locator(".schedule-planner-day.is-date-drag-preview");
  await expect(preview).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up(modifier);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(from).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('.schedule-planner-date[aria-pressed="true"]')).toHaveCount(1);
});

test("Planner copies all marked days with their spacing, activities and notes in one undo step", async ({ page }) => {
  await openSchedule(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const first = dateButton(page, "2027-01-06");
  const last = dateButton(page, "2027-01-09");
  await last.click();
  await first.click({ modifiers: [modifier] });
  await page.keyboard.press(modifier + "+c");
  await dateButton(page, "2027-01-30").click();
  await page.keyboard.press(modifier + "+v");
  const target = day(page, "2027-01-30");
  const later = day(page, "2027-02-02");
  await expect(target).toContainText("Existing plan");
  await expect(later).toContainText("Training/IDP");
  await expect(target.locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Staff note");
  await expect(day(page, "2027-01-31").locator("[data-planner-event-id]")).toHaveCount(0);
  await page.keyboard.press(modifier + "+z");
  await expect(target.locator("[data-planner-event-id], [data-note-preview]")).toHaveCount(0);
  await expect(later.locator("[data-planner-event-id]")).toHaveCount(0);
  await expect(day(page, "2027-01-06")).toContainText("Existing plan");
});

test("Planner pairs marked dates chronologically through Paste here, including notes without plans", async ({ page }) => {
  await openSchedule(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const a = dateButton(page, "2027-01-06");
  const b = dateButton(page, "2027-01-09");
  const menu = page.getByRole("menu", { name: menuName });
  await a.click();
  await b.click({ modifiers: [modifier] });
  await page.keyboard.press(modifier + "+c");
  await dateButton(page, "2027-02-12").click();
  const target = dateButton(page, "2027-01-07");
  await target.click({ modifiers: [modifier] });
  await target.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Paste to 2 days" }).click();
  const first = day(page, "2027-01-07");
  await expect(first.locator("[data-planner-event-id]")).toHaveText(["Recovery", "Existing plan"]);
  await expect(first.locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Staff note");
  await expect(day(page, "2027-02-12")).toContainText("Training/IDP");
  await a.click();
  await page.keyboard.press("Delete");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete plan", exact: true }).click();
  await a.click();
  await page.keyboard.press(modifier + "+c");
  await b.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Paste here" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.reload();
  await expect(day(page, "2027-01-09").locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Staff note");
  await expect(day(page, "2027-01-09")).toContainText("Training/IDP");
  await expect(day(page, "2027-02-12")).toContainText("Training/IDP");
});

test("Planner cuts overlapping days only on paste, preserves IDs and notes and undoes the full move", async ({ page }) => {
  await openSchedule(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  const first = dateButton(page, "2027-01-06");
  const second = dateButton(page, "2027-01-07");
  const original = day(page, "2027-01-06");
  const target = day(page, "2027-01-07");
  const next = day(page, "2027-01-08");
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-schedule-v1")));
  await first.click();
  await second.click({ modifiers: [modifier] });
  const before = await stored();
  await page.keyboard.press(modifier + "+x");
  await expect(page.locator(".schedule-planner-day.is-cut")).toHaveCount(2);
  await expect(original).toHaveCSS("outline-style", "dashed");
  expect((await stored()).events).toEqual(before.events);
  expect((await stored()).dayNotes).toEqual(before.dayNotes);
  await second.click();
  await page.keyboard.press(modifier + "+v");
  await expect(page.locator(".schedule-planner-day.is-cut")).toHaveCount(0);
  await expect(original.locator("[data-planner-event-id], [data-note-preview]")).toHaveCount(0);
  await expect(target.locator('[data-planner-event-id="existing"]')).toHaveCount(1);
  await expect(target.locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Staff note");
  await expect(next.locator('[data-planner-event-id="recovery"]')).toHaveCount(1);
  await dateButton(page, "2027-01-15").click();
  await page.keyboard.press(modifier + "+v");
  await expect(day(page, "2027-01-15").locator("[data-planner-event-id]")).toHaveCount(0);
  await page.keyboard.press(modifier + "+z");
  await expect(original.locator('[data-planner-event-id="existing"]')).toHaveCount(1);
  expect((await stored()).events).toEqual(before.events);
  expect((await stored()).dayNotes).toEqual(before.dayNotes);
});

test("Planner can cancel a cut, cut just a chip and paste via the menu without moving its day note", async ({ page }) => {
  await openSchedule(page);
  const source = day(page, "2027-01-06");
  const plan = source.locator('[data-planner-event-id="existing"]');
  await dateButton(page, "2027-01-06").click();
  await page.keyboard.press("Control+x");
  await expect(source).toHaveClass(/is-cut/);
  await page.keyboard.press("Escape");
  await expect(source).not.toHaveClass(/is-cut/);
  await expect(plan).toBeVisible();
  await plan.click();
  await page.keyboard.press("Control+x");
  await expect(plan).toHaveClass(/is-cut/);
  await dateButton(page, "2027-02-12").press("Shift+F10");
  await page.getByRole("menuitem", { name: "Paste here" }).click();
  await page.reload();
  await expect(day(page, "2027-02-12").locator('[data-planner-event-id="existing"]')).toHaveCount(1);
  await expect(source.locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Staff note");
  await expect(plan).toHaveCount(0);
});

test("Planner pastes to Ctrl-marked dates and confirms one batch deletion without removing notes", async ({ page }) => {
  await openSchedule(page);
  const source = dateButton(page, "2027-01-07");
  const first = dateButton(page, "2027-01-06");
  const second = dateButton(page, "2027-02-08");
  const firstDay = day(page, "2027-01-06");
  const secondDay = day(page, "2027-02-08");
  const menu = page.getByRole("menu", { name: menuName });
  await source.click();
  await source.press("Control+c");
  await first.click();
  if (process.platform === "darwin") {
    // macOS turns native Ctrl-click into a context menu; test the Windows/Linux click event.
    await second.dispatchEvent("click", { ctrlKey: true });
  } else {
    await second.click({ modifiers: ["Control"] });
  }
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await second.press("Control+v");
  await expect(firstDay).toContainText("Existing plan");
  await expect(firstDay.getByRole("button", { name: "Recovery", exact: true })).toHaveCount(1);
  await expect(secondDay.getByRole("button", { name: "Recovery", exact: true })).toHaveCount(1);

  await first.press("Shift+F10");
  await expect(menu).toContainText("2 days selected");
  await menu.getByRole("menuitem", { name: "Paste to 2 days", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(firstDay.getByRole("button", { name: "Recovery", exact: true })).toHaveCount(1);

  await first.press("Delete");
  const confirmation = page.getByRole("alertdialog", { name: "Delete 3 plans?" });
  await expect(confirmation).toContainText("2 selected days");
  await expect(secondDay).toContainText("Recovery");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(firstDay).toContainText("Existing plan");
  await expect(secondDay).toContainText("Recovery");

  await second.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Delete plans", exact: true }).click();
  await confirmation.getByRole("button", { name: "Delete plans", exact: true }).click();
  await expect(firstDay.locator("[data-planner-event-id]")).toHaveCount(0);
  await expect(secondDay.locator("[data-planner-event-id]")).toHaveCount(0);
  await expect(firstDay.getByRole("button", { name: /Open note/ })).toBeVisible();
  await expect(day(page, "2027-01-07")).toContainText("Recovery");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(firstDay).toContainText("Existing plan");
  await expect(secondDay).toContainText("Recovery");

  await first.click();
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(firstDay).toContainText("Existing plan");
  await expect(secondDay).toContainText("Recovery");
  await expect(first).toHaveAttribute("aria-pressed", "false");
});
