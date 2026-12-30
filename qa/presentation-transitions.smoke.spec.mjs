import { expect, test } from "@playwright/test";

const slide = (page, id) => page.locator(`[data-presentation-stage] > .presentation-slide[data-presentation-slide-id="${id}"]`);
const start = page => page.locator("[data-presentation-start]").click();
const readDeck = page => page.evaluate(() => window.controller.getDeckForDate());
const auto = delay => ({ trigger: "auto", effect: "none", duration: 600, delay });

async function open(page, { transitions, motion = [], clock = false, reducedMotion = clock, reload = false } = {}) {
  if (clock) {
    await page.clock.install({ time: new Date("2026-12-03T09:00:00Z") });
    await page.emulateMedia({ reducedMotion: reducedMotion ? "reduce" : "no-preference" });
  }
  if (!reload) await page.route("**/slide-transition-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/slide-transition-harness");
  await page.evaluate(async ({ transitions, motion, reload }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-03";
    const deck = {
      infoSlides: [
        { id: "cue", title: "Team cues", layout: "text", body: "Press Cover Hold" },
        { id: "next", title: "Discussion", layout: "text", body: "Defend together" },
      ],
      slideOrder: ["cover", "cue", "next"],
      overviewHidden: true,
      slideTransitions: transitions,
      textFieldStyles: { cue: { "info.body": { motion } } },
    };
    if (!reload) localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: deck } }));
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "slide-transition-test",
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
      isEditableTarget: el => !!el.closest("input,textarea,select,[contenteditable=true]"),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team", { slideId: "cue" });
  }, { transitions, motion, reload });
  await expect(slide(page, "cue")).toBeVisible();
  if (clock) await page.clock.pauseAt(new Date("2026-12-03T09:05:00Z"));
}

async function settings(page) {
  await page.locator("[data-presentation-motion-menu] > summary").click();
  await page.locator('[data-motion-tab="transition"]').click();
}

async function seconds(page, setting, value) {
  const input = page.locator(`[data-transition-${setting}]`);
  await input.fill(value);
  await input.press("Enter");
}

async function activeAfter(page, elapsed, id) {
  await page.clock.runFor(elapsed);
  await expect(slide(page, id)).toBeVisible();
}

test("existing decks wait for a click and stay on the last slide", async ({ page }) => {
  await open(page, { clock: true });
  await start(page);
  await activeAfter(page, 5000, "cue");
  await slide(page, "cue").click();
  await activeAfter(page, 5000, "next");
  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "next")).toBeVisible();
});

test("transition changes belong to the outgoing slide and survive undo, redo and reload", async ({ page }) => {
  await open(page);
  await settings(page);
  await page.locator('[data-transition-effect="dissolve"]').click();
  await seconds(page, "duration", "1,25");
  await page.locator('[data-transition-trigger="auto"]').click();
  await seconds(page, "delay", "2.75");
  const expected = { effect: "dissolve", duration: 1250, trigger: "auto", delay: 2750 };
  expect((await readDeck(page)).slideTransitions).toEqual({ cue: expected });
  await page.locator("[data-presentation-undo]").click();
  expect((await readDeck(page)).slideTransitions.cue).toEqual({ ...expected, delay: 3000 });
  await page.locator("[data-presentation-redo]").click();
  await open(page, { reload: true });
  await settings(page);
  await expect(page.locator('[data-transition-effect="dissolve"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-transition-trigger="auto"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-transition-duration]")).toHaveValue("1.25");
  await expect(page.locator("[data-transition-delay]")).toHaveValue("2.75");
  const saved = await readDeck(page);
  expect(saved.slideTransitions).toEqual({ cue: expected });
  await page.locator("[data-transition-preview]").click();
  const preview = page.locator("[data-transition-preview-stage]");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCount(0);
  await expect(slide(page, "cue")).toBeVisible();
  expect(await readDeck(page)).toEqual(saved);
});

test("a click applies the selected dissolve with its authored duration to the new slide", async ({ page }) => {
  await open(page, { transitions: { cue: { effect: "dissolve", duration: 3500, trigger: "click" } } });
  await start(page);
  await slide(page, "cue").click();
  await expect.poll(() => slide(page, "next").evaluate(el => el.getAnimations().map(anim => anim.effect.getTiming().duration)))
    .toContain(3500);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-presentation-start]")).toBeVisible();
  await expect(slide(page, "next")).toBeVisible();
});

test("a stale transition menu cannot replace newer settings from another editor", async ({ page }) => {
  await open(page);
  await settings(page);
  const newer = { effect: "wipe", duration: 750, trigger: "auto", delay: 4000 };
  await page.evaluate(async value => {
    const { dashboardPresentationStorageKey: key } = await import("/src/modules/presentation-mode/index.mjs");
    const store = JSON.parse(localStorage.getItem(key));
    store.decks["2026-12-03"].slideTransitions = { cue: value };
    localStorage.setItem(key, JSON.stringify(store));
  }, newer);
  await page.locator('[data-transition-effect="zoom"]').click();
  await expect(page.locator("[data-transition-error]")).not.toBeEmpty();
  expect((await readDeck(page)).slideTransitions.cue).toEqual(newer);
});

test("all effects remain selectable on a phone, with only applicable controls enabled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await settings(page);
  const duration = page.locator("[data-transition-duration]");
  const delay = page.locator("[data-transition-delay]");
  await expect(duration).toBeDisabled();
  await expect(delay).toBeDisabled();
  for (const effect of ["dissolve", "wipe", "zoom", "push-left", "push-right"]) {
    const choice = page.locator(`[data-transition-effect="${effect}"]`);
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-transition-effect][aria-pressed="true"]')).toHaveCount(1);
    expect((await readDeck(page)).slideTransitions.cue.effect).toBe(effect);
  }
  await expect(duration).toBeEnabled();
  await seconds(page, "duration", "11");
  await expect(duration).toHaveValue("0.6");
  await page.locator('[data-transition-effect="none"]').click();
  await page.locator('[data-transition-trigger="auto"]').click();
  await expect(duration).toBeDisabled();
  await expect(delay).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.locator("[data-presentation-next]").click();
  await expect(slide(page, "next")).toBeVisible();
  await settings(page);
  await expect(page.locator("[data-transition-preview]")).toBeDisabled();
});

