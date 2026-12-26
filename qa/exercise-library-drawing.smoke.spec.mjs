import { expect, test } from "@playwright/test";

const libraryKey = "football-session-exercise-library-v1";
const plannerKey = "football-session-planner-v3";
const read = (page, key) => page.evaluate(key => localStorage.getItem(key), key);
const library = async page => JSON.parse(await read(page, libraryKey));
const frames = [30, 70].map((x, index) => ({
  id: `step-${index + 1}`, label: index ? "Receive" : "Move",
  elements: [{ id: "nine", type: "blue-player", x, y: 55, playerNumber: "9" }],
}));
const exercise = {
  id: "drill", title: "Move to receive", minutes: 15, focus: "Scan before receiving",
  tacticalPitchMode: "full-wide", tacticalElements: frames[0].elements,
  tacticalFrames: frames, tacticalActiveFrameId: frames[0].id,
};

test.use({ viewport: { width: 1470, height: 763 } });

async function openLibrary(page) {
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-library]").first().click();
}

async function boot(page, record = exercise) {
  await page.addInitScript(({ libraryKey, plannerKey, record }) => {
    if (localStorage.getItem(libraryKey)) return;
    const date = "2026-09-08";
    const block = { id: "a", label: "Block 1", title: "Current session exercise",
      tacticalElements: [{ id: "ball", type: "ball", x: 22, y: 35 }] };
    localStorage.setItem(libraryKey, JSON.stringify([record]));
    localStorage.setItem(plannerKey, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "test", date, title: "QA Training", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { libraryKey, plannerKey, record });
  await openLibrary(page);
  const originalPlan = await read(page, plannerKey);
  const edit = page.locator('[data-session-edit-library-exercise="drill"]');
  await edit.click();
  const dialog = page.locator("[data-session-library-edit-dialog]");
  const preview = dialog.locator("[data-session-library-edit-preview]");
  const board = page.locator(".session-library-board-host .session-tacticalboard-modal");
  const draw = () => dialog.locator("[data-session-edit-library-diagram]").click();
  const done = async () => {
    await board.locator("[data-session-close-tacticalboard]").click();
    await expect(board).toBeHidden();
    await expect(dialog).toBeVisible();
    expect(await read(page, plannerKey)).toBe(originalPlan);
  };
  return { dialog, preview, edit, board, draw, done, originalPlan };
}

async function addCone(board) {
  await board.locator('[data-session-tactical-tool="cone"]').click();
  await board.locator("[data-session-tactical-canvas]").dblclick();
  await expect(board.locator(".session-tactical-cone")).toBeVisible();
}

for (const [mode, minWidth] of [["full-wide", 800], ["attacking-half", 640], ["full", 340]]) {
  test(`larger pitch stays fully visible during library playback in ${mode}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1470, height: 753 });
    const { dialog, preview } = await boot(page, { ...exercise, tacticalPitchMode: mode });
    const still = preview.locator(".session-readonly-source > .session-visual-board");
    await expect(still).toBeInViewport({ ratio: .99 });
    const size = await still.boundingBox();
    expect(size.width).toBeGreaterThan(minWidth);
    expect(size.height).toBeGreaterThan(490);
    await page.screenshot({ path: testInfo.outputPath(`pitch-${mode}.png`) });
    await preview.locator("[data-session-tactical-playhead]").fill("0.5");
    const moving = preview.locator(".session-tactical-playback-surface > .session-visual-board");
    await expect(moving).toBeInViewport({ ratio: .99 });
    const playing = await moving.boundingBox();
    expect(playing.width).toBeCloseTo(size.width, 0);
    expect(playing.height).toBeCloseTo(size.height, 0);
    const save = dialog.locator("[data-session-save-library-edit]");
    await save.press("Tab");
    await expect(dialog.locator("[data-session-edit-library-diagram]")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(save).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}

test("library Edit saves text and the edited frame together and reopens after reload", async ({ page }, testInfo) => {
  const { dialog, preview, edit, board, draw, done, originalPlan } = await boot(page);
  const title = dialog.locator('[data-session-library-edit-field="title"]');
  await expect(preview.locator(".session-tactical-player")).toBeInViewport();
  await title.fill("Receive on the turn");
  await page.screenshot({ path: testInfo.outputPath("library-edit.png") });
  await draw();
  await expect(board.locator("[data-session-tactical-frame]")).toHaveCount(2);
  await board.locator('[data-session-tactical-frame="step-2"]').click();
  await addCone(board);
  await expect(board.locator(".session-tacticalboard-status-strip")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("library-drawing.png") });
  await done();
  await expect(title).toHaveValue("Receive on the turn");
  expect(await library(page)).toEqual([exercise]);
  await dialog.locator("[data-session-save-library-edit]").click();
  await expect(dialog).toBeHidden();
  await page.locator("[data-session-close-library]").click();
  await expect(page.locator(".session-builder-title-input")).toHaveValue("Current session exercise");
  await expect(page.locator(".session-media-preview .session-tactical-ball")).toBeVisible();
  await expect(page.locator(".session-media-preview .session-tactical-cone")).toHaveCount(0);
  expect(await read(page, plannerKey)).toBe(originalPlan);
  await openLibrary(page);
  await edit.click();
  await expect(title).toHaveValue("Receive on the turn");
  await draw();
  for (const [id, x, cones] of [["step-1", 30, 0], ["step-2", 70, 1]]) {
    await board.locator(`[data-session-tactical-frame="${id}"]`).click();
    await expect(board.locator(".session-tactical-player")).toHaveAttribute("style", new RegExp(`left: ${x}%`));
    await expect(board.locator(".session-tactical-cone")).toHaveCount(cones);
  }
  expect(await read(page, plannerKey)).toBe(originalPlan);
});

test("library frame multi-delete stays in the draft and can be undone in one click", async ({ page }) => {
  const steps = Array.from({ length: 5 }, (_, i) => ({ ...frames[i % 2], id: `step-${i + 1}` }));
  const record = { ...exercise, tacticalFrames: steps };
  const { board, draw, done, originalPlan, dialog } = await boot(page, record);
  await draw();
  const buttons = board.locator("[data-session-tactical-frame]");
  for (const i of [0, 2, 4]) await buttons.nth(i).click({ modifiers: ["Meta"] });
  await board.getByRole("button", { name: "Delete 3 selected frames" }).click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveAttribute("data-session-tactical-frame", "step-2");
  await expect(board.locator(".session-tactical-player")).toHaveAttribute("style", /left: 70%/);
  await board.locator('[data-session-undo-board="tactical"]').click();
  await expect(buttons).toHaveCount(5);
  await board.locator('[data-session-redo-board="tactical"]').click();
  await expect(buttons).toHaveCount(2);
  await done();
  expect(await library(page)).toEqual([record]);
  await dialog.locator("[data-session-save-library-edit]").click();
  await expect(dialog).toBeHidden();
  expect((await library(page))[0].tacticalFrames.map(f => f.id)).toEqual(["step-2", "step-4"]);
  expect(await read(page, plannerKey)).toBe(originalPlan);
});

test("library Cmd-drag selects backwards, preserves marked frames and resets on close", async ({ page }) => {
  const steps = Array.from({ length: 8 }, (_, i) => ({ ...frames[i % 2], id: `step-${i + 1}` }));
  const record = { ...exercise, tacticalFrames: steps };
  const { board, draw, originalPlan } = await boot(page, record);
  await draw();
  const buttons = board.locator("[data-session-tactical-frame]");
  await buttons.nth(6).click({ modifiers: ["Meta"] });
  const from = await buttons.nth(6).boundingBox();
  const to = await buttons.nth(2).boundingBox();
  await page.keyboard.down("Meta");
  await page.mouse.move(from.x + 12, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 12, to.y + 12);
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(board.locator(".session-tacticalboard-frame.is-marked")).toHaveText(["3", "4", "5", "6", "7"]);
  await board.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(board).toBeHidden();
  await draw();
  await expect(buttons).toHaveCount(8);
  await expect(board.locator(".session-tacticalboard-frame.is-marked")).toHaveCount(0);
  expect(await library(page)).toEqual([record]);
  expect(await read(page, plannerKey)).toBe(originalPlan);
});

test("a fast Cmd-drag includes frames crossed before a gap and cancels cleanly on blur", async ({ page }) => {
  const steps = Array.from({ length: 6 }, (_, i) => ({ ...frames[i % 2], id: `frame-${i}` }));
  const { board, draw } = await boot(page, { ...exercise, tacticalFrames: steps });
  await draw();
  const buttons = board.locator("[data-session-tactical-frame]");
  const marked = board.locator(".session-tacticalboard-frame.is-marked");
  await buttons.first().click({ modifiers: ["Meta"] });
  const from = await buttons.nth(2).boundingBox();
  const to = await buttons.nth(4).boundingBox();
  await page.keyboard.down("Meta");
  await page.mouse.move(from.x + 12, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width + 2, to.y + 12);
  await expect(marked).toHaveText(["1", "3", "4", "5"]);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(marked).toHaveText(["1"]);
  await expect(board.getByRole("button", { name: "Delete 1 selected frame" })).toBeEnabled();
});

test("Backspace after using drawing controls deletes only the selected draft object", async ({ page }) => {
  const { board, draw, done } = await boot(page);
  await draw();
  await board.locator('[data-session-tactical-frame="step-2"]').click();
  await addCone(board);
  await board.locator("[data-session-tactical-color]").focus();
  await page.keyboard.press("Backspace");
  await expect(board.locator(".session-tactical-cone")).toHaveCount(0);
  await expect(board.locator(".session-tactical-player")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(board.locator(".session-tactical-cone")).toHaveCount(1);
  await board.locator('[data-session-tactical-frame="step-1"]').click();
  await expect(board.locator(".session-tactical-cone")).toHaveCount(0);
  await done();
  expect(await library(page)).toEqual([exercise]);
});

test("drawing alone is a library change that can be discarded or saved", async ({ page }) => {
  const blank = { id: "drill", title: "Finishing" };
  const { dialog, preview, edit, board, draw, done, originalPlan } = await boot(page, blank);
  await draw();
  await addCone(board);
  await done();
  await expect(preview.locator(".session-tactical-cone")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await library(page)).toEqual([blank]);
  await edit.click();
  await draw();
  await expect(board.locator(".session-tactical-cone")).toHaveCount(0);
  await addCone(board);
  await done();
  await dialog.locator("[data-session-save-library-edit]").click();
  await expect(dialog).toBeHidden();
  expect(await library(page)).toMatchObject([{ ...blank, tacticalElements: [{ type: "cone" }] }]);
  expect(await read(page, plannerKey)).toBe(originalPlan);
});

test("Save as copy keeps the original diagram and the active session intact", async ({ page }) => {
  const { dialog, board, draw, done, originalPlan } = await boot(page);
  await draw();
  await board.locator("[data-session-tactical-pitch-mode]").selectOption("attacking-half");
  await addCone(board);
  await done();
  await dialog.locator("[data-session-save-library-edit-copy]").click();
  await expect(dialog).toBeHidden();
  const records = await library(page);
  expect(records).toHaveLength(2);
  expect(records.find(row => row.id === exercise.id)).toMatchObject(exercise);
  const copy = records.find(row => row.id !== exercise.id);
  expect(copy.tacticalPitchMode).toBe("attacking-half");
  expect(copy.tacticalFrames[0].elements).toContainEqual(expect.objectContaining({ type: "cone" }));
  expect(await read(page, plannerKey)).toBe(originalPlan);
});

test("measured drill supports playback, placement, undo and cancel while retaining text", async ({ page }, testInfo) => {
  const steps = frames.map((frame, i) => ({ ...frame, elements: [
    { type: "dashed-zone", label: "Training area", id: "grid", x: 35, x2: 65, y: 40, y2: 60 },
    { ...frame.elements[0], x: 40 + 5 * i },
  ] }));
  const drill = { ...exercise, tacticalFrames: steps, tacticalElements: steps[0].elements };
  const { dialog, preview, board, draw } = await boot(page, drill);
  await preview.locator('[data-session-tactical-playback="play"]').click();
  await expect(preview.locator("[data-session-tactical-playback-status]")).toHaveText("Frame 2 / 2");
  const focus = dialog.locator('[data-session-library-edit-field="focus"]');
  await focus.fill("See the space");
  await draw();
  await expect(board.locator(".session-tactical-player")).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("measured.png") });
  await addCone(board);
  await page.keyboard.press("Control+z");
  await expect(board.locator(".session-tactical-cone")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(board.locator(".session-tactical-cone")).toHaveCount(1);
  await board.locator("[data-library-cancel-drawing]").click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(focus).toHaveValue("See the space");
  await expect(preview.locator(".session-tactical-cone")).toHaveCount(0);
  expect(await library(page)).toEqual([drill]);
});

test("phone layout has a visible pitch, editable fields and persistent save actions", async ({ page }, testInfo) => {
  const { dialog, preview, board, draw, done } = await boot(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(preview.locator(".session-tactical-player")).toBeInViewport();
  const pitch = preview.locator(".session-readonly-source > .session-visual-board");
  await expect(pitch).toBeInViewport({ ratio: .99 });
  await expect.poll(async () => (await pitch.boundingBox())?.width).toBeGreaterThan(365);
  await expect(preview.locator("[data-session-tactical-playback-speed]")).toBeInViewport({ ratio: .99 });
  await page.screenshot({ path: testInfo.outputPath("mobile.png") });
  await draw();
  await expect(board.locator("[data-session-close-tacticalboard]")).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("mobile-board.png") });
  await done();
  await dialog.locator('[data-session-library-edit-field="principles"]').fill("Check your shoulder");
  await expect(dialog.locator("[data-session-save-library-edit]")).toBeInViewport();
  expect(await dialog.locator(".session-library-edit-content").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test("a dragged player and text survive a planner refresh without touching the session", async ({ page }) => {
  const { dialog, preview, board, draw, done, originalPlan } = await boot(page);
  const refresh = () => page.evaluate(async () => {
    const runtime = await import("/src/modules/session-planner/session-planner-runtime-accessors.mjs");
    runtime.renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  });
  const objective = dialog.locator('[data-session-library-edit-field="objective"]');
  await objective.fill("Control with the back foot");
  await draw();
  const player = board.locator(".session-tactical-player");
  const box = await player.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 100, y - 25, { steps: 8 });
  await page.mouse.up();
  const moved = await player.evaluate(node => parseFloat(node.style.left));
  expect(moved).toBeGreaterThan(38);
  await refresh();
  await expect(board).toBeVisible();
  await done();
  await refresh();
  await expect(objective).toHaveValue("Control with the back foot");
  expect(await preview.locator(".session-tactical-player").evaluate(node => parseFloat(node.style.left))).toBeCloseTo(moved, 1);
  await draw();
  expect(await player.evaluate(node => parseFloat(node.style.left))).toBeCloseTo(moved, 1);
  await done();
  await dialog.locator("[data-session-save-library-edit]").click();
  await expect(dialog).toBeHidden();
  const [saved] = await library(page);
  expect(saved.tacticalFrames[0].elements[0].x).toBeCloseTo(moved, 1);
  expect(saved.objective).toBe("Control with the back foot");
  expect(await read(page, plannerKey)).toBe(originalPlan);
});
