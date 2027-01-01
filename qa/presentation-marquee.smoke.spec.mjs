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
      textBoxes: { board: boxes, cover: [{ ...boxes[0] }] },
      shapes: { board: [{ id: "square", type: "rect", x: 57, y: 16, width: 13, height: 16 }] },
      textFieldStyles: { board: {
        "textbox.label.text": { fontWeight: "700", motion: [{ effect: "fade-in", order: 1 }] },
        "shape.square": { motion: [{ effect: "slide-in", order: 2, trigger: "with" }] },
        "textbox.photo.text": { motion: [{ effect: "zoom-in", order: 3 }] },
        "textbox.keep.text": { textColor: "#127ead" },
      } },
    };
    if (slideId === "clip") {
      board.infoSlides.push({ id: "clip", layout: "video", title: "Replay", mediaKind: "video", mediaId: "clip-file" });
      board.slideOrder.push("clip");
      board.textBoxes.clip = [boxes[0]];
    }
    let store = { meetingDecks: { technical: { [date]: board } } };
    window.receiveNewText = () => { store.meetingDecks.technical[date].textBoxes.board[0].text = "Newer caption"; };
    window.writes = 0;
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      localMediaStore: { resolve: async id => {
        if (id === "photo") return { status: "ready", kind: "image", file };
        if (id === "clip-file") return { status: "ready", kind: "video", file: new File(["clip"], "clip.webm", { type: "video/webm" }) };
        return { status: "missing" };
      } },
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
async function drag(page, { from = [4, 8], to = [74, 43], hold = false } = {}) {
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
  test(`marquee: ${action} removes only intersecting objects in a single undoable edit`, async ({ page }) => {
    await open(page);
    const before = await deck(page);
    // Clip just the top of the row, or sweep back through the bottom-right of the label.
    const gesture = action === "Backspace" ? { from: [74, 43], to: [25, 27] } : { to: [60, 20] };
    await drag(page, gesture);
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
  await expect(text).toBeFocused();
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

const frames = page => slide(page).locator("[data-presentation-text-box-shell], [data-presentation-shape], [data-presentation-info-media-panel]").evaluateAll(elements =>
  Object.fromEntries(elements.map(el => {
    const { x, y } = el.getBoundingClientRect();
    return [el.dataset.presentationTextBoxId || el.dataset.presentationShapeId || el.dataset.presentationInfoMediaPanel, { x, y }];
  })));

const canvasObject = (page, id) => slide(page).locator(
  `[data-presentation-text-box-shell][data-presentation-text-box-id="${id}"], [data-presentation-shape-id="${id}"]`);
const selectedIds = page => selected(page).evaluateAll(elements =>
  elements.map(el => el.dataset.presentationTextBoxId || el.dataset.presentationShapeId).sort());

// Start inside any selected item, not on its drag handle. Let the test release
// the mouse so it can inspect the preview or interrupt the gesture.
async function moveGroup(page, id, dx, dy) {
  const box = await canvasObject(page, id).boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
}

function translatedFrames(initial, dx, dy) {
  return Object.fromEntries(Object.entries(initial).map(([id, position]) => [id, id === "keep" ? position : {
    x: expect.closeTo(position.x + dx, 0), y: expect.closeTo(position.y + dy, 0),
  }]));
}

function translatedDeck(initial, dx, dy, stationary = "keep") {
  const expected = structuredClone(initial);
  for (const item of [...expected.textBoxes.board, ...expected.shapes.board]) {
    if (item.id === stationary) continue;
    item.x = expect.closeTo(item.x + dx, 2);
    item.y = expect.closeTo(item.y + dy, 2);
  }
  return expected;
}

test("marquee: Cmd-click refines a partial selection before moving and deleting it", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  const { width, height } = await slide(page).boundingBox();
  await drag(page, { to: [59, 19], hold: true });
  expect(await selectedIds(page)).toEqual(["label", "photo", "square"]);
  await page.mouse.up();
  await canvasObject(page, "keep").click({ modifiers: ["Meta"] });
  await expect(remove(page)).toHaveAttribute("data-count", "4");
  await canvasObject(page, "photo").click({ modifiers: ["Meta"] });
  expect(await selectedIds(page)).toEqual(["keep", "label", "square"]);
  await expect(remove(page)).toHaveAttribute("data-count", "3");
  expect(await writes(page)).toBe(0);
  await moveGroup(page, "keep", -27, 35);
  await page.mouse.up();
  const moved = await deck(page);
  expect(moved).toEqual(translatedDeck(before, -27 / width * 100, 35 / height * 100, "photo"));
  expect(await writes(page)).toBe(1);
  await page.keyboard.press("Delete");
  const after = await deck(page);
  expect(after.textBoxes.board).toEqual(before.textBoxes.board.filter(box => box.id === "photo"));
  expect(after.shapes.board ?? []).toEqual([]);
  expect(await writes(page)).toBe(2);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(moved);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
});

// On macOS a physical Control-click is a secondary click, reserved for the context menu.
for (const key of process.platform === "darwin" ? ["Meta"] : ["Meta", "Control"]) {
  test(`marquee: ${key}-click extends a normal selection, toggles to empty and never enters text editing`, async ({ page }) => {
    await open(page);
    const initial = await deck(page);
    const text = slide(page).locator(".is-text .presentation-free-text-box");
    await canvasObject(page, "square").click();
    await text.hover();
    await page.keyboard.down(key);
    await page.mouse.down();
    // Releasing the modifier first must not turn the click into a text edit.
    await page.keyboard.up(key);
    await page.mouse.up();
    expect(await selectedIds(page)).toEqual(["label", "square"]);
    await expect(text).not.toBeFocused();
    await canvasObject(page, "square").click({ modifiers: [key] });
    expect(await selectedIds(page)).toEqual(["label"]);
    await expect(remove(page)).toHaveAttribute("data-count", "1");
    await moveGroup(page, "label", 25, 34);
    await page.mouse.up();
    const moved = await deck(page);
    expect(moved.textBoxes.board[0].x).toBeGreaterThan(initial.textBoxes.board[0].x);
    expect(moved.shapes).toEqual(initial.shapes);
    await text.click({ modifiers: [key] });
    await expect(selected(page)).toHaveCount(0);
    await expect(remove(page)).not.toBeVisible();
    await page.keyboard.press("Delete");
    expect(await writes(page)).toBe(1);
    expect(await deck(page)).toEqual(moved);
  });
}

test("marquee: extending a live text edit commits the latest text before deletion and Undo", async ({ page }) => {
  await open(page);
  const text = slide(page).locator(".is-text .presentation-free-text-box");
  await text.click();
  await text.fill("New caption");
  await canvasObject(page, "keep").click({ modifiers: ["ControlOrMeta"] });
  expect(await selectedIds(page)).toEqual(["keep", "label"]);
  await page.keyboard.press("Backspace");
  await expect(text).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveText("New caption");
});

test("marquee: toggling a distant item does not silently accept remote changes to the selection", async ({ page }) => {
  await open(page);
  await drag(page);
  await page.evaluate(() => window.receiveNewText());
  await canvasObject(page, "keep").click({ modifiers: ["Meta"] });
  await page.keyboard.press("Delete");
  expect(await writes(page)).toBe(0);
  expect((await deck(page)).textBoxes.board[0].text).toBe("Newer caption");
});

test("marquee move: dragging text previews and saves the entire group in one undoable edit", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  const initial = await frames(page);
  const { width, height } = await slide(page).boundingBox();
  await drag(page);
  await moveGroup(page, "label", 39, 83);
  const expected = translatedFrames(initial, 39, 83);
  await expect.poll(() => frames(page)).toEqual(expected);
  expect(await writes(page)).toBe(0);
  await page.mouse.up();
  expect(await writes(page)).toBe(1);
  const after = await deck(page);
  expect(after).toEqual(translatedDeck(before, 39 / width * 100, 83 / height * 100));
  await expect(selected(page)).toHaveCount(3);
  await page.evaluate(() => window.controller.render());
  await expect.poll(() => frames(page)).toEqual(expected);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  expect(await deck(page)).toEqual(after);
});

test("marquee move: a shape and then a photo can move the same selection up to shared edges", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  const { width, height } = await slide(page).boundingBox();
  await drag(page);
  await moveGroup(page, "square", -Math.round(width * .35), -Math.round(height * .21));
  await page.mouse.up();
  const corner = await deck(page);
  expect(corner).toEqual(translatedDeck(before, -10, -16));
  await expect(selected(page)).toHaveCount(3);
  // A second drag against the same edge must not create a phantom undo step.
  await moveGroup(page, "square", -32, -16);
  await page.mouse.up();
  expect(await writes(page)).toBe(1);
  expect(await deck(page)).toEqual(corner);
  await moveGroup(page, "photo", 55, 57);
  await page.mouse.up();
  const moved = await deck(page);
  expect(moved).toEqual(translatedDeck(corner, 55 / width * 100, 57 / height * 100));
  expect(await writes(page)).toBe(2);
  await expect(selected(page)).toHaveCount(3);
  await page.keyboard.press("Delete");
  expect((await deck(page)).textBoxes.board.map(box => box.id)).toEqual(["keep"]);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(moved);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(corner);
});

