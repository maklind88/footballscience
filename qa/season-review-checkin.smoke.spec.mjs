import { expect, test } from "@playwright/test";

async function show(page, width, options = {}) {
  await page.setViewportSize({ width, height: 760 });
  await page.route("**/qa/review-checkin", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/review-checkin");
  await page.evaluate(async ({ endsOn, later, today }) => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const { buildCommand } = await import("/src/modules/season-review/forms.mjs");
    const root = document.querySelector("main");
    const season = { id: "s", label: "Test season", startsOn: "2031-01-01", endsOn: endsOn || "2031-12-31" };
    const note = { id: "n", seasonId: "s", date: "2031-01-04", text: "Plan a shorter meeting" };
    const item = { id: "f", seasonId: "s", sourceSeasonId: "s", agreement: "Team meetings", reflectionId: "n",
      cadence: "weekly", dueDate: today || "2031-01-11", status: "open", blockIds: [], history: [
        { id: "c", decision: "adjust", action: "Cut the agenda", effect: "More questions",
          rationale: "Give the team time", nextFocus: "Look for <new> voices", date: note.date, seasonId: "s" },
      ] };
    const model = { seasons: [season], reflections: [note], followUps: [item] };
    if (later) model.seasons.push(later);
    const state = { model, season, today: today || "2031-01-11" };
    window.commands = [];
    const editor = showDialog(root, state, { type: "checkin", item }, () => editor.close(), () => {
      window.commands.push(buildCommand(editor.form, editor, state));
      editor.close();
    });
  }, options);
  const dialog = page.getByRole("dialog");
  const field = name => dialog.locator('[name="' + name + '"]');
  const decision = name => dialog.getByRole("radio", { name, exact: true });
  const save = () => dialog.getByRole("button", { name: "Save check-in" }).click();
  const fits = async () => expect(await dialog.locator(".sr-body")
    .evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  return { dialog, field, decision, save, fits };
}

test("Last decision is visible. Only the coach selects a topic and can reword an outcome", async ({ page }, info) => {
  const { dialog, field, decision, save, fits } = await show(page, 1180);
  const previous = dialog.locator(".sr-last-checkin");
  for (const text of ["Last decision · Adjust", "Cut the agenda", "More questions", "Look for <new> voices"]) {
    await expect(previous.getByText(text, { exact: false })).toBeVisible();
  }
  await expect(field("summaryTopic")).toBeHidden();
  await expect(field("summaryText")).toBeDisabled();
  await expect(field("nextDate")).toBeHidden();
  await field("action").fill("Added a discussion");
  await decision("Keep").check();
  await expect(field("nextDate")).toHaveValue("2031-01-18");
  await expect(field("cadence")).toBeHidden();
  await fits();
  await expect(field("includeSummary")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("checkin.png") });
  await field("includeSummary").check();
  await expect(field("summaryText")).toHaveValue("Added a discussion");
  await expect(field("summaryTopic").locator("option")).toHaveText([
    "Choose a topic", "Keep", "Improve", "Stop", "Start", "Lessons learned", "Next season",
  ]);
  await field("effect").fill("Three new voices");
  await expect(field("summaryText")).toHaveValue("Three new voices");
  await save();
  await expect(field("summaryTopic")).toBeFocused();
  await field("summaryTopic").selectOption("Lessons learned");
  await field("summaryText").fill("Leave room for new voices");
  await field("effect").fill("Four new voices");
  await expect(field("summaryText")).toHaveValue("Leave room for new voices");
  await save();
  const commands = await page.evaluate(() => window.commands);
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({ type: "checkin", decision: "keep", date: "2031-01-11",
    action: "Added a discussion", effect: "Four new voices", nextDate: "2031-01-18",
    summary: { topic: "Lessons learned", text: "Leave room for new voices" } });
});

