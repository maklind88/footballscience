import { expect, test } from "@playwright/test";

const stateKey = "football-periodization-v2";
const date = "2026-12-01";
const otherDate = "2026-12-02";
const oldDay = {
  seasonPhase: "Competition", daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate",
  matchDay: "Match Day -4", pitchSize: "BSG", nutritionPlan: "Meal plan", preTrainingVideo: "Testing 1",
  preTrainingNotes: "Video review", psychologicalFocus: "Clarity", psychologicalNotes: "Stay connected",
  matchPhases: ["In Possession"], subPhases: ["Build Up"], teamPrinciples: ["Keep the ball"],
  miniGamePrinciples: ["Pass N Move"], gkFocus: "Distribution", warmUp: "Warm up", block1: "Pressing",
  block2: "Passing", block3: "Finishing", block4: "Game", sessionNotes: "Session review",
  sessionPlanLink: "https://example.com/plan", sessionVideoLink: "https://example.com/video", sessionGpsReportLink: "https://example.com/gps",
};

for (const width of [1418, 390]) {
  test(`Clear selected Periodization day confirms, persists and preserves other content at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(new Date("2026-12-07T17:00:00Z"));
    await page.addInitScript(({ stateKey, date, otherDate, oldDay }) => {
      if (localStorage.getItem("qa-periodization-clear-seeded")) return;
      localStorage.setItem("qa-periodization-clear-seeded", "yes");
      localStorage.setItem(stateKey, JSON.stringify({
        selectedYear: 2026, selectedMonthIndex: 11, selectedDate: date,
        importVersion: "ncc-2026-periodization-v1", days: { [date]: oldDay, [otherDate]: { nutritionPlan: "Other day", preTrainingNotes: "Do not clear" } },
      }));
      localStorage.setItem("football-schedule-v1", JSON.stringify({
        selectedYear: 2026, selectedMonthIndex: 11, selectedDate: date, importVersion: "ncc-2026-numbers-v1",
        events: [{ id: "clear-day-training", date, type: "training", title: "Training" }],
      }));
    }, { stateKey, date, otherDate, oldDay });
    await page.goto("/?workspace=periodization");
    const card = page.locator(`[data-periodization-date="${date}"]`).first();
    await card.click();
    const panel = page.getByRole("complementary", { name: "Selected training day" });
    await panel.getByRole("button", { name: "Edit training day", exact: true }).click();
    const clear = panel.getByRole("button", { name: "Clear training day", exact: true });
    await expect(clear).toBeVisible();
    await expect(clear.locator("svg")).toHaveCount(1);
    const bounds = await clear.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    const readSaved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey);
    const before = await readSaved();
    const linkedBefore = await page.evaluate(() => ({ schedule: localStorage.getItem("football-schedule-v1"), sessions: localStorage.getItem("football-session-planner-v3") }));
    await clear.click();
    const confirmation = page.getByRole("alertdialog", { name: "Clear training day?" });
    await expect(confirmation).toContainText("Tuesday, December 1, 2026");
    await expect(confirmation).toContainText("will not be changed");
    await page.keyboard.press("Escape");
    await expect(confirmation).not.toBeVisible();
    expect((await readSaved()).days[date]).toEqual(before.days[date]);
    await expect(clear).toBeFocused();
    await clear.click();
    await confirmation.getByRole("button", { name: "Clear day", exact: true }).click();
    await expect(panel.locator('[data-periodization-field="preTrainingVideo"]')).toHaveValue("");
    const saved = await readSaved();
    const { periodizationTrackedFields, periodizationMultiFields } = await import("../src/modules/periodization/periodization-state.mjs");
    for (const field of periodizationTrackedFields) {
      expect(saved.days[date][field]).toEqual(periodizationMultiFields.has(field) ? [] : "");
      expect(Date.parse(saved.days[date].fieldUpdatedAt[field])).toBeGreaterThan(0);
    }
    expect(saved.days[otherDate]).toEqual(before.days[otherDate]);
    expect(await page.evaluate(() => ({ schedule: localStorage.getItem("football-schedule-v1"), sessions: localStorage.getItem("football-session-planner-v3") }))).toEqual(linkedBefore);
    const undo = panel.locator("[data-periodization-undo]");
    await expect(undo).toBeFocused();
    await expect(undo).toBeInViewport();
    expect(await undo.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    await panel.locator('[data-edit-section="preparation"] summary').click();
    await panel.locator('[data-periodization-field="preTrainingNotes"]').focus();
    await expect(panel.locator('[data-periodization-field="preTrainingNotes"]')).toHaveValue("");
    await expect(page.locator("[data-platform-confirm-layer]")).toHaveCount(0);
    await panel.evaluate((element) => { element.scrollTop = 0; });
    await page.screenshot({ path: testInfo.outputPath("cleared-day.png") });
    await page.reload();
    await page.locator(`[data-periodization-date="${date}"]`).first().click();
    await panel.getByRole("button", { name: "Edit training day", exact: true }).click();
    await expect(panel.locator('[data-periodization-field="nutritionPlan"]')).toHaveValue("");
    await expect(panel.locator('[data-periodization-field="preTrainingVideo"]')).toHaveValue("");
    expect((await readSaved()).days[otherDate]).toEqual(before.days[otherDate]);
  });
}
