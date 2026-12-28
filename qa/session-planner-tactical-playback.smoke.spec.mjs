import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-05-19";
const modalSelector = ".session-tacticalboard-modal";
const markerSelector = '[data-session-tactical-element-id="player"]';

async function bootBoard(page, { timedPass = false, training = false, gridLabel = "Training area", legacy = false, pitchMode = "full-wide", frameCount = 2 } = {}) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const elements = [
    { id: "player", type: "blue-player", x: 20, y: 40, playerNumber: "9" },
    { id: "ball", type: "ball", x: 25, y: 50 },
    { id: "opponent", type: "red-player", x: 75, y: 45, playerNumber: "4" },
  ];
  if (training) {
    elements.push(
      { id: "grid", type: "dashed-zone", label: gridLabel, x: 18, y: 25, x2: 78, y2: 72 },
      { id: "goal", type: "big-goal", x: 50, y: 25 },
      { id: "small", type: "mini-goal", x: 35, y: 25 },
      { id: "cue", type: "arrow", x: 46, y: 66, x2: 62, y2: 41 },
      { id: "post", type: "pole", x: 27.5, y: 47.5 }
    );
  }
  const block = {
    id: "qa-animation", label: "Block 1", title: "Passing sequence", minutes: 15,
    objective: "Move into space", diagram: "empty", tacticalPitchMode: pitchMode,
    tacticalElements: elements,
    ...(legacy ? {} : {
      tacticalActiveFrameId: "frame-one",
      tacticalFrames: Array.from({ length: frameCount }, (_, index) => ({
        id: index === 0 ? "frame-one" : index === 1 ? "frame-two" : `frame-${index + 1}`,
        label: `Frame ${index + 1}`,
        elements: elements.map((item, i) => training && i >= 3 ? item : ({ ...item, x: item.x + (index ? 15 : 0), y: item.y + (index ? 15 : 0) })),
      })),
    }),
  };
  if (timedPass) {
    const [first, last] = block.tacticalFrames;
    first.elements.push(
      { id: "pass1", type: "pass", x: 25, y: 44, x2: 40, y2: 59 },
      { id: "manual", type: "pass", x: 50, y: 60, x2: 70, y2: 65 }
    );
    first.timing = { nextFrameId: last.id, durationMs: 1000, flights: [
      { ballId: "ball", passId: "pass1", fromId: "player", toId: "opponent", releaseMs: 200, arrivalMs: 700 },
    ] };
  }
  if (training) {
    const [first, last] = block.tacticalFrames;
    const via = structuredClone(first);
    via.id = "around-post";
    Object.assign(via.elements[0], { x: 21, y: 53 });
    Object.assign(via.elements[1], { x: 32, y: 53 });
    block.tacticalFrames = [first, via, last];
    frameCount = 3;
  }
  await page.addInitScript(({ key, date, block }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: `session-${date}`, date, title: "QA Training", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { key, date, block });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-tacticalboard]").click();
  const modal = page.locator(modalSelector);
  await expect(modal).toBeVisible();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(legacy ? 1 : frameCount);
  return { modal, errors };
}

async function storage(page) { return page.evaluate((key) => localStorage.getItem(key), key); }
async function savedBlock(page) { return JSON.parse(await storage(page)).sessions[date].blocks[0]; }
async function seek(modal, fraction) {
  await modal.locator("[data-session-tactical-playhead]").evaluate((slider, value) => {
    slider.value = String(value);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }, fraction);
}
async function percentage(marker, axis = "left") {
  return marker.evaluate((element, axis) => {
    const rect = element.parentElement.getBoundingClientRect();
    const marker = element.getBoundingClientRect();
    return axis === "left" ? (marker.x + marker.width / 2 - rect.x) / rect.width * 100
      : (marker.y + marker.height / 2 - rect.y) / rect.height * 100;
  }, axis);
}

