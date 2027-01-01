import { expect, test } from "@playwright/test";

const slide = page => page.locator(".presentation-stage > .presentation-slide");
const objects = page => slide(page).locator("[data-presentation-text-box-shell]");
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function openBlank(page, type = "technical") {
  await page.setViewportSize({ width: 1028, height: 766 });
  await page.route("**/presentation-paste-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/presentation-paste-harness");
  await mountEditor(page, type);
}

async function mountEditor(page, type) {
  await page.evaluate(async type => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const { createPresentationLocalMediaStore } =
      await import("/src/modules/presentation-mode/presentation-local-media-store.mjs");
    const media = createPresentationLocalMediaStore({ win: window });
    const date = "2027-01-03";
    const deck = { overviewHidden: true, infoSlides: [{ id: "kickoff", title: "Blank", layout: "blank", canvasOnly: true }] };
    if (!localStorage.getItem(key)) {
      const store = type === "technical" ? { meetingDecks: { technical: { [date]: deck } } } : { decks: { [date]: deck } };
      localStorage.setItem(key, JSON.stringify(store));
    }
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date,
      localMediaStore: {
        resolve: media.resolve,
        remove: media.remove,
        async save(args) {
          if (window.failMedia === args.file.name) throw new Error("Quota exceeded");
          if (window.delayMedia) await new Promise(resolve => { window.resumeMedia = resolve; });
          return media.save(args);
        },
      },
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => { if (!window.skipWrite) localStorage.setItem(name, JSON.stringify(value)); },
      isEditableTarget: target => Boolean(target.closest("input,textarea,select,[contenteditable=true]")),
    });
    controller.bindInteractions();
    controller.open(date, type);
    window.controller = controller;
  }, type);
  await button(page, "Go to Blank").click();
  await expect(slide(page).locator(".presentation-info-title")).toHaveCount(0);
  await slide(page).click();
}

// A synthetic event tests the browser's normal paste target without accessing the OS clipboard.
function paste(page, { image = false, text = "", html = "" } = {}) {
  return page.evaluate(async ({ image, text, html }) => {
    const clipboardData = new DataTransfer();
    if (text) clipboardData.setData("text/plain", text);
    if (html) clipboardData.setData("text/html", html);
    if (image) {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 400;
      canvas.getContext("2d").fillRect(0, 0, 600, 400);
      const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      for (const name of image === true ? ["image.png"] : image) {
        clipboardData.items.add(new File([png], name, { type: "image/png" }));
      }
    }
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  }, { image, text, html });
}