test("marquee move: a layout video panel keeps its offset relative to a text box across renders", async ({ page }) => {
  await open(page, "clip");
  const video = slide(page).locator("video.presentation-info-media-object");
  await expect(video).toHaveAttribute("src", /^blob:/);
  const before = await deck(page);
  const initial = await frames(page);
  const { width, height } = await slide(page).boundingBox();
  await drag(page, { from: [2, 2], to: [98, 98] });
  await expect(selected(page)).toHaveCount(2);
  await moveGroup(page, "label", -17, -8);
  await page.mouse.up();
  expect(await writes(page)).toBe(1);
  const clip = (await deck(page)).infoSlides.find(slide => slide.id === "clip");
  expect(clip.mediaOffsetX).toBeCloseTo(-17 / width * 100, 2);
  expect(clip.mediaOffsetY).toBeCloseTo(-8 / height * 100, 2);
  await page.evaluate(() => window.controller.render());
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => frames(page)).toEqual(translatedFrames(initial, -17, -8));
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
});

test("marquee move: Escape rolls back the preview and Delete cannot remove a group mid-drag", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  const initial = await frames(page);
  await drag(page);
  await moveGroup(page, "photo", 40, 75);
  await expect.poll(() => frames(page)).toEqual(translatedFrames(initial, 40, 75));
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await writes(page)).toBe(0);
  expect(await deck(page)).toEqual(before);
  await expect.poll(() => frames(page)).toEqual(initial);
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
});

