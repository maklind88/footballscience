import { expect, test } from "@playwright/test";

async function openNotes(page) {
  await page.goto("/coach-notes-harness");
  await page.evaluate(async () => {
    const { createCoachNotes } = await import("/src/modules/presentation-mode/presentation-coach-notes.mjs");
    window.coach = "coach-A";
    const notes = createCoachNotes({ win: window, getScope: () => window.coach });
    window.draw = ({ coach = "coach-A", audience, ...overrides } = {}) => {
      const root = document.body;
      notes.beforeRender(root);
      window.coach = coach;
      root.innerHTML = audience ? "<main>Audience</main>" : '<aside class="presentation-coach-notes" data-coach-notes></aside>';
      if (!audience) notes.mount(root, {
        dateValue: "2026-12-15", meetingType: "team", slideId: "tactics", step: 0, next: "Build-up", ...overrides,
      });
    };
    window.draw();
  });
}

test.beforeEach(async ({ page }) => {
  await page.route("**/coach-notes-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-coach-notes.css"><body></body>',
  }));
  await openNotes(page);
});

test("private notes stay scoped across rendering, navigation, reload and intentional clearing", async ({ page }) => {
  const note = page.getByRole("textbox", { name: "Coach notes" });
  const text = "Keep it private </textarea><img src=x>\nSecond line";
  await note.fill(text);
  await expect(page.locator("[data-coach-note-status]")).toHaveText("Saved in this tab");
  await note.evaluate(el => el.setSelectionRange(1, 5, "backward"));
  await page.evaluate(() => window.draw({ next: "<img src=x>" }));
  await expect(note).toBeFocused();
  expect(await note.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection])).toEqual([1, 5, "backward"]);
  await expect(page.locator("img")).toHaveCount(0);
  expect(await page.content()).not.toContain("Keep it private");
  for (const change of [{ step: 1 }, { slideId: "other" }, { dateValue: "2026-12-16" },
    { meetingType: "staff" }, { coach: "coach-B" }, { coach: "" }]) {
    await page.evaluate(change => window.draw(change), change);
    await expect(note).toHaveValue("");
  }
  await expect(note).not.toBeEditable();
  await page.evaluate(() => window.draw({ audience: true }));
  await expect(page.locator("textarea")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await openNotes(page);
  await expect(note).toHaveValue(text);
  await note.clear();
  await openNotes(page);
  await expect(note).toHaveValue("");
});

test("silent write failure survives step changes and can be retried, failed reads protect existing notes", async ({ page }) => {
  const note = page.locator("[data-coach-note-input]");
  const retry = page.getByRole("button", { name: "Retry" });
  await note.fill("Original");
  await page.evaluate(() => {
    window.writeNote = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {};
  });
  await note.fill("Unsaved");
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.evaluate(() => {
    window.draw({ step: 1 });
    window.draw();
    Storage.prototype.setItem = window.writeNote;
  });
  await expect(note).toHaveValue("Unsaved");
  await retry.click();
  await expect(retry).toBeHidden();
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.evaluate(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error("Unavailable"); };
    window.draw();
    Storage.prototype.getItem = read;
  });
  await expect(note).not.toBeEditable();
  await retry.click();
  await expect(note).toHaveValue("Unsaved");
  await expect(note).toBeEditable();
});
