import { test, expect } from "@playwright/test";
import { openHarness } from "./presentation-reorder-harness.mjs";

const card = (page, key, grid = false) => page.locator(
  `${grid ? ".presentation-slide-results" : ".presentation-slide-tabs"} button[data-slide-key="${key}"]`
);
const right = locator => locator.click({ button: "right" });
const item = (page, name) => page.getByRole("menuitem", { name, exact: true });
const names = page => page.locator(".presentation-slide-tabs button > strong").allTextContents();
const input = page => page.getByRole("textbox", { name: "Slide name" });
const context = page => page.locator("dialog.presentation-slide-context");
const openGrid = page => page.locator("[data-slide-jump]").click();

test("Rename targets an inactive thumbnail, preserves content and tracks undo, search and reset", async ({ page }) => {
  await openHarness(page, "technical");
  const tab = card(page, "note-1");
  await right(tab);
  await expect(item(page, "Rename slide")).toBeVisible();
  await item(page, "Rename slide").click();
  await expect(input(page)).toHaveValue("Slide 2");
  const name = 'Q&A <Group> "B"';
  await input(page).fill(name);
  await input(page).press("Enter");
  await expect(tab).toHaveAttribute("aria-label", "Go to " + name);
  await expect(card(page, "cover")).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Control+z");
  await expect(tab).toContainText("Slide 2");
  await page.keyboard.press("Control+Shift+z");
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  await expect(tab).toContainText(name);
  await tab.click();
  const title = page.locator('.presentation-stage [data-presentation-info-field="title"]');
  await expect(title).toHaveValue("Slide 2");
  await title.fill("New heading");
  await title.blur();
  await expect(tab).toContainText(name);
  await openGrid(page);
  await page.getByRole("searchbox").fill("Q&A");
  await expect(page.locator(".presentation-slide-results button:visible")).toHaveCount(1);
  await right(card(page, "note-1", true));
  await item(page, "Duplicate slide").click();
  await expect(page.locator(".presentation-slide-results [aria-pressed=true]")).toContainText(name + " Copy");
  await expect.poll(async () => (await names(page)).slice(1, 4)).toEqual(["Slide 1", name, name + " Copy"]);
  await page.locator("[data-close-finder]").click();
  await tab.press("F2");
  await context(page).getByText("Use original").click();
  await expect(tab).toContainText("New heading");
  await expect(title).toHaveValue("New heading");
});

test("All slides moves a selection in order, duplicates it, confirms deletion and allows undo", async ({ page }) => {
  await openHarness(page, "technical");
  await openGrid(page);
  const a = card(page, "note-0", true), b = card(page, "note-2", true);
  for (const row of [b, a]) await row.click({ modifiers: ["ControlOrMeta"] });
  await right(b);
  await expect(item(page, "Rename slide")).toHaveCount(0);
  await item(page, "Move to end").click();
  expect((await names(page)).slice(-2)).toEqual(["Slide 1", "Slide 3"]);
  await right(a);
  await expect(item(page, "Move to end")).toBeDisabled();
  await item(page, "Move to beginning").click();
  expect((await names(page)).slice(0, 2)).toEqual(["Slide 1", "Slide 3"]);
  await right(a);
  await item(page, "Duplicate 2 slides").click();
  const copies = page.locator(".presentation-slide-results [aria-pressed=true]");
  await expect(copies).toHaveCount(2);
  expect((await names(page)).slice(2, 4)).toEqual(["Slide 1 Copy", "Slide 3 Copy"]);
  await right(copies.first());
  await item(page, "Delete 2 slides…").click();
  await context(page).getByText("Cancel").click();
  await expect(copies).toHaveCount(2);
  await right(copies.last());
  await item(page, "Delete 2 slides…").click();
  await context(page).getByRole("button", { name: "Delete 2 slides" }).click();
  expect(await names(page)).toHaveLength(42);
  await page.keyboard.press("Control+z");
  expect(await names(page)).toHaveLength(44);
});

