import { expect, test } from "@playwright/test";

async function openHarness(page) {
  await page.route("**/session-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/session-harness");
  await page.evaluate(async () => {
    const { createPresentationModeController, createPresentationModeRenderer } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-15";
    const players = Array.from({ length: 22 }, (_, i) => ({
      name: "Test Player " + (i + 1), id: "p" + i, countsInSquad: true, rosterType: "squad",
    }));
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "coach-a", getPlayerProfilesState: () => ({ players }),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => { if (!window.failSave) localStorage.setItem(key, JSON.stringify(value)); },
      isEditableTarget: node => Boolean(node.closest("input,textarea,select,[contenteditable=true]")),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team");
  });
}

async function addLayout(page, layout) {
  await page.locator(".presentation-new-slide-button").click();
  await page.locator('[data-category="football"]').click();
  await page.locator('[data-presentation-add-info="' + layout + '"]').click();
  await page.getByRole("button", { name: "Add slide" }).click();
}

test("New lineups and build-up append after the untouched Overview and play with private step notes", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await openHarness(page);
  const overview = page.locator(".presentation-slide-overview .presentation-slide-body");
  const openOverview = () => page.getByRole("button", { name: "Go to Overview", exact: true }).click();
  await openOverview();
  const before = await overview.innerHTML();
  await addLayout(page, "lineups");
  const boards = page.locator(".presentation-lineup-board");
  await expect(boards).toHaveCount(2);
  await expect(boards.first().locator("[data-lineup-slot]")).toHaveCount(11);
  await boards.first().locator('[data-lineup-slot="gk"]').click();
  await page.locator('[data-lineup-player="p0"]').click();
  await page.keyboard.press("Escape");
  await addLayout(page, "build-up");
  const scene = page.locator("[data-build-up]");
  await expect(scene).toHaveAttribute("data-build-up", "0");
  await expect(page.locator("[data-build-token]")).toHaveCount(23);
  await page.locator("[data-presentation-prev]").click();
  await page.locator("[data-presentation-start]").click();
  const check = page.locator(".presentation-session-check");
  await expect(check).toContainText("Blue 1/11 · Red 0/11");
  await expect(check).toContainText("3 steps");
  await check.getByLabel("Pitch color").selectOption("#173855");
  await check.getByLabel("Player names").uncheck();
  await check.getByLabel("Movement paths").uncheck();
  await check.locator('[data-mode="presenter"]').click();
  await expect(boards.first().locator(".presentation-lineup-board-name").first()).toBeHidden();
  const note = page.locator("[data-coach-note-input]");
  const next = page.locator("[data-presentation-next]");
  await note.fill("Private cue");
  await note.press("ArrowLeft");
  await page.evaluate(() => window.controller.render());
  await expect(note).toBeFocused();
  expect(await note.evaluate(el => el.selectionStart)).toBe(10);
  await next.click();
  await expect(note).toHaveValue("");
  await expect(page.locator("[data-coach-note-next]")).toHaveText("Rotate right");
  await expect(page.locator("[data-build-paths]")).toBeHidden();
  await note.fill("Check the 6");
  await next.click();
  await expect(scene).toHaveAttribute("data-build-up", "1");
  await note.fill("Watch the rotations");
  const toggle = page.locator("[data-session-switch]");
  await toggle.click();
  await expect(note).toHaveCount(0);
  await expect(scene).toHaveAttribute("data-build-up", "1");
  expect(await page.evaluate(() => JSON.stringify(localStorage) + document.body.innerHTML)).not.toContain("Watch the rotations");
  await page.locator("[data-build-pitch]").click({ position: { x: 10, y: 10 } });
  await expect(scene).toHaveAttribute("data-build-up", "2");
  await expect(next).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await toggle.click();
  await expect(note).toHaveValue("Watch the rotations");
  await page.locator("[data-session-replay]").click();
  await expect(note).toHaveValue("Check the 6");
  await page.locator("[data-presentation-prev]").click();
  await expect(note).toHaveValue("Private cue");
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await openOverview();
  expect(await overview.innerHTML()).toBe(before);
  expect(errors).toEqual([]);
});

test("Build-up saves only the edited step, supports undo, replay, reload and refused writes", async ({ page }) => {
  await openHarness(page);
  await addLayout(page, "build-up");
  const token = page.locator('[data-build-token="blue-1"]');
  const position = () => token.evaluate(el => [el.style.left, el.style.top]);
  const scene = page.locator("[data-build-up]");
  const original = await position();
  const box = await token.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + 20, { steps: 5 });
  await page.mouse.up();
  const moved = await position();
  expect(moved).not.toEqual(original);
  await page.locator("[data-presentation-undo]").click();
  expect(await position()).toEqual(original);
  await page.locator("[data-presentation-redo]").click();
  expect(await position()).toEqual(moved);
  await page.locator('[data-build-step="next"]').click();
  expect(await position()).toEqual(original);
  await page.locator('[data-build-step="next"]').click();
  await page.locator('[data-build-step="replay"]').click();
  expect(await position()).toEqual(moved);
  await openHarness(page);
  await page.locator("[data-presentation-goto]").last().click();
  expect(await position()).toEqual(moved);
  await token.press("ArrowRight");
  const nudged = await position();
  expect(nudged).not.toEqual(moved);
  await page.evaluate(() => { window.failSave = true; });
  await token.press("ArrowRight");
  await expect(page.getByRole("alert")).toContainText("Move not saved");
  expect(await position()).toEqual(nudged);
  await expect(scene).toHaveAttribute("data-build-up", "0");
});

test("Moving the active Build-up tab keeps its frame and uses the new slide order", async ({ page }) => {
  await openHarness(page);
  await addLayout(page, "build-up");
  await page.locator('[data-build-step="next"]').click();
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll("[data-presentation-slide-tab]")];
    const source = tabs.at(-1), target = tabs.at(-2);
    const init = { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: target.getBoundingClientRect().left + 2 };
    source.dispatchEvent(new DragEvent("dragstart", init));
    target.dispatchEvent(new DragEvent("dragover", init));
    target.dispatchEvent(new DragEvent("drop", init));
  });
  await expect(page.locator("[data-build-up]")).toHaveAttribute("data-build-up", "1");
  await expect(page.locator("[data-presentation-next]")).toBeEnabled();
  await page.locator("[data-presentation-next]").click();
  await expect(page.locator(".presentation-slide-overview")).toBeVisible();
});

test("Narrow screens keep the pitch, coach notes and replay controls accessible", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 756 });
  await openHarness(page);
  await addLayout(page, "build-up");
  await page.locator("[data-presentation-start]").click();
  await page.locator('[data-mode="presenter"]').click();
  await page.locator("[data-presentation-next]").click();
  await page.locator("[data-presentation-next]").click();
  for (const selector of ["[data-coach-note-input]", "[data-session-switch]", "[data-session-replay]",
    "[data-presentation-exit-fullscreen]", "[data-build-pitch]"]) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 0.99 });
  }
});
