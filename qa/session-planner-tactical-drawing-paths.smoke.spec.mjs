import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-12-26";
const paths = [
  ["Pass", "pass"], ["Run", "run"], ["Arrow", "arrow"],
  ["Line", "line"], ["Dashed line", "dashed-line"], ["Curve", "curve"],
  ["Dribble", "dribble", "arrow"], ["Shot", "shot", "arrow"], ["Measure", "measure", "line"],
  ["Zone", "zone"], ["Dashed box", "dashed-zone"], ["Circle", "ellipse"],
];

function markFor(canvas, type) {
  const node = ["line", "arrow"].includes(type) ? "line" : "";
  return canvas.locator(`${node}.session-tactical-${type}[data-session-tactical-element-id]`);
}

async function openDrawing(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1470, height: 753 });
  await page.addInitScript(({ key, date }) => {
    if (localStorage.getItem(key)) return;
    const block = { id: "draw", label: "Block 1", title: "New Exercise", minutes: 15,
      diagram: "empty", tacticalPitchMode: "full", tacticalElements: [] };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "drawing-test", date, title: "QA", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { key, date });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  const board = page.getByRole("dialog", { name: "Tacticalboard", exact: true });
  const canvas = board.locator("[data-session-tactical-canvas]");
  await expect(canvas).toBeVisible();
  const tool = name => board.locator(".session-tacticalboard-toolbox").getByRole("button", { name, exact: true });
  const saved = () => page.evaluate(({ key, date }) =>
    JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0].tacticalElements, { key, date });
  const bounds = await board.locator("[data-session-tactical-canvas-wrap]").boundingBox();
  return { errors, board, canvas, tool, saved, bounds };
}

async function drag(page, from, ...points) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (const point of points) await page.mouse.move(...point, { steps: 6 });
  await page.mouse.up();
}