test("frames and playback are read-only; players and ball interpolate at the pitch scale", async ({ page }) => {
  const { modal, errors } = await bootBoard(page);
  const before = await storage(page);
  await modal.locator('[data-session-tactical-frame="frame-two"]').click();
  expect(await storage(page)).toBe(before);
  await expect(modal.locator(`.session-visual-board-editor ${markerSelector}`)).toHaveCSS("left", /.+/);
  await modal.locator(`.session-visual-board-editor ${markerSelector}`).click();
  await seek(modal, 0.5);
  const preview = modal.locator(".session-tactical-playback-surface");
  await expect(preview).toBeVisible();
  expect(await percentage(preview.locator(markerSelector))).toBeCloseTo(27.5, 1);
  expect(await percentage(preview.locator('[data-session-tactical-element-id="ball"]'))).toBeCloseTo(32.5, 1);
  expect(await percentage(preview.locator(markerSelector), "top")).toBeCloseTo(47.5, 1);
  await page.keyboard.press("Delete");
  expect(await storage(page)).toBe(before);
  await modal.locator('[data-session-tactical-playback="stop"]').click();
  await expect(preview).toHaveCount(0);
  expect(await percentage(modal.locator(`.session-visual-board-editor ${markerSelector}`))).toBeCloseTo(35, 1);
  await modal.locator('[data-session-tactical-playback-speed]').selectOption("2");
  await modal.locator('[data-session-tactical-playback="play"]').click();
  await expect(modal.locator('[data-session-tactical-playback="play"]')).toHaveAttribute("aria-label", "Pause");
  await expect(modal.locator('[data-session-tactical-playback="play"]')).toHaveAttribute("aria-label", "Play");
  await expect(modal.locator("[data-session-tactical-playback-status]")).toHaveText("Frame 2 / 2");
  expect(await storage(page)).toBe(before);
  await modal.locator('[data-session-close-tacticalboard]').click();
  expect(await storage(page)).toBe(before);
  expect(errors).toEqual([]);
});

