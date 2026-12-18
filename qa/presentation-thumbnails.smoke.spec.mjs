import { expect, test } from "@playwright/test";

async function open(page, useVideo = false) {
  await page.route("**/thumbnail-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/thumbnail-harness");
  await page.evaluate(async video => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const { createLineupBoardPair } = await import("/src/modules/presentation-mode/presentation-lineup-board.mjs");
    // Test-only access. Normal editor selectors must not reach the preview fields.
    const attach = Element.prototype.attachShadow;
    const trees = new WeakMap();
    Element.prototype.attachShadow = function (options) {
      const tree = attach.call(this, options);
      trees.set(this, tree);
      return tree;
    };
    window.preview = tile => trees.get(tile?.firstElementChild);
    const date = "2026-12-02";
    const deck = {
      infoSlides: [
        { id: "a", layout: "text", title: "Press", body: "Force play wide" },
        { id: "b", layout: "text", title: "Press", body: "Close the centre" },
        { id: "c", layout: "lineups", title: "Teams" },
        { id: "d", layout: "media", title: "Photo", mediaId: "local", mediaKind: "image", mediaLocal: true },
        ...Array.from({ length: 35 }, (_, i) => ({ id: "id-" + i, layout: "title", title: "Point " + i })),
      ],
      textOverrides: { cover: { "cover.title": "Away game" } },
      shapes: { b: [{ id: "cone", type: "circle", x: 18, y: 70, width: 12, height: 16, fillColor: "#f59e0b" }] },
      textBoxes: { c: createLineupBoardPair("teams") },
    };
    const canvas = document.createElement("canvas");
    canvas.getContext("2d").fillRect(0, 0, 300, 150);
    let file;
    if (video) {
      Object.assign(deck.infoSlides[3], { layout: "video", mediaKind: "video" });
      const stream = canvas.captureStream(12);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const parts = [];
      recorder.ondataavailable = event => parts.push(event.data);
      const done = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start();
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ff0000";
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(0, 0, 300, 150);
        await new Promise(resolve => setTimeout(resolve, 90));
      }
      recorder.stop();
      await done;
      stream.getTracks().forEach(track => track.stop());
      file = new File(parts, "test.webm", { type: "video/webm" });
    } else {
      file = new File([await new Promise(resolve => canvas.toBlob(resolve))], "photo.png", { type: "image/png" });
    }
    localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: deck } }));
    window.writes = 0;
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "preview",
      isEditableTarget: target => Boolean(target.closest("input, textarea, select, [contenteditable=true]")),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => { window.writes++; localStorage.setItem(key, JSON.stringify(value)); },
      localMediaStore: { resolve: async () => ({ status: "ready", file }) },
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team");
  }, useVideo);
}

const tile = (page, key) => page.locator('.presentation-slide-tabs [data-slide-key="' + key + '"] .presentation-slide-mini');
const content = (element, selector) => element.evaluate((el, query) => {
  const field = window.preview(el)?.querySelector(query);
  return field?.value ?? field?.textContent;
}, selector);