test("automatic timing survives a redraw and pauses on the last slide and on review", async ({ page }) => {
  await open(page, { clock: true, transitions: { cue: auto(1200), next: auto(200) } });
  await activeAfter(page, 5000, "cue");
  await start(page);
  await activeAfter(page, 700, "cue");
  await page.evaluate(() => window.controller.render());
  await activeAfter(page, 499, "cue");
  await activeAfter(page, 1, "next");
  await activeAfter(page, 2000, "next");
  await expect(page.locator("[data-presentation-next]")).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await activeAfter(page, 2000, "cue");
  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "next")).toBeVisible();
});

test("a slide's automatic delay begins only once its incoming transition is complete", async ({ page }) => {
  await open(page, {
    clock: true, reducedMotion: false,
    transitions: { cover: { effect: "push-left", duration: 1000, trigger: "click" }, cue: auto(500) },
  });
  await start(page);
  await page.keyboard.press("Home");
  await expect(slide(page, "cover")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("[data-presentation-stage]")).toHaveAttribute("data-transition-running", "push-left");
  await activeAfter(page, 1499, "cue");
  await activeAfter(page, 1, "next");
});

test("an entrance animation waits until the slide has arrived before starting", async ({ page }) => {
  await open(page, {
    clock: true, reducedMotion: false,
    transitions: { cover: { effect: "wipe", duration: 1000 }, cue: auto(500) },
    motion: [{ effect: "fade-in", trigger: "after", duration: 700, delay: 100 }],
  });
  await start(page);
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  const text = slide(page, "cue").locator(".presentation-info-body");
  await activeAfter(page, 450, "cue");
  await page.evaluate(() => window.controller.render());
  await activeAfter(page, 649, "cue");
  await expect(text).toHaveCSS("visibility", "hidden");
  await activeAfter(page, 1, "cue");
  await expect(text).toBeVisible();
  await activeAfter(page, 1199, "cue");
  await activeAfter(page, 1, "next");
});

test("automatic advance waits for clicks, delayed effects and the longest overlapping effect", async ({ page }) => {
  const motion = [
    { effect: "fade-in", range: { start: 0, end: 5 }, trigger: "after", duration: 200 },
    { effect: "fade-in", range: { start: 6, end: 11 }, duration: 1000 },
    { effect: "fade-in", range: { start: 12, end: 16 }, trigger: "with", delay: 300, duration: 200 },
  ];
  await open(page, { clock: true, motion, transitions: { cue: auto(500) } });
  await start(page);
  await activeAfter(page, 2500, "cue");
  await page.keyboard.press("ArrowRight");
  // The last word ends after 500 ms but the middle word takes 1000 ms.
  await activeAfter(page, 1499, "cue");
  await activeAfter(page, 1, "next");
});

test("leaving the slide, exiting playback and closing the meeting cancel old deadlines", async ({ page }) => {
  await open(page, { clock: true, transitions: { cue: auto(1000) } });
  await start(page);
  await activeAfter(page, 600, "cue");
  await page.keyboard.press("Home");
  await activeAfter(page, 1500, "cover");
  await page.keyboard.press("ArrowRight");
  await activeAfter(page, 750, "cue");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-presentation-start]")).toBeVisible();
  await activeAfter(page, 2000, "cue");
  await start(page);
  await activeAfter(page, 999, "cue");
  await page.evaluate(() => window.controller.close());
  await page.clock.runFor(1500);
  await expect(page.locator("[data-presentation-stage]")).toHaveCount(0);
});

test("the audience follows the timed slide change after the final build without a second click", async ({ page }) => {
  // Gate the clock behind a click so loading the second window cannot race the assertion.
  await open(page, {
    transitions: { cue: { effect: "dissolve", duration: 3500, delay: 350, trigger: "auto" } },
    motion: [{ effect: "fade-in", duration: 200 }],
  });
  await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator('[data-mode="display"]').click();
  const audience = await created;
  await expect(page.locator("[data-display-status]")).toHaveText("Audience connected");
  await expect(slide(audience, "cue")).toBeVisible();
  await audience.keyboard.press("Space");
  for (const view of [page, audience]) {
    await expect(slide(view, "next")).toBeVisible();
    await expect.poll(() => slide(view, "next").evaluate(el => el.getAnimations().map(anim => anim.effect.getTiming().duration)))
      .toContain(3500);
  }
  await expect(audience.locator("[data-display-desk], [data-coach-notes]")).toHaveCount(0);
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect.poll(() => audience.isClosed()).toBe(true);
});
