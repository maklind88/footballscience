import { expect, test } from "@playwright/test";

async function open(page) {
  await page.setViewportSize({ width: 1418, height: 756 });
  await page.route("**/text-builds-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/text-builds-harness");
  await page.evaluate(async () => {
    const { createPresentationModeController, createPresentationModeRenderer } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-03";
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "text-builds-coach",
      isEditableTarget: el => Boolean(el.closest("input, textarea, select, [contenteditable=true]")),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
    });
    window.controller.bindInteractions();
    window.controller.open(date);
  });
}

const menu = page => page.locator("[data-presentation-motion-menu] > summary");
const box = page => page.locator("[data-presentation-stage] .presentation-free-text-box");
const body = page => page.locator("[data-presentation-stage] .presentation-info-body");
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function add(page, effect) {
  await menu(page).click();
  await page.locator(`[data-motion-add="${effect}"]`).click();
}

async function select(field, start, end) {
  await field.focus();
  await field.evaluate((el, [from, to]) => {
    if (el.setSelectionRange) return el.setSelectionRange(from, to);
    function point(offset) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (offset <= node.length) return [node, offset];
        offset -= node.length;
      }
      throw Error("Invalid text offset");
    }
    getSelection().setBaseAndExtent(...point(from), ...point(to));
  }, [start, end]);
}

// Measure what the audience can see, including any hidden parent object.
// Concatenating visible text nodes also checks selections spanning styled runs.
async function shows(field, expected) {
  await expect.poll(() => field.evaluate(el => {
    let text = "";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })) text += node.data;
    }
    return text.replace(/\s+/g, " ").trim();
  })).toBe(expected);
}

test("changing a whole deck's theme preserves the click order of individual words on a custom cover", async ({ page }) => {
  await open(page);
  await button(page, "Add text box").click();
  const field = box(page);
  await field.fill("Go left or go right");
  await select(field, 3, 7);
  await add(page, "fade-in");
  await select(field, 14, 19);
  await add(page, "fade-in");
  const data = () => page.evaluate(() => window.controller.getDeckForDate().textFieldStyles);
  const before = await data();
  await page.getByLabel("Open slide theme picker", { exact: true }).click();
  await page.locator('[data-theme-scope="all"]').click();
  await page.locator('[data-presentation-theme-preset="club-dark"]').click();
  await page.keyboard.press("Escape");
  await open(page);
  expect(await data()).toEqual(before);
  await expect(page.locator(".presentation-slide")).not.toHaveAttribute("data-title-first");
  await page.locator("[data-presentation-start]").click();
  await shows(field, "Go or go");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go left or go");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go left or go right");
  await page.keyboard.press("ArrowLeft");
  await shows(field, "Go left or go");
});

test("two selections in one box enter and exit independently in preview and presentation", async ({ page }) => {
  await open(page);
  await button(page, "Add text box").click();
  const field = box(page);
  await field.fill("Go left or go right");
  await select(field, 7, 3);
  await add(page, "fade-in");
  await select(field, 14, 19);
  await add(page, "fade-in");
  await select(field, 3, 7);
  await add(page, "fade-out");
  await menu(page).click();
  await expect(page.locator('[data-motion-scope="selection"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-presentation-motion-panel] li")).toContainText(["left", "right", "left"]);
  await page.locator("[data-motion-preview]").click();
  await shows(field, "Go left or go");
  await page.locator("[data-motion-next]").click();
  await shows(field, "Go left or go right");
  await page.locator("[data-motion-next]").click();
  await shows(field, "Go or go right");
  await page.locator("[data-motion-stop]").click();
  await shows(field, "Go left or go right");
  await expect(field.locator("[data-motion-fragment]")).toHaveCount(0);

  await open(page);
  await page.locator("[data-presentation-start]").click();
  await shows(field, "Go or go");
  await page.locator("[data-presentation-next]").click();
  await shows(field, "Go left or go");
  await page.evaluate(() => window.controller.render());
  await shows(field, "Go left or go");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go left or go right");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go or go right");
  await page.keyboard.press("ArrowLeft");
  await shows(field, "Go left or go right");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(body(page)).toBeVisible();
});

test("a smaller exit inside an entrance hides only its word and keeps the other letters in place", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await button(page, "Add text box").click();
  const field = box(page);
  await field.fill("Go left or right");
  await select(field, 3, 10);
  await add(page, "fade-in");
  await select(field, 8, 10);
  await add(page, "fade-out");
  await page.locator("[data-presentation-start]").click();
  const rightPosition = () => field.evaluate(el => {
    const node = el.lastChild;
    const range = new Range();
    range.setStart(node, node.data.indexOf("right"));
    range.setEnd(node, node.length);
    const { x, y } = range.getBoundingClientRect();
    return { x, y };
  });
  await shows(field, "Go right");
  const initial = await rightPosition();
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go left or right");
  expect(await rightPosition()).toEqual(initial);
  await page.keyboard.press("ArrowRight");
  await shows(field, "Go left right");
  expect(await rightPosition()).toEqual(initial);
});

