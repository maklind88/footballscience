import { expect, test } from "@playwright/test";
import { day, installSessionStorageFixture } from "./helpers/session-full-app-storage-fixture.mjs";

const original = { pitch: "box", marks: [{ type: "keeper", x: 50, y: 31 }] };
const button = (root, name) => root.getByRole("button", { name, exact: true });

async function openDrill(page) {
  const server = await installSessionStorageFixture(page);
  server.reject = false;
  const session = () => server.value.sessions[day];
  const team = structuredClone(session().blocks);
  session().goalkeeperPlan = {
    joinBlockId: "",
    blocks: [{
      id: "gk-crossing", title: "Crossing and recovery", minutes: 15, setup: "", equipment: "",
      diagram: structuredClone(original),
    }],
  };
  const root = page.locator("#sessionPlannerWorkspace");
  const open = async () => {
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = button(page, "Close introduction");
    if (await intro.isVisible()) await intro.click();
    await root.locator(`[data-session-date="${day}"]`).click();
    await root.locator('[data-session-training-mode="gk"]').click();
  };
  await open();
  await button(root, "Edit diagram").click();
  const dialog = page.locator("dialog.session-gk-design");
  const pitch = dialog.locator("[data-gk-pitch]");
  const tool = (id) => dialog.locator(`[data-gk-tool="${id}"]`).click();
  const marks = pitch.locator("[data-gk-mark-index]");
  await expect(marks).toHaveCount(1);
  const put = async (x, y) => {
    const { width, height } = await pitch.boundingBox();
    await pitch.click({ position: { x: width * x / 100, y: height * y / 100 } });
  };
  const drag = async (from, ...points) => {
    const bounds = await pitch.boundingBox();
    const move = ([x, y], steps) =>
      page.mouse.move(bounds.x + bounds.width * x / 100, bounds.y + bounds.height * y / 100, { steps });
    await move(from, 1);
    await page.mouse.down();
    for (const point of points) await move(point, 4);
    await page.mouse.up();
  };
  const saved = () => session().goalkeeperPlan.blocks[0].diagram;
  return { root, open, dialog, pitch, marks, tool, put, drag, saved, server, team, session };
}

test("GK tools preserve a legacy diagram, new drawings and labels through save, reload and print", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { root, open, dialog, pitch, marks, tool, put, drag, saved, team, session } = await openDrill(page);
  await expect(pitch).toBeInViewport({ ratio: .99 });
  expect((await pitch.boundingBox()).height).toBeGreaterThan(763 * .7);
  const equipment = [["pole", 17, 42], ["dummy", 41, 50], ["miniGoal", 85, 72], ["gate", 67, 76]];
  for (const [id, x, y] of equipment) {
    await tool(id);
    await put(x, y);
  }
  await tool("move");
  await drag([41, 50], [45, 55]);
  await tool("erase");
  await put(45, 55);
  await expect(marks).toHaveCount(4);
  await button(dialog, "Undo").click();
  await expect(marks).toHaveCount(5);

  const strokes = [
    ["pass", [12, 72], [33, 57]], ["run", [59, 65], [52, 49]], ["shot", [73, 55], [56, 25]],
    ["line", [24, 35], [32, 35]], ["zone", [13, 78], [31, 91]], ["circle", [77, 32], [88, 47]],
    ["freehand", [39, 82], [44, 76], [49, 82], [54, 76]],
  ];
  for (const [id, ...points] of strokes) {
    await tool(id);
    if (id === "shot") {
      await dialog.locator("[data-gk-color=red]").click();
      await dialog.locator('[data-gk-size="3"]').click();
    }
    await drag(...points);
  }
  await tool("text");
  await dialog.locator("[data-gk-label]").fill("Catch & recover");
  await put(32, 24);
  await expect(marks).toHaveCount(13);
  await expect(pitch).toContainText("Catch & recover");
  await page.screenshot({ path: testInfo.outputPath("gk-drawing.png") });
  await button(dialog, "Save diagram").click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => saved().marks.length).toBe(13);
  const types = [...equipment, ...strokes].map(([id]) => id);
  expect(saved().marks.map((mark) => mark.type).sort()).toEqual(["keeper", ...types, "text"].sort());
  expect(saved().marks).toContainEqual(original.marks[0]);
  expect(saved().marks.find(({ type }) => type === "shot")).toMatchObject({ color: "red", size: 3 });
  expect(saved().marks.find(({ type }) => type === "freehand").points.length).toBeGreaterThan(1);
  const dummy = saved().marks.find(({ type }) => type === "dummy");
  expect(dummy.x).toBeCloseTo(45, 0);
  expect(dummy.y).toBeCloseTo(55, 0);
  expect(session().blocks).toEqual(team);

  await open();
  const checkOutput = async (svg) => {
    await expect(svg).toContainText("Catch & recover");
    await expect(svg.locator("[data-gk-marks] > g")).toHaveCount(13);
    await expect(svg.locator("[data-gk-mark-index]")).toHaveCount(0);
  };
  await checkOutput(root.locator(".session-gk-visual [data-gk-pitch]"));
  await button(root, "Preview diagram").click();
  await checkOutput(pitch);
  await button(dialog, "Close").click();
  await button(root, "Print goalkeeper plan").click();
  await checkOutput(root.locator(".session-gk-print-document [data-gk-pitch]"));
});

