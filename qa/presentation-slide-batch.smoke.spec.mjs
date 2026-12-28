import { expect, test } from "@playwright/test";

const originalOrder = ["cover", "a", "b", "c", "d", "overview", "drill"];
const afterDelete = ["cover", "b", "d", "overview", "drill"];
const perSlide = ["slideStyles", "shapes", "textBoxes", "textFieldStyles", "textOverrides", "textOverrideUpdatedAt"];

async function openDeck(page, { type = "technical", conflict = false, kickoff = false } = {}) {
  await page.route("**/presentation-batch-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>',
  }));
  await page.goto("/presentation-batch-harness");
  await page.evaluate(async ({ type, slideOrder, conflict, kickoff }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = kickoff ? "2027-01-03" : "2026-09-23";
    // Neither storage order nor click order matches the slide order.
    const deck = {
      slideOrder,
      infoSlides: [
        { id: "c", title: "Replay", layout: "video", mediaId: "clip", mediaLocal: true, mediaKind: "video" },
        { id: "b", title: "Rest defence", layout: "text", body: "Hold the line" },
        { id: "a", title: "Press", layout: "text", body: "Cut off the return pass" },
        { id: "d", title: "Recap", layout: "blank" },
      ],
      slideStyles: { a: { accentColor: "#22c55e" }, b: { accentColor: "#3b82f6" } },
      shapes: { a: [{ id: "arrow", type: "arrow", x: 14, y: 20 }], c: [{ id: "zone", type: "rect" }] },
      textBoxes: {
        a: [{ id: "note", text: "Press together" }, { id: "photo", kind: "image", mediaLocal: true, mediaId: "still" }],
        b: [{ id: "keep", text: "Cover centrally" }],
      },
      textFieldStyles: { a: { "info.title": { fontSize: "64", motion: [
        { effect: "fade-in", duration: 320 }, { effect: "move", x: 8, y: -10 },
      ] } } },
      textOverrides: { a: { "info.body": "Close down the ball" }, cover: { "cover.title": "Team talk" } },
      textOverrideUpdatedAt: { a: { "info.body": "2026-09-22T12:00:00.000Z" } },
    };
    const saved = kickoff ? { textOverrides: { overview: { "overview.title": "Preseason" } } } : deck;
    const store = type === "technical" ? { meetingDecks: { technical: { [date]: saved } } } : { decks: { [date]: saved } };
    localStorage.setItem(key, JSON.stringify(store));
    if (conflict) sessionStorage.setItem("football-presentation-text-drafts-v1", JSON.stringify({
      version: 1, entries: [{ scope: "coach-a", recordId: `${date}:${type}:b`, field: "info.body",
        baseValue: "Old text", value: "Unsaved tactical note" }],
    }));
    const stats = { writes: 0, fail: false };
    const day = { blocks: kickoff ? [] : [{ id: "drill", label: "Block 1" }], events: [], periodization: {} };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date,
      getDraftScope: () => "coach-a",
      localMediaStore: { resolve: async () => ({ status: "missing" }) },
      getSessionForDate: () => ({ title: "Session", blocks: day.blocks }),
      getScheduleEventsForDate: forDate => forDate === date ? day.events : [],
      getPeriodizationDay: () => day.periodization,
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => {
        if (stats.fail) throw new Error("Storage full");
        localStorage.setItem(name, JSON.stringify(value));
        if (name === key) stats.writes++;
      },
    });
    controller.bindInteractions();
    controller.open(date, type);
    window.batchHarness = { controller, date, type, key, stats, day };
  }, { type, slideOrder: originalOrder, conflict, kickoff });
}

async function openFinder(page, type = "team", conflict = false) {
  await openDeck(page, { type, conflict });
  await page.getByRole("button", { name: "Go to Press", exact: true }).click();
  await page.locator("[data-slide-jump]").click();
  await action(page, "Select").click();
  expect(await keys(page)).toEqual(originalOrder);
}

const finder = page => page.getByRole("dialog", { name: "All slides" });
const action = (page, name) => finder(page).getByRole("button", { name, exact: true });
const card = (page, id) => finder(page).locator(`.presentation-slide-results button[data-slide-key="${id}"]`);
const keys = (page, selected = false) => finder(page)
  .locator(`.presentation-slide-results button[data-slide-key]:visible${selected ? '[aria-pressed="true"]' : ""}`)
  .evaluateAll(cards => cards.map(card => card.dataset.slideKey));

async function select(page, ...ids) {
  for (const id of ids) await card(page, id).click();
}

function readSaved(page) {
  return page.evaluate(() => {
    const { key, date, stats, type } = window.batchHarness;
    const store = JSON.parse(localStorage.getItem(key));
    const deck = (type === "technical" ? store.meetingDecks.technical : store.decks)[date];
    return { deck, writes: stats.writes };
  });
}