test("Strip selection, protected and pinned slides, keyboard navigation and scoped transition", async ({ page }) => {
  await openHarness(page, "team");
  const pinned = page.locator('.presentation-slide-tabs button[draggable="false"]');
  await right(pinned);
  await expect(page.getByRole("menuitem")).toHaveCount(1);
  await expect(item(page, "Present from here")).toBeVisible();
  await page.keyboard.press("Escape");
  const cover = card(page, "cover"), a = card(page, "note-0"), b = card(page, "note-1");
  await cover.press("Shift+F10");
  await expect(item(page, "Delete slide…")).toHaveCount(0);
  await expect(item(page, "Duplicate slide")).toHaveCount(0);
  await page.keyboard.press("End");
  await expect(item(page, "Move to end")).toBeFocused();
  await page.keyboard.press("Escape");
  for (const tab of [a, b]) await tab.click({ modifiers: ["Meta"] });
  await right(a);
  await item(page, "Transition…").click();
  await expect(page.locator("[data-apply-transition]")).toHaveText("Apply to 2 slides");
  await page.locator("[data-cancel-transition]").click();
  await right(b);
  await item(page, "Move to end").click();
  expect((await names(page)).slice(-2)).toEqual(["Slide 1", "Slide 2"]);
  await right(cover);
  await expect(item(page, "Rename slide")).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(context(page)).toHaveCount(0);
  await expect(page.locator(".presentation-slide-tabs [aria-pressed=true]")).toHaveCount(0);
  await cover.press("F2");
  await input(page).fill("   ");
  await expect(context(page).getByText("Rename", { exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(cover).toContainText("Cover");
});

test("Present from here starts at the intended grid thumbnail without editing anything", async ({ page }) => {
  await openHarness(page, "technical");
  await openGrid(page);
  await right(card(page, "note-4", true));
  await item(page, "Present from here").click();
  await expect(page.locator(".presentation-mode-shell.is-presenting")).toBeVisible();
  await expect(page.locator('.presentation-stage [data-presentation-info-field="title"]')).toHaveValue("Slide 5");
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(0);
});

test("Rejects stale names and closes on a meeting change", async ({ page }) => {
  await openHarness(page, "technical");
  const tab = card(page, "note-0");
  await tab.press("F2");
  await input(page).fill("Red");
  await page.evaluate(() => {
    const { controller, date } = window.dragHarness;
    controller.writeDeckForDate(date, deck => ({ ...deck, textOverrides: { "note-0": { "slide.name": "Blue" } } }));
  });
  await input(page).press("Enter");
  await expect(context(page).getByRole("alert")).toContainText("changed");
  await page.evaluate(() => {
    const { controller, date } = window.dragHarness;
    controller.close();
    controller.open(date, "technical");
  });
  await expect(context(page)).toHaveCount(0);
  await expect(tab).toContainText("Blue");
});

test("At a small viewport edge the menu and rename field remain reachable", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 840, height: 510 });
  await openHarness(page, "technical");
  await openGrid(page);
  const last = card(page, "overview", true);
  await right(last);
  const menu = context(page);
  const bounds = await menu.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(840);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(510);
  await page.screenshot({ path: testInfo.outputPath("menu.png") });
  await item(page, "Rename slide").click();
  await expect(input(page)).toBeFocused();
  await expect(menu.getByRole("button", { name: "Rename" })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("name.png") });
  await input(page).press("Escape");
  await expect(last).toBeFocused();
  await expect(context(page)).toHaveCount(0);
});

test("The empty slide background offers rename without replacing the insert or object menus", async ({ page }) => {
  await openHarness(page, "technical");
  const slide = page.locator(".presentation-stage .presentation-slide");
  const background = () => slide.click({ button: "right", position: { x: 18, y: 20 } });
  await background();
  await expect(item(page, "Text")).toBeVisible();
  await item(page, "Rename slide").click();
  await input(page).fill("Welcome");
  await input(page).press("Enter");
  await expect(card(page, "cover")).toContainText("Welcome");
  await expect(slide).not.toContainText("Welcome");
  await background();
  await item(page, "Slide actions").click();
  await expect(item(page, "Move to end")).toBeEnabled();
  await expect(item(page, "Delete slide…")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-presentation-context-menu]")).toHaveCount(0);
});
