import { expect, test } from "@playwright/test";

async function openHarness(page, meetingType) {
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

async function dragSlide(page, { from = "Slide 1", to = "Slide 3", side = "after", cancel = false, refresh = false } = {}) {
  return page.evaluate(({ from, to, side, cancel, refresh }) => {
    const { controller, stats } = window.dragHarness;
    const tabs = () => [...document.querySelectorAll("[data-presentation-slide-tab]")];
    const find = (name) => tabs().find((tab) => tab.querySelector("strong").textContent === name);
    const source = find(from);
    const target = find(to);
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    const stage = document.querySelector("[data-presentation-stage]");
    const activeSlide = stage.firstElementChild;
    const before = { ...stats };
    const dt = new DataTransfer();
    const start = performance.now();
    source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
    const startReads = stats.sessionReads - before.sessionReads;
    const rect = target.getBoundingClientRect();
    const clientX = side === "after" ? rect.right - 2 : rect.left + 2;
    for (let i = 0; i < 120; i++) {
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX }));
    }
    const dragReads = stats.sessionReads - before.sessionReads;
    if (refresh) controller.render();
    const retainedDuringDrag = stage === document.querySelector("[data-presentation-stage]");
    target.dispatchEvent(new DragEvent(cancel ? "dragend" : "drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX }));
    const elapsed = performance.now() - start;
    return {
      startReads, dragReads, retainedDuringDrag,
      elapsed,
      totalReads: stats.sessionReads - before.sessionReads,
      renders: stats.renders - before.renders,
      writes: stats.writes - before.writes,
      retainedSlide: activeSlide === document.querySelector("[data-presentation-stage]")?.firstElementChild,
      labels: tabs().map((tab) => tab.querySelector("strong").textContent),
      active: tabs().find((tab) => tab.classList.contains("is-active"))?.querySelector("strong").textContent,
      indicators: document.querySelectorAll(".is-dragging, .is-drop-before, .is-drop-after, .is-reordering").length,
    };
  }, { from, to, side, cancel, refresh });
}

for (const type of ["team", "technical"]) {
  test(`${type}: slide drag avoids model work and preserves the active canvas, saved order and undo`, async ({ page }) => {
    await openHarness(page, type);
    await page.getByRole("button", { name: "Go to Slide 1", exact: true }).click();
    const moved = await dragSlide(page);
    console.log(`${type} reorder: ${moved.elapsed.toFixed(1)}ms, ${moved.totalReads} session reads, ${moved.renders} full renders`);
    expect(moved.startReads).toBe(0);
    expect(moved.dragReads).toBe(0);
    expect(moved.totalReads).toBe(2);
    expect(moved.renders).toBe(0);
    expect(moved.writes).toBe(1);
    expect(moved.retainedSlide).toBe(true);
    expect(moved.active).toBe("Slide 1");
    expect(moved.labels.indexOf("Slide 1")).toBe(moved.labels.indexOf("Slide 3") + 1);
    expect(moved.indicators).toBe(0);
    await page.keyboard.press("Control+z");
    let labels = await page.locator("[data-presentation-slide-tab] strong").allTextContents();
    expect(labels.indexOf("Slide 1")).toBeLessThan(labels.indexOf("Slide 2"));
    await page.keyboard.press("Control+Shift+z");
    await page.evaluate(() => {
      const { controller, date, type } = window.dragHarness;
      controller.close(); controller.open(date, type);
    });
    labels = await page.locator("[data-presentation-slide-tab] strong").allTextContents();
    expect(labels.indexOf("Slide 1")).toBe(labels.indexOf("Slide 3") + 1);
    if (type === "team") expect(labels.indexOf("Birthday")).toBe(labels.indexOf("Cover") + 1);
  });
}

test("cancelled and no-op drags do not save; background refresh cannot replace a tab mid-drag", async ({ page }) => {
  await openHarness(page, "team");
  const noop = await dragSlide(page, { from: "Slide 1", to: "Slide 2", side: "before" });
  expect(noop.writes).toBe(0);
  expect(noop.totalReads).toBe(0);
  expect(noop.indicators).toBe(0);
  const cancelled = await dragSlide(page, { cancel: true, refresh: true });
  expect(cancelled.retainedDuringDrag).toBe(true);
  expect(cancelled.writes).toBe(0);
  expect(cancelled.indicators).toBe(0);
  await expect.poll(() => page.evaluate(() => window.dragHarness.stats.renders)).toBeGreaterThan(1);
});

