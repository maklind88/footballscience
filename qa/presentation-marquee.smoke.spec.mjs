import { expect, test } from "@playwright/test";

const slide = page => page.locator(".presentation-stage > .presentation-slide");
const selected = page => slide(page).locator(".is-marquee-selected");
const remove = page => page.locator("[data-presentation-delete-object]");
const deck = page => page.evaluate(() => {
  const { updatedAt, ...content } = window.controller.getDeckForDate();
  return content;
});
const writes = page => page.evaluate(() => window.writes);

async function open(page, slideId = "board") {
  await page.route("**/marquee-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/marquee-harness");
  await page.evaluate(async slideId => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>';
    const file = new File([svg], "photo.svg", { type: "image/svg+xml" });
    const date = "2027-01-03";
    const boxes = [
      { id: "label", kind: "text", text: "Caption", x: 10, y: 16, width: 18, height: 14 },
      { id: "photo", kind: "image", mediaId: "photo", x: 34, y: 16, width: 16, height: 16 },
      { id: "keep", kind: "symbol", text: "✓", x: 77, y: 16, width: 15, height: 16 },
    ];
    const board = {
      infoSlides: [{ id: "board", layout: "blank", canvasOnly: true, precisionCanvas: true, title: "Board" }],
      slideOrder: ["cover", "board"],
      textBoxes: { board: boxes, cover: [boxes[0]] },
      shapes: { board: [{ id: "square", type: "rect", x: 57, y: 16, width: 13, height: 16 }] },
      textFieldStyles: { board: {
        "textbox.label.text": { fontWeight: "700", motion: [{ effect: "fade-in", order: 1 }] },
        "shape.square": { motion: [{ effect: "slide-in", order: 2, trigger: "with" }] },
        "textbox.photo.text": { motion: [{ effect: "zoom-in", order: 3 }] },
        "textbox.keep.text": { textColor: "#127ead" },
      } },
    };
    let store = { meetingDecks: { technical: { [date]: board } } };
    window.receiveNewText = () => { store.meetingDecks.technical[date].textBoxes.board[0].text = "Newer caption"; };
    window.writes = 0;
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      localMediaStore: { resolve: async id => id === "photo" ? { status: "ready", kind: "image", file } : { status: "missing" } },
      getTodayValue: () => date, getDraftScope: () => "marquee",
      readJson: (key, fallback) => key === dashboardPresentationStorageKey ? structuredClone(store) : fallback,
      writeJson: (key, data) => {
        if (key === dashboardPresentationStorageKey) {
          if (window.failMarqueeSave) throw new Error("Storage unavailable");
          window.writes++;
          store = structuredClone(data);
        }
      },
      isEditableTarget: el => Boolean(el.closest("input,textarea,select,[contenteditable=true]")),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "technical", { slideId });
  }, slideId);
  await expect(slide(page)).toHaveAttribute("data-presentation-slide-id", slideId);
  if (slideId === "board") await expect(slide(page).locator("img.presentation-local-media-object")).toHaveAttribute("src", /^blob:/);
}

// Real mouse input, including pointer capture and the browser's click after pointerup.
async function drag(page, { from = [4, 8], to = [84, 43], hold = false } = {}) {
  const bounds = await slide(page).boundingBox();
  const point = ([x, y]) => [bounds.x + bounds.width * x / 100, bounds.y + bounds.height * y / 100];
  await page.mouse.move(...point(from));
  await page.mouse.down();
  await page.mouse.move(...point(to), { steps: 7 });
  await expect(page.locator(".presentation-marquee")).toBeVisible();
  if (!hold) {
    await page.mouse.up();
    await expect(page.locator(".presentation-marquee")).toHaveCount(0);
  }
}

for (const action of ["Delete", "Backspace", "button"]) {
  test(`marquee: ${action} removes only fully enclosed objects in a single undoable edit`, async ({ page }) => {
    await open(page);
    const before = await deck(page);
    await drag(page, action === "Backspace" ? { from: [84, 43], to: [4, 8] } : {});
    await expect(selected(page)).toHaveCount(3);
    await expect(slide(page).locator('[data-presentation-text-box-shell][data-presentation-text-box-id="keep"]')).not.toHaveClass(/is-marquee-selected/);
    await expect(remove(page)).toBeVisible();
    expect(await writes(page)).toBe(0);
    if (action === "button") await remove(page).click();
    else await page.keyboard.press(action);

    await expect(slide(page).locator("[data-presentation-text-box-shell]")).toHaveCount(1);
    await expect(slide(page).locator("[data-presentation-shape]")).toHaveCount(0);
    await expect(remove(page)).not.toBeVisible();
    expect(await writes(page)).toBe(1);
    const after = await deck(page);
    expect(after.textBoxes.board.map(box => box.id)).toEqual(["keep"]);
    expect(after.textBoxes.cover).toEqual(before.textBoxes.cover);
    expect(after.textFieldStyles.board).toEqual({ "textbox.keep.text": before.textFieldStyles.board["textbox.keep.text"] });
    expect(after.slideOrder).toEqual(before.slideOrder);

    await page.keyboard.press("ControlOrMeta+z");
    expect(await deck(page)).toEqual(before);
    await expect(slide(page).locator("img.presentation-local-media-object")).toHaveAttribute("src", /^blob:/);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    expect(await deck(page)).toEqual(after);
  });
}