test("next frame copies objects; edits, undo, and reload preserve each frame independently", async ({ page }) => {
  const { modal, errors } = await bootBoard(page, { legacy: true });
  const before = await storage(page);
  await expect(modal.getByRole("button", { name: "Play", exact: true })).toBeDisabled();
  expect((await savedBlock(page)).tacticalFrames || []).toHaveLength(0);
  await modal.locator("[data-session-add-tactical-frame]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(2);
  expect(await storage(page)).not.toBe(before);
  const player = modal.locator(`.session-visual-board-editor ${markerSelector}`);
  await player.click();
  await player.press("ArrowRight");
  await expect.poll(async () => (await savedBlock(page)).tacticalElements[0].x).toBeGreaterThan(20);
  const changed = await savedBlock(page);
  expect(changed.tacticalFrames[0].elements[0].x).toBe(20);
  expect(changed.tacticalFrames[1].elements[0].x).toBeGreaterThan(20);
  await modal.locator('[data-session-undo-board="tactical"]').click();
  await expect.poll(async () => (await savedBlock(page)).tacticalElements[0].x).toBe(20);
  await modal.locator('[data-session-redo-board="tactical"]').click();
  await expect.poll(async () => (await savedBlock(page)).tacticalElements[0].x).toBe(changed.tacticalElements[0].x);
  await modal.locator("[data-session-tactical-frame]").first().click();
  const saved = await storage(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-session-open-tacticalboard]")).toBeVisible();
  expect(await storage(page)).toBe(saved);
  await page.locator("[data-session-open-tacticalboard]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(2);
  expect(errors).toEqual([]);
});

for (const viewport of [{ width: 1470, height: 649 }, { width: 390, height: 844 }]) {
  test(`playback controls fit and the pitch keeps its ratio at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const { modal, errors } = await bootBoard(page, { pitchMode: "full" });
    for (const button of await modal.locator(".session-tactical-playback button").all()) {
      const bounds = await button.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    }
    const editor = modal.locator(".session-visual-board-editor .session-visual-board-surface");
    const before = await editor.boundingBox();
    await seek(modal, 0.5);
    const after = await modal.locator(".session-tactical-playback-surface .session-visual-board-surface").boundingBox();
    expect(after.width / after.height).toBeCloseTo(before.width / before.height, 2);
    const stage = await modal.locator("[data-session-tactical-canvas-wrap]").boundingBox();
    expect(after.width).toBeLessThanOrEqual(stage.width);
    expect(after.height).toBeLessThanOrEqual(stage.height);
    expect(after.y).toBeGreaterThanOrEqual(stage.y - 1);
    expect(after.y + after.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
    await page.screenshot({ path: testInfo.outputPath(`playback-${viewport.width}.png`) });
    expect(errors).toEqual([]);
  });
}

test("reduced motion steps between frames without losing positions", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { modal } = await bootBoard(page);
  await seek(modal, 0.5);
  const marker = modal.locator(`.session-tactical-playback-surface ${markerSelector}`);
  expect(await percentage(marker)).toBeCloseTo(20, 1);
  await seek(modal, 1);
  expect(await percentage(marker)).toBeCloseTo(35, 1);
});

test("pause, loop, restart, and keyboard controls do not save or edit selected objects", async ({ page }) => {
  const { modal, errors } = await bootBoard(page);
  await modal.locator(`.session-visual-board-editor ${markerSelector}`).click();
  const before = await storage(page);
  await modal.locator('[data-session-tactical-playback="loop"]').click();
  await modal.locator('[data-session-tactical-playback-speed]').selectOption("2");
  const play = modal.locator('[data-session-tactical-playback="play"]');
  await play.click();
  // Observe the brief end hold on animation frames, not Playwright's slower retry cadence.
  for (const label of ["Frame 2 / 2", "Frame 1 / 2"]) {
    await page.waitForFunction((label) => document.querySelector("[data-session-tactical-playback-status]")?.textContent === label, label);
  }
  await expect(play).toHaveAttribute("aria-label", "Pause");
  await play.click();
  const position = await percentage(modal.locator(`.session-tactical-playback-surface ${markerSelector}`));
  await page.waitForTimeout(150);
  expect(await percentage(modal.locator(`.session-tactical-playback-surface ${markerSelector}`))).toBeCloseTo(position, 2);
  await modal.locator('[data-session-tactical-playback="restart"]').click();
  expect(await percentage(modal.locator(`.session-tactical-playback-surface ${markerSelector}`))).toBeCloseTo(20, 1);
  await page.keyboard.press("Backspace");
  expect(await storage(page)).toBe(before);
  await page.keyboard.press("Escape");
  await expect(modal.locator(".session-tactical-playback-surface")).toHaveCount(0);
  await expect(modal).toBeVisible();
  expect(await storage(page)).toBe(before);
  expect(errors).toEqual([]);
});

for (const pitchMode of ["attacking-half", "defending-half", "goalkeeper"]) {
  test(`animation keeps the ${pitchMode} pitch and normalized coordinates`, async ({ page }) => {
    const { modal } = await bootBoard(page, { pitchMode });
    const pitch = await modal.locator(".session-visual-board-editor .session-visual-board-surface").boundingBox();
    await seek(modal, 0.5);
    const preview = modal.locator(".session-tactical-playback-surface");
    await expect(preview.locator(`.session-visual-board-mode-${pitchMode}`)).toBeVisible();
    const rect = await preview.locator(".session-visual-board-surface").boundingBox();
    expect(rect.width / rect.height).toBeCloseTo(pitch.width / pitch.height, 2);
    expect(await percentage(preview.locator(markerSelector))).toBeCloseTo(27.5, 1);
    expect(await percentage(preview.locator(markerSelector), "top")).toBeCloseTo(47.5, 1);
  });
}

test("deleting a frame requires confirmation and preserves the remaining board", async ({ page }) => {
  const { modal } = await bootBoard(page);
  await modal.locator('[data-session-tactical-frame="frame-two"]').click();
  await modal.locator("[data-session-delete-tactical-frame]").click();
  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog).toBeVisible();
  expect((await savedBlock(page)).tacticalFrames).toHaveLength(2);
  await dialog.locator("[data-platform-confirm-ok]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(1);
  expect((await savedBlock(page)).tacticalFrames[0].elements[0].x).toBe(20);
  await expect(modal.locator("[data-session-delete-tactical-frame]")).toBeDisabled();
});

test("Cmd-click marks only requested frames, confirms once and undoes the batch together", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { modal, errors } = await bootBoard(page, { frameCount: 13, pitchMode: "attacking-half" });
  const original = await savedBlock(page);
  const frames = modal.locator("[data-session-tactical-frame]");
  const remove = modal.locator("[data-session-delete-tactical-frame]");
  const mark = n => frames.nth(n - 1).click({ modifiers: ["Meta"] });
  await frames.nth(1).click();
  const canvas = modal.locator(".session-visual-board-editor");
  const before = await canvas.boundingBox();
  for (const n of [9, 3, 6, 9, 12]) await mark(n);
  await expect(modal.locator('[data-session-tactical-frame][aria-pressed="true"]')).toHaveText(["3", "6", "12"]);
  await expect(frames.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(remove).toHaveAccessibleName("Delete 3 selected frames");
  expect(await canvas.boundingBox()).toEqual(before);
  await modal.locator(".session-tactical-playback").screenshot({ path: testInfo.outputPath("frame-marks.png") });
  await remove.click();
  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog).toContainText("Remove frames 3, 6, 12");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await savedBlock(page)).toEqual(original);
  await expect(remove).toHaveAttribute("data-frame-count", "3");
  await remove.click();
  await dialog.locator("[data-platform-confirm-ok]").click();
  await expect(frames).toHaveCount(10);
  const remaining = original.tacticalFrames.filter((_, i) => ![3, 6, 12].includes(i + 1));
  const changed = await savedBlock(page);
  expect(changed.tacticalFrames).toEqual(remaining);
  expect(changed.tacticalActiveFrameId).toBe("frame-two");
  expect(changed.tacticalElements).toEqual(remaining[1].elements);
  await expect(remove).toHaveAccessibleName("Delete frame");
  await modal.locator('[data-session-undo-board="tactical"]').click();
  await expect(frames).toHaveCount(13);
  expect((await savedBlock(page)).tacticalFrames).toEqual(original.tacticalFrames);
  await modal.locator('[data-session-redo-board="tactical"]').click();
  await expect(frames).toHaveCount(10);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  await expect(frames).toHaveCount(10);
  expect((await savedBlock(page)).tacticalFrames).toEqual(remaining);
  expect(errors).toEqual([]);
});

async function frameCenter(frames, number) {
  const { x, y, width, height } = await frames.nth(number - 1).boundingBox();
  return [x + width / 2, y + height / 2];
}

test("Cmd-drag sweeps skipped frames and preserves earlier marks through reversal, delete and undo", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { modal, errors } = await bootBoard(page, { frameCount: 13 });
  const frames = modal.locator("[data-session-tactical-frame]");
  const marked = modal.locator(".session-tacticalboard-frame.is-marked");
  const original = await savedBlock(page);
  await frames.nth(1).click();
  await frames.first().click({ modifiers: ["Meta"] });
  await frames.nth(5).click({ modifiers: ["Meta"] });
  await page.keyboard.down("Meta");
  await page.mouse.move(...await frameCenter(frames, 4));
  await page.mouse.down();
  await page.mouse.move(...await frameCenter(frames, 8));
  await expect(marked).toHaveText(["1", "4", "5", "6", "7", "8"]);
  await page.mouse.move(...await frameCenter(frames, 3), { steps: 10 });
  await page.mouse.move(...await frameCenter(frames, 4));
  await page.keyboard.up("Meta");
  await page.mouse.up();
  await expect(marked).toHaveText(["1", "3", "4", "5", "6", "7", "8"]);
  await expect(frames.nth(1)).toHaveAttribute("aria-current", "step");
  expect(await savedBlock(page)).toEqual(original);
  await modal.getByRole("button", { name: "Delete 7 selected frames" }).click();
  await expect(page.locator(".platform-confirm-dialog")).toContainText("Remove frames 1, 3, 4, 5, 6, 7, 8");
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(frames).toHaveCount(6);
  expect((await savedBlock(page)).tacticalFrames).toEqual([original.tacticalFrames[1], ...original.tacticalFrames.slice(8)]);
  await modal.locator('[data-session-undo-board="tactical"]').click();
  await expect(frames).toHaveCount(13);
  expect((await savedBlock(page)).tacticalFrames).toEqual(original.tacticalFrames);
  expect(errors).toEqual([]);
});

test("Cmd-drag scrolls a long strip at the edge and stops when released", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  const { modal, errors } = await bootBoard(page, { frameCount: 24 });
  const strip = modal.locator(".session-tactical-playback-frames");
  const frames = strip.locator("[data-session-tactical-frame]");
  const { x, y, width, height } = await strip.boundingBox();
  await expect(frames.last()).not.toBeInViewport();
  await page.keyboard.down("Meta");
  await page.mouse.move(...await frameCenter(frames, 3));
  await page.mouse.down();
  await page.mouse.move(x + width - 2, y + height / 2);
  await expect(strip.locator(".is-marked")).toHaveCount(22);
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(frames.last()).toBeInViewport();
  await expect(modal.locator("[data-session-delete-tactical-frame]")).toHaveAttribute("data-frame-count", "22");
  await frames.last().click({ modifiers: ["Meta"] });
  await expect(strip.locator(".is-marked")).toHaveCount(21);
  await frames.last().click();
  await expect(strip.locator(".is-marked")).toHaveCount(0);
  await expect(frames.last()).toHaveAttribute("aria-current", "step");
  expect(errors).toEqual([]);
});

test("selection clears on navigation and cannot delete every frame", async ({ page }) => {
  const { modal } = await bootBoard(page, { frameCount: 3 });
  const frames = modal.locator("[data-session-tactical-frame]");
  const remove = modal.locator("[data-session-delete-tactical-frame]");
  const toggle = i => frames.nth(i).click({ modifiers: ["ControlOrMeta"] });
  // macOS reserves physical Ctrl-click for the context menu. Check the Windows click event too.
  await frames.nth(2).dispatchEvent("click", { ctrlKey: true });
  await expect(remove).toHaveAccessibleName("Delete 1 selected frame");
  await frames.first().click();
  await expect(remove).toHaveAccessibleName("Delete frame");
  await toggle(0);
  await expect(remove).toHaveAccessibleName("Delete 1 selected frame");
  await modal.getByLabel("Go to frame", { exact: true }).selectOption("frame-two");
  await expect(remove).toHaveAccessibleName("Delete frame");
  await toggle(0);
  await toggle(1);
  await toggle(2);
  await expect(remove).toBeDisabled();
  await toggle(2);
  await remove.click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(frames).toHaveCount(1);
  await expect(remove).toBeDisabled();
  await expect(frames.first()).toHaveAccessibleName("Frame 1");
  expect((await savedBlock(page)).tacticalActiveFrameId).toBe("frame-3");
});

test("background renders retain playback while changed board content stops it without saving", async ({ page }) => {
  const { modal } = await bootBoard(page);
  await seek(modal, 0.5);
  await modal.locator(".session-tactical-playback-surface").evaluate((element) => { element.dataset.qaRetained = "yes"; });
  const before = await storage(page);
  await page.evaluate(async () => {
    const runtime = await import("/src/modules/session-planner/session-planner-runtime-accessors.mjs");
    runtime.renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  });
  await expect(modal.locator(".session-tactical-playback-surface")).toHaveAttribute("data-qa-retained", "yes");
  expect(await percentage(modal.locator(`.session-tactical-playback-surface ${markerSelector}`))).toBeCloseTo(27.5, 1);
  expect(await storage(page)).toBe(before);
  await page.evaluate(async () => {
    const runtime = await import("/src/modules/session-planner/session-planner-runtime-accessors.mjs");
    runtime.getSessionPlannerSelectedBlock().tacticalElements[0].x = 30;
    runtime.getSessionPlannerSelectedBlock().tacticalFrames[0].elements[0].x = 30;
    runtime.renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  });
  await expect(modal.locator(".session-tactical-playback-surface")).toHaveCount(0);
  expect(await percentage(modal.locator(`.session-visual-board-editor ${markerSelector}`))).toBeCloseTo(30, 1);
  expect(await storage(page)).toBe(before);
});

test("appearing and disappearing objects change only at frame boundaries", async ({ page }) => {
  const { modal } = await bootBoard(page);
  await page.evaluate(async () => {
    const runtime = await import("/src/modules/session-planner/session-planner-runtime-accessors.mjs");
    const block = runtime.getSessionPlannerSelectedBlock();
    block.tacticalFrames[1].elements = block.tacticalFrames[1].elements.filter((item) => item.id !== "opponent");
    block.tacticalFrames[1].elements.push({ id: "new-player", type: "neutral-player", x: 10, y: 10 });
    runtime.renderSessionPlannerWorkspace();
  });
  await seek(modal, 0.5);
  const preview = modal.locator(".session-tactical-playback-surface");
  await expect(preview.locator('[data-session-tactical-element-id="opponent"]')).toHaveCount(1);
  await expect(preview.locator('[data-session-tactical-element-id="new-player"]')).toHaveCount(0);
  await seek(modal, 1);
  await expect(preview.locator('[data-session-tactical-element-id="opponent"]')).toHaveCount(0);
  await expect(preview.locator('[data-session-tactical-element-id="new-player"]')).toHaveCount(1);
});


test("reset animation confirms, keeps frame one, supports undo/redo and survives reload", async ({ page }, testInfo) => {
  const { modal, errors } = await bootBoard(page, { frameCount: 14 });
  await page.screenshot({ path: testInfo.outputPath("reset-animation-14-frames.png") });
  const original = await savedBlock(page);
  await modal.locator("[data-session-tactical-frame]").last().click();
  const reset = modal.getByRole("button", { name: "Reset animation", exact: true });
  await reset.click();
  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog).toContainText("Keep frame 1 and its setup. Delete the other 13 frames?");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await savedBlock(page)).toEqual(original);
  await seek(modal, 0.5);
  await reset.click();
  await expect(modal.locator(".session-tactical-playback-surface")).toHaveCount(0);
  await dialog.locator("[data-platform-confirm-ok]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(1);
  const changed = await savedBlock(page);
  expect(changed.tacticalFrames).toEqual([original.tacticalFrames[0]]);
  expect(changed.tacticalElements).toEqual(original.tacticalFrames[0].elements);
  expect(changed.tacticalActiveFrameId).toBe("frame-one");
  expect(changed.title).toBe(original.title);
  expect(changed.objective).toBe(original.objective);
  await expect(reset).toBeDisabled();
  await modal.locator('[data-session-undo-board="tactical"]').click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(14);
  expect((await savedBlock(page)).tacticalFrames).toEqual(original.tacticalFrames);
  await modal.locator('[data-session-redo-board="tactical"]').click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(1);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(1);
  expect((await savedBlock(page)).tacticalFrames).toEqual([original.tacticalFrames[0]]);
  await modal.locator("[data-session-add-tactical-frame]").click();
  await expect(modal.locator("[data-session-tactical-frame]")).toHaveCount(2);
  expect((await savedBlock(page)).tacticalFrames[1].elements).toEqual(original.tacticalFrames[0].elements);
  expect(errors).toEqual([]);
});

for (const [width, height, pitchMode] of [
  [1280, 720, "attacking-half"], [1470, 649, "full"], [900, 800, "defending-half"], [390, 844, "attacking-half"],
]) {
  test(`Training label keeps the standard ${pitchMode} editor at ${width}px`, async ({ page, browser, baseURL }) => {
    const reference = await browser.newPage({ baseURL, viewport: { width, height } });
    await page.setViewportSize({ width, height });
    const standard = await bootBoard(reference, { training: true, pitchMode, gridLabel: "" });
    const { modal, errors } = await bootBoard(page, { training: true, pitchMode });
    const geometry = (dialog) => dialog.locator(".session-visual-board-editor").evaluate(board =>
      [board, ...board.querySelectorAll(".session-visual-board-surface, .session-tactical-marker")].map(el => {
        const { width, height, x, y } = el.getBoundingClientRect();
        return { width, height, x, y, color: getComputedStyle(el).backgroundColor };
      }));
    const before = await storage(page);
    const expected = await geometry(standard.modal);
    expect(expected[0].width).toBeGreaterThan(150);
    await expect.poll(() => geometry(modal)).toEqual(expected);
    await seek(modal, .5);
    await modal.locator('[data-session-tactical-playback="stop"]').click();
    await expect.poll(() => geometry(modal)).toEqual(expected);
    expect(await storage(page)).toBe(before);
    expect([...standard.errors, ...errors]).toEqual([]);
    await reference.close();
  });
}

test("goals keep their native sizes and players do not slide through poles", async ({ page }) => {
  const { modal, errors } = await bootBoard(page, { pitchMode: "attacking-half", training: true });
  const editor = modal.locator(".session-visual-board-editor");
  for (const width of [1460, 1180]) {
    await page.setViewportSize({ width, height: 920 });
    const sizes = await editor.evaluate((board) => {
      const pitch = board.querySelector(".session-tactical-html-layer").getBoundingClientRect();
      return ["big-goal", "mini-goal"].map((type) =>
        board.querySelector(".session-tactical-" + type).getBoundingClientRect().width /
          (type === "big-goal" ? pitch.width * 1.415 / 65 : parseFloat(getComputedStyle(document.documentElement).fontSize)));
    });
    expect(sizes[0]).toBeCloseTo(7.32, 2);
    expect(sizes[1]).toBeCloseTo(2.25, 2);
  }
  await expect(editor.locator(".session-pitch-box-top")).toBeVisible();
  const preview = modal.locator(".session-tactical-playback-surface");
  for (const [fraction, left, top] of [[.25, 20.5, 46.5], [.5, 21, 53], [.75, 28, 54]]) {
    await seek(modal, fraction);
    const player = preview.locator(markerSelector);
    await expect(player).toHaveCSS("opacity", "1");
    await expect(preview.locator(".session-tactical-ball")).toHaveCSS("opacity", "1");
    await expect(preview.locator(".session-tactical-mini-goal svg")).toBeVisible();
    await expect(preview.locator(".session-tactical-arrow")).toBeVisible();
    expect(await percentage(player)).toBeCloseTo(left, 1);
    expect(await percentage(player, "top")).toBeCloseTo(top, 1);
    const p = await player.boundingBox();
    const pole = await preview.locator(".session-tactical-pole").boundingBox();
    expect(p.x + p.width < pole.x || p.y > pole.y + pole.height).toBe(true);
  }
  await seek(modal, 1);
  expect(await percentage(preview.locator(markerSelector))).toBeCloseTo(35, 1);
  expect(errors).toEqual([]);
});

test("only the linked pass arrow appears between release and reception, including on reverse seek", async ({ page }) => {
  const { modal, errors } = await bootBoard(page, { timedPass: true });
  const before = await storage(page);
  const preview = modal.locator(".session-tactical-playback-surface");
  const pass = preview.locator('.session-tactical-pass[data-session-tactical-element-id="pass1"]');
  const manual = preview.locator('.session-tactical-pass[data-session-tactical-element-id="manual"]');
  for (const fraction of [0, 0.199, 0.2, 0.5, 0.699, 0.7, 0.9, 0.25, 0]) {
    await seek(modal, fraction);
    await expect(pass).toHaveCSS("visibility", fraction >= 0.2 && fraction < 0.7 ? "visible" : "hidden");
    await expect(manual).toBeVisible();
    if (fraction === 0.5) {
      expect(await pass.evaluate(line => {
        const id = line.getAttribute("marker-end").slice(5, -1);
        return document.getElementById(id)?.ownerSVGElement === line.ownerSVGElement;
      })).toBe(true);
    }
  }
  await modal.locator('[data-session-tactical-playback="stop"]').click();
  await expect(modal.locator('.session-visual-board-editor .session-tactical-pass[data-session-tactical-element-id="pass1"]')).toBeVisible();
  expect(await storage(page)).toBe(before);
  expect(errors).toEqual([]);
});