async function drag(page, target, dx, dy) {
  const rect = await target.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

test("Technical Staff kickoff pastes a PNG once, supports undo, redo, move, resize and reload", async ({ page }) => {
  await openBlank(page);
  expect(await paste(page, { image: true, text: "image.png", html: '<img src="cid:photo">' })).toBe(true);
  const box = objects(page);
  const image = box.locator("img");
  await expect(image).toHaveJSProperty("naturalWidth", 600);
  await expect(box).toHaveCount(1);
  await expect(box.locator("figcaption")).toHaveCount(0);
  await button(page, "Undo").click();
  await expect(box).toHaveCount(0);
  await button(page, "Redo").click();
  await expect(image).toHaveJSProperty("naturalHeight", 400);

  await box.click();
  const start = await box.boundingBox();
  await drag(page, box.locator('[data-presentation-resize-axis="se"]'), 75, 50);
  await expect.poll(async () => (await box.boundingBox()).height).toBeGreaterThan(start.height + 25);
  const resized = await box.boundingBox();
  expect(resized.width).toBeGreaterThan(start.width + 40);
  expect(resized.width / resized.height).toBeCloseTo(1.5, 1);
  await drag(page, box, 50, 30);
  await expect.poll(async () => (await box.boundingBox()).x).toBeGreaterThan(resized.x + 30);

  const saved = await page.evaluate(() => window.controller.getDeckForDate().textBoxes);
  expect(saved.kickoff).toMatchObject([{ kind: "image", mediaLocal: true, mediaMimeType: "image/png" }]);
  await button(page, "Go to Cover").click();
  await expect(box).toHaveCount(0);
  await page.reload();
  await mountEditor(page, "technical");
  await expect(image).toHaveJSProperty("naturalWidth", 600);
  expect(await page.evaluate(() => window.controller.getDeckForDate().textBoxes)).toEqual(saved);
});

test("Team canvas creates one editable multiline text box and leaves field paste to the browser", async ({ page }) => {
  await openBlank(page, "team");
  const text = "Kickoff\nPress & cover <together>";
  expect(await paste(page, { text, html: "<b>Other format</b>" })).toBe(true);
  const field = slide(page).getByRole("textbox", { name: "Text box", exact: true });
  await expect(field).toBeEditable();
  expect(await field.innerText()).toEqual(text);
  await expect(field).toBeFocused();
  expect(await paste(page, { text: "Native paste" })).toBe(false);
  await page.keyboard.type("!");
  expect(await field.innerText()).toEqual(text + "!");
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Go to Cover").click();
  await button(page, "Go to Blank").click();
  expect(await field.innerText()).toEqual(text + "!");
});

test("An image pasted at the text caret is a separate object and preserves the latest typing", async ({ page }) => {
  await openBlank(page);
  await button(page, "Add text box").click();
  const field = slide(page).getByRole("textbox", { name: "Text box", exact: true });
  await page.keyboard.type("Keep this note");
  await expect(field).toBeFocused();
  expect(await paste(page, { image: true, text: "image.png" })).toBe(true);
  await expect(objects(page)).toHaveCount(2);
  await button(page, "Go to Cover").click();
  await button(page, "Go to Blank").click();
  await expect(objects(page).locator("img")).toHaveJSProperty("naturalWidth", 600);
  await expect(field).toHaveText("Keep this note");
  await expect(field.locator("img")).toHaveCount(0);
});

test("HTML-only paragraphs become editable lines of plain text", async ({ page }) => {
  await openBlank(page);
  expect(await paste(page, { html: "<p>one</p><p>two</p>" })).toBe(true);
  const field = slide(page).getByRole("textbox", { name: "Text box", exact: true });
  await expect(field).toBeEditable();
  expect(await field.innerText()).toBe("one\ntwo");
  await expect(field.locator("p")).toHaveCount(0);
});

test("A tall embedded screenshot keeps its proportions and pasted HTML cannot load remote content", async ({ page }) => {
  await openBlank(page);
  const requests = [];
  await page.route("**/unwanted.png", route => { requests.push(route.request().url()); return route.abort(); });
  const source = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 720;
    return canvas.toDataURL();
  });
  expect(await paste(page, { html: `<img src="${source}" onload="window.pasted = true">` })).toBe(true);
  await expect(objects(page).locator("img")).toHaveJSProperty("naturalHeight", 720);
  const rect = await objects(page).boundingBox();
  expect(rect.width / rect.height).toBeCloseTo(0.25, 2);
  expect(await paste(page, { html: '<img src="/unwanted.png"><script>window.pasted=true</script>' })).toBe(true);
  await expect(page.locator("dialog[open] [role=alert]")).toBeVisible();
  await expect(objects(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.pasted)).toBeUndefined();
  expect(requests).toEqual([]);
});

test("Oversized paste shows an error instead of silently truncating the text", async ({ page }) => {
  await openBlank(page);
  expect(await paste(page, { text: "x".repeat(5001) })).toBe(true);
  const alert = page.locator("dialog[open] [role=alert]");
  await expect(alert).toBeVisible();
  await expect(alert).not.toBeEmpty();
  await expect(objects(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.controller.getDeckForDate().textBoxes)).toEqual({});
});

