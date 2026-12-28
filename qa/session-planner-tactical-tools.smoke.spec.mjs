import { expect, test } from "@playwright/test";
import { createSessionPlannerTacticalHelpers } from "../src/modules/session-planner/session-planner-tactical-helpers.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const { normalizeTacticalFrames } = createSessionPlannerTacticalHelpers();

test("dark theme retains readable measurements, football panels and colour swatches", async ({ page }, testInfo) => {
  await enableSelectablePlatformTheme(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1470, height: 767 });
  const { modal } = await boot(page);
  await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
  await modal.locator('.session-tactical-shape-hit-target[data-session-tactical-element-id="circle"]').click();
  await expect(modal.locator("[data-session-tactical-arrange-count]")).toHaveText("1 selected");
  await expect(modal.locator(".session-tacticalboard-status-strip")).toHaveCount(0);
  await expect(modal.locator(".session-tactical-measurement")).toHaveCSS("color", "rgb(24, 43, 32)");
  await expect(modal.locator(".session-tactical-measurement")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(modal.locator('[data-session-tactical-color-choice="#1d8bff"]')).toHaveCSS("background-color", "rgb(29, 139, 255)");
  await expect(modal.locator(".session-tactical-ball .session-football-panel")).toHaveCSS("fill", "rgb(29, 29, 31)");
  await expect(modal.locator(".session-tactical-edit-handle").first()).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.screenshot({ path: testInfo.outputPath("tools-dark.png") });
});

const key = "football-session-planner-v3";
const date = "2026-09-25";
const readBlock = (page) => page.evaluate(({ key, date }) =>
  JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0], { key, date });
const readRaw = (page) => page.evaluate((key) => localStorage.getItem(key), key);

async function boot(page, pitchMode = "full", { title = "Tactical tools QA", diagram = "empty", visualImage = "", elements: customElements } = {}) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(({ key, date, pitchMode, title, diagram, visualImage, customElements }) => {
    if (localStorage.getItem(key)) return;
    const elements = customElements ?? [
      { id: "goal", type: "mini-goal", x: 30, y: 70, rotation: 0 },
      { id: "circle", type: "ellipse", x: 50, y: 65, x2: 70, y2: 85, color: "#22c55e" },
      { id: "ball", type: "ball", x: 45, y: 70 },
      { id: "player", type: "blue-player", x: 40, y: 70, playerNumber: "9" },
    ];
    const block = { id: "tools", title, label: "Block 1", minutes: 15, diagram, visualImage,
      tacticalPitchMode: pitchMode, tacticalElements: elements, tacticalActiveFrameId: "f1",
      tacticalFrames: [{ id: "f1", label: "Frame 1", elements },
        { id: "f2", label: "Frame 2", elements: elements.map((el) => ({ ...el, x: el.x + 2 })) }] };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "session-tools", date, title: "QA Training", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { key, date, pitchMode, title, diagram, visualImage, customElements });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  await page.locator("[data-session-open-tacticalboard]").click();
  const modal = page.getByRole("dialog", { name: "Tacticalboard", exact: true });
  await expect(modal).toBeVisible();
  return { modal, errors };
}

async function stableHover(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  await page.mouse.move(5, 5);
  const before = await locator.boundingBox();
  await locator.hover();
  const after = await locator.boundingBox();
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.y).toBeCloseTo(before.y, 1);
  return after;
}