test("late slides stay visible and keyboard focus survives navigation and redraws", async ({ page }) => {
  await page.setViewportSize({ width: 857, height: 754 });
  await openHarness(page, "team");
  const nav = page.locator(".presentation-slide-tabs");
  const active = nav.locator("button.is-active");
  const inView = () => active.evaluate(button => {
    const tab = button.getBoundingClientRect();
    const strip = button.parentElement.getBoundingClientRect();
    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
  });
  await page.getByRole("button", { name: "Go to Slide 33", exact: true }).click();
  await expect(active).toContainText("Slide 33");
  expect(await inView()).toBe(true);
  await active.press("ArrowRight");
  await expect(active).toContainText("Slide 34");
  await expect(active).toBeFocused();
  await expect(active).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("End");
  await expect(active).toContainText("Overview");
  await expect(active).toBeFocused();
  expect(await inView()).toBe(true);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(inView).toBe(true);
  await page.keyboard.press("Home");
  await expect(active).toContainText("Cover");
  expect(await inView()).toBe(true);
  const scrolled = await nav.evaluate(el => { el.scrollLeft = 720; return el.scrollLeft; });
  expect(scrolled).toBeGreaterThan(0);
  await page.evaluate(() => window.dragHarness.controller.render());
  expect(await nav.evaluate(el => el.scrollLeft)).toBe(scrolled);
});

const finderRow = (page, key) => page.locator(`.presentation-slide-results button[data-slide-key="${key}"]`);
const finderKeys = page => page.locator(".presentation-slide-results button:visible").evaluateAll(rows => rows.map(row => row.dataset.slideKey));

async function dragInFinder(page, from, to, side) {
  const source = await finderRow(page, from).locator(".presentation-slide-mini").boundingBox();
  const target = await finderRow(page, to).boundingBox();
  const x = source.x + source.width / 2;
  const y = source.y + source.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y, { steps: 3 });
  await page.mouse.move(target.x + target.width * (side === "after" ? .76 : .24), target.y + target.height / 2, { steps: 6 });
  await expect(finderRow(page, to)).toHaveClass(new RegExp("is-drop-" + side));
}

test("All slides: responsive thumbnail grid fits real content and follows the arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openHarness(page, "technical");
  await page.locator("[data-slide-jump]").click();
  const search = page.getByRole("searchbox", { name: "Find a slide" });
  const list = page.locator(".presentation-slide-results");
  const metrics = () => list.evaluate(grid => {
    const cards = [...grid.querySelectorAll("button:not([hidden])")];
    const tile = cards[0].querySelector(".presentation-slide-mini");
    const rect = tile.getBoundingClientRect();
    const scale = parseFloat(getComputedStyle(tile).getPropertyValue("--mini-width"));
    const bounds = grid.getBoundingClientRect();
    return {
      columns: cards.filter(card => card.offsetTop === cards[0].offsetTop).length,
      fits: Math.abs(rect.width - scale) < 1 && Math.abs(rect.height * 16 / 9 - rect.width) < 1,
      overflow: grid.scrollWidth > grid.clientWidth,
      visible: cards.filter(card => card.getBoundingClientRect().bottom <= bounds.bottom).length,
    };
  });
  await expect.poll(metrics).toMatchObject({ columns: 6, fits: true, overflow: false });
  expect((await metrics()).visible).toBeGreaterThanOrEqual(18);
  await search.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(finderRow(page, "note-0")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(finderRow(page, "note-6")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(finderRow(page, "note-6")).toBeFocused();
  expect((await finderKeys(page))[1]).toBe("note-6");
  for (const [width, columns] of [[856, 4], [390, 2], [320, 2]]) {
    await page.setViewportSize({ width, height: 680 });
    await expect.poll(metrics).toMatchObject({ columns, fits: true, overflow: false });
  }
  const anchor = await search.boundingBox();
  await search.fill("Slide 28");
  await expect.poll(metrics).toMatchObject({ columns: 1, fits: true, overflow: false });
  expect(Math.abs((await search.boundingBox()).y - anchor.y)).toBeLessThan(1);
  await search.press("ArrowLeft");
  await expect(search).toBeFocused();
});

test("All slides: move across grid rows, into a gutter and past the last result", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openHarness(page, "technical");
  await page.locator("[data-slide-jump]").click();
  await dragInFinder(page, "note-0", "note-13", "before");
  await page.mouse.up();
  let keys = await finderKeys(page);
  expect(keys.indexOf("note-13")).toBe(keys.indexOf("note-0") + 1);
  await dragInFinder(page, "note-0", "note-2", "before");
  const left = await finderRow(page, "note-1").boundingBox();
  const right = await finderRow(page, "note-2").boundingBox();
  await page.mouse.move((left.x + left.width + right.x) / 2, left.y + left.height / 2);
  await page.mouse.up();
  expect((await finderKeys(page)).slice(0, 4)).toEqual(["cover", "note-1", "note-0", "note-2"]);
  await page.getByRole("searchbox").fill("Slide 1");
  keys = await finderKeys(page);
  await dragInFinder(page, "note-0", "note-12", "after");
  const last = await finderRow(page, keys.at(-1)).boundingBox();
  await page.mouse.move(last.x + last.width * 1.5, last.y + last.height / 2, { steps: 6 });
  await expect(finderRow(page, keys.at(-1))).toHaveClass(/is-drop-after/);
  await page.mouse.up();
  expect(await finderKeys(page)).toEqual([...keys.slice(1), "note-0"]);
});

