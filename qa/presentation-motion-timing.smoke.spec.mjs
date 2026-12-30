import { expect, test } from "@playwright/test";

const words = { press: [0, 5], cover: [6, 11], hold: [12, 16] };
function cue(word, timing = {}) {
  const [start, end] = words[word];
  return { effect: "fade-in", duration: 400, range: { start, end }, ...timing };
}

async function open(page, motion, { clock = true } = {}) {
  if (clock) {
    // The virtual clock advances authored delays. Reduced motion removes the
    // browser's visual tween, so visibility changes exactly at the due time.
    await page.clock.install({ time: new Date("2026-12-03T09:00:00Z") });
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await page.route("**/timed-animation-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/timed-animation-harness");
  await page.evaluate(async motion => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-03";
    const deck = {
      infoSlides: [
        { id: "cue", title: "Team cues", layout: "text", body: "Press Cover Hold" },
        { id: "next", title: "Discussion", layout: "text", body: "Next slide" },
      ],
      textFieldStyles: { cue: { "info.body": { motion } } },
      slideOrder: ["cover", "cue", "next", "overview"],
    };
    if (motion) localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: deck } }));
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "timing-test",
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
      isEditableTarget: el => Boolean(el.closest("input, textarea, select, [contenteditable=true]")),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team", { slideId: "cue" });
  }, motion);
  await expect(page.locator("[data-presentation-stage] .presentation-info-body")).toBeVisible();
  if (clock) await page.clock.pauseAt(new Date("2026-12-03T09:05:00Z"));
}

const fragments = page => page.locator('[data-presentation-stage] .presentation-info-body [data-motion-fragment]');
const animationMenu = page => page.locator("[data-presentation-motion-menu] > summary");

test("custom seconds, start and delay follow selected words when reordered and reopened", async ({ page }) => {
  await open(page, [cue("press"), cue("cover"), cue("hold")], { clock: false });
  await animationMenu(page).click();
  const row = i => page.locator(`[data-motion-step="${i}"]`);
  const trigger = i => row(i).locator("[data-motion-trigger]");
  const duration = i => row(i).locator("[data-motion-step-duration]");
  const delay = i => row(i).locator("[data-motion-step-delay]");
  await expect(trigger(0)).toHaveValue("click");
  await trigger(0).selectOption({ label: "On slide open" });
  await trigger(1).selectOption({ label: "After previous" });
  await duration(1).fill("1,275");
  await duration(1).press("Enter");
  await delay(1).fill("0.35");
  await delay(1).press("Tab");
  await trigger(2).selectOption({ label: "With previous" });
  await row(1).locator("[data-motion-down]").click();
  await expect(row(2)).toContainText("Cover");
  await open(page, null, { clock: false });
  await animationMenu(page).click();
  await expect(trigger(0).locator("option:checked")).toHaveText("On slide open");
  await expect(trigger(1)).toHaveValue("with");
  await expect(trigger(2)).toHaveValue("after");
  await expect(row(2)).toContainText("Cover");
  await expect(duration(2)).toHaveValue("1.275");
  await expect(delay(2)).toHaveValue("0.35");
  await delay(2).fill("0");
  await delay(2).press("Enter");
  await trigger(2).selectOption("click");
  await duration(2).fill("99");
  await duration(2).press("Enter");
  await expect(duration(2)).toHaveValue("1.275");
  await duration(2).fill("0.9");
  await duration(2).press("Escape");
  await expect(duration(2)).toHaveValue("1.275");
  const saved = await page.evaluate(() => window.controller.getDeckForDate().textFieldStyles.cue["info.body"].motion);
  expect(saved[2]).toMatchObject({ range: { start: 6, end: 11 }, duration: 1275 });
  expect(saved[2]).not.toHaveProperty("delay");
  expect(saved[2]).not.toHaveProperty("trigger");
});
const start = page => page.locator("[data-presentation-start]").click();
const preview = async page => {
  await page.locator("[data-presentation-motion-menu] > summary").click();
  await page.locator("[data-motion-preview]").click();
};

