import { expect, test } from "@playwright/test";

for (const width of [1418, 390]) {
  test(`exercise points action belongs to Player Board at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(new Date("2026-11-28T17:00:00Z"));
    await page.addInitScript(() => {
      const date = "2026-11-28";
      const blocks = ["Passing exercise", "Finishing exercise"].map((title, index) => ({
        id: `award-${index}`, title, label: `Block ${index + 1}`, minutes: 10,
        diagram: "empty", tacticalElements: [],
      }));
      localStorage.setItem("football-session-planner-v3", JSON.stringify({ selectedDate: date,
        sessions: { [date]: { id: "award-session", date, title: "Training", selectedBlockId: blocks[0].id, blocks } },
      }));
    });
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
    await expect(page.locator(".session-blocks-card [data-session-open-leaderboard-award]")).toHaveCount(0);
    const panel = page.locator(".session-player-board-panel");
    const action = panel.locator("[data-session-open-leaderboard-award]");
    await expect(action).toBeVisible();
    await expect(action).toHaveAttribute("data-session-leaderboard-award-title", "Passing exercise");
    const heading = await panel.locator(".session-tool-panel-head").boundingBox();
    const button = await action.boundingBox();
    expect(button.x).toBeGreaterThan(heading.x + heading.width);
    await panel.locator("[data-session-open-player-board]").click();
    const modal = page.locator(".session-player-board-modal");
    await expect(modal.locator("[data-session-open-leaderboard-award]")).toBeVisible();
    await expect(modal.locator("[data-session-open-leaderboard-award]")).toHaveAttribute("data-session-leaderboard-award-title", "Passing exercise");
    await modal.locator("[data-session-close-player-board]").click();
    await page.locator('[data-session-block-id="award-1"]').click();
    await expect(action).toHaveAttribute("data-session-leaderboard-award-title", "Finishing exercise");
  });
}
