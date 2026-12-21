import { test, expect } from "@playwright/test";

async function show(page, width, fromOriginal = false) {
  await page.setViewportSize({ width, height: 760 });
  await page.route("**/qa/review-controls", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/review-controls");
  await page.evaluate(async fromOriginal => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const { buildCommand } = await import("/src/modules/season-review/forms.mjs");
    const { applyReviewCommand } = await import("/src/modules/season-review/domain.mjs");
    const { parseDocument } = await import("/src/modules/season-review/document.mjs");
    const root = document.querySelector("main");
    const season = { id: "plan", label: "New season", startsOn: "2030-07-01", endsOn: "2031-06-30" };
    const source = { id: "source", label: "Original", startsOn: "2029-07-01", endsOn: "2030-06-30" };
    const note = { id: "demo", seasonId: season.id, date: "2030-08-02", text: "Test training exercise" };
    const original = fromOriginal ? { seasonId: source.id, text: "# Review\nFirst exercise\nSecond exercise" } : null;
    const model = { seasons: [source, season], document: original, reflections: [note], followUps: [] };
    const state = { model, season: fromOriginal ? source : season, today: "2030-08-12",
      selected: new Set(["b2", "b3"]), parsed: original && parseDocument(original.text) };
    const open = options => {
      const editor = showDialog(root, state, options, () => editor.close(), () => {
        const command = buildCommand(editor.form, editor, state);
        Object.assign(model, applyReviewCommand(model, command));
        editor.close();
        state.season = season;
        window.saved = model.followUps;
      });
    };
    window.checkIn = index => open({ type: "checkin", item: model.followUps[index] });
    open({ type: "activate", note: fromOriginal ? undefined : note });
  }, fromOriginal);
  const field = name => page.locator('dialog [name="' + name + '"]');
  const button = name => page.getByRole("button", { name, exact: true });
  const fits = async () => expect(await page.locator("dialog .sr-body")
    .evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  return { field, button, fits };
}

test("A custom interval stays editable. A reason and next focus survive reopening the check-in", async ({ page }, info) => {
  const { field, button, fits } = await show(page, 320);
  await expect(field("cadence").locator("option")).toHaveText([
    "Once", "Weekly", "Every 2 weeks", "Monthly", "Every 5 matches", "Custom",
  ]);
  await expect(field("intervalDays")).toBeHidden();
  await field("cadence").selectOption("custom");
  await field("intervalDays").fill("9");
  await field("dueDate").fill("2030-08-12");
  await fits();
  await page.screenshot({ path: info.outputPath("custom.png") });
  await button("Confirm follow-up").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.evaluate(() => {
    window.saved[0].focus = "Watch all runs";
    window.checkIn(0);
  });
  await expect(page.getByText("Watch all runs")).toBeVisible();
  await field("action").fill("Changed the training area");
  await expect(field("nextFocus")).toBeHidden();
  await page.getByRole("radio", { name: "Adjust", exact: true }).check();
  await expect(field("nextFocus")).toBeVisible();
  await expect(field("nextFocus")).toHaveAccessibleName("What will I change?");
  await expect(field("rationale")).toBeHidden();
  await field("nextFocus").fill("Track <second> runs");
  await expect(field("nextDate")).toHaveValue("2030-08-21");
  await page.getByText("Change schedule", { exact: true }).click();
  await field("intervalDays").fill("10");
  await expect(field("nextDate")).toHaveValue("2030-08-22");
  await field("cadence").selectOption("weekly");
  await expect(field("nextDate")).toHaveValue("2030-08-19");
  await field("nextDate").fill("2030-08-25");
  await field("cadence").selectOption("monthly");
  await expect(field("nextDate")).toHaveValue("2030-08-25");
  await page.getByText("Why this decision?", { exact: true }).click();
  await field("rationale").fill("Make room for a third player");
  await expect(field("nextFocus")).toHaveValue("Track <second> runs");
  await fits();
  await button("Save check-in").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.saved[0])).toMatchObject({
    cadence: "monthly", dueDate: "2030-08-25",
    history: [{ previousCadence: "custom", previousIntervalDays: 9, nextCadence: "monthly",
      rationale: "Make room for a third player", nextFocus: "Track <second> runs" }],
  });
  await page.evaluate(() => window.checkIn(0));
  await expect(page.locator(".sr-last-checkin")).toHaveText(/Planned change · Track <second> runs[\s\S]*Action · Changed the training area/);
  await expect(page.getByText("Watch all runs")).toBeHidden();
  await page.locator(".sr-checkin-source summary").click();
  await expect(page.getByText("Watch all runs")).toBeVisible();
  await page.getByRole("radio", { name: "Close", exact: true }).check();
  await expect(field("cadence")).toBeHidden();
  await expect(field("nextDate")).toBeHidden();
  await fits();
});

