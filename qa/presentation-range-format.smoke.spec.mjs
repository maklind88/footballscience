import { expect, test } from "@playwright/test";

async function open(page) {
  await page.setViewportSize({ width: 1418, height: 756 });
  await page.route("**/range-format-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/range-format-harness");
  await page.evaluate(async () => {
    const { createPresentationModeController, createPresentationModeRenderer } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2026-12-03";
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "range-format-coach",
      isEditableTarget: el => Boolean(el.closest("input, textarea, select, [contenteditable=true]")),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback,
      writeJson: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
    });
    controller.bindInteractions();
    controller.open(date);
  });
}

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const quick = page => page.getByRole("group", { name: "Quick text formatting" });
const selection = page => page.evaluate(() => getSelection().toString());

// Measure the letters on the slide, including unformatted neighbours. A toolbar
// showing the requested values is not proof that the intended range changed.
async function segments(field) {
  return field.evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const runs = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('[contenteditable="false"][aria-hidden=true]') || !node.data) continue;
      const { color, fontWeight, fontSize } = getComputedStyle(node.parentElement);
      const last = runs.at(-1);
      if (last && color === last.color && fontSize === last.fontSize && fontWeight === last.fontWeight) {
        last.text += node.data;
      } else runs.push({ text: node.data, color, fontWeight, fontSize });
    }
    return runs;
  });
}

async function addBox(page) {
  await button(page, "Add text box").click();
  const box = page.getByRole("textbox", { name: "Text box", exact: true });
  await box.fill("Go win it");
  return box;
}

test("quick formatting targets a backward selection and follows its text through edits, undo and reload", async ({ page }) => {
  await open(page);
  const box = await addBox(page);
  const [base] = await segments(box);
  await box.evaluate(el => getSelection().setBaseAndExtent(el.firstChild, 6, el.firstChild, 3));
  expect(await selection(page)).toBe("win");
  const tools = quick(page);
  await button(tools, "Red text").click();
  const red = { ...base, text: "win", color: "rgb(220, 38, 38)" };
  const left = { ...base, text: "Go " }, right = { ...base, text: " it" };
  expect(await segments(box)).toEqual([left, red, right]);
  expect(await selection(page)).toBe("win");
  await button(tools, "Bold").click();
  const weighted = { ...red, fontWeight: Number(base.fontWeight) >= 600 ? "400" : "700" };
  expect(await segments(box)).toEqual([left, weighted, right]);
  await tools.getByLabel("Font size").focus();
  await tools.getByLabel("Font size").selectOption("24");
  const small = { ...weighted, fontSize: "24px" };
  expect(await segments(box)).toEqual([left, small, right]);
  expect(await selection(page)).toBe("win");
  await button(page, "Undo").click();
  expect(await segments(box)).toEqual([left, weighted, right]);
  await button(page, "Redo").click();
  expect(await segments(box)).toEqual([left, small, right]);

  await box.focus();
  await box.evaluate(el => getSelection().collapse(el.firstChild, 0));
  await page.keyboard.insertText("1 ");
  await box.evaluate(el => getSelection().collapse(el.lastChild, el.lastChild.length));
  await page.keyboard.insertText("!");
  await box.blur();
  const edited = [{ ...left, text: "1 Go " }, small, { ...right, text: " it!" }];
  await button(page, "Go to Team Information").click();
  await button(page, "Go to Cover").click();
  expect(await segments(box)).toEqual(edited);
  await open(page);
  expect(await segments(box)).toEqual(edited);
});