test("a single line of native notes can enter and exit while the surrounding lines stay visible", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await button(page, "Go to Team Information").click();
  const field = body(page);
  await field.fill("Press ⚽\nStep out\nCover");
  await select(field, 8, 16);
  await add(page, "fade-in");
  await add(page, "fade-out");
  await page.locator("[data-presentation-start]").click();
  await shows(field, "Press ⚽ Cover");
  await field.click();
  await shows(field, "Press ⚽ Step out Cover");
  await field.click();
  await shows(field, "Press ⚽ Cover");
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect(field).toBeEditable();
});

test("closing a preview with Escape restores hidden text before editing and saving", async ({ page }) => {
  await open(page);
  await button(page, "Go to Team Information").click();
  const field = body(page);
  await field.fill("Press together");
  await select(field, 6, 14);
  await add(page, "fade-out");
  await menu(page).click();
  await page.locator("[data-motion-preview]").click();
  await shows(field, "Press");
  await page.keyboard.press("Escape");
  await expect(field.locator("[data-motion-fragment]")).toHaveCount(0);
  await select(field, 14, 14);
  await page.keyboard.insertText(" now");
  await field.blur();
  await open(page);
  await button(page, "Go to Team Information").click();
  await shows(field, "Press together now");
  await page.locator("[data-presentation-start]").click();
  await page.keyboard.press("ArrowRight");
  await shows(field, "Press now");
});

test("the object picker and whole-field builds reflect edits to native slide fields", async ({ page }) => {
  await open(page);
  await button(page, "Go to Team Information").click();
  const title = page.locator("[data-presentation-stage] .presentation-info-title");
  await title.fill("Game Model");
  await add(page, "fade-in");
  await body(page).fill("First line\nSecond line");
  await add(page, "fade-out");
  await body(page).fill("New first line\nNew second line");
  await menu(page).click();
  await expect(page.locator('[data-motion-target] option[value="info.title"]')).toHaveText("Game Model");
  await expect(page.locator('[data-motion-target] option[value="info.body"]')).toHaveText("New first line New second line");
  await expect(page.locator(".presentation-motion-step-copy > span")).toHaveText(["Game Model", "New first line New second line"]);
});

test("line builds skip blank lines and keep reordered clicks after reopening", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await button(page, "Go to Team Information").click();
  const field = body(page);
  await field.fill("Shape\n\nPress\nRecover");
  await select(field, 2, 2);
  await menu(page).click();
  await page.locator('[data-motion-scope="lines"]').click();
  await page.locator('[data-motion-add="fade-in"]').click();
  await menu(page).click();
  await expect(page.locator("[data-presentation-motion-panel] li")).toHaveCount(3);
  await page.locator('[data-motion-up="1"]').click();
  await open(page);
  await button(page, "Go to Team Information").click();
  await page.locator("[data-presentation-start]").click();
  await shows(field, "");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Press");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Shape Press");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Shape Press Recover");
});

test("deleting one of three identical words removes just its step and Undo restores both", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await button(page, "Add text box").click();
  const field = box(page);
  await field.fill("Press/Press/Press");
  await select(field, 6, 11);
  await add(page, "fade-in");
  await select(field, 12, 17);
  await add(page, "fade-out");
  await select(field, 6, 11);
  await page.keyboard.press("Backspace");
  await field.blur();
  await shows(field, "Press//Press");
  await menu(page).click();
  const steps = page.locator("[data-presentation-motion-panel] li");
  await expect(steps).toHaveCount(1);
  await expect(steps).toContainText("Fade out");
  await menu(page).click();
  await button(page, "Undo").click();
  await shows(field, "Press/Press/Press");
  await page.locator("[data-presentation-start]").click();
  await shows(field, "Press//Press");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Press/Press/Press");
  await page.keyboard.press("ArrowRight");
  await shows(field, "Press/Press/");
});

test("a phrase crossing styled text stays synchronized on the audience display after a prefix edit", async ({ page }) => {
  await open(page);
  await button(page, "Add text box").click();
  const field = box(page);
  await field.fill("Play wide then press");
  await select(field, 5, 9);
  await button(page.getByRole("group", { name: "Quick text formatting" }), "Blue text").click();
  await select(field, 5, 14);
  await add(page, "fade-out");
  await select(field, 0, 0);
  await page.keyboard.insertText("1. ");
  await field.blur();
  await open(page);
  await menu(page).click();
  await expect(page.locator('[data-motion-target] option[value^="textbox."]')).toHaveText("1. Play wide then press");
  await expect(page.locator(".presentation-motion-step-copy > span")).toHaveText("“wide then”");
  await menu(page).click();
  await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator('[data-mode="display"]').click();
  const audience = await created;
  await expect(page.locator("[data-display-status]")).toHaveText("Audience connected");
  for (const view of [page, audience]) await shows(box(view), "1. Play wide then press");
  await audience.keyboard.press("Space");
  for (const view of [page, audience]) await shows(box(view), "1. Play press");
  await page.locator("[data-presentation-prev]").click();
  for (const view of [page, audience]) {
    await shows(box(view), "1. Play wide then press");
    await expect(box(view).locator("[data-presentation-run]")).toHaveCSS("color", "rgb(37, 99, 235)");
  }
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect.poll(() => audience.isClosed()).toBe(true);
});