function expectPressContent(deck, id) {
  expect(deck.infoSlides.find(slide => slide.id === id)).toMatchObject({ body: "Cut off the return pass" });
  expect(deck.slideStyles[id]).toMatchObject({ accentColor: "#22c55e" });
  expect(deck.shapes[id]).toMatchObject([{ type: "arrow", x: 14, y: 20 }]);
  expect(deck.textBoxes[id]).toMatchObject([{ text: "Press together" }, { kind: "image", mediaId: "still", mediaLocal: true }]);
  expect(deck.textFieldStyles[id]["info.title"].motion).toMatchObject([
    { effect: "fade-in", duration: 320 }, { effect: "move", x: 8, y: -10 },
  ]);
  expect(deck.textOverrides[id]["info.body"]).toBe("Close down the ball");
  expect(deck.textOverrideUpdatedAt[id]["info.body"]).toBe("2026-09-22T12:00:00.000Z");
}

const overviewTab = page => page.locator('[data-presentation-slide-tab][data-slide-key="overview"]');
const more = page => page.getByLabel("Slide actions", { exact: true });

test("Kickoff can remove Technical Notes and Overview together, undo, reopen, restore and keep other meetings", async ({ page }) => {
  await openDeck(page, { kickoff: true });
  const notes = "technical-2027-01-03-main";
  const initial = ["cover", notes, "overview"];
  await page.locator("[data-slide-jump]").click();
  await action(page, "Select").click();
  expect(await keys(page)).toEqual(initial);
  await select(page, "overview");
  await expect(action(page, "Duplicate")).toBeDisabled();
  await expect(action(page, "Delete")).toBeEnabled();
  await select(page, notes, "cover");
  await action(page, "Delete").click();
  await action(page, "Delete 2 slides").click();
  expect(await keys(page)).toEqual(["cover"]);
  const { deck, writes } = await readSaved(page);
  expect(writes).toBe(1);
  expect(deck.infoSlides).toEqual([]);
  expect(deck.overviewHidden).toBe(true);
  expect(deck.textOverrides.overview).toEqual({ "overview.title": "Preseason" });
  await page.keyboard.press("Control+z");
  expect(await keys(page)).toEqual(initial);
  await page.keyboard.press("Control+Shift+z");
  expect(await keys(page)).toEqual(["cover"]);
  for (const [date, type, count] of [["2027-01-03", "team", 3], ["2027-01-04", "technical", 3], ["2027-01-03", "technical", 1]]) {
    await page.evaluate(([date, type]) => {
      const { controller } = window.batchHarness;
      controller.close();
      controller.open(date, type);
    }, [date, type]);
    await expect(page.locator("[data-presentation-slide-tab]")).toHaveCount(count);
  }
  await more(page).click();
  await page.getByRole("button", { name: "Restore Overview", exact: true }).click();
  await expect(overviewTab(page)).toHaveAttribute("aria-current", "page");
  expect((await readSaved(page)).deck.overviewHidden).toBeFalsy();
});

test("More allows Overview removal without training, preserving it when a session is added", async ({ page }) => {
  await openDeck(page, { type: "team", kickoff: true });
  await overviewTab(page).click();
  await more(page).click();
  await page.locator("[data-presentation-delete-slide]").click();
  await expect(overviewTab(page)).toHaveCount(0);
  await expect(page.locator("[data-presentation-slide-tab]")).toHaveCount(2);
  for (const training of [
    { events: [{ type: "meeting" }, { type: "training" }] },
    { periodization: { daySchedule: "Training + Travel", sessionType: "Training" } },
    { blocks: [{ id: "drill" }] },
  ]) {
    await page.evaluate(training => {
      const { day, controller } = window.batchHarness;
      Object.assign(day, { events: [], blocks: [], periodization: {} }, training);
      controller.render();
    }, training);
    await expect(overviewTab(page)).toHaveCount(1);
    await overviewTab(page).click();
    await more(page).click();
    await expect(page.locator("[data-presentation-delete-slide]")).toHaveCount(0);
    await expect(page.locator("[data-presentation-restore-overview]")).toHaveCount(0);
  }
  expect((await readSaved(page)).writes).toBe(1);
});

test("a new training during deletion confirmation cancels the entire removal", async ({ page }) => {
  await openDeck(page, { kickoff: true });
  await page.locator("[data-slide-jump]").click();
  await action(page, "Select").click();
  await select(page, "technical-2027-01-03-main", "overview");
  await action(page, "Delete").click();
  await page.evaluate(() => { window.batchHarness.day.events = [{ type: "training" }]; });
  await action(page, "Delete 2 slides").click();
  await expect(finder(page).getByRole("alert")).toContainText("changed");
  expect((await readSaved(page)).writes).toBe(0);
  expect(await keys(page)).toEqual(["cover", "technical-2027-01-03-main", "overview"]);
});