test("the compact header leaves room for the pitch and keeps long exercise names accessible", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const title = "Position Specific - Technical & Passing";
  const { modal } = await boot(page, "full", { title, elements: [] });
  const heading = modal.getByRole("heading", { name: title, exact: true });
  await expect(heading).toHaveAttribute("title", title);
  const playback = modal.locator(".session-tactical-playback");
  const canvas = modal.locator("[data-session-tactical-canvas-wrap]");
  const bounds = await canvas.boundingBox();
  expect(bounds.height).toBeGreaterThan(550);
  expect(bounds.width).toBeGreaterThan(800);
  await page.screenshot({ path: testInfo.outputPath("compact-header.png") });
  for (const width of [1470, 390]) {
    await page.setViewportSize({ width, height: 763 });
    const titleBox = await heading.boundingBox();
    const bar = await playback.boundingBox();
    const gap = bar.y - titleBox.y - titleBox.height;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(16);
    await expect(modal.getByRole("button", { name: "Close tacticalboard" })).toBeInViewport();
    expect(await modal.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("Pitch view shows the current plan dimensions and restores them on reload", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  const { modal, errors } = await boot(page);
  const pitchView = modal.getByRole("combobox", { name: "Pitch view", exact: true });
  const selectedOption = pitchView.locator("option:checked");
  const boardStatus = modal.locator(".session-tacticalboard-status-strip");
  await expect(boardStatus).toHaveCount(0);
  await expect(modal.locator("[data-session-tactical-arrange-count]")).toHaveText("0 selected");
  await expect(selectedOption).toHaveText("Full pitch · 65 × 105 m");
  for (const [mode, text] of [
    ["full-wide", "Full pitch wide · 105 × 65 m"],
    ["attacking-half", "Attacking half · 65 × 52.5 m"],
    ["defending-half", "Defending half · 65 × 52.5 m"],
    ["full", "Full pitch · 65 × 105 m"],
    ["goalkeeper", "Goalkeeper box · 65 × 33 m"],
  ]) {
    await pitchView.selectOption(mode);
    await expect(selectedOption).toHaveText(text);
    await expect(modal.locator(`.session-pitch-diagram-mode-${mode}`)).toBeVisible();
    await expect(boardStatus).toHaveCount(0);
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  await expect(selectedOption).toHaveText("Goalkeeper box · 65 × 33 m");
  expect(errors).toEqual([]);
});

for (const mode of ["full", "full-wide", "attacking-half", "defending-half", "goalkeeper"]) {
  test(`rotation and resizing stay under the pointer on ${mode}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1470, height: 767 });
    const { modal, errors } = await boot(page, mode);
    const fixedGoals = modal.locator(".session-pitch-goal-photo:visible");
    const goalCount = ["full", "full-wide"].includes(mode) ? 2 : 1;
    await expect(fixedGoals).toHaveCount(goalCount);
    const goalLayout = await fixedGoals.evaluateAll((nodes) => nodes.map((node) => {
      const board = node.closest(".session-visual-board").getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const artwork = getComputedStyle(node.querySelector("svg"));
      return {
        image: node.querySelector("image").getAttribute("href"),
        artworkRatio: Number.parseFloat(artwork.width) / Number.parseFloat(artwork.height),
        fits: box.top >= board.top && box.bottom <= board.bottom && box.left >= board.left && box.right <= board.right,
      };
    }));
    expect(goalLayout).toEqual(Array.from({ length: goalCount }, () => ({
      image: "assets/set-pieces/pitch-goal-reference.png",
      fits: true,
      artworkRatio: expect.any(Number),
    })));
    for (const { artworkRatio } of goalLayout) expect(artworkRatio).toBeCloseTo(960 / 575, 2);
    const markings = await modal.locator(".session-pitch-diagram").evaluate((pitch) => ({
      grass: getComputedStyle(pitch).boxShadow,
      touchline: getComputedStyle(pitch, "::before").borderLeft,
    }));
    expect(markings.grass).toBe("rgb(136, 185, 118) 0px 0px 0px 4px");
    expect(markings.touchline).toBe("2px solid rgb(255, 255, 255)");
    await expect(modal.getByRole("slider", { name: "Width", exact: true })).toHaveValue("0.25");
    const before = await readRaw(page);
    const untouched = (await readBlock(page)).tacticalFrames[1];
    const goal = modal.locator('.session-tactical-mini-goal[data-session-tactical-element-id="goal"]');
    await expect(goal.locator("svg")).toHaveCSS("pointer-events", "none");
    await expect(goal.locator("svg")).toHaveCSS("filter", "none");
    await goal.click();
    const rotate = modal.getByRole("button", { name: "Rotate Goal", exact: true });
    const handle = await stableHover(page, rotate);
    expect(await readRaw(page)).toBe(before);
    const center = await goal.boundingBox();
    const canvas = modal.locator("[data-session-tactical-canvas]");
    const pitchBefore = await canvas.boundingBox();
    const cx = center.x + center.width / 2;
    const cy = center.y + center.height / 2;
    const sx = handle.x + handle.width / 2 + 3;
    const sy = handle.y + handle.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy);
    await page.mouse.up();
    expect(await readRaw(page)).toBe(before);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    // Rotate the actual off-centre grip by 90 degrees around the object.
    for (let i = 1; i <= 12; i++) {
      const angle = i * Math.PI / 24;
      await page.mouse.move(cx + (sx - cx) * Math.cos(angle) - (sy - cy) * Math.sin(angle),
        cy + (sx - cx) * Math.sin(angle) + (sy - cy) * Math.cos(angle));
    }
    await page.mouse.up();
    await expect.poll(async () => (await readBlock(page)).tacticalElements.find((el) => el.id === "goal").rotation).toBe(90);
    expect((await canvas.boundingBox()).y).toBeCloseTo(pitchBefore.y, 0);
    expect(normalizeTacticalFrames([(await readBlock(page)).tacticalFrames[1]])).toEqual(normalizeTacticalFrames([untouched]));
    await modal.getByRole("button", { name: "Undo", exact: true }).click();
    expect((await readBlock(page)).tacticalElements.find((el) => el.id === "goal").rotation || 0).toBe(0);
    await modal.getByRole("button", { name: "Redo", exact: true }).click();
    await modal.locator('.session-tactical-shape-hit-target[data-session-tactical-element-id="circle"]').click();
    const end = modal.getByRole("button", { name: "Move Circle end point", exact: true });
    const endBounds = await stableHover(page, end);
    const pitch = await canvas.boundingBox();
    const initial = (await readBlock(page)).tacticalElements.find((el) => el.id === "circle");
    const start = { x: endBounds.x + endBounds.width / 2 - 3, y: endBounds.y + endBounds.height / 2 - 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 24, start.y - 20, { steps: 10 });
    await page.mouse.up();
    const changed = (await readBlock(page)).tacticalElements.find((el) => el.id === "circle");
    expect(changed.x2).toBeCloseTo(initial.x2 + 24 / pitch.width * 100, 1);
    expect(changed.y2).toBeCloseTo(initial.y2 - 20 / pitch.height * 100, 1);
    expect(changed.x).toBe(initial.x);
    expect(changed.y).toBe(initial.y);
    const label = modal.locator(".session-tactical-measurement");
    await expect(label).toContainText(/\d+.* m x \d+.* m/);
    await expect(label).toHaveCSS("color", "rgb(24, 43, 32)");
    await expect(label).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.screenshot({ path: testInfo.outputPath(`handles-${mode}.png`) });
    const saved = await readBlock(page);
    await page.reload();
    await page.waitForFunction(() => window.__footballScienceAppReady);
    expect((await readBlock(page)).tacticalFrames).toEqual(saved.tacticalFrames);
    expect(errors).toEqual([]);
  });
}

for (const width of [1418, 1170, 390]) {
  test(`tool labels are not clipped and ball artwork fits its marker at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1418 ? 756 : 767 });
    const { modal, errors } = await boot(page);
    const tools = modal.locator("[data-session-tactical-tool]");
    await expect(tools).toHaveCount(31);
    const pitch = modal.locator(".session-visual-board-editor .session-pitch-diagram");
    const goal = await pitch.locator(".session-pitch-goal-top").boundingBox();
    const pitchBounds = await pitch.boundingBox();
    expect(goal.x + goal.width / 2).toBeCloseTo(pitchBounds.x + pitchBounds.width / 2, 0);
    await expect(modal.locator(".session-tacticalboard-status-strip")).toHaveCount(0);
    const toolbox = modal.locator(".session-tacticalboard-toolbox");
    for (const [group, count] of [["Movement", 8], ["Drawing", 9], ["Players", 6], ["Equipment", 8]]) {
      const buttons = toolbox.getByRole("group", { name: group, exact: true }).getByRole("button");
      await expect(buttons).toHaveCount(count);
      if (count === 8) {
        const grid = await buttons.evaluateAll(nodes => nodes.map(node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, width, height, y];
        }));
        expect(grid.slice(0, 4).map(row => row.slice(0, 3))).toEqual(grid.slice(4).map(row => row.slice(0, 3)));
        expect(new Set(grid.map(row => row[3])).size).toBe(2);
        expect(Math.min(...grid.flatMap(row => row.slice(1, 3)))).toBeGreaterThanOrEqual(44);
      }
    }
    const players = toolbox.getByRole("group", { name: "Players", exact: true }).getByRole("button");
    const layout = await players.evaluateAll(nodes => nodes.map(node => {
      const { x, width, height } = node.getBoundingClientRect();
      return [x, width, height];
    }));
    expect(layout.slice(3)).toEqual(layout.slice(0, 3));
    const lastTool = toolbox.getByRole("button", { name: "Agility ladder", exact: true });
    const toolboxBounds = await toolbox.boundingBox();
    const lastToolBounds = await lastTool.boundingBox();
    expect(lastToolBounds.x + lastToolBounds.width).toBeLessThanOrEqual(toolboxBounds.x + toolboxBounds.width);
    const inspector = modal.locator(".session-tacticalboard-inspector");
    expect(await inspector.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1);
    const palette = inspector.getByRole("group", { name: "Quick colours", exact: true });
    const colours = palette.locator("button, input");
    await expect(colours).toHaveCount(8);
    const paletteBounds = await palette.boundingBox();
    const lastColour = await colours.last().boundingBox();
    expect(lastColour.width).toBeGreaterThanOrEqual(20);
    expect(lastColour.x + lastColour.width).toBeLessThanOrEqual(paletteBounds.x + paletteBounds.width + 1);
    const boardActions = modal.getByRole("region", { name: "Board actions", exact: true });
    for (const name of ["Undo", "Redo", "Copy selected", "Paste", "Delete selected", "Delete all"]) {
      const button = boardActions.getByRole("button", { name, exact: true });
      await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(button).toHaveText("");
      await expect(button).toHaveAttribute("title", name === "Delete all" ? "Delete all drawings" : name);
    }
    const upload = boardActions.getByLabel("Upload image", { exact: true });
    const uploadControl = boardActions.locator(".session-tacticalboard-upload");
    await expect(uploadControl.locator("svg")).toBeVisible();
    await expect(uploadControl).toHaveText("");
    await expect(upload).toHaveAttribute("accept", "image/*");
    if (width === 1418) {
      expect(lastToolBounds.y + lastToolBounds.height).toBeLessThanOrEqual(toolboxBounds.y + toolboxBounds.height);
      const inspectorBounds = await inspector.boundingBox();
      const editorBounds = await modal.locator(".session-visual-board-editor").boundingBox();
      expect(inspectorBounds.width).toBeLessThanOrEqual(248.5);
      expect(editorBounds.width).toBeGreaterThan(736);
      const clearBounds = await inspector.getByRole("button", { name: "Delete all", exact: true }).boundingBox();
      expect(clearBounds.y + clearBounds.height).toBeLessThanOrEqual(inspectorBounds.y + inspectorBounds.height - 2);
      await boardActions.getByRole("button", { name: "Delete selected", exact: true }).focus();
      await page.keyboard.press("Tab");
      await expect(upload).toBeFocused();
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        uploadControl.click(),
      ]);
      expect(await chooser.element().getAttribute("aria-label")).toBe("Upload image");
    }
    for (const button of await tools.all()) {
      const layout = await button.evaluate((node) => {
        const label = node.querySelector(".session-tactical-tool-label");
        const range = document.createRange(); range.selectNodeContents(label);
        const text = range.getBoundingClientRect(); const box = node.getBoundingClientRect();
        return { fits: text.left >= box.left && text.right <= box.right + 1 && text.bottom <= box.bottom + 1,
          ellipsis: getComputedStyle(label).textOverflow };
      });
      expect(layout.fits, await button.getAttribute("aria-label")).toBe(true);
      expect(layout.ellipsis).toBe("clip");
    }
    const ball = modal.locator('.session-tactical-marker[data-session-tactical-element-id="ball"]');
    const markerSize = await ball.boundingBox();
    const artSize = await ball.locator("svg").boundingBox();
    expect(artSize.width).toBeCloseTo(markerSize.width, 1);
    expect(artSize.height).toBeCloseTo(markerSize.height, 1);
    await page.screenshot({ path: testInfo.outputPath(`tools-${width}.png`) });
    await modal.getByRole("button", { name: "Close tacticalboard", exact: true }).click();
    await page.locator("[data-session-open-print]").click();
    await expect(page.locator(".session-print-document .session-tactical-ball svg")).toHaveCount(1);
    await expect(page.locator(".session-print-document .session-tactical-mini-goal svg")).toHaveCount(1);
    await expect(page.locator(".session-print-document .session-pitch-goal-photo image")).toHaveCount(2);
    expect(errors).toEqual([]);
  });
}

