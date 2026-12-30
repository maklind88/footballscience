import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1470, height: 753 } });

async function openPitch(page, mode = "full") {
  await page.addInitScript((mode) => {
    const key = "football-session-planner-v3";
    if (localStorage.getItem(key)) return;
    const date = "2026-12-25";
    const block = {
      id: "pitch", label: "Block 1", title: "Goal movement", minutes: 15,
      diagram: "empty", tacticalPitchMode: mode,
      tacticalElements: [{ id: "extra", type: "big-goal", x: 25, y: 18 }],
    };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "goals", date, title: "QA", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, mode);
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  const board = page.getByRole("dialog", { name: "Tacticalboard", exact: true });
  await expect(board).toBeVisible();
  return board;
}

async function dragGoal(page, goal, touch, dx, dy) {
  await goal.scrollIntoViewIfNeeded();
  const box = await goal.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch) {
    const session = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x, y }]);
    await send("touchMove", [{ x: x + dx / 2, y: y + dy / 2 }]);
    await send("touchMove", [{ x: x + dx, y: y + dy }]);
    await send("touchEnd", []);
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  }
  return { x: x + dx, y: y + dy };
}

for (const touch of [false, true]) {
  test.describe(touch ? "touch" : "mouse", () => {
    test.use({ hasTouch: touch });
    test("moving a pitch goal leaves its line clear until the moved goal is deleted", async ({ page }) => {
      const board = await openPitch(page);
      const top = board.locator(".session-pitch-goal-top");
      const bottom = board.locator(".session-pitch-goal-bottom");
      const extra = board.locator('[data-session-tactical-element-id="extra"]');
      const moved = board.locator('.session-tactical-big-goal:not([data-session-tactical-element-id="extra"])');
      await expect(top.locator(".session-goal-posts")).toBeHidden();
      const drop = await dragGoal(page, top, touch, 105, 180);
      await expect(moved).toHaveCount(1);
      await expect(moved.locator(".session-goal-posts")).toBeVisible();
      await expect(bottom.locator(".session-goal-posts")).toBeHidden();
      await expect(top).toBeHidden();
      await expect(bottom).toBeVisible();
      await expect(extra).toBeVisible();
      const placed = await moved.boundingBox();
      expect(Math.abs(placed.x + placed.width / 2 - drop.x)).toBeLessThan(2);
      expect(Math.abs(placed.y + placed.height / 2 - drop.y)).toBeLessThan(2);

      if (!touch) {
        await page.reload();
        await page.locator("[data-session-open-tacticalboard]").click();
        await expect(top).toBeHidden();
        await expect(moved).toBeVisible();
        await expect(moved.locator(".session-goal-posts")).toBeVisible();
        await extra.click();
        await page.keyboard.press("Delete");
        await expect(extra).toHaveCount(0);
        await expect(top).toBeHidden();
        await moved.click();
      }
      const remove = board.locator("[data-session-delete-tactical-selected]");
      if (touch) await remove.tap();
      else await remove.click();
      await expect(moved).toHaveCount(0);
      await expect(top).toBeVisible();
      await expect(top.locator(".session-goal-posts")).toBeHidden();
      await expect(bottom).toBeVisible();
      if (touch) await expect(extra).toBeVisible();

      await board.locator('[data-session-undo-board="tactical"]').click();
      await expect(moved).toBeVisible();
      await expect(moved.locator(".session-goal-posts")).toBeVisible();
      await expect(top).toBeHidden();
      await board.locator('[data-session-redo-board="tactical"]').click();
      await expect(top).toBeVisible();
      await expect(top.locator(".session-goal-posts")).toBeHidden();
      await expect(moved).toHaveCount(0);
    });
  });
}

test.describe("touch after a pitch drag", () => {
  test.use({ hasTouch: true });
  test("Delete selected ignores swipes and activates once even without a browser click", async ({ page }) => {
    const board = await openPitch(page);
    await dragGoal(page, board.locator(".session-pitch-goal-top"), true, 105, 180);
    const moved = board.locator('.session-tactical-big-goal.is-selected');
    await expect(moved).toHaveCount(1);
    const remove = board.locator("[data-session-delete-tactical-selected]");
    const taps = await page.evaluateHandle(() => {
      const activations = [];
      document.addEventListener("click", event => {
        if (event.target.closest("[data-session-delete-tactical-selected]")) activations.push("delete");
      }, true);
      return activations;
    });
    await dragGoal(page, remove, true, 0, -55);
    await expect(moved).toHaveCount(1);
    expect(await taps.jsonValue()).toEqual([]);
    // Simulate a browser suppressing the compatibility click after the pitch gesture.
    await remove.evaluate(button => button.addEventListener("touchend", event => event.preventDefault(),
      { once: true, passive: false }));
    await remove.tap();
    await expect(board.locator(".session-pitch-goal-top")).toBeVisible();
    expect(await taps.jsonValue()).toEqual(["delete"]);
    await expect(board.locator('[data-session-tactical-element-id="extra"]')).toBeVisible();
  });
});

