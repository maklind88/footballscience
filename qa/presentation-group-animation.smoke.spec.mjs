import { expect, test } from "@playwright/test";
import { canvasObject, deck, drag, open, selectedIds, slide, writes } from "./presentation-marquee-harness.mjs";

const menu = page => page.locator("[data-presentation-motion-menu]");
const rows = page => menu(page).locator("[data-motion-step]");
const effect = (page, name) => menu(page).locator(`[data-motion-add="${name}"]`);
const delivery = (page, mode) => menu(page).locator(`[data-motion-delivery="${mode}"]`);
const styles = async page => (await deck(page)).textFieldStyles.board;
const members = ["label", "photo", "square"];
const field = id => id === "square" ? "shape.square" : `textbox.${id}.text`;
const groupSteps = (styles, ids = members) => ids.map(id => styles[field(id)].motion.at(-1)).sort((a, b) => a.order - b.order);

async function animate(page, ids = members) {
  if (!(await menu(page).evaluate(el => el.open))) await menu(page).locator("summary").click();
  expect(await selectedIds(page)).toEqual(ids);
  await expect(menu(page).locator("[data-motion-target] option:checked")).toContainText(`${ids.length} objects`);
  await expect(effect(page, "fade-in")).toBeEnabled();
}

async function setTime(input, seconds) {
  await input.fill(seconds);
  await input.press("Enter");
}

async function expectGroupVisibility(page, opacity) {
  for (const id of members) {
    await expect(canvasObject(page, id)).toHaveCSS("opacity", id === "square" && opacity === "1" ? "0.65" : opacity);
  }
  await expect(canvasObject(page, "keep")).toBeVisible();
}

test("Animate follows a partial marquee refined by Cmd-click and appends one undoable effect", async ({ page }) => {
  await open(page);
  const before = await deck(page);
  const original = before.textFieldStyles.board;
  await drag(page, { to: [60, 20] });
  for (const id of ["photo", "keep"]) await canvasObject(page, id).click({ modifiers: ["Meta"] });
  const ids = ["keep", "label", "square"];
  await animate(page, ids);
  await setTime(menu(page).locator("[data-motion-duration]"), "1.25");
  expect(await writes(page)).toBe(0);
  await effect(page, "fade-out").click();
  expect(await selectedIds(page)).toEqual(ids);
  expect(await writes(page)).toBe(1);

  const changed = await styles(page);
  expect(changed[field("photo")]).toEqual(original[field("photo")]);
  for (const id of ids) {
    const key = field(id);
    expect({ ...changed[key], motion: changed[key].motion.slice(0, -1) }).toEqual({ motion: [], ...original[key] });
  }
  const steps = groupSteps(changed, ids);
  expect(steps.map(s => s.order)).toEqual([4, 5, 6]);
  expect(steps.map(s => s.trigger || "click")).toEqual(["click", "with", "with"]);
  for (const step of steps) expect(step).toMatchObject({ effect: "fade-out", duration: 1250 });
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  expect(await styles(page)).toEqual(changed);
});

test("a mixed selection enters and exits on one click each in Preview and Present after reopening", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "board", {});
  await drag(page);
  for (const name of ["fade-in", "fade-out"]) {
    await animate(page);
    await effect(page, name).click();
  }
  await animate(page);
  await expect(rows(page)).toHaveCount(2);
  await menu(page).locator("[data-motion-preview]").click();
  await expect(menu(page).locator(".presentation-motion-progress")).toHaveText("Click 1 of 2");
  await expectGroupVisibility(page, "1");
  await menu(page).locator("[data-motion-next]").click();
  await expectGroupVisibility(page, "0");
  await expect(menu(page).locator("[data-motion-next]")).toBeDisabled();
  await menu(page).locator("[data-motion-stop]").click();
  await expectGroupVisibility(page, "1");

  await page.evaluate(() => {
    window.controller.close();
    window.controller.open("2027-01-03", "technical", { slideId: "board" });
  });
  await expect(canvasObject(page, "photo").locator("img")).toHaveAttribute("src", /^blob:/);
  await page.locator("[data-presentation-start]").click();
  await expectGroupVisibility(page, "0");
  await page.keyboard.press("ArrowRight");
  await expectGroupVisibility(page, "1");
  await page.keyboard.press("ArrowRight");
  await expectGroupVisibility(page, "0");
  await page.keyboard.press("ArrowLeft");
  await expectGroupVisibility(page, "1");
});

