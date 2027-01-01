import { expect } from "@playwright/test";

export async function openHarness(page, meetingType) {
  await page.route("**/presentation-drag-harness", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>',
  }));
  await page.goto("/presentation-drag-harness");
  await page.evaluate(async (type) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-09-23";
    const deck = { infoSlides: Array.from({ length: 40 }, (_, i) => ({
      id: `note-${i}`, title: `Slide ${i + 1}`, body: `Content ${i + 1}`, layout: "text",
    })) };
    const store = type === "technical" ? { meetingDecks: { technical: { [date]: deck } } } : { decks: { [date]: deck } };
    localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify(store));
    const stats = { sessionReads: 0, renders: 0, writes: 0 };
    const renderer = createPresentationModeRenderer();
    const render = renderer.render;
    renderer.render = (model) => { stats.renders++; return render(model); };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer,
      getTodayValue: () => date,
      getSessionForDate: () => { stats.sessionReads++; return { blocks: [] }; },
      getBirthdayCalendar: () => ({ items: [{ id: "birthday", name: "Birthday Player", nextBirthday: date, daysUntil: 0, turningAge: 25 }] }),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key) || "null") || fallback,
      writeJson: (key, value) => { stats.writes++; localStorage.setItem(key, JSON.stringify(value)); },
    });
    controller.bindInteractions();
    controller.open(date, type);
    window.dragHarness = { controller, stats, date, type };
  }, meetingType);
  await expect(page.locator("[data-presentation-mode-shell]")).toBeVisible();
}

export async function holdAtStripEdge(page, nav, direction) {
  const source = await nav.locator('[data-slide-key="note-0"]').boundingBox();
  const strip = await nav.boundingBox();
  const x = source.x + source.width / 2;
  const y = source.y + source.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + direction * 12, y, { steps: 3 });
  await page.mouse.move(strip.x + (direction > 0 ? strip.width - 8 : 8), y, { steps: 6 });
  await expect(nav).toHaveClass(/is-reordering/);
  return strip;
}
