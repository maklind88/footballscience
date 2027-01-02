import { expect, test } from "@playwright/test";
import { canvasObject, deck, open, slide, writes } from "./presentation-marquee-harness.mjs";

const toggle = page => page.locator("[data-presentation-motion-menu] > summary").click();
const option = (page, field) => page.locator(`[data-motion-target] option[value="${field}"]`);
const captions = page => page.locator("[data-motion-step] .presentation-motion-step-copy > span");
const key = "textbox.label.text";
const box = page => canvasObject(page, "label").locator(".presentation-free-text-box");

test("Animate reads the current text in the picker, steps and preview after an edit or reopen", async ({page}) => {
  await open(page, "board", {
    [key]: { motion: [
      { effect: "fade-in", duration: 260, order: 1 },
      { effect: "fade-out", duration: 500, order: 2 },
    ] },
  });
  const before = await deck(page);
  await box(page).fill("Possession based");
  await toggle(page);
  await expect(option(page, key)).toHaveText("Possession based");
  await expect(captions(page)).toHaveText(["Possession based", "Possession based"]);
  await toggle(page);

  const edited = 'Line-breaking football <A> & "B"';
  await box(page).fill(edited);
  await box(page).blur();
  const saved = await deck(page);
  expect(saved.textBoxes.board).toEqual(before.textBoxes.board);
  expect(saved.textOverrides.board[key]).toBe(edited);
  expect(saved.textFieldStyles).toEqual(before.textFieldStyles);
  await page.evaluate(() => {
    window.controller.close();
    window.controller.open("2027-01-03", "technical", {slideId:"board"});
  });
  await toggle(page);
  await expect(option(page, key)).toHaveText(edited);
  await expect(captions(page)).toHaveText([edited, edited]);
  await expect(captions(page).first()).toHaveAttribute("title", edited);
  await page.locator("[data-motion-preview]").click();
  await expect(captions(page)).toHaveText([edited, edited]);
  await expect(page.locator("[data-motion-step-duration='0']")).toHaveValue("0.26");
});

test("a draft updates grouped labels without saving, and clearing text never revives the old caption", async ({page}) => {
  await open(page, "board", {
    "shape.square": { motion: [{ effect: "fade-in", groupId: "pair", order: 1 }] },
    [key]: { motion: [{ effect: "fade-in", groupId: "pair", order: 2, trigger: "with" }] },
  });
  await toggle(page);
  await expect(captions(page)).toHaveText("2 objects · Rectangle, Caption");
  await box(page).fill("Game based training");
  await expect(page.locator("[data-motion-target]")).toBeVisible();
  await expect(option(page, key)).toHaveText("Game based training");
  await expect(captions(page)).toHaveText("2 objects · Rectangle, Game based training");
  const originalSize = page.viewportSize();
  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await expect(captions(page)).toBeVisible();
    const clipped = await captions(page).evaluate(el =>
      el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    expect(clipped, `The whole grouped label should fit at ${width}px`).toBe(false);
  }
  await page.setViewportSize(originalSize);
  expect(await writes(page)).toBe(0);
  await box(page).fill("");
  await box(page).blur();
  await expect(option(page, key)).toHaveText("Text box");
  await expect(captions(page)).toHaveText("2 objects · Rectangle, Text box");
  await toggle(page);
  await page.keyboard.press("ControlOrMeta+z");
  await toggle(page);
  await expect(captions(page)).toHaveText("2 objects · Rectangle, Caption");
  await toggle(page);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await toggle(page);
  await expect(captions(page)).toHaveText("2 objects · Rectangle, Text box");
});

test("an edited cover title shows its words while automatic dates keep distinct labels", async ({page}) => {
  await open(page, "cover");
  const title = slide(page).getByRole("textbox", { name: "Cover title" });
  await title.fill("Game Model");
  await toggle(page);
  await expect(option(page, "cover.title")).toHaveText("Game Model");
  await page.locator('[data-motion-add="fade-in"]').click();
  await toggle(page);
  await expect(captions(page)).toHaveText("Game Model");
  await expect(option(page, "footer.dateLabel")).toHaveText("Footer date");
});
