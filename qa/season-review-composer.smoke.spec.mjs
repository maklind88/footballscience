import { expect, test } from "@playwright/test";

async function compose(page, { note = null, today = "2030-11-07" } = {}) {
  await page.route("**/qa/reflection-composer", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/reflection-composer");
  await page.evaluate(async ({ note, today }) => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const { buildCommand } = await import("/src/modules/season-review/forms.mjs");
    const { applyReviewCommand } = await import("/src/modules/season-review/domain.mjs");
    const season = { id: "season", label: "2030/31", startsOn: "2030-07-01", endsOn: "2031-06-30" };
    const model = { seasons: [season], followUps: [], reflections: note ? [note] : [],
      document: { seasonId: season.id, text: "# Private heading" } };
    const state = { model, season, today, parsed: { areas: ["Private heading"] } };
    const editor = showDialog(document.querySelector("main"), state, { type: "reflection", note },
      () => editor.close(), () => {
        const cmd = buildCommand(editor.form, editor, state);
        window.saved = applyReviewCommand(model, cmd).reflections[0];
        editor.close();
      });
  }, { note, today });
  return page.getByRole("dialog");
}

test("The coach can save one thought in any season without choosing a template or tags", async ({ page }, info) => {
  await page.setViewportSize({ width: 1180, height: 760 });
  const dialog = await compose(page);
  const field = dialog.getByRole("textbox", { name: "Reflection", exact: true });
  await expect(field).toBeFocused();
  await expect(dialog.locator("textarea:visible")).toHaveCount(1);
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue("2030-11-07");
  await expect(dialog.locator('[name="area"], [name="category"], [name="source"]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("compose.png") });
  await page.setViewportSize({ width: 320, height: 640 });
  await field.fill("More voices in the team talk today.");
  const save = dialog.getByRole("button", { name: "Save reflection" });
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("compose-mobile.png") });
  await save.click();
  expect(await page.evaluate(() => window.saved)).toMatchObject({ text: "More voices in the team talk today.",
    date: "2030-11-07", seasonId: "season", direction: "", category: "", source: "", area: "" });
});

test("Editing a past note preserves classifications and decision history independently of the original", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const note = { id: "legacy", seasonId: "season", text: "Meet earlier", date: "2030-11-10",
    direction: "Improve", category: "Develop", area: "1", source: "Staff Member", decision: "Invite the captains",
    rationale: "Leave time for questions", lesson: "Begin at ten", idp: { playerId: "player", focusId: "focus" } };
  const dialog = await compose(page, { note, today: "2032-04-11" });
  await expect(dialog).not.toContainText("Private heading");
  await expect(dialog.locator('[name="area"] option:checked')).toHaveText("Leadership");
  await dialog.getByText("More options").click();
  await dialog.getByRole("textbox", { name: "Reflection", exact: true }).fill("Start at 10 am");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  expect(await page.evaluate(() => window.saved)).toMatchObject({ ...note, text: "Start at 10 am",
    revisions: [{ text: note.text, decision: note.decision, area: note.area }] });
});

test("A note outside today's season requires a date in that team's chosen range", async ({ page }) => {
  const dialog = await compose(page, { today: "2032-04-11" });
  const date = dialog.getByLabel("Date", { exact: true });
  await expect(date).toHaveValue("");
  await expect(date).toHaveAttribute("min", "2030-07-01");
  await expect(date).toHaveAttribute("max", "2031-06-30");
  await dialog.getByRole("textbox", { name: "Reflection", exact: true }).fill("A memory");
  const save = dialog.getByRole("button", { name: "Save reflection" });
  await save.click();
  await expect(date).toBeFocused();
  await date.fill("2031-01-28");
  await save.click();
  expect(await page.evaluate(() => window.saved.date)).toBe("2031-01-28");
});

test("On-device dictation is optional and only starts at the coach's request", async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      static available() {}
      get processLocally() { return this.local; }
      set processLocally(value) { this.local = value; }
      start() {
        window.started = true;
        queueMicrotask(() => {
          if (this.local) this.onresult({ results: [[{ transcript: "Ask again" }]] });
          this.onend();
        });
      }
    };
  });
  const dialog = await compose(page);
  const dictate = dialog.locator("[data-dictate]");
  await expect(dictate).toBeHidden();
  await dialog.getByText("More options").click();
  await expect(dictate).toBeVisible();
  expect(await page.evaluate(() => window.started)).toBeUndefined();
  await dictate.click();
  await expect(dialog.getByRole("textbox", { name: "Reflection", exact: true })).toHaveValue("Ask again");
});
