import { expect } from "@playwright/test";

export const slide = page => page.locator(".presentation-stage > .presentation-slide");
export const selected = page => slide(page).locator(".is-marquee-selected");
export const deck = page => page.evaluate(() => {
  const { updatedAt, ...content } = window.controller.getDeckForDate();
  return content;
});
export const writes = page => page.evaluate(() => window.writes);

export async function open(page, slideId = "board", styles = null) {
  await page.route("**/marquee-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/marquee-harness");
  await page.evaluate(async ({ slideId, styles }) => {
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
      shapes: { board: [{ id: "square", type: "rect", x: 57, y: 16, width: 13, height: 16, opacity: 65 }] },
      textFieldStyles: { board: styles ?? {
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
  }, { slideId, styles });
  await expect(slide(page)).toHaveAttribute("data-presentation-slide-id", slideId);
  if (slideId === "board") await expect(slide(page).locator("img.presentation-local-media-object")).toHaveAttribute("src", /^blob:/);
}

// Real mouse input, including pointer capture and the browser's click after pointerup.
export async function drag(page, { from = [4, 8], to = [74, 43], hold = false } = {}) {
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

export const canvasObject = (page, id) => slide(page).locator(
  `[data-presentation-text-box-shell][data-presentation-text-box-id="${id}"], [data-presentation-shape-id="${id}"]`);
export const selectedIds = page => selected(page).evaluateAll(elements =>
  elements.map(el => el.dataset.presentationTextBoxId || el.dataset.presentationShapeId).sort());