async function visibleWords(page) {
  return fragments(page).evaluateAll(nodes => nodes
    .filter(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    .map(el => el.textContent));
}

async function checkAt(page, elapsed, expected) {
  if (elapsed) await page.clock.runFor(elapsed);
  expect(await visibleWords(page)).toEqual(expected);
}

test("slide entry and click delays honor the start and finish of the preceding text animation", async ({ page }) => {
  await open(page, [
    cue("press", { trigger: "after", delay: 400 }),
    cue("cover", { trigger: "with", delay: 200 }),
    cue("hold", { trigger: "after", delay: 300 }),
    cue("press", { trigger: "click", delay: 200, effect: "fade-out" }),
  ]);
  await start(page);
  await expect(fragments(page)).toHaveCount(3);
  await checkAt(page, 399, []);
  await checkAt(page, 1, ["Press"]);
  await checkAt(page, 100, ["Press"]);
  await page.evaluate(() => window.controller.render());
  await checkAt(page, 99, ["Press"]);
  await checkAt(page, 1, ["Press", "Cover"]);
  await checkAt(page, 699, ["Press", "Cover"]);
  await checkAt(page, 1, ["Press", "Cover", "Hold"]);
  await checkAt(page, 3000, ["Press", "Cover", "Hold"]);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 199, ["Press", "Cover", "Hold"]);
  await checkAt(page, 1, ["Cover", "Hold"]);
  await checkAt(page, 3000, ["Cover", "Hold"]);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.presentation-slide[data-presentation-slide-id="next"]')).toBeVisible();
});

test("one back action rewinds a click group and a second click while waiting completes only that group", async ({ page }) => {
  await open(page, [
    cue("press"),
    cue("cover", { trigger: "after", delay: 600 }),
    cue("hold"),
  ]);
  await start(page);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 200, ["Press"]);
  await page.keyboard.press("ArrowLeft");
  await checkAt(page, 1200, []);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 100, ["Press"]);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 0, ["Press", "Cover"]);
  await checkAt(page, 1500, ["Press", "Cover"]);
  await page.keyboard.press("ArrowLeft");
  await checkAt(page, 1200, []);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 1000, ["Press", "Cover"]);
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 0, ["Press", "Cover", "Hold"]);
});

test("leaving a slide or stopping preview cancels its pending timer before replay", async ({ page }) => {
  await open(page, [
    cue("press", { trigger: "with", delay: 1000 }),
    cue("cover"),
  ]);
  await preview(page);
  await checkAt(page, 650, []);
  await page.locator("[data-motion-stop]").click();
  await expect(fragments(page)).toHaveCount(0);
  await preview(page);
  await checkAt(page, 700, []);
  await checkAt(page, 300, ["Press"]);
  await page.locator("[data-motion-next]").click();
  await checkAt(page, 0, ["Press", "Cover"]);
  await page.locator("[data-motion-stop]").click();
  await start(page);
  await checkAt(page, 650, []);
  await page.keyboard.press("Home");
  await expect(page.locator(".presentation-slide-cover")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await checkAt(page, 700, []);
  await checkAt(page, 300, ["Press"]);
  await page.keyboard.press("Escape");
  await expect(fragments(page)).toHaveCount(0);
  await start(page);
  await checkAt(page, 500, []);
  await page.evaluate(() => window.controller.close());
  await page.clock.runFor(2000);
  await expect(page.locator("[data-presentation-stage]")).toHaveCount(0);
});

test("with previous runs concurrent browser animations with independent durations", async ({ page }) => {
  await open(page, [
    cue("press", { duration: 3500 }),
    cue("cover", { duration: 2100, trigger: "with" }),
    cue("hold"),
  ], { clock: false });
  await start(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => fragments(page).evaluateAll(nodes => nodes.flatMap(el =>
    el.getAnimations().filter(anim => anim.playState === "running").map(anim => anim.effect.getTiming().duration)
  ))).toEqual([3500, 2100]);
});

test("audience keyboard advances a timed group on both screens, then both wait for the next click", async ({ page }) => {
  await open(page, [
    cue("press", { duration: 150 }),
    cue("cover", { trigger: "after", duration: 150, delay: 250 }),
    cue("hold", { duration: 150 }),
  ], { clock: false });
  await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator('[data-mode="display"]').click();
  const audience = await created;
  await expect(page.locator("[data-display-status]")).toHaveText("Audience connected");
  await expect(fragments(audience)).toHaveCount(3);
  await audience.keyboard.press("Space");
  for (const view of [page, audience]) await expect.poll(() => visibleWords(view)).toEqual(["Press", "Cover"]);
  await page.locator("[data-presentation-prev]").click();
  for (const view of [page, audience]) await expect.poll(() => visibleWords(view)).toEqual([]);
  await page.locator("[data-presentation-next]").click();
  for (const view of [page, audience]) await expect.poll(() => visibleWords(view)).toEqual(["Press", "Cover"]);
  await audience.keyboard.press("Space");
  for (const view of [page, audience]) await expect.poll(() => visibleWords(view)).toEqual(["Press", "Cover", "Hold"]);
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect.poll(() => audience.isClosed()).toBe(true);
});
