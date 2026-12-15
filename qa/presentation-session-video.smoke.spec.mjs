import { expect, test } from "@playwright/test";

async function openMeeting(page) {
  await page.route("**/presentation-video-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/presentation-video-harness");
  await page.evaluate(async () => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-15";
    const video = (id, title) => ({
      id, title, layout: "video", mediaKind: "video", mediaId: id, mediaName: title + ".mov", mediaLocal: true,
    });
    const deck = {
      infoSlides: [
        { id: "briefing", title: "Briefing", layout: "bullets", body: "Training focus" },
        video("missing", "Right channel"),
        { id: "recap", title: "Recap", layout: "text", body: "Protect the space" },
        { id: "play", title: "Build-up", layout: "build-up" },
        video("tail", "Final clip"),
      ],
      slideOrder: ["cover", "briefing", "missing", "recap", "play", "overview", "tail"],
    };
    localStorage.setItem(key, JSON.stringify({ decks: { [date]: deck } }));
    window.storedVideos = () => JSON.parse(localStorage.getItem(key)).decks[date].infoSlides
      .filter(slide => slide.layout === "video").map(slide => [slide.id, slide.mediaId, slide.mediaName]);
    const pending = new Promise(resolve => { window.resolveVideos = () => resolve({ status: "missing" }); });
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "coach-a",
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      localMediaStore: { resolve: () => pending },
    });
    controller.bindInteractions();
    controller.open(date, "team");
  });
}

test("Audience skips unavailable clips both ways and at End without deleting the editor slides", async ({ page }) => {
  await openMeeting(page);
  const stored = [["missing", "missing", "Right channel.mov"], ["tail", "tail", "Final clip.mov"]];
  const start = page.locator("[data-presentation-start]");
  const check = page.locator(".presentation-session-check");
  const audience = check.locator('[data-mode="audience"]');
  const stage = page.locator(".presentation-mode-shell.is-presenting .presentation-slide");
  const expectSlide = id => expect(stage).toHaveAttribute("data-presentation-slide-id", id);
  const goToVideo = page.getByRole("button", { name: "Go to Right channel", exact: true });

  await page.getByRole("button", { name: "Go to Briefing", exact: true }).click();
  await start.click();
  await expect(check).toBeVisible();
  await expect(audience).toBeDisabled();
  await page.evaluate(() => window.resolveVideos());
  await expect(check.getByText("Video unavailable", { exact: true })).toHaveCount(2);
  await expect(check).toContainText("Right channel.mov");
  await expect(check).toContainText("3 steps");
  await expect(audience).toBeEnabled();
  await audience.click();
  await expectSlide("briefing");
  await page.keyboard.press("ArrowRight");
  await expectSlide("recap");
  await page.keyboard.press("ArrowLeft");
  await expectSlide("briefing");
  await page.keyboard.press("End");
  await expectSlide("overview");
  await page.keyboard.press("ArrowRight");
  await expectSlide("overview");
  await page.keyboard.press("Escape");

  await goToVideo.click();
  await expect(page.locator(".presentation-info-media-panel.is-video")).toContainText("Video file missing");
  await start.click();
  await expect(check).toBeVisible();
  await audience.click();
  await expect(stage).toHaveAttribute("data-presentation-slide-id", /^(cover|briefing|recap|play|overview)$/);
  await expect(page.locator("[data-coach-notes], .presentation-info-media-panel.is-missing")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(goToVideo).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to Final clip", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.storedVideos())).toEqual(stored);
});