test("A single optional focus follows the decision and keeps text visible when switching back", async ({ page }) => {
  const { field, button, fits } = await show(page, 1180);
  await field("cadence").selectOption("matches-5");
  await button("Confirm follow-up").click();
  await page.evaluate(() => window.checkIn(0));
  const choose = name => page.getByRole("radio", { name, exact: true }).check();
  await choose("Adjust");
  await expect(field("nextFocus")).toBeVisible();
  await expect(field("nextFocus")).not.toHaveAttribute("required");
  await field("nextFocus").fill("Start with player feedback");
  for (const decision of ["Keep", "Adjust", "Close", "Adjust"]) {
    await choose(decision);
    await expect(field("nextFocus")).toHaveCount(1);
    await expect(field("nextFocus")).toBeVisible();
    await expect(field("nextFocus")).toHaveAccessibleName(decision === "Adjust" ? "What will I change?" : "What do I want to see next?");
    await expect(field("nextFocus")).toHaveValue("Start with player feedback");
  }
  await field("action").fill("Reviewed the last five matches");
  await fits();
  await button("Save check-in").click();
  expect(await page.evaluate(() => window.saved[0])).toMatchObject({
    nextMatch: 10, history: [{ decision: "adjust", nextFocus: "Start with player feedback" }],
  });
});

test("Changing a note plan to matches drops its provisional date and uses the selected first match", async ({ page }) => {
  const { field, button, fits } = await show(page, 390);
  await field("dueDate").fill("2030-08-15");
  await field("cadence").selectOption("matches-5");
  await expect(field("dueDate")).toBeDisabled();
  await expect(field("firstMatch")).toHaveValue("5");
  await field("firstMatch").fill("8");
  await button("Confirm follow-up").click();
  await expect(field("firstMatch")).toBeFocused();
  await field("firstMatch").fill("15");
  await fits();
  await button("Confirm follow-up").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.evaluate(() => window.checkIn(0));
  await expect(page.locator("dialog")).toContainText("Confirm after match 15");
  await expect(field("nextDate")).toHaveCount(0);
  await field("action").fill("Reviewed the last five matches");
  await page.getByRole("radio", { name: "Keep", exact: true }).check();
  await expect(page.locator("dialog")).toContainText("Next review after match 20");
  await expect(page.locator("dialog")).not.toContainText("Carry forward");
  await field("date").fill("2031-06-30");
  await expect(page.locator("dialog")).toContainText("Carry forward after saving");
  await button("Save check-in").click();
  expect(await page.evaluate(() => window.saved[0])).toMatchObject({
    cadence: "matches-5", nextMatch: 20, dueDate: "", history: [{ scheduledMatch: 15, nextMatch: 20 }],
  });
});

test("Each selected passage can have a different repeat interval", async ({ page }) => {
  const { field, button, fits } = await show(page, 1180, true);
  await field("cadence").nth(0).selectOption("fortnightly");
  await field("dueDate").nth(0).fill("2030-08-24");
  await field("cadence").nth(1).selectOption("matches-5");
  await expect(field("dueDate").nth(0)).toBeEnabled();
  await expect(field("dueDate").nth(1)).toBeDisabled();
  await fits();
  await button("Confirm follow-up").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.saved)).toMatchObject([
    { blockIds: ["b2"], cadence: "fortnightly", dueDate: "2030-08-24", history: [] },
    { blockIds: ["b3"], cadence: "matches-5", dueDate: "", nextMatch: 5, history: [] },
  ]);
});
