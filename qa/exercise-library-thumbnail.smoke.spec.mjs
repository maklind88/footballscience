import { expect, test } from "@playwright/test";

test("library uses a read-only first frame even after another frame was selected", async ({ page }) => {
  const key = "football-session-exercise-library-v1";
  const first = [{ id: "one", type: "blue-player", x: 20, y: 25, playerNumber: "9" }];
  const second = [{ ...first[0], x: 75 }];
  const records = JSON.stringify([
    { id: "drill", title: "Run", tacticalElements: second, tacticalActiveFrameId: "b",
      tacticalFrames: [{ id: "a", elements: first }, { id: "b", elements: second }] },
    { id: "blank", title: "No diagram" },
  ]);
  await page.addInitScript(({ key, records }) => {
    const date = "2026-09-08";
    localStorage.setItem(key, records);
    localStorage.setItem("football-session-planner-v3", JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "test", date, title: "QA Training", selectedBlockId: "a",
        blocks: [{ id: "a", label: "Block 1", title: "Test exercise" }] },
    } }));
  }, { key, records });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-library]").first().click();
  const thumbnail = page.locator('[data-session-library-drag-exercise="drill"] .session-library-thumbnail[inert]');
  await expect(thumbnail).toBeVisible();
  await expect(thumbnail.locator(".session-tactical-player")).toHaveAttribute("style", /left: 20%/);
  await expect(page.locator('[data-session-library-drag-exercise="blank"] .session-library-thumbnail')).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(records);
});
