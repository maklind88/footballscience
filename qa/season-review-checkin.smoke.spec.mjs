import { expect, test } from "@playwright/test";

async function show(page, width) {
  await page.setViewportSize({ width, height: 760 });
  await page.route("**/qa/review-checkin", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/review-checkin");
  await page.evaluate(async () => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const { buildCommand } = await import("/src/modules/season-review/forms.mjs");
    const root = document.querySelector("main");
    const season = { id: "s", label: "Test season", startsOn: "2031-01-01", endsOn: "2031-12-31" };
    const note = { id: "n", seasonId: "s", date: "2031-01-04", text: "Plan a shorter meeting" };
    const item = { id: "f", seasonId: "s", sourceSeasonId: "s", agreement: "Team meetings", reflectionId: "n",
      cadence: "weekly", dueDate: "2031-01-11", status: "open", blockIds: [], history: [
        { id: "c", decision: "adjust", action: "Cut the agenda", effect: "More questions",
          rationale: "Give the team time", nextFocus: "Look for <new> voices", date: note.date, seasonId: "s" },
      ] };
    const model = { seasons: [season], reflections: [note], followUps: [item] };
    const state = { model, season, today: "2031-01-11" };
    window.commands = [];
    const editor = showDialog(root, state, { type: "checkin", item }, () => editor.close(), () => {
      window.commands.push(buildCommand(editor.form, editor, state));
      editor.close();
    });
  });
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
