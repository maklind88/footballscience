import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-12-25";
test.use({ viewport: { width: 1470, height: 753 } });

const tools = [
  "blue-player", "red-player", "neutral-player", "ball", "ball-pile", "coach",
  "cone", "mini-goal", "big-goal", "mannequin", "pole", "gate",
];

async function openBoard(page) {
  await page.addInitScript(({ key, date }) => {
    if (localStorage.getItem(key)) return;
    const block = { id: "objects", label: "Block 1", title: "New Exercise", minutes: 15,
      diagram: "empty", tacticalPitchMode: "full", tacticalElements: [] };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "placement", date, title: "QA", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { key, date });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await page.locator("[data-session-open-tacticalboard]").click();
  const board = page.getByRole("dialog", { name: "Tacticalboard", exact: true });
  await expect(board).toBeVisible();
  return board;
}

const read = page => page.evaluate(({ key, date }) =>
  JSON.parse(localStorage.getItem(key)).sessions[date].blocks[0].tacticalElements, { key, date });

async function moveMarker(page, session, marker) {
  const box = await marker.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (session) {
    const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x, y }]);
    await send("touchMove", [{ x: x + 20, y: y + 10 }]);
    await send("touchMove", [{ x: x + 40, y: y + 20 }]);
    await send("touchEnd", []);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 5 });
    await page.mouse.up();
  }
}

for (const touch of [false, true]) {
  test.describe(touch ? "touch placement" : "mouse placement", () => {
    test.use({ hasTouch: touch });
    test("each player and equipment tool places once, moves and survives reload", async ({ page }) => {
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      const session = touch ? await page.context().newCDPSession(page) : null;
      const board = await openBoard(page);
      const canvas = board.locator("[data-session-tactical-canvas]");
      const pitch = await canvas.boundingBox();
      const viewport = board.locator("[data-session-tactical-canvas-wrap]");
      const bounds = await viewport.boundingBox();
      let saved = [];
      for (const [index, tool] of tools.entries()) {
        await test.step(tool, async () => {
          const button = board.locator(`[data-session-tactical-tool="${tool}"]`);
          if (touch) await button.tap();
          else await button.click();
          await expect(button).toHaveAttribute("aria-pressed", "true");
          const x = Math.round(pitch.x + pitch.width * (.11 + .23 * (index % 4)));
          const y = Math.round(bounds.y + bounds.height * (.29 + .25 * Math.floor(index / 4)));
          if (touch) await page.touchscreen.tap(x, y);
          else {
            await page.mouse.click(x + 65, y);
            expect(await read(page)).toEqual(saved);
            await page.mouse.dblclick(x, y);
          }
          const type = tool === "ball-pile" ? "ball" : tool;
          const count = tool === "ball-pile" ? 6 : 1;
          const markers = canvas.locator(`.session-tactical-${type}.is-selected`);
          await expect(markers).toHaveCount(count);
          const placed = (await read(page)).slice(saved.length);
          expect(placed.map(el => el.type)).toEqual(Array(count).fill(type));
          const centre = await markers.evaluateAll(nodes => {
            const boxes = nodes.map(node => node.getBoundingClientRect());
            return {
              x: (Math.min(...boxes.map(box => box.left)) + Math.max(...boxes.map(box => box.right))) / 2,
              y: (Math.min(...boxes.map(box => box.top)) + Math.max(...boxes.map(box => box.bottom))) / 2,
            };
          });
          expect(Math.abs(centre.x - x)).toBeLessThan(1);
          expect(Math.abs(centre.y - y)).toBeLessThan(1);
          await moveMarker(page, session, markers.first());
          const moved = await read(page);
          expect(moved.slice(0, saved.length)).toEqual(saved);
          expect(moved).toHaveLength(saved.length + count);
          placed.forEach((item, i) => {
            const actual = moved[saved.length + i];
            expect(actual.id).toBe(item.id);
            expect((actual.x - item.x) * pitch.width / 100).toBeCloseTo(40, -1);
            expect((actual.y - item.y) * pitch.height / 100).toBeCloseTo(20, -1);
          });
          saved = moved;
          expect(await viewport.boundingBox()).toEqual(bounds);
        });
      }
      await page.reload();
      await page.locator("[data-session-open-tacticalboard]").click();
      await expect(canvas.locator(".session-tactical-marker")).toHaveCount(saved.length);
      expect(await read(page)).toEqual(saved);
      expect(errors).toEqual([]);
    });
  });
}

test("double-clicking a player opens number choices and keeps the inspector in sync", async ({ page }) => {
  const board = await openBoard(page);
  const canvas = board.locator("[data-session-tactical-canvas]");
  await board.locator('[data-session-tactical-tool="blue-player"]').click();
  await canvas.dblclick({ position: { x: 250, y: 300 } });
  const player = canvas.locator(".session-tactical-blue-player");
  await expect(player).toHaveCount(1);
  await player.dblclick();
  await expect(board.locator(".session-tactical-number-picker")).toBeVisible();
  await board.locator('[data-session-tactical-number="9"]').click();
  await expect(player).toHaveText("9");
  await expect(board.locator("[data-tactical-player-label]")).toHaveValue("9");
  expect((await read(page)).map(el => el.playerNumber)).toEqual(["9"]);
});

test("selecting an existing red player leaves the blue tool blue", async ({ page }) => {
  const board = await openBoard(page);
  const canvas = board.locator("[data-session-tactical-canvas]");
  await board.locator('[data-session-tactical-tool="red-player"]').click();
  await canvas.dblclick({ position: { x: 200, y: 250 } });
  await board.locator('[data-session-tactical-tool="blue-player"]').click();
  await canvas.locator(".session-tactical-red-player").click();
  await canvas.dblclick({ position: { x: 400, y: 250 } });
  await expect(canvas.locator(".session-tactical-blue-player")).toHaveCSS("border-top-color", "rgb(29, 139, 255)");
  await expect(canvas.locator(".session-tactical-red-player")).toHaveCSS("border-top-color", "rgb(255, 79, 79)");
});