test("More can start from just Cover and add a custom slide without bringing back deleted defaults", async ({ page }) => {
  await openDeck(page, { kickoff: true });
  for (const name of ["Technical Notes", "Overview"]) {
    await page.getByRole("button", { name: `Go to ${name}`, exact: true }).click();
    await more(page).click();
    await page.locator("[data-presentation-delete-slide]").click();
  }
  await expect(page.locator("[data-presentation-slide-tab]")).toHaveCount(1);
  await page.getByRole("button", { name: "Choose new slide layout", exact: true }).click();
  await page.locator('.presentation-slide-chooser [data-presentation-add-info="title"]').click();
  await page.getByRole("button", { name: "Add slide", exact: false }).click();
  await expect(page.locator("[data-presentation-slide-tab]")).toHaveCount(2);
  const added = (await readSaved(page)).deck.infoSlides[0].id;
  await page.locator("[data-slide-jump]").click();
  await action(page, "Select").click();
  await select(page, added);
  await action(page, "Duplicate").click();
  expect((await keys(page)).slice(0, 2)).toEqual(["cover", added]);
  expect(await keys(page)).toHaveLength(3);
  await expect(overviewTab(page)).toHaveCount(0);
});

async function undoRedoAndReopen(page, changed) {
  await card(page, "b").press("Control+z");
  expect(await keys(page)).toEqual(originalOrder);
  const restored = await readSaved(page);
  expect(restored.writes).toBe(2);
  expect(restored.deck.slideOrder).toEqual(originalOrder);
  expectPressContent(restored.deck, "a");
  await page.keyboard.press("Control+Shift+z");
  expect(await keys(page)).toEqual(changed.slideOrder);
  const redone = await readSaved(page);
  expect(redone.writes).toBe(3);
  for (const field of ["infoSlides", "slideOrder", ...perSlide]) expect(redone.deck[field]).toEqual(changed[field]);
  await page.evaluate(() => {
    const { controller, date, type } = window.batchHarness;
    controller.close();
    controller.open(date, type);
  });
  await page.locator("[data-slide-jump]").click();
  expect(await keys(page)).toEqual(changed.slideOrder);
  expect(await keys(page, true)).toEqual([]);
}

test("All slides duplicates a reverse selection in deck order and selects the intact copies as one undoable group", async ({ page }) => {
  await openFinder(page);
  await select(page, "c", "cover", "a");
  await action(page, "Duplicate").click();
  const { deck, writes } = await readSaved(page);
  expect(writes).toBe(1);
  const copies = deck.slideOrder.filter(key => !originalOrder.includes(key));
  expect(copies).toHaveLength(2);
  expect(new Set(copies).size).toBe(2);
  expect(deck.slideOrder).toEqual(["cover", "a", "b", "c", ...copies, "d", "overview", "drill"]);
  expect(await keys(page)).toEqual(deck.slideOrder);
  expect(await keys(page, true)).toEqual(copies);
  await expect(page.locator(".presentation-slide-tabs .is-active")).toHaveAttribute("data-slide-key", "a");
  expect(deck.infoSlides).toHaveLength(6);
  expectPressContent(deck, "a");
  for (const [index, source] of ["a", "c"].entries()) {
    const original = deck.infoSlides.find(slide => slide.id === source);
    const copy = deck.infoSlides.find(slide => slide.id === copies[index]);
    expect(copy).toMatchObject({ id: copies[index], title: original.title + " Copy", layout: original.layout, body: original.body });
    for (const field of perSlide) expect(deck[field][copy.id]).toEqual(deck[field][source]);
  }
  expect(deck.infoSlides.find(slide => slide.id === copies[1])).toMatchObject({ mediaId: "clip", mediaLocal: true });
  await undoRedoAndReopen(page, deck);
});