test("Unchecking the summary and closing omits private draft and schedule fields on mobile", async ({ page }, info) => {
  const { field, decision, save, fits } = await show(page, 320);
  await field("action").fill("Final meeting");
  await decision("Adjust").check();
  await field("includeSummary").check();
  await field("summaryTopic").selectOption("Next season");
  await field("summaryText").fill("Unconfirmed draft");
  await fits();
  await page.screenshot({ path: info.outputPath("checkin-mobile.png") });
  await field("includeSummary").uncheck();
  await decision("Close").check();
  await expect(field("nextDate")).toBeDisabled();
  await expect(field("summaryText")).toBeHidden();
  await save();
  const commands = await page.evaluate(() => window.commands);
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({ decision: "close", nextDate: "" });
  expect(commands[0]).not.toHaveProperty("summary");
  expect(commands[0]).not.toHaveProperty("nextCadence");
  expect(JSON.stringify(commands)).not.toContain("Unconfirmed draft");
});

test("A missing next season explains the boundary and keeps earlier dates and Close available", async ({ page }, info) => {
  const { field, decision, dialog, save, fits } = await show(page, 320, { today: "2031-12-28" });
  const hint = dialog.locator("[data-sr-continuation]");
  await field("action").fill("Discussed in pairs");
  await decision("Keep").check();
  await expect(hint).toContainText("4 Jan 2032");
  await expect(hint).toContainText("Admin → Clubs & teams");
  await expect(hint).toContainText("31 Dec 2031");
  await expect(field("nextDate")).toHaveValue("");
  await expect(field("nextSeasonId")).toHaveCount(0);
  await fits();
  await hint.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("last-week.png") });
  await field("nextDate").fill("2031-12-30");
  await expect(hint).toBeHidden();
  await expect(field("nextDate")).toHaveValue("2031-12-30");
  await field("date").fill("2031-12-31");
  await expect(hint).toContainText("Admin → Clubs & teams");
  await expect(hint).not.toContainText("choose a date by");
  await expect(field("nextDate")).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Save check-in" })).toBeDisabled();
  expect(await page.evaluate(() => window.commands)).toHaveLength(0);
  await decision("Close").check();
  await expect(hint).toBeHidden();
  await save();
  expect(await page.evaluate(() => window.commands)).toMatchObject([{ decision: "close", nextDate: "" }]);
});

test("At a June season boundary, only an explicit season choice can offer a later date", async ({ page }, info) => {
  const later = { id: "later", label: "Autumn", startsOn: "2031-07-01", endsOn: "2031-12-31" };
  const { field, decision, dialog, save, fits } = await show(page, 320, { today: "2031-06-30", endsOn: "2031-06-30", later });
  await field("action").fill("Reviewed the final block");
  await decision("Adjust").check();
  await field("nextFocus").fill("Ask for feedback");
  await expect(field("nextSeasonId")).toBeVisible();
  await expect(field("nextSeasonId")).toHaveValue("s");
  await expect(dialog.locator("[data-sr-continuation]")).toContainText("7 Jul 2031");
  await expect(field("nextDate")).toBeDisabled();
  await field("nextSeasonId").scrollIntoViewIfNeeded();
  await fits();
  await page.screenshot({ path: info.outputPath("choose-season.png") });
  await field("nextSeasonId").selectOption(later.id);
  await expect(field("nextDate")).toHaveValue("2031-07-07");
  await expect(field("nextDate")).toHaveAttribute("min", later.startsOn);
  await field("nextDate").fill("2031-07-08");
  await decision("Keep").check();
  await expect(field("nextDate")).toHaveValue("2031-07-08");
  await decision("Adjust").check();
  expect(await page.evaluate(() => window.commands)).toHaveLength(0);
  await save();
  expect(await page.evaluate(() => window.commands)).toMatchObject([{ decision: "adjust", nextFocus: "Ask for feedback",
    seasonId: "s", nextSeasonId: "later", nextDate: "2031-07-08" }]);
});

test("A gap between seasons requires a date inside the selected season", async ({ page }) => {
  const later = { id: "later", label: "Autumn", startsOn: "2031-09-01", endsOn: "2031-12-31" };
  const { field, decision, dialog } = await show(page, 1180, { today: "2031-06-27", endsOn: "2031-06-30", later });
  await decision("Keep").check();
  await expect(field("nextSeasonId")).toBeVisible();
  await field("nextSeasonId").selectOption("later");
  await expect(field("nextDate")).toHaveValue("");
  await expect(dialog.locator("[data-sr-continuation]")).toContainText(/1 Sept? 2031/);
  await expect(field("nextDate")).toHaveAttribute("min", later.startsOn);
});