test("All slides: drag a thumbnail, keep editing the same slide, undo and reopen", async ({ page }) => {
  await openHarness(page, "team");
  await page.getByRole("button", { name: "Go to Slide 1", exact: true }).click();
  const canvas = await page.locator("[data-presentation-stage]").elementHandle();
  const writes = () => page.evaluate(() => window.dragHarness.stats.writes);
  const before = await writes();
  await page.locator("[data-slide-jump]").click();
  const birthday = page.locator(".presentation-slide-results button[draggable=false]");
  await expect(birthday).toContainText("Birthday");
  await dragInFinder(page, "note-0", "note-1", "after");
  expect(await writes()).toBe(before);
  await expect(page.locator(".presentation-slide-hover")).not.toBeVisible();
  await page.mouse.up();
  expect(await writes()).toBe(before + 1);
  expect(await canvas.evaluate(el => el.isConnected)).toBe(true);
  const keys = await finderKeys(page);
  expect(keys.slice(2, 5)).toEqual(["note-1", "note-0", "note-2"]);
  await expect(finderRow(page, "note-0")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "note-0");
  await expect(page.locator("[data-presentation-undo]")).toBeEnabled();
  await expect(page.locator(".is-dragging, .is-drop-after, .is-reordering")).toHaveCount(0);
  await finderRow(page, "note-0").press("Control+z");
  expect((await finderKeys(page)).slice(2, 4)).toEqual(["note-0", "note-1"]);
  await page.keyboard.press("Control+Shift+z");
  expect(await finderKeys(page)).toEqual(keys);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  await page.locator("[data-slide-jump]").click();
  expect(await finderKeys(page)).toEqual(keys);
});

test("All slides: move above a filtered result by ID, keep hidden slides and handle keyboard moves", async ({ page }) => {
  await openHarness(page, "technical");
  await page.locator("[data-slide-jump]").click();
  const search = page.getByRole("searchbox", { name: "Find a slide" });
  await search.fill("Slide 1");
  await dragInFinder(page, "note-10", "note-0", "before");
  await page.mouse.up();
  await expect(search).toHaveValue("Slide 1");
  expect((await finderKeys(page)).slice(0, 3)).toEqual(["note-10", "note-0", "note-9"]);
  await search.fill("");
  expect((await finderKeys(page)).slice(0, 5)).toEqual(["cover", "note-10", "note-0", "note-1", "note-2"]);
  await finderRow(page, "note-10").press("Alt+ArrowRight");
  expect((await finderKeys(page)).slice(0, 4)).toEqual(["cover", "note-0", "note-10", "note-1"]);
  await expect(finderRow(page, "note-10")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "note-10");
});