for (const [width, height] of [[1470, 763], [900, 800], [390, 844]]) {
  test(`Edit opens on the saved drawing and preserves manual pitch scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { modal, errors } = await boot(page);
    const saved = await readRaw(page);
    const expectDrawing = async () => {
      // Intersection includes clipping by the scrollable canvas or stacked layout.
      for (const [id, x] of [["goal", 30], ["player", 40], ["ball", 45]]) {
        const marker = modal.locator(`.session-tactical-marker[data-session-tactical-element-id="${id}"]`);
        await expect(marker).toBeInViewport({ ratio: .95 });
        expect(await marker.evaluate(node => [node.style.left, node.style.top])).toEqual([`${x}%`, "70%"]);
      }
    };
    await expectDrawing();
    const port = modal.locator(width > 1120 ? "[data-session-tactical-canvas-wrap]" : ".session-tacticalboard-layout");
    const top = await port.evaluate(node => {
      const start = node.scrollTop;
      node.scrollTop = start > 60 ? start - 60 : start + 60;
      return { start, manual: node.scrollTop };
    });
    expect(top.manual).not.toBe(top.start);
    await page.evaluate(async () => {
      const runtime = await import("/src/modules/session-planner/session-planner-runtime-accessors.mjs");
      runtime.renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    expect(await port.evaluate(node => node.scrollTop)).toBeCloseTo(top.manual, 0);
    await modal.locator("[data-session-close-tacticalboard]").click();
    await page.locator("[data-session-open-tacticalboard]").click();
    await expectDrawing();
    expect(await readRaw(page)).toBe(saved);
    expect(errors).toEqual([]);
  });
}

test("Edit fits distant objects and releases the portrait scale on a wide pitch", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { modal, errors } = await boot(page, "full", { elements: [
    { id: "goal", type: "mini-goal", x: 30, y: 10 },
    { id: "player", type: "blue-player", x: 40, y: 90 },
  ] });
  const editor = modal.locator(".session-visual-board-editor");
  const before = await editor.boundingBox();
  for (const mode of ["full", "full-wide"]) {
    await modal.locator("[data-session-tactical-pitch-mode]").selectOption(mode);
    for (const id of ["goal", "player"]) {
      await expect(editor.locator(`[data-session-tactical-element-id="${id}"]`)).toBeInViewport({ ratio: .95 });
    }
  }
  expect((await editor.boundingBox()).width).toBeGreaterThan(before.width * 1.5);
  expect(errors).toEqual([]);
});

for (const variant of ["template", "image"]) {
  test(`Edit shows a saved ${variant} without editable markers`, async ({ page }) => {
    await page.setViewportSize({ width: 1470, height: 763 });
    const source = variant === "template" ? { diagram: "build-up" } : {
      visualImage: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    };
    const { modal, errors } = await boot(page, "full", { ...source, elements: [] });
    const targets = modal.locator(variant === "template" ? ".session-mini-goal" : ".session-visual-image");
    await expect(targets.first()).toBeInViewport({ ratio: .95 });
    await expect(targets.last()).toBeInViewport({ ratio: .95 });
    expect(errors).toEqual([]);
  });
}

test("short Tacticalboard windows scroll to the last tool independently of the pitch", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 580 });
  const { modal } = await boot(page);
  const toolbox = modal.locator(".session-tacticalboard-toolbox");
  const erase = toolbox.getByRole("button", { name: "Erase", exact: true });
  const canvas = modal.locator("[data-session-tactical-canvas-wrap]");
  const before = await canvas.boundingBox();
  const saved = await readRaw(page);
  await expect(erase).toBeInViewport();
  const lastTool = toolbox.locator("[data-session-tactical-tool]").last();
  await lastTool.scrollIntoViewIfNeeded();
  await expect(lastTool).toBeInViewport({ ratio: .95 });
  expect(await toolbox.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect((await canvas.boundingBox()).y).toBeCloseTo(before.y, 0);
  await erase.click();
  await expect(erase).toHaveAttribute("aria-pressed", "true");
  await expect(modal.locator("[data-session-tactical-hint-tool]")).toHaveText("Erase");
  expect(await readRaw(page)).toBe(saved);
});

test("Dashed line stays selectable without labels over the pitch", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { modal } = await boot(page, "full", { elements: [] });
  const tool = modal.getByRole("button", { name: "Dashed line", exact: true });
  const pitch = modal.locator(".session-visual-board-editor");
  const before = await pitch.boundingBox();
  await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  await expect(modal.getByRole("group", { name: "Board state" })).toHaveCount(0);
  await expect(pitch).not.toContainText(/Dashed line|\d+ selected/i);
  await expect(modal.locator("[data-session-tactical-arrange-count]")).toHaveAttribute("aria-live", "polite");
  expect(await pitch.boundingBox()).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath("clear-goal.png") });
});

test("movement tools draw passes, runs and arrows without changing pitch size", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { modal, errors } = await boot(page, "full", { title: "New Warm Up", elements: [] });
  const toolbox = modal.locator(".session-tacticalboard-toolbox");
  const canvas = modal.locator("[data-session-tactical-canvas-wrap]");
  const before = await canvas.boundingBox();
  const buttons = toolbox.locator("[data-session-tactical-tool]");
  const keys = await buttons.evaluateAll(nodes => nodes.map(node => node.dataset.sessionTacticalTool));
  expect(new Set(keys).size).toBe(31);
  expect(keys.slice(0, 8)).toEqual(["pass", "lofted", "cross", "shot", "run", "dribble", "arrow", "curve"]);
  const strokes = ["pass", "run", "arrow"];
  expect(await toolbox.evaluate(node => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
  const saved = await readRaw(page);
  const first = await buttons.first().boundingBox();
  for (const [index, key] of strokes.entries()) {
    const tool = buttons.nth(keys.indexOf(key));
    const box = await tool.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(first.y);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await tool.click();
    await expect(tool).toHaveAttribute("aria-pressed", "true");
    await expect(toolbox.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(toolbox.locator("small")).toHaveText("Drag or pick two points");
    expect(await canvas.boundingBox()).toEqual(before);
    if (!index) expect(await readRaw(page)).toBe(saved);
    const x = before.x + before.width * (.2 + .25 * index);
    await page.mouse.move(x, before.y + 350);
    await page.mouse.down();
    await page.mouse.move(x + 90, before.y + 260, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await readBlock(page)).tacticalElements.map(el => el.type)).toEqual(strokes.slice(0, index + 1));
    await expect(modal.locator(`.session-tactical-${key}[data-session-tactical-element-id]`).first()).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath("movement.png") });
  const curve = toolbox.getByRole("button", { name: "Curve", exact: true });
  await curve.focus();
  await page.keyboard.press("Enter");
  await expect(curve).toHaveAttribute("aria-pressed", "true");
  await expect(toolbox.locator("small")).toHaveText("Drag or pick three points");
  expect(errors).toEqual([]);
});

test("11v11 goal matches the fixed net and keeps its grip clear of the artwork", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { modal, errors } = await boot(page, "full", { elements: [] });
  await modal.getByRole("button", { name: "11v11 Goal", exact: true }).click();
  await modal.locator("[data-session-tactical-canvas]").dblclick({ position: { x: 320, y: 200 } });
  const goal = modal.locator(".session-tactical-big-goal");
  const fixed = modal.locator(".session-pitch-goal-top");
  await expect(goal.locator("image")).toHaveAttribute("href", await fixed.locator("image").getAttribute("href"));
  const preview = page.locator(".session-media-preview .session-pitch-goal-bottom").first();
  for (const net of [preview, fixed, goal]) {
    await expect(net).toHaveCSS("box-shadow", "none");
    await expect(net.locator("svg")).toHaveCSS("filter", "none");
    await expect(net.locator("image")).toHaveCSS("clip-path", /^polygon/);
    await expect(net.locator("image")).not.toHaveCSS("filter", /drop-shadow/);
  }
  await expect(preview.locator(".session-goal-posts")).toBeHidden();
  await expect(fixed.locator(".session-goal-posts")).toBeHidden();
  await expect(goal.locator(".session-goal-posts")).toBeVisible();
  await expect(goal.locator(".session-goal-posts")).toHaveCSS("fill", "rgb(255, 255, 255)");
  const grip = await modal.locator("[data-session-tactical-rotate-handle]").boundingBox();
  expect(grip.y + grip.height).toBeLessThan((await goal.boundingBox()).y);
  for (const mode of ["full", "full-wide"]) {
    if (mode !== "full") await modal.getByRole("combobox", { name: "Pitch view" }).selectOption(mode);
    const photo = await goal.boundingBox();
    const reference = await fixed.boundingBox();
    expect(photo.width).toBeCloseTo(Math.max(reference.width, reference.height), 0);
    expect(photo.height).toBeCloseTo(Math.min(reference.width, reference.height), 0);
  }
  expect(errors).toEqual([]);
});

test("Ball pile places six ordinary balls with one undo and a shared drag", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { modal, errors } = await boot(page, "full", { title: "New Exercise",
    elements: [{ id: "net", type: "big-goal", x: 50, y: 16 }] });
  await modal.getByRole("button", { name: "Ball pile", exact: true }).click();
  const canvas = modal.locator("[data-session-tactical-canvas]");
  await canvas.dblclick({ position: { x: 210, y: 236 } });
  const balls = modal.locator(".session-tactical-ball");
  await expect(modal.locator(".session-tactical-ball.is-selected")).toHaveCount(6);
  const original = (await readBlock(page)).tacticalElements.filter(el => el.type === "ball");
  expect(new Set(original.map(el => el.id)).size).toBe(6);
  const first = await balls.first().boundingBox();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2 + 60, first.y + first.height / 2, { steps: 8 });
  await page.mouse.up();
  const moved = (await readBlock(page)).tacticalElements.filter(el => el.type === "ball");
  moved.forEach((ball, index) => expect(ball.x).toBeGreaterThan(original[index].x));
  const undo = modal.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(balls).toHaveCount(6);
  await undo.click();
  await expect(balls).toHaveCount(0);
  await modal.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(balls).toHaveCount(6);
  await page.screenshot({ path: testInfo.outputPath("equipment.png") });
  await page.reload();
  await page.locator("[data-session-open-tacticalboard]").click();
  await expect(balls).toHaveCount(6);
  await balls.first().click();
  await expect(modal.locator(".session-tactical-ball.is-selected")).toHaveCount(1);
  await modal.getByRole("button", { name: "Close tacticalboard", exact: true }).click();
  await page.locator("[data-session-open-print]").click();
  await expect(page.locator(".session-print-document .session-tactical-ball svg")).toHaveCount(6);
  await expect(page.locator(".session-print-document .session-tactical-big-goal image")).toHaveCount(1);
  expect(errors).toEqual([]);
});
