import { expect, test } from "@playwright/test";

const storageKey = "football-periodization-v2";
for (const width of [1418, 390]) {
  test(`Periodization navigation, disclosures and undo across New Year at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.clock.setFixedTime(new Date("2027-01-01T15:00:00Z"));
    await page.addInitScript(key => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify({
        selectedYear: 2026, selectedMonthIndex: 11, selectedDate: "2026-12-31", importVersion: "ncc-2026-periodization-v1",
        days: {
          "2026-12-31": { daySchedule: "Training", physicalLoad: "Moderate", pitchSize: "MSG", matchPhases: ["In Possession"],
            preTrainingVideo: "Pressing", block1: "Passing", sessionNotes: "Play through pressure", nutritionPlan: "Dinner" },
          "2027-01-01": { daySchedule: "Recovery", nutritionPlan: "Lunch" },
        },
      }));
    }, storageKey);
    await page.goto("/?workspace=periodization");
    const week = page.locator('[data-periodization-week-start="2026-12-28"]');
    const header = week.locator(".periodization-microcycle-head");
    const title = header.locator(".periodization-week-title");
    await expect(title.locator("strong")).toHaveText("Week 53");
    await expect(title.locator("p")).toHaveText("Dec 28 - Jan 3");
    const focus = header.getByRole("button", { name: "Weekly Focus" });
    for (const name of ["Weekly Focus", "Microcycle templates"]) {
      const toggle = header.getByRole("button", { name });
      await expect(toggle).toHaveAttribute("title", name);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toHaveText("");
      await expect(toggle.locator("svg")).toBeVisible();
      const bounds = await toggle.boundingBox();
      expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(width === 390 ? 44 : 36);
    }
    expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await header.screenshot({ path: testInfo.outputPath("week-header.png") });
    await focus.press("Enter");
    await expect(focus).toHaveAttribute("aria-expanded", "true");
    await expect(week.locator(".periodization-week-focus")).toContainText("In Possession");
    await week.locator('[data-periodization-date="2026-12-31"]').click();
    await expect(week.locator(".periodization-week-focus")).toBeVisible();
    const panel = page.locator("#periodizationBoard .periodization-day-panel");
    const button = name => panel.getByRole("button", { name, exact: true });
    await expect(panel).not.toContainText("Not set");
    await expect(panel.getByText("Play through pressure")).not.toBeVisible();
    await panel.locator("summary").filter({ hasText: "Session Notes" }).click();
    await expect(panel.getByText("Play through pressure")).toBeVisible();
    await panel.locator("summary").filter({ hasText: "Review" }).click();
    await button("Tactical focus").click();
    await expect(panel.getByText(/Last 4 weeks/)).toBeVisible();
    await expect(panel.locator("table")).toContainText("In Possession");
    await panel.locator("table").scrollIntoViewIfNeeded();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (width === 390) {
      const bottom = await page.locator("#hubSidebar").boundingBox();
      const day = await panel.boundingBox();
      expect(day.y + day.height).toBeLessThanOrEqual(bottom.y);
      const lastDate = panel.locator("table tbody td").last();
      expect(await lastDate.evaluate(cell => {
        const { right, top, height } = cell.getBoundingClientRect();
        return cell.contains(document.elementFromPoint(right - 12, top + height / 2));
      })).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath("review.png") });
    await button("Next day").click();
    await expect(panel).toContainText("Lunch");
    await expect(page.locator("#periodizationHeading")).toHaveText("January 2027");
    await button("Edit training day").click();
    const field = panel.locator('[data-periodization-field="nutritionPlan"]');
    await field.fill("New lunch");
    await field.blur();
    await button("Clear training day").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Clear day" }).click();
    await expect(field).toHaveValue("");
    await expect(button("Clear training day")).toBeDisabled();
    await button("Undo").click();
    await expect(field).toHaveValue("New lunch");
    await page.reload();
    await page.locator("#periodizationPrevMonthButton").click();
    await expect(page.locator("#periodizationHeading")).toHaveText("December 2026");
    const label = page.locator(".periodization-month-label");
    const picker = page.locator("#periodizationMonthSelect");
    await expect(label).toHaveText("Dec");
    await expect(picker).toHaveAttribute("title", "December 2026");
    await page.locator("#periodizationNextMonthButton").click();
    await expect(page.locator("#periodizationMonthSelect option:checked")).toHaveText("January 2027");
    await expect(label).toHaveText("Jan");
    const today = page.locator("#periodizationTodayButton");
    const position = await today.boundingBox();
    await picker.selectOption("8");
    await expect(label).toHaveText("Sep");
    await expect(picker).toHaveAttribute("title", "September 2027");
    await expect(page.locator("#periodizationHeading")).toHaveText("September 2027");
    expect(await today.boundingBox()).toEqual(position);
    const toolbar = page.locator(".periodization-toolbar");
    expect(await toolbar.evaluate(el => {
      const label = el.querySelector(".periodization-month-label").getBoundingClientRect();
      const picker = el.querySelector("select").getBoundingClientRect();
      const arrow = el.querySelector(".periodization-month-picker svg").getBoundingClientRect();
      return label.left >= picker.left && label.right <= arrow.left && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
    await page.locator(".periodization-hero-card").screenshot({ path: testInfo.outputPath("navigation.png") });
    const controls = toolbar.locator("select, button");
    expect(await controls.evaluateAll(nodes => nodes.map(node => node.id || node.title))).toEqual([
      "periodizationMonthSelect", "periodizationPrevMonthButton", "periodizationTodayButton",
      "periodizationNextMonthButton", "Go to date",
    ]);
    const jump = toolbar.getByRole("button", { name: "Go to date" });
    const date = toolbar.locator('input[type="date"]');
    await date.evaluate(input => { input.showPicker = undefined; });
    await jump.press("Enter");
    await expect(date).toBeFocused();
    await expect(date).toHaveValue("2027-09-01");
    await date.press("Escape");
    await expect(jump).toBeFocused();
    await jump.click();
    await date.fill("2028-02-29");
    await expect(picker).toHaveAttribute("title", "February 2028");
    const selected = page.locator('[data-periodization-date="2028-02-29"]');
    await expect(selected).toBeFocused();
    await expect(selected).toBeInViewport();
    await expect(panel).toHaveCount(0);
    await page.locator("#periodizationTodayButton").click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-periodization-date="2027-01-01"]')).toHaveClass(/is-selected/);
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    expect(saved.days["2026-12-31"].nutritionPlan).toBe("Dinner");
    expect(saved.days["2027-01-01"].nutritionPlan).toBe("New lunch");
  });
}