test("All slides: edge scroll, cancel and stale order do not overwrite another edit", async ({ page }) => {
  await openHarness(page, "technical");
  await page.getByRole("button", { name: "Go to Slide 1", exact: true }).click();
  await page.locator("[data-slide-jump]").click();
  const list = page.locator(".presentation-slide-results");
  const box = await list.boundingBox();
  const before = await page.evaluate(() => window.dragHarness.stats.writes);
  await dragInFinder(page, "note-0", "note-2", "after");
  await page.mouse.move(box.x + 90, box.y + box.height - 5);
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(120);
  await page.mouse.move(box.x - 35, box.y + box.height / 2);
  await page.mouse.up();
  await expect(list).not.toHaveClass(/is-reordering/);
  await list.evaluate(el => { el.scrollTop = 0; });
  await dragInFinder(page, "note-0", "note-2", "after");
  await page.evaluate(async () => {
    const { controller, date } = window.dragHarness;
    const { dashboardPresentationStorageKey: key } = await import("/src/modules/presentation-mode/index.mjs");
    const data = JSON.parse(localStorage.getItem(key));
    data.meetingDecks.technical[date].slideOrder = ["cover", "note-4"];
    localStorage.setItem(key, JSON.stringify(data));
    controller.render();
  });
  await expect(list).toHaveClass(/is-reordering/);
  await page.mouse.up();
  await expect(page.locator(".presentation-slide-finder [role=alert]")).toBeVisible();
  expect((await finderKeys(page)).slice(0, 3)).toEqual(["cover", "note-4", "note-0"]);
  await expect(finderRow(page, "note-0")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "note-0");
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(before);
});

test("All slides: accept a drop immediately on entering the last row after scrolling", async ({ page }) => {
  await openHarness(page, "team");
  await page.locator("[data-slide-jump]").click();
  const keys = await finderKeys(page);
  const accepted = await page.locator(".presentation-slide-results").evaluate(list => {
    const source = list.firstElementChild;
    const target = list.lastElementChild;
    const dataTransfer = new DataTransfer();
    const dispatch = (el, type) => {
      const rect = el.getBoundingClientRect();
      return el.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, dataTransfer,
        clientX: rect.right - 12, clientY: rect.bottom - 12,
      }));
    };
    dispatch(source, "dragstart");
    list.scrollTop = list.scrollHeight;
    // WebKit can skip dragover on the final row before mouseup.
    const allowed = !dispatch(target, "dragenter");
    if (allowed) dispatch(target, "drop");
    else dispatch(source, "dragend");
    return allowed;
  });
  expect(accepted).toBe(true);
  expect((await finderKeys(page)).slice(-3)).toEqual(["overview", "cover", keys[1]]);
  await expect(finderRow(page, "cover")).toHaveAttribute("aria-current", "page");
  await expect(finderRow(page, "cover")).toBeInViewport();
});

test("All slides: failed save keeps the order, leaves undo untouched and permits retry", async ({ page }) => {
  await openHarness(page, "technical");
  await page.locator("[data-slide-jump]").click();
  const original = await finderKeys(page);
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = setItem;
      throw new Error("Storage full");
    };
  });
  await dragInFinder(page, "note-0", "note-1", "after");
  await page.mouse.up();
  const notice = page.locator(".presentation-slide-finder [role=alert]");
  await expect(notice).toBeVisible();
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
  expect(await finderKeys(page)).toEqual(original);
  await dragInFinder(page, "note-0", "note-1", "after");
  await page.mouse.up();
  await expect(notice).toBeHidden();
  expect((await finderKeys(page)).slice(0, 3)).toEqual(["cover", "note-1", "note-0"]);
});

test("slide finder supports cancel, numbers and a reordered deck without writing to it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 680 });
  await openHarness(page, "team");
  const trigger = page.locator("[data-slide-jump]");
  const dialog = page.getByRole("dialog", { name: "All slides" });
  const search = dialog.getByRole("searchbox", { name: "Find a slide" });
  const current = page.locator(".presentation-slide-tabs button.is-active");
  const writes = await page.evaluate(() => window.dragHarness.stats.writes);
  await trigger.click();
  await expect(search).toBeFocused();
  await search.fill("Missing slide");
  await expect(dialog.getByRole("status")).toBeVisible();
  await search.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await search.fill("#35");
  await search.press("Enter");
  await expect(current).toHaveAttribute("data-presentation-slide-index", "34");
  await expect(current).toBeFocused();
  await trigger.click();
  await search.fill("Slide 17");
  await search.press("ArrowDown");
  const row = dialog.locator("button").filter({ hasText: "Slide 17" });
  await expect(row).toBeFocused();
  const before = await row.textContent();
  await page.evaluate(async () => {
    const { controller, date } = window.dragHarness;
    const { dashboardPresentationStorageKey: key } = await import("/src/modules/presentation-mode/index.mjs");
    const data = JSON.parse(localStorage.getItem(key));
    data.decks[date].infoSlides.reverse();
    localStorage.setItem(key, JSON.stringify(data));
    controller.render();
  });
  await expect(row).not.toHaveText(before);
  await expect(row).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(current).toContainText("Slide 17");
  await expect(current).toBeInViewport({ ratio: 0.98 });
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(writes);
});

