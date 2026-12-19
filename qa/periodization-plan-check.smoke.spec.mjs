import { expect, test } from "@playwright/test";

for (const width of [1418, 390]) {
  test(`Periodization Plan Check opens the correct day, keeps plans intact and resets on reload at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(new Date("2027-01-05T15:00:00Z"));
    await page.addInitScript(() => {
      if (localStorage.getItem("football-periodization-v2")) return;
      const selectedDate = "2027-01-06";
      const base = { selectedDate, selectedYear: 2027, selectedMonthIndex: 0 };
      const day = { daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate" };
      localStorage.setItem("football-periodization-v2", JSON.stringify({
        ...base, importVersion: "ncc-2026-periodization-v1",
        days: { [selectedDate]: { ...day, matchPhases: ["In Possession"] }, "2027-01-07": day },
      }));
      localStorage.setItem("football-schedule-v1", JSON.stringify({
        ...base, importVersion: "ncc-2026-numbers-v1", events: [
          { id: "a", date: selectedDate, type: "training", time: "10:00-11:15", title: "Training" },
          { id: "b", date: "2027-01-07", type: "training", time: "10:00-11:00", title: "Training" },
        ],
      }));
      localStorage.setItem("football-session-planner-v3", JSON.stringify({
        selectedDate, sessions: { [selectedDate]: { date: selectedDate, blocks: [
          { id: "block-1", label: "Block 1", title: "Pressing", minutes: 45 },
          { id: "block-2", label: "Block 2", title: "11v11", minutes: 40 },
        ] } },
      }));
    });
    await page.goto("/?workspace=periodization");
    const week = page.locator('[data-periodization-week-start="2027-01-04"]');
    const button = week.getByRole("button", { name: /Plan Check/ });
    const focus = week.getByRole("button", { name: "Weekly Focus" });
    const panel = week.locator(".periodization-plan-check");
    const stored = () => page.evaluate(() => [
      localStorage.getItem("football-schedule-v1"), localStorage.getItem("football-session-planner-v3"),
      JSON.parse(localStorage.getItem("football-periodization-v2")).days,
    ]);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toHaveAttribute("title", "Plan Check");
    await expect(button).toHaveAccessibleName("Plan Check: 2 items to review");
    await expect(button.locator("svg")).toBeVisible();
    await expect(button).toHaveText("2");
    await expect(button.locator("b")).toHaveText("2");
    await expect(button.locator("b")).toBeVisible();
    await expect(panel).toBeHidden();
    const before = await stored();
    await focus.click();
    await button.press("Enter");
    await expect(focus).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("85 min planned · 75 min scheduled");
    await expect(panel).toContainText("60 min scheduled · No session blocks");
    for (const el of [week.locator("header"), panel]) {
      expect(await el.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    }
    await week.locator("header").evaluate(el => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: testInfo.outputPath("plan-check.png") });
    const row = panel.getByRole("button", { name: /No blocks/ });
    await row.click();
    const day = page.getByRole("complementary", { name: "Selected training day" });
    await expect(day).toContainText("Thursday, January 7");
    await expect(day.getByRole("button", { name: "Edit training day" })).toBeVisible();
    await day.getByRole("button", { name: "Close training day" }).click();
    await expect(row).toBeFocused();
    expect(await stored()).toEqual(before);
    await button.locator("b").click();
    await expect(panel).toBeHidden();
    await button.locator("svg").click();
    await expect(panel).toBeVisible();
    await page.reload();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
  });
}
