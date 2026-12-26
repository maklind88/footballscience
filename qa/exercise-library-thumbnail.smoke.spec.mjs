import { expect, test } from "@playwright/test";

async function seedLibrary(page, key, records) {
  await page.addInitScript(({ key, records }) => {
    const date = "2026-09-08";
    localStorage.setItem(key, records);
    localStorage.setItem("football-session-planner-v3", JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "test", date, title: "QA Training", selectedBlockId: "a",
        blocks: [{ id: "a", label: "Block 1", title: "Test exercise" }] },
    } }));
  }, { key, records });
}

test("library uses a read-only first frame even after another frame was selected", async ({ page }) => {
  const key = "football-session-exercise-library-v1";
  const first = [{ id: "one", type: "blue-player", x: 20, y: 25, playerNumber: "9" }];
  const second = [{ ...first[0], x: 75 }];
  const records = JSON.stringify([
    { id: "drill", title: "Run", tacticalElements: second, tacticalActiveFrameId: "b",
      tacticalFrames: [{ id: "a", elements: first }, { id: "b", elements: second }] },
    { id: "blank", title: "No diagram" },
  ]);
  await seedLibrary(page, key, records);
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

test("a measured exercise plays coaching steps in View without editing the library", async ({ page }) => {
  const key = "football-session-exercise-library-v1";
  const frames = ["Scan", "Check away", "Receive", "Finish"].map((label, i) => ({
    id: "step" + i, label, elements: [
      { type: "dashed-zone", label: "Training area", id: "grid", x: 35, x2: 65, y: 40, y2: 60 },
      { type: "blue-player", id: "nine", x: 40 + 5 * i, y: 50, playerNumber: "9" },
    ],
  }));
  const records = JSON.stringify([{ id: "drill", title: "Check", tacticalPitchMode: "full",
    tacticalElements: frames[0].elements, tacticalFrames: frames }]);
  await seedLibrary(page, key, records);
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-library]").first().click();
  await page.locator('[data-session-library-drag-exercise="drill"] [data-session-view-exercise]').click();
  const panel = page.locator(".session-library-film");
  await expect(panel.locator("[data-session-tactical-playback-status]")).toHaveText("Frame 1 / 4");
  await panel.locator('[data-session-tactical-playback="play"]').click();
  await expect(panel.locator("[data-session-tactical-playback-status]")).toHaveText("Frame 2 / 4");
  await panel.locator('[data-session-tactical-playback="stop"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.locator("[data-session-tactical-playback-status]")).toHaveText("Frame 1 / 4");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(records);
});