async function holdAtStripEdge(page, nav, direction) {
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

test("footer: holding at either edge moves a thumbnail across the entire deck and saves each drop once", async ({ page }) => {
  await openHarness(page, "technical");
  const nav = page.locator(".presentation-slide-tabs");
  expect(await nav.evaluate(el => el.scrollWidth / el.clientWidth)).toBeGreaterThan(4);
  await holdAtStripEdge(page, nav, 1);
  const initial = await page.evaluate(() => ({ ...window.dragHarness.stats }));
  expect(initial.writes).toBe(0);
  await expect(nav.locator("button:last-child")).toHaveClass(/is-drop-after/, { timeout: 15000 });
  expect(await page.evaluate(() => window.dragHarness.stats)).toEqual(initial);
  await page.mouse.up();
  await expect(nav.locator("button:last-child")).toHaveAttribute("data-slide-key", "note-0");
  await holdAtStripEdge(page, nav, -1);
  await expect(nav.locator("button:first-child")).toHaveClass(/is-drop-before/, { timeout: 15000 });
  await page.mouse.up();
  await expect(nav.locator("button:first-child")).toHaveAttribute("data-slide-key", "note-0");
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(initial.writes + 2);
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  await expect(nav.locator("button:first-child")).toHaveAttribute("data-slide-key", "note-0");
});

test("footer: leaving the strip halts edge scrolling and cancelling preserves order", async ({ page }) => {
  await openHarness(page, "technical");
  const nav = page.locator(".presentation-slide-tabs");
  const strip = await holdAtStripEdge(page, nav, 1);
  await expect.poll(() => nav.evaluate(el => el.scrollLeft)).toBeGreaterThan(350);
  await page.mouse.move(strip.x + strip.width - 8, strip.y - 45);
  await expect(nav.locator(".is-drop-before, .is-drop-after")).toHaveCount(0);
  const stopped = await nav.evaluate(async el => {
    const left = el.scrollLeft;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return el.scrollLeft === left;
  });
  expect(stopped).toBe(true);
  await page.mouse.up();
  await expect(nav).not.toHaveClass(/is-reordering/);
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(0);
});

test("footer: closing mid-scroll discards the drag, including on a narrow snapping strip", async ({ page }) => {
  await page.setViewportSize({ width: 460, height: 740 });
  await openHarness(page, "technical");
  const nav = page.locator(".presentation-slide-tabs");
  await nav.evaluate(el => {
    const dataTransfer = new DataTransfer();
    const rect = el.getBoundingClientRect();
    const args = { bubbles: true, cancelable: true, dataTransfer, clientX: rect.right - 8, clientY: rect.top + 16 };
    el.firstElementChild.dispatchEvent(new DragEvent("dragstart", args));
    el.firstElementChild.dispatchEvent(new DragEvent("dragenter", args));
  });
  await expect.poll(() => nav.evaluate(el => el.scrollLeft)).toBeGreaterThan(350);
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  await expect(nav).not.toHaveClass(/is-reordering/);
  await expect(nav.locator("button:first-child")).toHaveAttribute("data-slide-key", "cover");
  expect(await nav.evaluate(el => el.scrollLeft)).toBe(0);
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(0);
});

test("native mouse drag keeps the insertion marker, scroll position and pinned birthday slide", async ({ page }, testInfo) => {
  await openHarness(page, "team");
  const nav = page.locator(".presentation-slide-tabs");
  const source = page.getByRole("button", { name: "Go to Slide 18", exact: true });
  const target = page.getByRole("button", { name: "Go to Slide 19", exact: true });
  await source.click();
  await source.evaluate((tab) => tab.scrollIntoView({ block: "nearest", inline: "center" }));
  const scrollLeft = await nav.evaluate((element) => element.scrollLeft);
  expect(scrollLeft).toBeGreaterThan(0);
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + to.width - 4, to.y + to.height / 2, { steps: 6 });
  await expect(target).toHaveClass(/is-drop-after/);
  await page.screenshot({ path: testInfo.outputPath("drag-indicator.png") });
  await page.mouse.up();
  await expect(page.locator(".is-dragging, .is-drop-after, .is-reordering")).toHaveCount(0);
  expect(await nav.evaluate((element) => element.scrollLeft)).toBe(scrollLeft);
  const labels = await nav.locator("strong").allTextContents();
  expect(labels.indexOf("Slide 18")).toBe(labels.indexOf("Slide 19") + 1);
  await page.screenshot({ path: testInfo.outputPath("after-reorder.png") });
  const movedCover = await dragSlide(page, { from: "Cover", to: "Slide 2" });
  expect(movedCover.labels.indexOf("Birthday")).toBe(movedCover.labels.indexOf("Cover") + 1);
  expect(movedCover.active).toBe("Slide 18");
  const readOnly = await dragSlide(page, { from: "Birthday", to: "Slide 3" });
  expect(readOnly.writes).toBe(0);
});