test("object and slide groups never share selection and their moves undo independently", async ({ page }) => {
  await open(page);
  const strip = page.locator(".presentation-slide-tabs");
  const tab = key => strip.locator(`[data-slide-key="${key}"]`);
  const selectedTabs = strip.locator('[aria-pressed="true"]');
  const original = await deck(page);
  await drag(page);
  await moveGroup(page, "label", 45, 28);
  await page.mouse.up();
  await expect(selected(page)).toHaveCount(3);
  const movedObjects = await deck(page);

  await tab("board").click({ modifiers: ["Meta"] });
  await expect(selected(page)).toHaveCount(0);
  await tab("overview").click({ modifiers: ["Meta"] });
  await expect(selectedTabs).toHaveCount(2);
  await tab("overview").dragTo(tab("cover"), { targetPosition: { x: 5, y: 18 } });
  expect((await deck(page)).slideOrder).toEqual(["board", "overview", "cover"]);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(movedObjects);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(original);
  await drag(page);
  await expect(selectedTabs).toHaveCount(0);
  await expect(selected(page)).toHaveCount(3);
});

for (const failure of ["remote update", "storage failure"]) {
  test(`marquee move: ${failure} restores geometry and preserves text without recording a move`, async ({ page }) => {
    await open(page);
    const before = await deck(page);
    const initial = await frames(page);
    await drag(page);
    await moveGroup(page, "square", 40, 75);
    if (failure === "remote update") {
      await page.evaluate(() => window.receiveNewText());
      before.textBoxes.board[0].text = "Newer caption";
    } else {
      await page.evaluate(() => { window.failMarqueeSave = true; });
    }
    await page.mouse.up();
    const message = page.locator("[data-presentation-object-actions] [role=alert]");
    await expect(message).toBeVisible();
    await expect(message).toContainText(failure === "remote update" ? "Selection changed" : "Could not save");
    expect(await writes(page)).toBe(0);
    expect(await deck(page)).toEqual(before);
    await expect.poll(() => frames(page)).toEqual(initial);
    await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
  });
}
