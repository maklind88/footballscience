import { expect, test } from "@playwright/test";

const grip = (page, index) => page.locator('[data-motion-drag="' + index + '"]');
const menu = page => page.locator("[data-presentation-motion-menu]");
const order = page => page.evaluate(() => {
  const styles = window.controller.getDeckForDate().textFieldStyles.cover;
  return Object.entries(styles)
    .flatMap(([field, style]) => (style.motion ?? []).map(step => ({ ...step, field })))
    .sort((a, b) => a.order - b.order)
    .map(({ field, effect, duration, trigger, delay }) => [field, effect, duration, trigger, delay]);
});

async function open(page, count = 3) {
  await page.route("**/sort-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/sort-harness");
  await page.evaluate(async count => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-17";
    const motion = Array.from({ length: count }, (_, i) => ({
      effect: ["fade-in", "zoom-in", "fade-out"][i % 3], duration: 300 + i * 100, order: i + 1,
      trigger: ["click", "after", "with"][i % 3], delay: 50 * i,
    }));
    const cover = { "cover.title": { motion: motion.filter((_, i) => i !== 1) }, "cover.dateLabel": { motion: [motion[1]] } };
    if (!localStorage.getItem(dashboardPresentationStorageKey)) {
      localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: { textFieldStyles: { cover } } } }));
    }
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date,
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      isEditableTarget: el => !!el.closest("input,textarea,select,[contenteditable=true]"),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team");
  }, count);
  await menu(page).locator("summary").first().click();
  await expect(page.locator("[data-motion-drag]")).toHaveCount(count);
}

async function center(locator) {
  const rect = await locator.boundingBox();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function drag(page, from, to) {
  await grip(page, from).hover();
  const { x, y } = await center(grip(page, to));
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
}

test("animation drag moves a step across objects once, Undo restores it, Redo survives reload", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 990 });
  await open(page);
  const original = await order(page);
  const moved = [original[1], original[2], original[0]];
  await drag(page, 0, 2);
  await expect(page.locator('[data-motion-step="2"]')).toHaveAttribute("data-motion-drop", "after");
  expect(await order(page)).toEqual(original);
  await page.mouse.up();
  await expect(menu(page)).toHaveJSProperty("open", true);
  expect(await order(page)).toEqual(moved);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await order(page)).toEqual(original);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await open(page);
  expect(await order(page)).toEqual(moved);
});

test("Escape cancels the active drag, and a keyboard move is still possible", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 990 });
  await open(page);
  const original = await order(page);
  await drag(page, 2, 0);
  await expect(page.locator('[data-motion-step="0"]')).toHaveAttribute("data-motion-drop", "before");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(menu(page)).toHaveJSProperty("open", true);
  await expect(page.locator("[data-motion-drop]")).toHaveCount(0);
  expect(await order(page)).toEqual(original);
  await grip(page, 2).press("Alt+ArrowUp");
  expect(await order(page)).toEqual([original[0], original[2], original[1]]);
});

test("the touch grip can reorder on a narrow screen without opening other controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const original = await order(page);
  await menu(page).locator(".presentation-menu-panel").evaluate(el => { el.scrollTop = el.scrollHeight; });
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  async function touchMove(from, to) {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await center(grip(page, from))] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [await center(grip(page, to))] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await touchMove(2, 0);
  await expect.poll(() => order(page)).toEqual([original[2], original[0], original[1]]);
  await touchMove(0, 2);
  await expect.poll(() => order(page)).toEqual(original);
  await session.detach();
});

test("drag scrolls a long order, but a redraw cancels an unfinished move", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  await open(page, 18);
  const original = await order(page);
  const panel = menu(page).locator(".presentation-menu-panel");
  await grip(page, 0).evaluate(el => el.scrollIntoView({ block: "center" }));
  const start = await panel.evaluate(el => el.scrollTop);
  const { x, y } = await center(grip(page, 0));
  const footer = await menu(page).locator(".presentation-motion-preview-controls").boundingBox();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, footer.y - 5, { steps: 4 });
  await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBeGreaterThan(start + 60);
  await page.evaluate(() => window.controller.render());
  await page.mouse.up();
  expect(await order(page)).toEqual(original);
});