test("A full slide rejects another object without replacing any saved boxes", async ({ page }) => {
  await openBlank(page);
  const { limit, saved } = await page.evaluate(async () => {
    const { maxTextBoxesPerSlide: limit } = await import("/src/modules/presentation-mode/presentation-deck-defaults.mjs");
    const kickoff = Array.from({ length: limit }, (_, i) => ({ id: "note-" + i, text: "Point " + i }));
    window.controller.writeDeckForDate("2027-01-03", deck => ({ ...deck, textBoxes: { kickoff } }));
    window.controller.render();
    return { limit, saved: window.controller.getDeckForDate().textBoxes };
  });
  await expect(objects(page)).toHaveCount(limit);
  await slide(page).click();
  expect(await paste(page, { image: true })).toBe(true);
  await expect(page.locator("dialog[open] [role=alert]")).toBeVisible();
  expect(await page.evaluate(() => window.controller.getDeckForDate().textBoxes)).toEqual(saved);
});

test("Retrying the second pasted file keeps the first image and never imports it twice", async ({ page }) => {
  await openBlank(page);
  await page.evaluate(() => { window.failMedia = "second.png"; });
  expect(await paste(page, { image: ["first.png", "second.png"] })).toBe(true);
  const dialog = page.getByRole("dialog", { name: "Insert files" });
  await expect(dialog.getByRole("alert")).toContainText("could not be saved");
  await expect(objects(page)).toHaveCount(1);
  await page.evaluate(() => { window.failMedia = false; });
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(objects(page)).toHaveCount(2);
  const boxes = await page.evaluate(() => window.controller.getDeckForDate().textBoxes.kickoff);
  expect(boxes.map(box => box.mediaName)).toEqual(["first.png", "second.png"]);
  expect(boxes[0].mediaId).not.toBe(boxes[1].mediaId);
  expect(boxes[0].x).not.toBe(boxes[1].x);
});

async function attachmentCount(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("football-science-presentation-media");
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("attachments").objectStore("attachments").count();
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
    open.onerror = () => reject(open.error);
  }));
}

test("An unconfirmed deck write leaves no orphan and retry adds just one image", async ({ page }) => {
  await openBlank(page);
  await page.evaluate(() => { window.skipWrite = true; });
  expect(await paste(page, { image: true })).toBe(true);
  const dialog = page.getByRole("dialog", { name: "Insert image" });
  await expect(dialog.getByRole("alert")).toContainText("could not be saved");
  expect(await attachmentCount(page)).toBe(0);
  await page.evaluate(() => { window.skipWrite = false; });
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(objects(page).locator("img")).toHaveJSProperty("naturalWidth", 600);
  expect(await attachmentCount(page)).toBe(1);
});

test("A delayed image cannot land on a different slide when the meeting reopens", async ({ page }) => {
  await openBlank(page);
  await page.evaluate(() => { window.delayMedia = true; });
  expect(await paste(page, { image: true })).toBe(true);
  await expect.poll(() => page.evaluate(() => Boolean(window.resumeMedia))).toBe(true);
  await page.evaluate(() => {
    window.controller.close();
    window.controller.open("2027-01-03", "technical", { slideId: "cover" });
    window.resumeMedia();
  });
  await expect(page.locator("dialog[open] [role=alert]")).toContainText("slide changed");
  expect(await attachmentCount(page)).toBe(0);
  await expect(objects(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.controller.getDeckForDate().textBoxes)).toEqual({});
});

test("No slide paste under a modal, while presenting or after closing the meeting", async ({ page }) => {
  await openBlank(page);
  await button(page, "Choose new slide layout").click();
  const dialog = page.locator("dialog.presentation-slide-chooser");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).focus();
  expect(await paste(page, { image: true })).toBe(false);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await button(page, "Start fullscreen").click();
  await expect(page.locator(".presentation-mode-shell")).toHaveClass(/is-presenting/);
  expect(await paste(page, { image: true })).toBe(false);
  expect(await paste(page, { text: "Leave presentation untouched" })).toBe(false);
  await page.evaluate(() => window.controller.close());
  expect(await paste(page, { image: true })).toBe(false);
  expect(await page.evaluate(() => window.controller.getDeckForDate("2027-01-03", "technical").textBoxes)).toEqual({});
});
