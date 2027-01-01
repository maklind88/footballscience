import { expect, test } from "@playwright/test";
import { holdAtStripEdge, openHarness } from "./presentation-reorder-harness.mjs";

const strip = page => page.locator(".presentation-slide-tabs");
const tab = (page, key) => strip(page).locator(`[data-slide-key="${key}"]`);
const keys = (page, filter = "") => strip(page).locator("[data-presentation-slide-tab]" + filter)
  .evaluateAll(tabs => tabs.map(tab => tab.dataset.slideKey));
const selected = page => keys(page, '[aria-pressed="true"]');
const writes = page => page.evaluate(() => window.dragHarness.stats.writes);
const pick = (page, key, ...modifiers) => tab(page, key).click({ modifiers: modifiers.length ? modifiers : ["Meta"] });

test("footer: Cmd/Ctrl toggles, Shift ranges and Escape leave the active slide and saved deck alone", async ({ page }) => {
  await openHarness(page, "team");
  const original = await keys(page);
  await pick(page, "note-2");
  expect(await selected(page)).toEqual(["note-2"]);
  await pick(page, "note-0", "ControlOrMeta");
  await pick(page, "note-2");
  expect(await selected(page)).toEqual(["note-0"]);
  await pick(page, "cover");
  await pick(page, "note-2", "Shift");
  expect(await selected(page)).toEqual(["cover", "note-0", "note-1", "note-2"]);
  const count = page.locator("[data-slide-selection-count]");
  await expect(count).toBeVisible();
  await expect(count).toHaveText("4 selected");
  await expect(page.locator("#presentationPosition")).toBeHidden();
  await expect(tab(page, "cover")).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(page.locator("#presentationPosition")).toBeVisible();
  await expect(count).toBeHidden();
  expect(await selected(page)).toEqual([]);
  await pick(page, "note-1");
  await pick(page, "note-2");
  await tab(page, "note-0").click();
  await expect(tab(page, "note-0")).toHaveAttribute("aria-current", "page");
  expect(await selected(page)).toEqual([]);
  expect(await keys(page)).toEqual(original);
  expect(await writes(page)).toBe(0);
});

test("footer: drag a reverse-picked group to either end in deck order with one write and one Undo per drop", async ({ page }) => {
  await openHarness(page, "technical");
  const nav = strip(page);
  const original = await keys(page);
  const group = ["note-0", "note-2", "note-4"];
  const rest = original.filter(key => !group.includes(key));
  for (const key of [...group].reverse()) await pick(page, key);
  expect(await selected(page)).toEqual(group);
  await holdAtStripEdge(page, nav, 1);
  expect(await keys(page, ".is-dragging")).toEqual(group);
  await expect(tab(page, "note-0")).toHaveAttribute("data-drag-count", "3");
  await expect(nav.locator("button:last-child")).toHaveClass(/is-drop-after/, { timeout: 15000 });
  expect(await writes(page)).toBe(0);
  await page.mouse.up();
  expect(await keys(page)).toEqual([...rest, ...group]);
  expect(await selected(page)).toEqual(group);
  await expect(tab(page, "cover")).toHaveAttribute("aria-current", "page");
  expect(await writes(page)).toBe(1);
  // A second drag reuses the same selection after the strip was rebuilt.
  await holdAtStripEdge(page, nav, -1);
  await expect(nav.locator("button:first-child")).toHaveClass(/is-drop-before/, { timeout: 15000 });
  await page.mouse.up();
  expect(await keys(page)).toEqual([...group, ...rest]);
  expect(await writes(page)).toBe(2);
  await page.keyboard.press("Meta+z");
  expect(await keys(page)).toEqual([...rest, ...group]);
  await page.keyboard.press("Meta+z");
  expect(await keys(page)).toEqual(original);
  await page.keyboard.press("Meta+Shift+z");
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  expect(await keys(page)).toEqual([...rest, ...group]);
  expect(await selected(page)).toEqual([]);
});

test("footer: invalid drops cancel and dragging an unselected slide moves only it", async ({ page }) => {
  await openHarness(page, "technical");
  const original = await keys(page);
  await pick(page, "note-0");
  await pick(page, "note-1");
  await tab(page, "note-0").dragTo(tab(page, "note-1"));
  await tab(page, "note-1").dragTo(page.locator("[data-presentation-stage]"));
  await expect(strip(page)).not.toHaveClass(/is-reordering/);
  expect(await keys(page)).toEqual(original);
  expect(await writes(page)).toBe(0);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
  expect(await selected(page)).toEqual(["note-0", "note-1"]);
  await tab(page, "note-3").dragTo(tab(page, "note-0"), { targetPosition: { x: 12, y: 18 } });
  expect((await keys(page)).slice(0, 5)).toEqual(["cover", "note-3", "note-0", "note-1", "note-2"]);
  expect(await writes(page)).toBe(1);
});

test("footer: a different order arriving during a group drag wins without an obsolete Undo entry", async ({ page }) => {
  await openHarness(page, "technical");
  await pick(page, "note-0");
  await pick(page, "note-2");
  await holdAtStripEdge(page, strip(page), 1);
  await expect.poll(() => strip(page).evaluate(el => el.scrollLeft)).toBeGreaterThan(300);
  await page.evaluate(async () => {
    const { controller, date } = window.dragHarness;
    const { dashboardPresentationStorageKey: key } = await import("/src/modules/presentation-mode/index.mjs");
    const store = JSON.parse(localStorage.getItem(key));
    store.meetingDecks.technical[date].slideOrder = ["cover", "note-8"];
    localStorage.setItem(key, JSON.stringify(store));
    controller.render();
  });
  await page.mouse.up();
  await expect(strip(page)).not.toHaveClass(/is-reordering/);
  await expect(page.locator(".presentation-footer-nav [role=alert]")).toBeVisible();
  await expect.poll(async () => (await keys(page)).slice(0, 3)).toEqual(["cover", "note-8", "note-0"]);
  expect(await writes(page)).toBe(0);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
});

test("footer: a failed group save shows an error and lets the same selection retry", async ({ page }) => {
  await openHarness(page, "technical");
  const original = await keys(page);
  await pick(page, "note-2");
  await pick(page, "note-0");
  const move = () => tab(page, "note-2").dragTo(tab(page, "note-3"), { targetPosition: { x: 12, y: 18 } });
  const alert = page.locator(".presentation-footer-nav [role=alert]");
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = setItem;
      throw new Error("Storage full");
    };
  });
  await move();
  await expect(alert).toBeVisible();
  expect(await keys(page)).toEqual(original);
  expect(await selected(page)).toEqual(["note-0", "note-2"]);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
  await move();
  await expect(alert).toBeHidden();
  expect((await keys(page)).slice(0, 5)).toEqual(["cover", "note-1", "note-0", "note-2", "note-3"]);
  await page.keyboard.press("Meta+z");
  expect(await keys(page)).toEqual(original);
});