test("one at a time follows Cmd-click order, moving a reselected object to the end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "board", {});
  for (const id of ["label", "photo", "square", "label", "label"]) {
    await canvasObject(page, id).click({ modifiers: ["Meta"] });
  }
  await animate(page);
  await expect(delivery(page, "together")).toHaveAttribute("aria-pressed", "true");
  await delivery(page, "sequence").click();
  expect(await writes(page)).toBe(0);
  await effect(page, "fade-in").click();
  expect(await writes(page)).toBe(1);
  await animate(page);
  await expect(delivery(page, "sequence")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(3);
  const order = ["photo", "square", "label"];
  const saved = await styles(page);
  expect(saved[field("keep")]).toBeUndefined();
  expect(order.map(id => saved[field(id)].motion[0].order)).toEqual([1, 2, 3]);

  async function checkStep(count) {
    for (const [i, id] of order.entries()) {
      await expect(canvasObject(page, id)).toHaveCSS("visibility", i < count ? "visible" : "hidden");
    }
    await expect(canvasObject(page, "keep")).toBeVisible();
  }
  for (let step = 1; step <= order.length; step++) {
    await menu(page).locator(step === 1 ? "[data-motion-preview]" : "[data-motion-next]").click();
    await checkStep(step);
  }
  await menu(page).locator("[data-motion-stop]").click();
  await page.evaluate(() => {
    window.controller.close();
    window.controller.open("2027-01-03", "technical", { slideId: "board" });
  });
  await page.locator("[data-presentation-start]").click();
  await checkStep(0);
  for (let step = 1; step <= order.length; step++) {
    await slide(page).click();
    await checkStep(step);
  }
  await page.keyboard.press("ArrowLeft");
  await checkStep(2);
});

test("a right-to-left marquee numbers the objects in hit order only while choosing the effect", async ({ page }) => {
  await open(page, "board", {});
  await drag(page, { from: [75, 10], to: [4, 43] });
  await animate(page);
  const number = id => canvasObject(page, id).evaluate(el =>
    getComputedStyle(el, el.hasAttribute("data-presentation-shape") ? "::after" : "::before").content);
  const order = ["square", "photo", "label"];
  await delivery(page, "sequence").click();
  for (const [i, id] of order.entries()) expect(await number(id)).toBe(`"${i + 1}"`);
  await effect(page, "fade-out").click();
  const saved = await styles(page);
  expect(order.map(id => saved[field(id)].motion[0].order)).toEqual([1, 2, 3]);
  await animate(page);
  await menu(page).locator("[data-motion-preview]").click();
  expect(await number("label")).not.toBe('"3"');
  await menu(page).locator("[data-motion-stop]").click();
  await page.keyboard.press("Escape");
  expect(await number("label")).not.toBe('"3"');
  await drag(page);
  await animate(page);
  await expect(delivery(page, "together")).toHaveAttribute("aria-pressed", "true");
});

test("switching back to Together only affects the next effect and each action undoes once", async ({ page }) => {
  await open(page, "board", {});
  const before = await deck(page);
  await drag(page);
  await animate(page);
  await delivery(page, "sequence").click();
  await effect(page, "zoom-in").click();
  const sequence = await deck(page);
  await animate(page);
  await delivery(page, "together").click();
  await effect(page, "fade-out").click();
  await animate(page);
  await expect(rows(page)).toHaveCount(4);
  expect(groupSteps(await styles(page)).map(s => s.trigger || "click")).toEqual(["click", "with", "with"]);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(sequence);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
});

test("a group moves to a shared destination offset without moving the objects in the editor", async ({ page }) => {
  await open(page, "board", {});
  const before = await deck(page);
  const bounds = await slide(page).boundingBox();
  await drag(page);
  await animate(page);
  await effect(page, "move").click();
  await expect(page.locator("[data-motion-destination-hint]")).toBeVisible();
  const photo = await canvasObject(page, "photo").boundingBox();
  const x = Math.round(photo.x + photo.width / 2), y = Math.round(photo.y + photo.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 58, y + 37, { steps: 6 });
  expect(await writes(page)).toBe(0);
  await page.mouse.up();
  expect(await writes(page)).toBe(1);
  const after = await deck(page);
  expect(after.shapes).toEqual(before.shapes);
  expect(after.textBoxes).toEqual(before.textBoxes);
  const steps = groupSteps(after.textFieldStyles.board);
  expect(steps.map(s => s.trigger || "click")).toEqual(["click", "with", "with"]);
  for (const step of steps) {
    expect(step.effect).toBe("move");
    expect(step.x).toBeCloseTo(5800 / bounds.width, 1);
    expect(step.y).toBeCloseTo(3700 / bounds.height, 1);
  }
  await page.keyboard.press("ControlOrMeta+z");
  expect(await deck(page)).toEqual(before);
});

test("build order edits duration, reorders and removes the entire animation together", async ({ page }) => {
  await open(page, "board", { [field("keep")]: { motion: [{ order: 1, effect: "fade-in" }] } });
  await drag(page);
  await animate(page);
  await effect(page, "zoom-in").click();
  await animate(page);
  await expect(rows(page)).toHaveCount(2);
  await setTime(rows(page).last().locator("[data-motion-step-duration]"), "0.85");
  await rows(page).last().locator("[data-motion-trigger]").selectOption("after");
  await setTime(rows(page).last().locator("[data-motion-step-delay]"), "0.25");
  const timed = groupSteps(await styles(page));
  expect(timed.map(s => s.trigger)).toEqual(["after", "with", "with"]);
  expect(timed.map(s => s.delay || 0)).toEqual([250, 0, 0]);
  await rows(page).last().locator("[data-motion-trigger]").selectOption("click");
  await rows(page).last().locator("[data-motion-up]").click();
  await expect(rows(page).first()).toContainText("Zoom in");
  const reordered = await styles(page);
  const steps = groupSteps(reordered);
  expect(steps.map(s => s.order)).toEqual([1, 2, 3]);
  expect(steps.map(s => s.trigger || "click")).toEqual(["click", "with", "with"]);
  expect(steps.map(s => s.duration)).toEqual([850, 850, 850]);
  expect(reordered[field("keep")].motion[0].order).toBe(4);
  await rows(page).first().locator("[data-motion-delete]").click();
  const removed = await styles(page);
  for (const id of members) expect(removed[field(id)]?.motion || []).toEqual([]);
  expect(removed[field("keep")].motion).toEqual([expect.objectContaining({ order: 1, effect: "fade-in" })]);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await styles(page)).toEqual(reordered);
});

