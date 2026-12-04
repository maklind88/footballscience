import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const menuName = "Planner quick actions";
const dateButton = (page, date) => page.locator(`.schedule-planner-date[data-schedule-date="${date}"]`);
const day = (page, date) => page.locator(`.schedule-planner-day[data-schedule-date="${date}"]`);

async function openSchedule(page, mode = "light") {
  await enableSelectablePlatformTheme(page);
  await page.addInitScript((theme) => {
    localStorage.setItem("football-platform-theme-mode-v1", theme);
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2027,
      selectedMonthIndex: 0,
      selectedDate: "2027-01-01",
      viewMode: "planner",
      importVersion: "ncc-2026-numbers-v1",
      dayNotes: { "2027-01-06": "Staff note" },
      events: [{ id: "existing", date: "2027-01-06", type: "off", title: "Existing plan" }],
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
    const rightmostVisible = await page.locator(".schedule-planner-day").evaluateAll((rows) => {
      return rows.map(row => {
        const { top, right, width, height } = row.getBoundingClientRect();
        return { date: row.dataset.scheduleDate, top, right, width, height };
      }).filter(row => row.top >= innerHeight * .66 && row.top <= innerHeight * .8)
        .sort((a, b) => b.right - a.right || b.top - a.top)[0];
    });
    await day(page, rightmostVisible.date).click({
      button: "right", position: { x: rightmostVisible.width - 10, y: rightmostVisible.height / 2 },
    });
    const menu = page.getByRole("menu", { name: menuName });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText(["Training", "Match", "Travel", "Recovery", "Add note", "Paste here"]);
    const box = await menu.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(11);
    expect(box.y).toBeGreaterThanOrEqual(11);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 11);
    expect(box.y + box.height).toBeLessThanOrEqual(height - 11);
    await expect(menu.getByRole("menuitem", { name: "Paste here" })).toBeDisabled();
    await page.screenshot({ path: info.outputPath("planner-quick-actions.png"), animations: "disabled" });
  });
}

test("Planner quick actions support keyboard focus, add, note and confirmed paste", async ({ page }) => {
  await openSchedule(page);
  const source = dateButton(page, "2027-01-05");
  const target = dateButton(page, "2027-01-06");
  const menu = page.getByRole("menu", { name: menuName });
  await source.press("Shift+F10");
  const training = menu.getByRole("menuitem", { name: "Training" });
  await expect(training).toBeFocused();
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