test("Color and Style retain the selected word when the panel or HEX input takes focus", async ({ page }) => {
  await open(page);
  const box = await addBox(page);
  const [base] = await segments(box);
  await box.evaluate(el => getSelection().collapse(el.firstChild, 3));
  for (let i = 0; i < 3; i++) await box.press("Shift+ArrowRight");
  expect(await selection(page)).toBe("win");
  const left = { ...base, text: "Go " }, right = { ...base, text: " it" };
  await page.getByLabel("Color", { exact: true }).click();
  const colors = page.locator(".presentation-color-library");
  await button(colors, "Blue #3b82f6").click();
  expect(await segments(box)).toEqual([left, { ...base, text: "win", color: "rgb(59, 130, 246)" }, right]);
  const hex = colors.getByLabel("HEX color", { exact: true });
  await hex.fill("8844cc");
  await hex.press("Enter");
  const purple = { ...base, text: "win", color: "rgb(136, 68, 204)" };
  expect(await segments(box)).toEqual([left, purple, right]);
  await page.getByLabel("Style", { exact: true }).click();
  const style = page.locator(".presentation-style-inspector");
  await style.getByLabel("Text size", { exact: true }).selectOption("28");
  expect(await segments(box)).toEqual([left, { ...purple, fontSize: "28px" }, right]);
  await button(style, "Green text").click();
  const green = { ...purple, color: "rgb(22, 163, 74)", fontSize: "28px" };
  expect(await segments(box)).toEqual([left, green, right]);
  await open(page);
  expect(await segments(box)).toEqual([left, green, right]);
});

test("selecting the entire title applies one size while preserving an earlier word color and literal text", async ({ page }) => {
  await open(page);
  await button(page, "Go to Team Information").click();
  const title = page.getByRole("textbox", { name: "Info slide title" });
  const tools = quick(page);
  await title.fill("Go <win> it");
  const base = await title.evaluate(el => {
    el.setSelectionRange(3, 8);
    const { color, fontWeight } = getComputedStyle(el);
    return { color, fontWeight };
  });
  await button(tools, "Blue text").click();
  await expect(title).toHaveText("Go <win> it");
  await title.selectText();
  expect(await selection(page)).toBe("Go <win> it");
  await tools.getByLabel("Font size").selectOption("32");
  const all = { ...base, fontSize: "32px" };
  const expected = [
    { ...all, text: "Go " },
    { ...all, text: "<win>", color: "rgb(37, 99, 235)" },
    { ...all, text: " it" },
  ];
  expect(await segments(title)).toEqual(expected);
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  expect(await segments(title)).toEqual(expected);
});

test("multiline notes keep independent weight and color on a word after typing, keyboard formatting and reload", async ({ page }) => {
  await open(page);
  await button(page, "Go to Team Information").click();
  const body = page.getByRole("textbox", { name: "Info slide content" });
  await body.fill("Meet ⚽\nPlay wide\nShoot");
  await body.evaluate(el => el.setSelectionRange(12, 16));
  await page.getByLabel("Style", { exact: true }).click();
  const panel = page.locator(".presentation-style-inspector");
  await expect(panel.locator("[data-style-selection-kind]")).toHaveText("Selected text");
  await button(panel, "Heavy").click();
  await button(panel, "Blue text").click();
  const word = body.locator("[data-presentation-run]");
  await expect(word).toHaveText("wide");
  await expect(word).toHaveCSS("font-weight", "900");
  await expect(word).toHaveCSS("color", "rgb(37, 99, 235)");
  await page.keyboard.press("Escape");
  await body.focus();
  await word.evaluate(el => getSelection().selectAllChildren(el));
  await page.keyboard.press("Control+b");
  await expect(word).toHaveCSS("font-weight", "400");
  expect(await selection(page)).toBe("wide");
  await page.keyboard.type("fast");
  await body.blur();
  await open(page);
  await button(page, "Go to Team Information").click();
  await expect(word).toHaveText("fast");
  await expect(word).toHaveCSS("color", "rgb(37, 99, 235)");
  expect(await body.innerText()).toBe("Meet ⚽\nPlay fast\nShoot");
});

test("an inserted line before a styled word stays outside the next selected word", async ({ page }) => {
  await open(page);
  const box = await addBox(page);
  await box.evaluate(el => getSelection().setBaseAndExtent(el.firstChild, 3, el.firstChild, 6));
  await button(quick(page), "Green text").click();
  await box.evaluate(el => getSelection().collapse(el.firstChild, 0));
  await page.keyboard.press("Enter");
  await page.keyboard.down("Shift");
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Shift");
  expect(await selection(page)).toBe("Go");
  await button(quick(page), "Blue text").click();
  await expect(box.locator("[data-presentation-run]")).toHaveText(["Go", "win"]);
  await open(page);
  await expect(box.locator("[data-presentation-run]")).toHaveText(["Go", "win"]);
  expect(await box.innerText()).toBe("\nGo win it");
});