test("GK drawing keeps the pitch visible on a phone and discards changes on Cancel", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { dialog, pitch, marks, tool, put, saved, server } = await openDrill(page);
  const revision = server.revision;
  for (const view of ["18-yard box", "Half pitch", "Green grass"]) {
    await button(dialog, view).click();
    await expect(pitch).toBeInViewport({ ratio: .99 });
    expect((await pitch.boundingBox()).width).toBeGreaterThan(390 * .8);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await tool("gate");
  await put(65, 65);
  await expect(marks).toHaveCount(2);
  await button(dialog, "Undo").click();
  await expect(marks).toHaveCount(1);
  await button(dialog, "Redo").click();
  await expect(marks).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("gk-drawing-mobile.png") });
  await button(dialog, "Cancel").click();
  await expect(dialog).toHaveCount(0);
  expect(saved()).toEqual(original);
  expect(server.revision).toBe(revision);
});

test("GK diagram keeps tools reachable on short screens and the preview clear of controls", async ({ page }, testInfo) => {
  const { root, dialog, pitch, tool, drag, saved } = await openDrill(page);
  for (const [width, height] of [[320, 568], [844, 390], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await expect(pitch).toBeInViewport({ ratio: .99 });
    await expect(button(dialog, "Save diagram")).toBeInViewport({ ratio: .99 });
    await expect(button(dialog, "Green grass")).toBeInViewport({ ratio: .99 });
    const overflow = await dialog.evaluate(el => [...el.querySelectorAll("header, [data-gk-tool], [data-gk-view], .gk-design-tools")]
      .filter(item => item.scrollWidth > item.clientWidth + 1).map(item => item.dataset.gkTool || item.dataset.gkView || item.tagName));
    expect.soft(overflow, String(width)).toEqual([]);
  }
  await tool("freehand");
  await drag([20, 45], [26, 50], [34, 45]);
  await tool("move");
  await drag([20, 45], [34, 65]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+Shift+z");
  await button(dialog, "Save diagram").click();
  await expect.poll(() => saved().marks.length).toBe(2);
  const sketch = saved().marks[1];
  expect(sketch.x).toBeCloseTo(34, 0);
  expect(sketch.points.at(-1).x).toBeCloseTo(48, 0);
  expect(sketch.points.at(-1).y).toBeCloseTo(65, 0);

  await page.setViewportSize({ width: 320, height: 568 });
  await button(root, "Preview diagram").click();
  await expect(dialog.getByRole("button")).toHaveCount(1);
  await expect(button(dialog, "Close")).toBeInViewport({ ratio: .99 });
  await expect(pitch).toBeInViewport({ ratio: .99 });
  expect((await dialog.boundingBox()).height - (await pitch.boundingBox()).height).toBeLessThan(100);
  await page.screenshot({ path: testInfo.outputPath("gk-preview-small.png") });
});
