import { expect, test } from "@playwright/test";

for (const width of [1418, 390]) {
  test("Coverage stays read-only, switches periods and levels, and resets closed at " + width, async ({ page }, testInfo) => {
    const gps = [];
    page.on("request", request => { if (request.url().includes("/api/performance-load-plan")) gps.push(request.method()); });
    await page.setViewportSize({ width, height: 815 });
    await page.clock.setFixedTime(new Date("2027-03-03T16:00:00Z"));
    await page.addInitScript(() => {
      if (localStorage.getItem("football-periodization-v2")) return;
      const base = { selectedDate: "2027-03-03", selectedYear: 2027, selectedMonthIndex: 2 };
      const plan = {
        "2027-01-08": ["High Press"], "2027-01-21": ["Build Up"],
        "2027-02-01": ["Build Up", "High Press"], "2027-02-02": ["Build Up"], "2027-02-03": [],
        "2027-02-08": ["Finishing Phase"], "2027-02-09": ["High Press"],
        "2027-02-15": ["Build Up"], "2027-02-16": ["Build Up"], "2027-02-17": ["Build Up"],
        "2027-02-23": ["<other>", "Box Defending"], "2027-03-01": ["Excluded"],
      };
      const days = Object.fromEntries(Object.entries(plan).map(([date, subPhases]) => [date, {
        daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate",
        subPhases, matchPhases: ["In Possession"], matchDay: "Match Day -3",
      }]));
      days["2027-01-08"].teamPrinciples = ["Defend collectively and stay compact"];
      days["2027-02-01"].teamPrinciples = ["Break pressure with control to progress play"];
      days["2027-02-01"].miniGamePrinciples = ["Trigger", "Trigger"];
      days["2027-02-09"].teamPrinciples = ["Protect the centre first and then win the ball"];
      days["2027-02-09"].miniGamePrinciples = ["Ballside"];
      localStorage.setItem("football-periodization-v2", JSON.stringify({ ...base, days, importVersion: "ncc-2026-periodization-v1" }));
      const events = [...Object.keys(days), "2027-02-01"].map((date, i) => ({
        id: "test-" + i, date, type: "training", title: "Training", time: i ? "10:00" : "09:00",
      }));
      localStorage.setItem("football-schedule-v1", JSON.stringify({ ...base, events, importVersion: "ncc-2026-numbers-v1" }));
    });
    await page.goto("/?workspace=periodization");
    const card = page.locator('[data-periodization-week-start="2027-03-01"]');
    const focus = card.getByRole("button", { name: "Weekly Focus" });
    const coverage = card.locator("[data-week-mode=coverage]");
    const panel = card.locator("[data-week-coverage]");
    await expect(focus).toBeVisible();
    const stored = () => page.evaluate(() => ["football-periodization-v2", "football-schedule-v1"].map(key => localStorage.getItem(key)));
    const before = await stored();
    await expect(coverage).toBeHidden();
    await focus.click();
    await expect(panel).toBeHidden();
    await coverage.press("Enter");
    await expect(panel).toContainText("Feb 1 – Feb 28, 2027 · 8 of 9 training days tagged");
    await expect(panel).not.toContainText("Excluded");
    await expect(panel).toContainText("<other>");
    await expect(panel.locator("other")).toHaveCount(0);
    const row = panel.getByRole("button", { name: /^Build Up,/ });
    await expect(row.locator("[data-count]")).toHaveText(["2", "0", "3", "0"]);
    await row.press("Enter");
    await expect(panel.locator("time")).toHaveCount(5);
    await expect(panel.locator("time").first()).toContainText("Feb 17");
    await expect(panel.locator(".ptc-dates")).toContainText("MD-3");
    await panel.getByText("1 untagged").click();
    await expect(panel.locator("time")).toHaveCount(1);
    await expect(panel.locator("time")).toContainText("Feb 3");
    for (const n of [6, 8, 4]) {
      await panel.getByText(n + " weeks", { exact: true }).click();
      await expect(row.locator("[data-count]")).toHaveCount(n);
      await expect(row.locator("strong")).toHaveText(n === 4 ? "5" : "6");
      expect(await panel.evaluate(el => [el, ...el.querySelectorAll("button, select, [data-count]")]
        .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
      if (n === 8) await card.locator("[data-week-focus]").screenshot({ path: testInfo.outputPath("coverage.png") });
    }
    const level = panel.locator("[data-coverage-level]");
    await level.selectOption("teamPrinciples");
    const phase = panel.getByRole("combobox", { name: "Sub phase" });
    await expect(panel).toContainText("Principle Coverage");
    await expect(phase).toHaveValue("Box Defending");
    await phase.selectOption("<other>");
    await expect(panel).toContainText("No principles defined");
    await expect(panel.locator("other")).toHaveCount(0);
    await phase.selectOption("High Press");
    await expect(panel).toContainText("High Press · 2 days planned");
    await expect(panel).not.toContainText("Break pressure");
    const press = panel.getByRole("button", { name: /^Protect the centre/ });
    await expect(press.locator("[data-count]")).toHaveText(["0", "1", "0", "0"]);
    await expect(press.locator(".ptc-weeks")).toBeVisible({ visible: width > 700 });
    await expect(press.locator(".ptc-tally")).toBeVisible({ visible: width <= 700 });
    await expect(press.locator(".ptc-last")).toHaveText("Feb 9");
    await panel.getByText("1 without matching tags").click();
    await expect(panel.locator("time")).toHaveText("Feb 1 MD-3");
    await panel.getByRole("button", { name: /^Defend collectively/ }).press("Enter");
    await expect(panel.locator(".ptc-dates")).toContainText("Previous plan: Jan 8 MD-3");
    await panel.getByText("8 weeks", { exact: true }).click();
    await expect(phase).toHaveValue("High Press");
    await expect(panel).toContainText("High Press · 3 days planned");
    await expect(press.locator("[data-count]")).toHaveCount(8);
    await press.press("Enter");
    await expect(panel.locator("time")).toHaveText("Feb 9 MD-3");
    await card.locator("[data-week-focus]").screenshot({ path: testInfo.outputPath("principles.png") });
    expect(await panel.evaluate(el => [el, ...el.querySelectorAll("button, select, [data-count]")]
      .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
    await level.selectOption("miniGamePrinciples");
    await expect(phase).toHaveValue("High Press");
    const principles = panel.locator("button.ptc-row");
    await expect(principles.nth(-2)).toContainText("Trigger");
    await expect(principles.nth(-2).locator("strong")).toHaveText("1 / 3");
    await expect(principles.last()).toContainText("Ballside");
    await phase.selectOption("Build Up");
    await expect(panel).toContainText("FT3 (Find the Third)");
    await expect(panel).not.toContainText("Trigger");
    await phase.selectOption("Creating Phase");
    await expect(panel).toContainText("No planned training days");
    await level.selectOption("matchPhases");
    await expect(phase).toHaveCount(0);
    await panel.getByText("4 weeks", { exact: true }).click();
    await expect(panel).toContainText("9 of 9 training days tagged");
    await expect(panel.locator("[data-coverage-row]")).toHaveCount(5);
    await expect(panel.getByRole("button", { name: /^In Possession,/ }).locator("strong")).toHaveText("9");
    await panel.getByText("6 weeks", { exact: true }).click();
    await focus.click();
    await expect(panel).toBeEmpty();
    await focus.click();
    await expect(panel).toBeHidden();
    await coverage.click();
    await expect(row.locator("[data-count]")).toHaveCount(4);
    await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
    await expect(panel).toBeEmpty();
    await expect(panel).toBeHidden();
    expect(await stored()).toEqual(before);
    expect(gps).toEqual([]);
    await page.reload();
    await expect(focus).toHaveAttribute("aria-expanded", "false");
    const blank = page.locator('[data-periodization-week-start="2027-03-08"]');
    await blank.getByRole("button", { name: "Weekly Focus" }).click();
    await blank.locator("[data-week-mode=coverage]").click();
    await expect(blank.locator("[data-week-coverage]")).toContainText("Excluded");
  });
}