test("real thumbnails isolate equal-title slides, shapes, lineups and local images, including in search", async ({ page }) => {
  await open(page);
  await expect.poll(() => content(tile(page, "cover"), "h1")).toBe("Away game");
  await expect.poll(() => content(tile(page, "a"), ".presentation-info-body")).toBe("Force play wide");
  await expect.poll(() => content(tile(page, "b"), ".presentation-info-body")).toBe("Close the centre");
  await expect.poll(() => tile(page, "b").evaluate(el => window.preview(el)?.querySelector(".is-circle")?.style.left)).toBe("18%");
  await expect.poll(() => tile(page, "c").evaluate(el => window.preview(el)?.querySelectorAll("[data-lineup-slot]").length)).toBe(22);
  await expect.poll(() => tile(page, "d").evaluate(el => window.preview(el)?.querySelector(".presentation-info-media-object")?.naturalWidth)).toBe(300);
  expect(await page.locator(".presentation-slide-mini[data-ready]").count()).toBeLessThan(10);
  await expect(page.locator(".presentation-slide-tabs :is(input,textarea,.presentation-slide,[contenteditable])")).toHaveCount(0);
  await page.locator("[data-slide-jump]").click();
  const search = page.getByRole("searchbox");
  await search.fill("Point 34");
  const match = page.locator(".presentation-slide-results button:visible .presentation-slide-mini");
  await expect.poll(() => content(match, ".presentation-info-title")).toBe("Point 34");
  await search.press("Enter");
  await expect.poll(() => content(tile(page, "id-34"), ".presentation-info-title")).toBe("Point 34");
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("local video shows a still frame with no player attached to the slide strip", async ({ page }) => {
  await open(page, true);
  await expect.poll(() => tile(page, "d").evaluate(el => {
    const tree = window.preview(el);
    const still = tree?.querySelector("canvas");
    if (!still || tree.querySelector("video")) return false;
    const [r, g, b] = still.getContext("2d").getImageData(20, 20, 1, 1).data;
    return r > 200 && g < 50 && b < 50;
  })).toBe(true);
  await expect(page.locator("video")).toHaveCount(0);
});

test("thumbnails reflect live drafts, deliberate clearing and redraws without committing text", async ({ page }) => {
  await open(page);
  await tile(page, "a").locator("..").click();
  const body = page.locator("[data-presentation-stage] .presentation-info-body");
  const before = await page.evaluate(() => window.writes);
  await body.fill("Counterpress & recover");
  await expect.poll(() => content(tile(page, "a"), ".presentation-info-body")).toBe("Counterpress & recover");
  await page.evaluate(() => window.controller.render());
  await expect.poll(() => content(tile(page, "a"), ".presentation-info-body")).toBe("Counterpress & recover");
  await expect(body).toBeFocused();
  await body.fill("");
  await expect.poll(() => content(tile(page, "a"), ".presentation-info-body")).toBe("");
  expect(await page.evaluate(() => window.writes)).toBe(before);
  await page.locator("[data-presentation-next]").click();
  await expect.poll(() => content(tile(page, "a"), ".presentation-info-body")).toBe("");
  await expect(body).toHaveValue("Close the centre");
});

test("hover shows the actual slide without navigating, blurring or saving a draft", async ({ page }) => {
  await open(page);
  const a = tile(page, "a").locator("..");
  const b = tile(page, "b").locator("..");
  const preview = page.locator(".presentation-slide-hover");
  await a.click();
  const body = page.locator("[data-presentation-stage] .presentation-info-body");
  await body.fill("Still editing");
  const writes = await page.evaluate(() => window.writes);
  await a.hover();
  await expect(preview).toHaveAttribute("data-ready", "true");
  await expect.poll(() => content(preview, ".presentation-info-body")).toBe("Still editing");
  await body.press("End");
  await page.keyboard.type(" here");
  await expect.poll(() => content(preview, ".presentation-info-body")).toBe("Still editing here");
  await b.hover();
  await expect.poll(() => content(preview, ".presentation-info-body")).toBe("Close the centre");
  const box = await preview.boundingBox();
  expect(box.width).toBeGreaterThan(350);
  expect(box.y + box.height).toBeLessThan((await b.boundingBox()).y);
  await expect(body).toBeFocused();
  await expect(a).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(body).toHaveValue("Still editing here");
  expect(await page.evaluate(() => window.writes)).toBe(writes);
  await a.hover();
  await expect(preview).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(preview).toHaveCount(0);
  await b.hover();
  await expect(preview).toBeVisible();
  await b.click();
  await expect(preview).toHaveCount(0);
  await expect(body).toHaveValue("Close the centre");
});

test("hover stays in the viewport and respects finder filtering, clicks and close", async ({ page }) => {
  await open(page);
  await page.locator("[data-slide-jump]").click();
  const search = page.getByRole("searchbox");
  const preview = page.locator(".presentation-slide-hover");
  for (const width of [1470, 890, 390]) {
    await page.setViewportSize({ width, height: 690 });
    const row = page.locator('.presentation-slide-results [data-slide-key="a"]');
    await row.hover();
    await expect(preview).toBeInViewport({ ratio: 0.99 });
    const rect = await preview.boundingBox();
    const anchor = await row.boundingBox();
    expect(rect.x + rect.width <= anchor.x || rect.x >= anchor.x + anchor.width ||
      rect.y + rect.height <= anchor.y || rect.y >= anchor.y + anchor.height).toBe(true);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(search).toBeFocused();
    await page.mouse.move(0, 0);
  }
  await page.locator('.presentation-slide-results [data-slide-key="b"]').hover();
  await expect(preview).toBeVisible();
  await search.fill("Point 34");
  await expect(preview).toHaveCount(0);
  const result = page.locator(".presentation-slide-results button:visible");
  await result.hover();
  await expect.poll(() => content(preview, ".presentation-info-title")).toBe("Point 34");
  await result.click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator(".presentation-slide-tabs .is-active")).toContainText("Point 34");
});

test("hover cancels on drag, redraw, scroll and touch", async ({ page }) => {
  await open(page);
  const tab = tile(page, "a").locator("..");
  const preview = page.locator(".presentation-slide-hover");
  await tab.hover();
  await expect(preview).toBeVisible();
  await page.mouse.down();
  await expect(preview).toHaveCount(0);
  await page.mouse.move(10, 10);
  await page.mouse.up();
  await tab.hover();
  await expect(preview).toBeVisible();
  await page.evaluate(() => window.controller.render());
  await expect(preview).toHaveCount(0);
  await page.mouse.move(0, 0);
  await tab.hover();
  await expect(preview).toBeVisible();
  await page.locator(".presentation-slide-tabs").evaluate(el => { el.scrollLeft += 50; });
  await expect(preview).toHaveCount(0);
  await tab.dispatchEvent("pointermove", { pointerType: "touch" });
  await page.waitForTimeout(350);
  await expect(preview).toHaveCount(0);
});