const selectedFinderKeys = page => page.locator('.presentation-slide-results button[aria-pressed="true"]')
  .evaluateAll(cards => cards.map(card => card.dataset.slideKey));

test("All slides: reverse-picked slides move in deck order as one saved, undoable change", async ({ page }) => {
  await openHarness(page, "technical");
  await page.getByRole("button", { name: "Go to Slide 4", exact: true }).click();
  await page.locator("[data-slide-jump]").click();
  const original = await finderKeys(page);
  const writes = () => page.evaluate(() => window.dragHarness.stats.writes);
  const before = await writes();
  const group = ["note-1", "note-3", "note-6"];
  await finderRow(page, "note-6").click({ modifiers: ["Meta"] });
  await finderRow(page, "note-3").click({ modifiers: ["ControlOrMeta"] });
  await finderRow(page, "note-1").click({ modifiers: ["ControlOrMeta"] });
  expect(await selectedFinderKeys(page)).toEqual(group);
  await dragInFinder(page, "note-3", "note-9", "after");
  expect(await writes()).toBe(before);
  await page.mouse.up();
  const moved = original.filter(key => !group.includes(key));
  moved.splice(moved.indexOf("note-9") + 1, 0, ...group);
  expect(await finderKeys(page)).toEqual(moved);
  expect(await selectedFinderKeys(page)).toEqual(group);
  expect(await writes()).toBe(before + 1);
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "note-3");
  await expect(finderRow(page, "note-3")).toBeFocused();
  await page.keyboard.press("Control+z");
  expect(await finderKeys(page)).toEqual(original);
  await page.keyboard.press("Control+Shift+z");
  expect(await finderKeys(page)).toEqual(moved);
  await page.evaluate(() => {
    const { controller, date, type } = window.dragHarness;
    controller.close();
    controller.open(date, type);
  });
  await page.locator("[data-slide-jump]").click();
  expect(await finderKeys(page)).toEqual(moved);
  expect(await selectedFinderKeys(page)).toEqual([]);
});

test("All slides: Select and Shift skip Birthday, ignore drops inside the group and keep Birthday with Cover", async ({ page }) => {
  await openHarness(page, "team");
  await page.locator("[data-slide-jump]").click();
  const original = await finderKeys(page);
  const before = await page.evaluate(() => window.dragHarness.stats.writes);
  await page.getByRole("dialog", { name: "All slides" }).getByRole("button", { name: "Select", exact: true }).click();
  await finderRow(page, "cover").click();
  await finderRow(page, "note-2").click({ modifiers: ["Shift"] });
  expect(await selectedFinderKeys(page)).toEqual(["cover", "note-0", "note-1", "note-2"]);
  await finderRow(page, "note-2").dragTo(finderRow(page, "note-0"));
  expect(await finderKeys(page)).toEqual(original);
  expect(await page.evaluate(() => window.dragHarness.stats.writes)).toBe(before);
  await finderRow(page, "note-1").click();
  expect(await selectedFinderKeys(page)).toEqual(["cover", "note-0", "note-2"]);
  await dragInFinder(page, "note-0", "note-5", "before");
  await page.mouse.up();
  expect((await finderKeys(page)).slice(0, 8)).toEqual(["note-1", "note-3", "note-4", "cover", original[1], "note-0", "note-2", "note-5"]);
  await page.keyboard.press("Escape");
  expect(await selectedFinderKeys(page)).toEqual([]);
  await finderRow(page, "note-1").click();
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "note-1");
});
