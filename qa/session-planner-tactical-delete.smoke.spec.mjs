import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-12-25";

async function boot(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1470, height: 753 });
  await page.addInitScript(({ key, date }) => {
    if (localStorage.getItem(key)) return;
    const block = { id: "delete", label: "Block 1", title: "New Exercise", minutes: 15,
      diagram: "empty", tacticalPitchMode: "full", tacticalElements: [] };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "deletion-test", date, title: "QA", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { key, date });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  const board = page.getByRole("dialog", { name: "Tacticalboard", exact: true });
  const canvas = board.locator("[data-session-tactical-canvas]");
  const tool = name => board.locator(".session-tacticalboard-toolbox").getByRole("button", { name, exact: true });
  const action = name => board.getByRole("button", { name, exact: true });
  const savedTypes = () => page.evaluate(({ key, date }) =>
    JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0].tacticalElements.map(item => item.type), { key, date });
  return { errors, board, canvas, tool, action, savedTypes };
}

for (const method of ["Delete selected", "Backspace", "Delete", "Erase"]) {
  test(`remove a dotted zone then a goal via ${method}`, async ({ page }) => {
    const { errors, board, canvas, tool, action, savedTypes } = await boot(page);
    const goal = canvas.locator(".session-tactical-mini-goal");
    const zone = canvas.locator(".session-tactical-shape-hit-target");
    await tool("Goal").click();
    await canvas.dblclick({ position: { x: 150, y: 110 } });
    await expect(goal).toHaveCount(1);

    await tool("Zone").click();
    const style = board.locator("[data-session-tactical-style]");
    await style.focus();
    await style.selectOption("dotted");
    const pitch = await canvas.boundingBox();
    await page.mouse.move(pitch.x + 250, pitch.y + 145);
    await page.mouse.down();
    await page.mouse.move(pitch.x + 430, pitch.y + 315, { steps: 6 });
    await page.mouse.up();
    await expect(style).not.toBeFocused();
    await expect(zone).toHaveCount(1);
    await expect(board.locator("[data-session-tactical-arrange-count]")).toHaveText("1 selected");
    if (method === "Delete") {
      const width = board.locator("[data-session-tactical-width]");
      await width.focus();
      await width.press("ArrowRight");
      await expect(width).toHaveValue("0.5");
    }

    const remove = async target => {
      if (method === "Erase") {
        await tool("Erase").click();
        await target.click();
      } else if (method === "Delete selected") await action(method).click();
      else await page.keyboard.press(method);
      await expect(target).toHaveCount(0);
    };
    await remove(zone);
    expect(await savedTypes()).toEqual(["mini-goal"]);
    if (method === "Delete" || method === "Backspace") {
      await page.keyboard.press("ControlOrMeta+z");
      await expect(zone).toHaveCount(1);
      await action("Redo").click();
      await expect(zone).toHaveCount(0);
    }

    if (method !== "Erase") await goal.click();
    if (method === "Backspace") await board.locator("[data-session-tactical-color]").focus();
    if (method === "Delete") await style.focus();
    await remove(goal);
    expect(await savedTypes()).toEqual([]);
    await page.reload();
    await page.locator("[data-session-open-tacticalboard]").click();
    await expect(canvas).toBeVisible();
    await expect(goal).toHaveCount(0);
    await expect(zone).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