test("All slides protects generated slides, cancels safely and deletes only confirmed custom slides in one change", async ({ page }) => {
  await openFinder(page, "technical");
  await select(page, "cover", "overview", "drill");
  await expect(action(page, "Duplicate")).toBeDisabled();
  await expect(action(page, "Delete")).toBeDisabled();
  await select(page, "a", "c");
  const group = ["cover", "a", "c", "overview", "drill"];
  const before = await readSaved(page);
  await action(page, "Delete").click();
  await expect(action(page, "Delete 2 slides")).toBeVisible();
  await action(page, "Cancel").click();
  expect(await keys(page, true)).toEqual(group);
  expect(await readSaved(page)).toEqual(before);
  await action(page, "Delete").click();
  await action(page, "Delete 2 slides").click();
  const { deck, writes } = await readSaved(page);
  expect(writes).toBe(1);
  expect(await keys(page)).toEqual(afterDelete);
  expect(deck.slideOrder).toEqual(afterDelete);
  expect(deck.infoSlides.map(slide => slide.id).sort()).toEqual(["b", "d"]);
  for (const field of perSlide) {
    expect(deck[field]).not.toHaveProperty("a");
    expect(deck[field]).not.toHaveProperty("c");
  }
  expect(deck.textOverrides.cover).toEqual({ "cover.title": "Team talk" });
  expect(deck.textBoxes.b).toMatchObject([{ text: "Cover centrally" }]);
  expect(deck.slideStyles.b).toMatchObject({ accentColor: "#3b82f6" });
  await undoRedoAndReopen(page, deck);
});

test("All slides keeps keyboard focus through undo, redo and cancellation without intercepting search edits", async ({ page }) => {
  await openFinder(page);
  await select(page, "a", "b");
  await page.keyboard.press("Meta+d");
  const copies = await keys(page, true);
  expect(copies).toHaveLength(2);
  await page.keyboard.press("Meta+z");
  expect(await keys(page)).toEqual(originalOrder);
  await page.keyboard.press("Meta+Shift+z");
  expect((await keys(page)).slice(3, 5)).toEqual(copies);
  await select(page, ...copies);
  await page.keyboard.press("Backspace");
  await expect(action(page, "Delete 2 slides")).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await keys(page, true)).toEqual(copies);
  const search = finder(page).getByRole("searchbox");
  await search.fill("Copy");
  await search.press("Backspace");
  await expect(search).toHaveValue("Cop");
  await expect(action(page, "Delete 2 slides")).toBeHidden();
  await search.fill("#4");
  expect(await keys(page, true)).toEqual([copies[0]]);
  await action(page, "Delete").click();
  await action(page, "Delete 1 slide").click();
  expect(await keys(page)).toContain(copies[1]);
  expect(await keys(page)).not.toContain(copies[0]);
});

test("All slides never deletes a changed record under a stale confirmation", async ({ page }) => {
  await openFinder(page);
  await select(page, "a", "b");
  await action(page, "Delete").click();
  await page.evaluate(() => {
    const { key, date } = window.batchHarness;
    const store = JSON.parse(localStorage.getItem(key));
    store.decks[date].infoSlides.find(slide => slide.id === "b").body = "Other coach's change";
    localStorage.setItem(key, JSON.stringify(store));
  });
  const updated = await readSaved(page);
  await action(page, "Delete 2 slides").click();
  await expect(finder(page).getByRole("alert")).toContainText("changed");
  expect(await readSaved(page)).toEqual(updated);
  expect(await keys(page)).toEqual(originalOrder);
});

test("a pending text conflict on an inactive slide protects the entire selection", async ({ page }) => {
  await openFinder(page, "team", true);
  const before = await readSaved(page);
  await select(page, "a", "b");
  await action(page, "Delete").click();
  await expect(finder(page).getByRole("alert")).toContainText("unsaved text");
  expect(await readSaved(page)).toEqual(before);
  expect(await page.evaluate(() => sessionStorage.getItem("football-presentation-text-drafts-v1"))).toContain("Unsaved tactical note");
  await select(page, "b");
  await action(page, "Duplicate").click();
  expect((await readSaved(page)).writes).toBe(1);
});

for (const command of ["Duplicate", "Delete"]) {
  test(`All slides keeps the selection and undo history on failed ${command} and supports retry`, async ({ page }) => {
    await openFinder(page);
    await select(page, "a", "c");
    const before = await readSaved(page);
    await page.evaluate(() => { window.batchHarness.stats.fail = true; });
    await action(page, command).click();
    if (command === "Delete") await action(page, "Delete 2 slides").click();
    const notice = finder(page).getByRole("alert");
    await expect(notice).toBeVisible();
    await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
    expect(await keys(page, true)).toEqual(["a", "c"]);
    expect(await keys(page)).toEqual(originalOrder);
    expect(await readSaved(page)).toEqual(before);
    await page.evaluate(() => { window.batchHarness.stats.fail = false; });
    if (await action(page, command).isVisible()) await action(page, command).click();
    if (command === "Delete") await action(page, "Delete 2 slides").click();
    await expect(notice).toBeHidden();
    expect((await readSaved(page)).writes).toBe(1);
    expect(await keys(page)).toHaveLength(command === "Duplicate" ? 9 : 5);
  });
}
