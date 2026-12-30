import { expect, test } from "@playwright/test";

const ids = ["cover", "press", "cover-run", "review", "overview", "drill"];
const initial = {
  press: { effect: "wipe", duration: 500, trigger: "auto", delay: 7000 },
  "cover-run": { effect: "zoom", duration: 900, trigger: "click", delay: 3000 },
};
const timed = { effect: "push-left", duration: 1250, trigger: "auto", delay: 2750 };
const finder = page => page.locator("dialog.presentation-slide-finder");
const panel = page => page.locator("dialog.presentation-batch-transition");
const card = (page, id) => finder(page).locator(`.presentation-slide-results button[data-slide-key="${id}"]`);

async function open(page, type = "team") {
  await page.route("**/batch-transition-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/batch-transition-harness");
  await page.evaluate(async ({ type, ids, initial }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2027-01-04";
    // Different storage and display order catches edits based on row numbers.
    const deck = {
      slideOrder: ids,
      slideTransitions: initial,
      infoSlides: [
        { id: "review", title: "Review", layout: "blank" },
        { id: "cover-run", title: "Cover run", layout: "text", body: "Recover" },
        { id: "press", title: "Press", layout: "text", body: "Go together" },
      ],
      textFieldStyles: { press: { "info.body": { motion: [{ effect: "fade-in", duration: 500 }] } } },
    };
    const harness = window.batchTransition = {
      store: structuredClone({ decks: { [date]: deck, "2027-01-05": deck }, meetingDecks: { technical: { [date]: deck } } }),
      writes: 0,
    };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "batch-transition-test",
      getSessionForDate: () => ({ blocks: [{ id: "drill", label: "Block 1" }] }),
      getBirthdayCalendar: () => ({ items: [{ id: "birthday", name: "Birthday Player", nextBirthday: date, daysUntil: 0 }] }),
      readJson: (name, fallback) => name === dashboardPresentationStorageKey ? structuredClone(harness.store) : fallback,
      writeJson: (name, value) => {
        if (name === dashboardPresentationStorageKey && !harness.ignoreWrites) {
          harness.store = structuredClone(value);
          harness.writes++;
        }
      },
      isEditableTarget: el => !!el.closest("input,textarea,select,[contenteditable=true]"),
    });
    controller.bindInteractions();
    controller.open(date, type);
    harness.controller = controller;
  }, { type, ids, initial });
  await page.locator("[data-slide-jump]").click();
}

function saved(page) {
  return page.evaluate(() => {
    const { controller, writes } = window.batchTransition;
    return { deck: controller.getDeckForDate(), writes };
  });
}

async function edit(page, ...selected) {
  if (selected.length) {
    await finder(page).getByRole("button", { name: "Select", exact: true }).click();
    for (const id of selected) await card(page, id).click();
  }
  await finder(page).locator("[data-batch-transition]").click();
  const scope = selected.length ? "selected" : "all";
  await expect(panel(page).locator(`[data-scope="${scope}"]`)).toHaveAttribute("aria-pressed", "true");
}

async function setTimed(page) {
  const dialog = panel(page);
  await dialog.locator('[data-transition-effect="push-left"]').click();
  await dialog.locator("[data-transition-duration]").fill("1,25");
  await dialog.locator('[data-transition-trigger="auto"]').click();
  // Apply must include the pending value even without pressing Enter.
  await dialog.locator("[data-transition-delay]").fill("2.75");
}

async function apply(page) {
  await panel(page).locator("[data-apply-transition]").click();
  await expect(panel(page)).toBeHidden();
  await expect(finder(page)).toBeVisible();
}

test("All slides includes the full meeting behind a search and skips the locked birthday slide", async ({ page }) => {
  await open(page);
  await expect(finder(page).locator(".presentation-slide-results button[draggable=false]")).toContainText("Birthday");
  await finder(page).getByRole("searchbox").fill("Press");
  await expect(finder(page).locator(".presentation-slide-results button:visible")).toHaveCount(1);
  await edit(page);
  await setTimed(page);
  await apply(page);
  const { deck, writes } = await saved(page);
  expect(writes).toBe(1);
  expect(deck.slideTransitions).toEqual(Object.fromEntries(ids.map(id => [id, timed])));
  expect(deck.slideOrder).toEqual(ids);
  expect(deck.textFieldStyles.press["info.body"].motion).toMatchObject([{ effect: "fade-in", duration: 500 }]);
  expect(await page.evaluate(() => {
    const { store } = window.batchTransition;
    return [store.decks["2027-01-05"].slideTransitions, store.meetingDecks.technical["2027-01-04"].slideTransitions];
  })).toEqual([initial, initial]);
});

test("non-adjacent selected slides update together after confirmation and undo or redo as one edit", async ({ page }) => {
  await open(page, "technical");
  await edit(page, "review", "press", "cover");
  await setTimed(page);
  await panel(page).locator("[data-cancel-transition]").click();
  expect((await saved(page)).writes).toBe(0);
  await finder(page).locator("[data-batch-transition]").click();
  await expect(panel(page).locator('[data-scope="selected"]')).toHaveAttribute("aria-pressed", "true");
  await setTimed(page);
  await apply(page);
  const expected = { ...initial, press: timed, review: timed, cover: timed };
  expect(await saved(page)).toMatchObject({ deck: { slideTransitions: expected }, writes: 1 });
  for (const id of ["cover", "press", "review"]) await expect(card(page, id)).toHaveAttribute("aria-pressed", "true");
  await card(page, "press").press("Control+z");
  expect((await saved(page)).deck.slideTransitions).toEqual(initial);
  await page.keyboard.press("Control+Shift+z");
  const { deck, writes } = await saved(page);
  expect(writes).toBe(3);
  expect(deck.slideTransitions).toEqual(expected);
});