test("marquee: Escape during or after dragging, blank click and changing slide clear selection without saving", async ({ page }) => {
  await open(page);
  const initial = await deck(page);
  for (const cancel of ["during", "after", "click", "navigate"]) {
    await drag(page, { hold: cancel === "during" });
    if (cancel !== "during") await expect(selected(page)).toHaveCount(3);
    if (cancel === "click") await slide(page).click({ position: { x: 24, y: 30 } });
    if (cancel === "navigate") await page.getByRole("button", { name: "Go to Cover", exact: true }).click();
    if (cancel === "during" || cancel === "after") await page.keyboard.press("Escape");
    if (cancel === "during") await page.mouse.up();
    await expect(slide(page)).toBeVisible();
    await expect(selected(page)).toHaveCount(0);
    await expect(remove(page)).not.toBeVisible();
    await page.keyboard.press("Delete");
    expect(await writes(page)).toBe(0);
    expect(await deck(page)).toEqual(initial);
  }
});

test("marquee: selecting across a built-in title never deletes the title or the slide", async ({ page }) => {
  await open(page, "cover");
  const title = slide(page).locator('[data-presentation-text-field="cover.title"]');
  const original = await title.innerText();
  await drag(page, { to: [98, 88] });
  await page.keyboard.press("Backspace");
  await expect(slide(page).locator("[data-presentation-text-box-shell]")).toHaveCount(0);
  await expect(title).toHaveText(original);
  expect(await writes(page)).toBe(1);
});

test("marquee: typing owns Backspace, then bulk undo restores the latest text", async ({ page }) => {
  await open(page);
  await drag(page);
  const text = slide(page).locator(".is-text .presentation-free-text-box");
  await text.click();
  await text.fill("Updated!");
  await text.press("Backspace");
  await expect(text).toHaveText("Updated");
  await expect(selected(page)).toHaveCount(0);
  await drag(page);
  await page.keyboard.press("Delete");
  await expect(text).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveText("Updated");
  await expect(page.locator("[data-presentation-draft-recovery]")).toHaveCount(0);
});

test("marquee: newer content received during the gesture is never overwritten on drop or Delete", async ({ page }) => {
  await open(page);
  await drag(page, { hold: true });
  await page.evaluate(() => window.receiveNewText());
  await page.mouse.up();
  await page.keyboard.press("Delete");
  await expect(page.locator("[data-presentation-object-actions] [role=alert]")).toContainText("Selection changed");
  expect(await writes(page)).toBe(0);
  expect((await deck(page)).textBoxes.board[0].text).toBe("Newer caption");
  await page.evaluate(() => window.controller.render());
  await expect(selected(page)).toHaveCount(0);
  await expect(remove(page)).toHaveCount(0);
  await page.keyboard.press("Delete");
  expect(await writes(page)).toBe(0);
});

test("marquee: a failed save keeps the selection and history intact for retry", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  await drag(page);
  await page.evaluate(() => { window.failMarqueeSave = true; });
  await remove(page).click();
  await expect(selected(page)).toHaveCount(3);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
  expect(await deck(page)).toEqual(before);
  expect(await writes(page)).toBe(0);

  await page.evaluate(() => { window.failMarqueeSave = false; });
  await remove(page).click();
  await expect(slide(page).locator("[data-presentation-text-box-shell]")).toHaveCount(1);
  expect(await writes(page)).toBe(1);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
});

test("marquee: removing only the first build keeps its surviving shape on a separate click", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  await drag(page, { to: [31, 42] });
  await page.keyboard.press("Delete");
  const after = await deck(page);
  expect(after.textBoxes.board.map(box => box.id)).toEqual(["photo", "keep"]);
  expect(after.textFieldStyles.board["textbox.label.text"]).toBeUndefined();
  const [step] = after.textFieldStyles.board["shape.square"].motion;
  expect(step.effect).toBe("slide-in");
  expect(step.trigger ?? "click").toBe("click");
  expect(after.shapes).toEqual(before.shapes);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("[data-presentation-start]").click();
  const shape = slide(page).locator("[data-presentation-shape]");
  const photo = slide(page).locator(".is-image.has-image");
  await expect(shape).toHaveCSS("opacity", "0");
  await page.keyboard.press("ArrowRight");
  await expect(shape).toHaveCSS("opacity", "1");
  await expect(photo).toHaveCSS("opacity", "0");
  await page.keyboard.press("ArrowRight");
  await expect(photo).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-presentation-start]")).toBeVisible();
  // The toolbar may be visible while the browser is still exiting fullscreen.
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
});