test("deleting the first group member keeps the start and delay on the remaining objects", async ({ page }) => {
  await open(page, "board", { [field("keep")]: { motion: [{ order: 1, effect: "fade-in" }] } });
  for (const id of members) await canvasObject(page, id).click({ modifiers: ["Meta"] });
  await animate(page);
  await effect(page, "slide-in").click();
  await animate(page);
  await rows(page).last().locator("[data-motion-trigger]").selectOption("after");
  await setTime(rows(page).last().locator("[data-motion-step-delay]"), "0.35");
  await page.keyboard.press("Escape");
  for (const id of ["photo", "square"]) await canvasObject(page, id).click({ modifiers: ["Meta"] });
  expect(await selectedIds(page)).toEqual(["label"]);
  await page.keyboard.press("Backspace");
  const saved = await styles(page);
  expect(saved[field("label")]).toBeUndefined();
  expect(saved[field("photo")].motion[0]).toMatchObject({ trigger: "after", delay: 350 });
  expect(saved[field("square")].motion[0].trigger).toBe("with");
});

test("Escape while dragging an animation destination restores the entire selection", async ({ page }) => {
  await open(page, "board", {});
  await drag(page);
  await animate(page);
  await effect(page, "move").click();
  const photo = await canvasObject(page, "photo").boundingBox();
  await page.mouse.move(photo.x + 10, photo.y + 10);
  await page.mouse.down();
  await page.mouse.move(photo.x + 70, photo.y + 50, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await selectedIds(page)).toEqual(members);
  expect(await canvasObject(page, "photo").boundingBox()).toEqual(photo);
  expect(await writes(page)).toBe(0);
});

test("a full animation track prevents a partial group edit", async ({ page }) => {
  const motion = Array.from({ length: 24 }, (_, i) => ({ order: i + 1, effect: "fade-out" }));
  await open(page, "board", { [field("square")]: { motion } });
  await drag(page);
  await menu(page).locator("summary").click();
  expect(await selectedIds(page)).toEqual(members);
  await expect(effect(page, "fade-in")).toBeDisabled();
  await expect(menu(page)).toContainText("24");
  expect(await writes(page)).toBe(0);
});

test("a remote update while Animate is open cannot be overwritten by the group", async ({ page }) => {
  await open(page);
  await drag(page);
  await animate(page);
  const before = await styles(page);
  await page.evaluate(() => window.receiveNewText());
  await effect(page, "fade-out").click();
  expect(await writes(page)).toBe(0);
  expect(await styles(page)).toEqual(before);
  expect((await deck(page)).textBoxes.board[0].text).toBe("Newer caption");
  await expect(page.locator("[data-presentation-undo]")).toBeDisabled();
});

test("closing Animate keeps the selection until a single object is explicitly chosen", async ({ page }) => {
  await open(page, "board", {});
  await drag(page);
  await animate(page);
  await page.keyboard.press("Escape");
  await expect(menu(page)).not.toHaveAttribute("open");
  expect(await selectedIds(page)).toEqual(members);
  await animate(page);
  await menu(page).locator("[data-motion-target]").selectOption(field("square"));
  expect(await selectedIds(page)).toEqual([]);
  await effect(page, "slide-in").click();
  const updated = await styles(page);
  expect(Object.keys(updated)).toEqual([field("square")]);
  expect(updated[field("square")].motion).toEqual([expect.objectContaining({ effect: "slide-in" })]);
});

test("a video layout and text animate on the same click without replacing the media", async ({ page }) => {
  await open(page, "clip");
  const video = slide(page).locator("video.presentation-info-media-object");
  await expect(video).toHaveAttribute("src", /^blob:/);
  const before = await deck(page);
  await drag(page, { from: [2, 2], to: [98, 98] });
  await menu(page).locator("summary").click();
  await expect(menu(page).locator("[data-motion-target] option:checked")).toContainText("2 objects");
  await effect(page, "fade-in").click();
  const after = await deck(page);
  expect(after.infoSlides).toEqual(before.infoSlides);
  expect(after.textFieldStyles.board).toEqual(before.textFieldStyles.board);
  await page.locator("[data-presentation-start]").click();
  await expect(video).toBeHidden();
  await expect(canvasObject(page, "label")).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(video).toBeVisible();
  await expect(canvasObject(page, "label")).toBeVisible();
});