test("a phone user can expand a selection to all slides and change automatic advance to click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await edit(page, "press", "review");
  await panel(page).locator('[data-scope="all"]').click();
  await panel(page).locator('[data-transition-effect="dissolve"]').click();
  await panel(page).locator("[data-transition-duration]").fill("0.85");
  await panel(page).locator('[data-transition-trigger="click"]').click();
  await expect(panel(page).locator("[data-transition-delay]")).toBeDisabled();
  await apply(page);
  const { deck, writes } = await saved(page);
  expect(writes).toBe(1);
  for (const id of ids) expect(deck.slideTransitions[id]).toMatchObject({ effect: "dissolve", duration: 850, trigger: "click" });
});

test("Animate can reuse the current slide's existing transition and timing across the meeting", async ({ page }) => {
  await open(page);
  await card(page, "press").click();
  await page.locator("[data-presentation-motion-menu] > summary").click();
  await page.locator('[data-motion-tab="transition"]').click();
  await page.locator("[data-transition-duration]").fill("0.725");
  await page.locator("[data-transition-duration]").press("Enter");
  await page.locator("[data-transition-all]").click();
  await expect(panel(page).locator('[data-transition-effect="wipe"]')).toHaveAttribute("aria-pressed", "true");
  await expect(panel(page).locator("[data-transition-duration]")).toHaveValue("0.725");
  await expect(panel(page).locator("[data-transition-delay]")).toHaveValue("7");
  expect((await saved(page)).writes).toBe(1);
  await panel(page).locator("[data-apply-transition]").click();
  await expect(panel(page)).toBeHidden();
  const { deck, writes } = await saved(page);
  expect(writes).toBe(2);
  expect(deck.slideTransitions).toEqual(Object.fromEntries(ids.map(id => [id, { ...initial.press, duration: 725 }])));
});

test("unchanged settings do not create a write or an undo entry", async ({ page }) => {
  await open(page);
  await edit(page, "review", "cover");
  await apply(page);
  expect((await saved(page)).writes).toBe(0);
  expect(await page.evaluate(() => window.batchTransition.controller.buildModel().canUndo)).toBe(false);
});

test("a newer transition on one selected slide prevents the entire stale batch", async ({ page }) => {
  await open(page);
  await edit(page, "press", "review");
  await setTimed(page);
  const newer = { effect: "zoom", duration: 250, trigger: "click", delay: 3000 };
  await page.evaluate(value => {
    window.batchTransition.store.decks["2027-01-04"].slideTransitions.review = value;
  }, newer);
  await panel(page).locator("[data-apply-transition]").click();
  await expect(panel(page).getByRole("alert")).not.toBeEmpty();
  const { deck, writes } = await saved(page);
  expect(writes).toBe(0);
  expect(deck.slideTransitions).toEqual({ ...initial, review: newer });
});

test("an invalid time or failed write leaves history untouched and the user can retry", async ({ page }) => {
  await open(page);
  await edit(page, "press", "review");
  await setTimed(page);
  const delay = panel(page).locator("[data-transition-delay]");
  const confirm = panel(page).locator("[data-apply-transition]");
  await delay.fill("61");
  await confirm.click();
  await expect(panel(page)).toBeVisible();
  expect((await saved(page)).writes).toBe(0);
  await page.evaluate(() => { window.batchTransition.ignoreWrites = true; });
  await delay.fill("2.75");
  await confirm.click();
  await expect(panel(page).getByRole("alert")).toContainText("Could not save");
  expect(await page.evaluate(() => window.batchTransition.controller.buildModel().canUndo)).toBe(false);
  await page.evaluate(() => { window.batchTransition.ignoreWrites = false; });
  await apply(page);
  expect((await saved(page)).deck.slideTransitions).toEqual({ ...initial, press: timed, review: timed });
});

test("edits outside the selection survive both Apply and Undo", async ({ page }) => {
  await open(page);
  await edit(page, "review", "press");
  await setTimed(page);
  await page.evaluate(value => {
    window.batchTransition.store.decks["2027-01-04"].slideTransitions.overview = value;
  }, initial.press);
  await apply(page);
  const next = { ...initial, overview: initial.press };
  expect((await saved(page)).deck.slideTransitions).toEqual({ ...next, press: timed, review: timed });
  await page.keyboard.press("Control+z");
  expect((await saved(page)).deck.slideTransitions).toEqual(next);
});

test("a meeting change dismisses both dialogs and discards unconfirmed settings", async ({ page }) => {
  await open(page);
  await edit(page, "review", "press");
  await setTimed(page);
  await page.evaluate(() => window.batchTransition.controller.open("2027-01-05", "team"));
  await expect(panel(page)).toHaveCount(0);
  await expect(finder(page)).toHaveCount(0);
  expect((await saved(page)).writes).toBe(0);
});