for (const gesture of ["drag", "click", "tap"]) test.describe(gesture, () => {
  test.use({ hasTouch: gesture === "tap" });
  test("Movement and drawing tools render and save each gesture exactly once", async ({ page }) => {
    const { board, canvas, bounds, errors, saved, tool } = await openDrawing(page);
    const pick = (x, y) => gesture === "tap" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    for (const [i, [name, type]] of paths.entries()) {
      await test.step(name, async () => {
        if (gesture === "tap") await tool(name).tap();
        else await tool(name).click();
        const x = Math.round(bounds.x + bounds.width * (.12 + (i % 3) * .29));
        const y = Math.round(bounds.y + bounds.height * (.20 + Math.floor(i / 3) * .208));
        const from = i % 2 ? [x + 120, y + 76] : [x, y];
        const to = i % 2 ? [x, y] : [x + 120, y + 76];
        if (gesture === "drag") await drag(page, from, to);
        else {
          await pick(...from);
          if (type === "curve") await pick(x + 96, y - 34);
          expect(await saved()).toHaveLength(i);
          await pick(...to);
        }
        const mark = markFor(canvas, type);
        await expect(mark).toBeVisible();
        await expect(mark).toBeInViewport();
        const elements = await saved();
        expect(elements.map(el => el.type)).toEqual(paths.slice(0, i + 1).map(([, id, stored]) => stored || id));
        const element = elements.at(-1);
        await expect(mark).toHaveAttribute("data-session-tactical-element-id", element.id);
        if (type === "dribble" || type === "shot" || type === "measure") {
          await expect(mark.locator("path")).toHaveCount(2);
          const shape = await mark.locator("path").first().getAttribute("d");
          expect(shape).toMatch(type === "dribble" ? /Q/ : type === "shot" ? /M.+M/ : /M.+L/);
          expect(shape).not.toMatch(/NaN|Infinity/);
        }
        const pitch = await canvas.boundingBox();
        const points = [[element.x, element.y], [element.x2, element.y2]];
        if (type === "curve" && gesture !== "drag") points.push([element.controlX, element.controlY]);
        const targets = [from, to, [x + 96, y - 34]];
        for (const [idx, [px, py]] of points.entries()) {
          expect(Math.abs(pitch.x + pitch.width * px / 100 - targets[idx][0])).toBeLessThan(2);
          expect(Math.abs(pitch.y + pitch.height * py / 100 - targets[idx][1])).toBeLessThan(2);
        }
        expect(Boolean(await mark.getAttribute("marker-end"))).toBe(["pass", "run", "arrow"].includes(type));
        expect(Boolean(await mark.getAttribute("stroke-dasharray"))).toBe(["pass", "dashed-line", "dashed-zone"].includes(type));
      });
    }
    expect(await board.locator("[data-session-tactical-canvas-wrap]").boundingBox()).toEqual(bounds);
    await page.reload();
    await page.locator("[data-session-open-tacticalboard]").click();
    for (const [, type] of paths) await expect(markFor(canvas, type)).toBeVisible();
    if (gesture === "drag") {
      await board.locator("[data-session-close-tacticalboard]").click();
      await page.locator("[data-session-open-print]").click();
      const print = page.locator(".session-print-document");
      for (const kind of ["dribble", "shot", "measure"]) await expect(print.locator(".session-tactical-" + kind)).toBeVisible();
      await expect(print.locator(".session-tactical-measurement.is-distance")).toHaveText(/^\d+(\.\d)? m$/);
    }
    expect(errors).toEqual([]);
  });

  test("Lofted pass and Cross create editable arcs from two endpoints", async ({ page }) => {
    const { board, canvas, bounds, errors, saved, tool } = await openDrawing(page);
    const aerial = [["Lofted pass", "lofted"], ["Cross", "cross"]];
    const pick = (x, y) => gesture === "tap" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const y = Math.round(bounds.y + bounds.height * .56);
    for (const [i, [name, type]] of aerial.entries()) {
      const from = [Math.round(bounds.x + bounds.width * (i ? .84 : .16)), y];
      const to = [Math.round(bounds.x + bounds.width * (i ? .57 : .43)), y];
      if (gesture === "tap") await tool(name).tap();
      else await tool(name).click();
      if (gesture === "drag") await drag(page, from, to);
      else {
        await pick(...from);
        expect(await saved()).toHaveLength(i);
        await pick(...to);
      }
      const mark = markFor(canvas, type);
      await expect(mark).toBeInViewport();
      const items = await saved();
      expect(items).toHaveLength(i + 1);
      const arc = items[i];
      expect(arc).toMatchObject({ type: "curve", controlX: expect.any(Number), controlY: expect.any(Number) });
      expect(Math.abs(arc.controlY - arc.y)).toBeGreaterThan(.1);
      const paths = mark.locator("path");
      const geometry = () => paths.evaluateAll(nodes => nodes.map(node => node.getAttribute("d")).join(" "));
      const before = await geometry();
      expect(before).toMatch(/[QC]/i);
      expect(before).not.toMatch(/NaN|Infinity/);
      if (gesture === "drag") {
        const control = canvas.locator('[data-session-tactical-handle="control"]');
        await expect(control).toBeInViewport();
        const box = await control.boundingBox();
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        await drag(page, [cx, cy], [cx, cy - 24]);
        const edited = (await saved())[i];
        expect(edited).toMatchObject({ id: arc.id, x: arc.x, y: arc.y, x2: arc.x2, y2: arc.y2 });
        expect(edited.controlY).toBeLessThan(arc.controlY);
        expect(await geometry()).not.toBe(before);
      }
    }
    expect(await board.locator("[data-session-tactical-canvas-wrap]").boundingBox()).toEqual(bounds);
    if (gesture === "drag") {
      const edited = await saved();
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-session-open-tacticalboard]").click();
      for (const [, type] of aerial) await expect(markFor(canvas, type)).toBeVisible();
      expect(await saved()).toEqual(edited);
      await board.locator("[data-session-close-tacticalboard]").click();
      await page.locator("[data-session-open-print]").click();
      const print = page.locator(".session-print-document");
      for (const [, type] of aerial) await expect(print.locator(".session-tactical-" + type)).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});

test("a freehand line and coaching text are independently erasable", async ({ page }) => {
  const { canvas, bounds, errors, saved, tool } = await openDrawing(page);
  const x = Math.round(bounds.x + bounds.width * .3);
  const y = Math.round(bounds.y + bounds.height * .5);
  await tool("Freehand").click();
  await drag(page, [x, y], [x + 90, y - 60], [x + 180, y + 60], [x + 270, y]);
  const stroke = canvas.locator(".session-tactical-freehand");
  await expect(stroke).toBeVisible();
  expect((await saved())[0].points.length).toBeGreaterThan(3);
  await tool("Text").click();
  const note = "Scan & turn";
  page.once("dialog", dialog => dialog.accept(note));
  await page.mouse.dblclick(x + 180, y - 90);
  const text = canvas.locator(".session-tactical-text");
  await expect(text).toHaveText(note);
  expect((await saved()).map(el => el.type)).toEqual(["freehand", "text"]);
  await tool("Erase").click();
  await text.click();
  await expect(text).toHaveCount(0);
  await expect(stroke).toBeVisible();
  await page.mouse.click(x + 90, y - 60);
  await expect(stroke).toHaveCount(0);
  expect(await saved()).toEqual([]);
  expect(errors).toEqual([]);
});

test("draw passes and place equipment inside a zone without moving or losing the zone", async ({ page }) => {
  const { canvas, bounds, errors, saved, tool } = await openDrawing(page);
  const x = Math.round(bounds.x + bounds.width * .25);
  const y = Math.round(bounds.y + bounds.height * .3);
  await tool("Zone").click();
  await drag(page, [x, y], [x + 350, y + 230]);
  const [zone] = await saved();
  expect(zone.type).toBe("zone");
  await tool("Pass").click();
  await drag(page, [x + 60, y + 65], [x + 200, y + 40]);
  const passes = canvas.locator(".session-tactical-pass");
  await expect(passes).toHaveCount(1);
  await page.mouse.click(x + 75, y + 120);
  await page.mouse.click(x + 210, y + 150);
  await expect(passes).toHaveCount(2);

  await tool("Cone").click();
  await page.mouse.dblclick(x + 275, y + 80);
  await expect(canvas.locator(".session-tactical-cone")).toBeVisible();
  const elements = await saved();
  expect(elements.map(el => el.type)).toEqual(["zone", "pass", "pass", "cone"]);
  expect(elements[0]).toEqual(zone);
  for (const { x, y, x2, y2 } of elements.slice(1)) {
    expect(Math.min(x, x2 ?? x)).toBeGreaterThan(zone.x);
    expect(Math.max(x, x2 ?? x)).toBeLessThan(zone.x2);
    expect(Math.min(y, y2 ?? y)).toBeGreaterThan(zone.y);
    expect(Math.max(y, y2 ?? y)).toBeLessThan(zone.y2);
  }
  await page.mouse.click(x + 250, y + 180);
  await expect(canvas.getByRole("button", { name: "Move Zone start point" })).toBeVisible();
  await expect(canvas.getByRole("button", { name: "Move Zone end point" })).toBeVisible();
  expect(await saved()).toEqual(elements);
  expect(errors).toEqual([]);
});

test("a saved distance follows pitch dimensions and supports undo and redo", async ({ page }) => {
  const { canvas, board, tool, bounds, errors } = await openDrawing(page);
  const { x, width } = await canvas.boundingBox();
  const y = Math.round(bounds.y + bounds.height / 2);
  const measure = canvas.locator(".session-tactical-measurement.is-distance");
  await tool("Measure").click();
  await drag(page, [x + width * .2, y], [x + width * .6, y]);
  await tool("Blue").click();
  await expect(measure).toBeVisible();
  expect(parseFloat(await measure.textContent())).toBeCloseTo(26, 0);
  await board.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(measure).toHaveCount(0);
  await board.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(measure).toBeVisible();
  await board.locator("[data-session-tactical-pitch-mode]").selectOption("full-wide");
  expect(parseFloat(await measure.textContent())).toBeCloseTo(42, 0);
  await board.locator("[data-session-close-tacticalboard]").click();
  await page.locator("[data-session-open-print]").click();
  const printed = page.locator(".session-print-document .session-tactical-measurement.is-distance");
  await expect(printed).toBeVisible();
  expect(parseFloat(await printed.textContent())).toBeCloseTo(42, 0);
  expect(errors).toEqual([]);
});

test("a pass can finish on a player without moving or reselecting the player", async ({ page }) => {
  const { canvas, tool, bounds, errors, saved } = await openDrawing(page);
  const x = Math.round(bounds.x + bounds.width * .55);
  const y = Math.round(bounds.y + bounds.height * .55);
  await tool("Blue").click();
  await page.mouse.dblclick(x, y);
  const [player] = await saved();
  expect(player.type).toBe("blue-player");
  await tool("Pass").click();
  await page.mouse.click(x - 130, y + 40);
  await page.mouse.click(x, y);
  await expect(markFor(canvas, "pass")).toBeVisible();
  const [samePlayer, pass] = await saved();
  expect(samePlayer).toEqual(player);
  expect(pass.x2).toBeCloseTo(player.x, 1);
  expect(pass.y2).toBeCloseTo(player.y, 1);
  expect(errors).toEqual([]);
});