test("the right goal on a wide pitch keeps its orientation and restores independently", async ({ page }) => {
  const board = await openPitch(page, "full-wide");
  const right = board.locator(".session-pitch-goal-bottom");
  await dragGoal(page, right, false, -140, 40);
  await expect(right).toBeHidden();
  await expect(board.locator(".session-pitch-goal-top")).toBeVisible();
  const goal = board.locator(".session-tactical-big-goal.is-selected");
  await expect(goal).toHaveCSS("--session-tactical-rotation", "90deg");
  await page.keyboard.press("Backspace");
  await expect(right).toBeVisible();
  await expect(board.locator(".session-tactical-big-goal")).toHaveCount(1);
});

test("both nets can move without resizing the pitch, and reset per frame", async ({ page }) => {
  const board = await openPitch(page, "full-wide");
  const surface = board.locator("[data-session-tactical-canvas]");
  const left = board.locator(".session-pitch-goal-top");
  const right = board.locator(".session-pitch-goal-bottom");
  const before = await surface.boundingBox();
  await dragGoal(page, left, false, 150, -65);
  const moved = board.locator(".session-tactical-big-goal.is-selected");
  await expect(moved).toHaveCSS("--session-tactical-rotation", "270deg");
  await dragGoal(page, moved, false, 65, 95);
  await expect(left).toHaveCount(0);
  await right.press("Enter");
  await expect(moved).toBeFocused();
  await moved.press("ArrowLeft");
  await expect(board.locator(".session-pitch-goal-photo")).toHaveCount(0);
  await expect(board.locator(".session-tactical-big-goal")).toHaveCount(3);
  expect(await surface.boundingBox()).toEqual(before);
  await board.locator("[data-session-add-tactical-frame]").click();
  await expect(board.locator(".session-pitch-goal-photo")).toHaveCount(0);
  await board.getByRole("button", { name: "Erase", exact: true }).click();
  await board.locator('.session-tactical-big-goal[data-session-tactical-element-id="tactical-pitch-goal-bottom"]').click();
  await expect(right).toBeVisible();
  await expect(left).toHaveCount(0);
  await board.locator("[data-session-tactical-frame]").first().click();
  await expect(right).toHaveCount(0);
  await board.locator("[data-session-close-tacticalboard]").click();
  await page.locator("[data-session-open-print]").click();
  const print = page.locator(".session-print-document");
  await expect(print.locator(".session-tactical-big-goal image")).toHaveCount(3);
  await expect(print.locator(".session-tactical-big-goal .session-goal-posts:visible")).toHaveCount(3);
  await expect(print.locator(".session-pitch-goal-photo")).toHaveCount(0);
});

test("a double click or an aborted drag leaves no objects on the pitch", async ({ page }) => {
  const board = await openPitch(page, "attacking-half");
  const top = board.locator(".session-pitch-goal-top");
  await top.dblclick();
  await expect(board.locator(".session-tactical-marker")).toHaveCount(1);
  const start = await top.boundingBox();
  await page.mouse.move(start.x + 25, start.y + 20);
  await page.mouse.down();
  await expect(top.locator(".session-goal-posts")).toBeHidden();
  await page.mouse.move(start.x + 65, start.y + 140, { steps: 4 });
  await expect(top.locator(".session-goal-posts")).toBeVisible();
  const moving = await top.boundingBox();
  expect(moving.x - start.x).toBeCloseTo(40, 0);
  expect(moving.y - start.y).toBeCloseTo(120, 0);
  await expect(board.locator(".session-tactical-big-goal")).toHaveCount(1);
  await page.mouse.move(10, 10);
  await page.mouse.up();
  expect(await top.boundingBox()).toEqual(start);
  await expect(top.locator(".session-goal-posts")).toBeHidden();
  await expect(board.locator(".session-tactical-marker")).toHaveCount(1);
});
