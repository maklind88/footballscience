import { expect, test } from "@playwright/test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";

const markdown = [
  "# Del B – Sample journal 2026", "Fictional material", "## 1. River", "### 1.1 Climate",
  ...Array.from({ length: 5 }, (_, i) => "## " + (i + 2) + ". Region " + i),
  ...Array.from({ length: 77 }, (_, i) => "### Chapter " + i),
  ...Array.from({ length: 20 }, () => "| Tree | Colour |\n|---|---|\n| Maple | Red |\n"),
  ...Array.from({ length: 22 }, (_, i) => "- [ ] Survey " + i + ". Se 1.1."),
].join("\n");

async function show(page, width, { homeSeason = "2026", document = null, importSeasonId = "2026", seed } = {}) {
  await page.clock.setFixedTime(new Date("2026-03-01T12:00:00Z"));
  const state = {
    ok: true, actorId: "qa", teamId: "one", actorName: "QA Reader", teamName: "Demo XI", clubId: "abc",
    clubName: "Demo Club", reflections: [], followUps: [], version: 0, document, importSeasonId,
    seasons: ["2026", "2027"].map(id => ({ id, label: "Season " + id, startsOn: id + "-01-01", endsOn: id + "-12-31" })),
  };
  seed?.(state);
  const commands = [];
  await page.setViewportSize({ width, height: 812 });
  await page.route("**/qa/isolated-season-review", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/src/modules/season-review/season-review.css">
      <link rel="stylesheet" href="/src/modules/season-review/document.css">
      <main></main>`,
  }));
  await page.route("**/api/season-review", async route => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer qa-token");
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      expect(body).toMatchObject({ version: state.version, actorId: "qa", teamId: "one", clubId: "abc" });
      commands.push(body.command);
      const patch = applyReviewCommand(state, body.command);
      if (patch.document && Array.isArray(state.additionalOriginals)) state.additionalOriginals.push(patch.document);
      else Object.assign(state, patch);
      state.version++;
    }
    return route.fulfill({ json: state });
  });
  await page.goto("/qa/isolated-season-review");
  await page.evaluate(async season => {
    const { mountSeasonReview } = await import("/src/modules/season-review/index.mjs");
    localStorage.setItem('football-home-season-v1:["qa","one"]', season);
    window.dispose = mountSeasonReview({
      root: document.querySelector("main"), actorId: "qa", teamId: "one",
      getAuthToken: () => "qa-token", isCurrent: () => true,
    });
  }, homeSeason);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  const field = name => dialog.locator('[name="' + name + '"]');
  const fits = async () => {
    expect(await page.evaluate(() => Math.max(...[document.documentElement, ...document.querySelectorAll(".sr-body")]
      .map(el => el.scrollWidth - el.clientWidth)))).toBeLessThanOrEqual(1);
  };
  await expect(page.getByRole("heading", { name: "Season Review" })).toBeVisible();
  await expect(page.locator(".sr-heading")).toContainText(`Demo XI · 1 Jan ${homeSeason} – 31 Dec ${homeSeason}`);
  await expect(page.locator(".sr-heading :is(select, button)")).toHaveCount(0);
  return { state, commands, click, dialog, field, fits };
}

test("New reflections use local today on each open and keep Home's chosen season", async ({ page }, info) => {
  const { click, field, commands, fits } = await show(page, 390, { homeSeason: "2027" });
  await page.clock.setFixedTime(new Date("2026-12-31T23:58:00"));
  await click("Follow-up");
  await click("Add Reflection");
  await expect(field("date")).toHaveValue("2026-12-31");
  await expect(page.locator(".sr-date-hint")).toContainText("1 Jan 2027");
  await fits();
  await page.screenshot({ path: info.outputPath("year-end.png") });
  await click("Cancel");
  await page.clock.setFixedTime(new Date("2027-01-01T00:05:00"));
  await click("Add Reflection");
  await expect(field("date")).toHaveValue("2027-01-01");
  await expect(page.locator(".sr-date-hint")).toBeHidden();
  await field("date").fill("2027-01-04");
  await field("observation").fill("Check the spacing.");
  await click("Save reflection");
  await expect(page.locator(".sr-journal-note")).toContainText("Check the spacing.");
  expect(commands).toMatchObject([{ seasonId: "2027", date: "2027-01-04" }]);
});

test("An entire season document cannot set the layout or questions of the journal", async ({ page }, info) => {
  const { commands, click, field, fits, dialog, state } = await show(page, 1180, {
    document: { seasonId: "2026", text: markdown, createdAt: "2026-03-01" },
    seed(model) { model.additionalOriginals = []; },
  });
  await expect(page.locator('[aria-current="page"]')).toHaveText("Reflections");
  await expect(page.locator(".sr-digest, .sr-follow, .sr-document, .sr-import")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Reflection" })).toHaveCount(1);
  await expect(page.getByRole("searchbox")).toBeHidden();
  await click("Add Reflection");
  await expect(dialog.locator("textarea:visible")).toHaveCount(1);
  await expect(field("date")).toHaveValue("2026-03-01");
  await expect(dialog.locator('[name="area"], [name="category"], [name="source"]')).toHaveCount(0);
  await expect(dialog).not.toContainText("River");
  const text = "The players solved the press when I gave them time.";
  await field("observation").fill(text);
  await click("Save reflection");
  await expect(page.locator(".sr-journal-note summary")).toContainText(text);
  await expect(page.locator(".sr-journal-note button:visible")).toHaveCount(0);
  await expect(page.locator(".sr-content")).not.toContainText("Sample journal");
  await expect(page.locator(".sr-content")).not.toContainText("Uncategorised");
  await fits();
  await click("Summary");
  await expect(page.locator(".sr-digest-section")).toHaveCount(1);
  await expect(page.locator(".sr-digest-section")).toContainText(text);
  await expect(page.locator(".srd-body")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("separate-document.png") });
  await click("Open document");
  await expect(page.locator(".srd-check")).toHaveCount(22);
  expect(state.document.text).toBe(markdown);
  expect(commands.map(c => c.type)).toEqual(["reflection"]);
});

test("Plain text can be previewed privately without a template or a write", async ({ page }) => {
  const { commands, click, fits, dialog, state } = await show(page, 375, {
    homeSeason: "2027", importSeasonId: null,
    seed(model) { model.additionalOriginals = []; },
  });
  await click("Summary");
  await page.getByText("Import season reflection").click();
  const file = page.getByLabel("Season reflection file");
  const upload = text => file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
  await upload("Part A – Instructions\nShould not be imported");
  await expect(page.locator("[data-sr-message]")).toContainText("Choose a season reflection");
  await expect(dialog).toHaveCount(0);
  const text = "What worked for us\nMake room for player questions.";
  await upload(text);
  await expect(dialog.locator(".sr-document")).toContainText("Make room for player questions.");
  await expect(dialog.getByRole("button", { name: "Import privately" })).toBeDisabled();
  await fits();
  await click("Cancel");
  expect(commands).toEqual([]);
  await upload(text);
  await dialog.locator("[name=confirmed]").check();
  await click("Import privately");
  await expect(dialog).toHaveCount(0);
  expect(state.additionalOriginals[0].text).toBe("# Season reflection\n" + text);
  await click("Reflections");
  await expect(page.locator(".sr-first-note")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Make room");
  expect(state.followUps).toEqual([]);
  expect(state.reflections).toEqual([]);
});

test("Opening a previous reflection keeps the Home season and offers a way back", async ({ page }) => {
  const { commands, click, fits } = await show(page, 375, {
    homeSeason: "2027", document: { seasonId: "2026", text: markdown, createdAt: "2026-12-31" },
  });
  await click("Summary");
  await click("Open Season 2026");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2026");
  await expect(page.locator(".srd-body")).toHaveCount(0);
  await click("Open document");
  await expect(page.locator(".srd-check")).toHaveCount(22);
  await click("Back to summary");
  await fits();
  await click("Back to Season 2027");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  await expect(page.locator('[aria-current="page"]')).toHaveText("Summary");
  expect(await page.evaluate(() => localStorage.getItem('football-home-season-v1:["qa","one"]'))).toBe("2027");
  expect(commands).toEqual([]);
});

test("Preview stays local until confirmed. Multiple sources can share one follow-up and preserve history", async ({ page }) => {
  const { state, commands, click, dialog, field, fits } = await show(page, 1280);
  await click("Summary");
  await page.getByText("Import season reflection").click();
  const file = { name: "example.md", mimeType: "text/markdown", buffer: Buffer.from("# Omit these instructions\n" + markdown) };
  await page.locator("[type=file]").setInputFiles(file);
  await expect(dialog).toContainText("Demo Club");
  await expect(dialog).not.toContainText("Omit these instructions");
  await expect(dialog.locator("table")).toHaveCount(20);
  await expect(dialog.locator(".srd-check")).toHaveCount(22);
  await expect(dialog.getByRole("button", { name: "Import privately" })).toBeDisabled();
  await fits();
  await click("Cancel");
  expect(commands).toEqual([]);
  await page.locator("[type=file]").setInputFiles(file);
  await field("confirmed").check();
  await click("Import privately");
  await expect(dialog).toHaveCount(0);
  expect(commands).toEqual([{ type: "import", seasonId: "2026", confirmed: true, text: markdown }]);
  expect(state.followUps).toEqual([]);
  await expect(page.locator(".srd-body input")).toHaveCount(0);
  await click("Go to checklist");
  await expect(page.locator(".srd-check").first()).toBeFocused();
  await click("Select for follow-up");
  await expect(page.locator(".srd-check").first()).toBeInViewport();
  await page.locator(".srd-check input").first().check();
  await page.locator(".srd-check input").nth(1).check();
  await click("Follow up in Season 2027");
  await field("merge").check();
  await field("agreement").first().fill("Compare two plots");
  await field("category").first().selectOption("Improve");
  await field("contact").first().fill("QA Partner");
  await field("dueDate").first().fill("2027-04-12");
  await click("Confirm follow-up");
  await expect(dialog).toHaveCount(0);
  expect(state.followUps).toHaveLength(1);
  expect(state.followUps[0].blockIds).toHaveLength(2);
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  await expect(page.getByRole("button", { name: "Back to Season 2026" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('football-home-season-v1:["qa","one"]'))).toBe("2026");
  await click("Check in");
  await field("date").fill("2027-04-12");
  await field("action").fill("Counted leaves");
  await page.getByRole("radio", { name: "Adjust", exact: true }).check();
  await field("nextDate").fill("2027-05-04");
  await click("Save check-in");
  await expect(page.locator(".sr-follow")).toContainText("Unknown");
  await click("Check in");
  await field("date").fill("2027-05-04");
  await field("action").fill("Inspected leaves");
  await field("effect").fill("Twice as many green leaves");
  await page.getByRole("radio", { name: "Close", exact: true }).check();
  await click("Save check-in");
  await expect(page.locator(".sr-follow")).toContainText("Twice as many");
  expect(state.followUps[0].history).toHaveLength(2);
  expect(state.document.text).toBe(markdown);
  await page.locator(".sr-follow-detail > summary").click();
  await click("§ 1.1");
  await expect(page.locator(".srd-heading:focus")).toHaveText("1.1 Climate");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2026");
  await expect(page.getByRole("button", { name: "Back to Season 2026" })).toHaveCount(0);
  expect(page.url()).not.toContain("#");
  await fits();
});

test("Mobile capture, search, edit and archive preserve privacy on dismissal and revocation", async ({ page }) => {
  const { commands, click, field, dialog, fits } = await show(page, 375);
  await fits();
  await click("Add Reflection");
  await expect(field("observation")).toBeFocused();
  await field("observation").fill("An unusual frost");
  await fits();
  await click("Save reflection");
  await expect(dialog).toHaveCount(0);
  await page.locator(".sr-journal-note summary").click();
  await click("Edit");
  await dialog.getByText("More options").click();
  await field("decision").fill("Protect");
  await click("Save changes");
  await expect(dialog).toHaveCount(0);
  await click("Search");
  await page.getByRole("searchbox").fill("No match");
  await expect(page.locator("[data-sr-results]")).not.toContainText("frost");
  await page.getByRole("searchbox").fill("frost");
  await expect(page.locator("[data-sr-results] mark")).toHaveText("frost");
  await page.getByRole("searchbox").fill("Protect");
  await expect(page.locator("[data-sr-results]")).toContainText("Protect");
  await click("Archive");
  await click("Archive reflection");
  await expect(page.locator("[data-sr-results]")).not.toContainText("frost");
  await page.getByText("Filters", { exact: true }).click();
  await page.locator("select[name=archive]").selectOption("archived");
  await expect(page.locator("[data-sr-results]")).toContainText("frost");
  await fits();
  await click("Summary");
  await page.getByText("Import season reflection").click();
  await page.locator("[type=file]").setInputFiles({ name: "example.md", mimeType: "text/markdown", buffer: Buffer.from(markdown) });
  await expect(dialog.locator(".sr-document")).toBeVisible();
  await fits();
  await click("Cancel");
  expect(commands.map(c => c.type)).toEqual(["reflection", "reflection", "archive"]);
  await page.route("**/api/season-review", route => route.fulfill({ status: 403, json: { ok: false } }), { times: 1 });
  await click("Add Reflection");
  await field("observation").fill("Access revoked");
  await click("Save reflection");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("frost");
  await click("Try again");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2026");
  await page.evaluate(() => window.dispose());
  await expect(page.locator("main")).toBeEmpty();
});

test("Setting up a follow-up saves only the reflection until confirmed and handles conflicting edits", async ({ page }) => {
  const { state, commands, click, field, dialog } = await show(page, 920);
  await click("Add Reflection");
  await field("observation").fill("Cloud cover");
  await field("plan").check();
  await click("Save reflection");
  await expect(field("agreement")).toHaveValue("Cloud cover");
  await expect(dialog.locator("blockquote, [name=category]")).toHaveCount(0);
  await expect(field("contact")).toBeHidden();
  await dialog.getByText("Add a person").click();
  await field("contact").fill("Coach");
  expect(commands).toHaveLength(1);
  expect(state.followUps).toEqual([]);
  await field("dueDate").fill("2026-03-12");
  await click("Confirm follow-up");
  await expect(dialog).toHaveCount(0);
  expect(state.followUps[0].reflectionId).toBe(state.reflections[0].id);
  expect(state.followUps[0].contact).toBe("Coach");
  await page.locator(".sr-follow-detail > summary").click();
  await click("View reflection");
  await expect(dialog).toContainText("Cloud cover");
  await click("Close");
  await click("Check in");
  await field("date").fill("2026-03-12");
  await field("action").fill("Observed the weather");
  await page.getByRole("radio", { name: "Keep", exact: true }).check();
  await field("nextDate").fill("2026-03-11");
  await click("Save check-in");
  await expect(field("nextDate")).toBeFocused();
  expect(state.followUps[0].history).toEqual([]);
  await field("nextDate").fill("2026-03-19");
  await page.route("**/api/season-review", route => route.fulfill({ status: 409, json: { ok: false } }));
  await click("Save check-in");
  await expect(dialog.getByRole("alert")).toContainText("reload the page");
  await expect(field("action")).toHaveValue("Observed the weather");
  expect(commands).toHaveLength(2);
});

test("A private decision survives a change of season and stays searchable without an import", async ({ page }, info) => {
  const { state, click, field, dialog, fits } = await show(page, 390, { importSeasonId: null });
  await expect(page.locator("main")).not.toContainText("2027");
  await expect(page.locator("main input[type=file]")).toHaveCount(0);
  await click("Add Reflection");
  await field("observation").fill("Shorter passing drill");
  await dialog.getByText("More options", { exact: true }).click();
  await field("decision").fill("Use two pitches");
  await field("rationale").fill("Reduce queues");
  await field("lesson").fill("Groups stayed engaged");
  await field("plan").check();
  await click("Save reflection");
  await field("dueDate").fill("2026-10-10");
  await click("Confirm follow-up");
  await click("Check in");
  await field("date").fill("2026-10-10");
  await field("action").fill("Rearranged cones");
  await page.getByRole("radio", { name: "Adjust", exact: true }).check();
  await page.getByText("Change schedule", { exact: true }).click();
  await field("nextSeasonId").selectOption("2027");
  await field("nextDate").fill("2027-01-14");
  await click("Save check-in");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  await expect(page.locator(".sr-follow")).toContainText("Unknown");
  await click("Summary");
  await expect(page.locator(".sr-digest")).toHaveCount(0);
  await click("Reflections");
  await click("Search");
  await page.getByRole("searchbox").fill("queues");
  await expect(page.locator("[data-sr-results]")).not.toContainText("Reduce queues");
  await page.getByLabel("Search across seasons").check();
  await expect(page.locator("[data-sr-results]")).toContainText("Reduce queues");
  await click("Open reflection");
  await expect(dialog).toContainText("Reduce queues");
  await click("Close");
  await expect(page.getByRole("searchbox")).toHaveValue("queues");
  await click("Summary");
  await click("Open Season 2026");
  await page.locator(".sr-digest-group > summary").click();
  await page.locator(".sr-digest-follow > summary").click();
  await expect(page.locator(".sr-digest")).toContainText("Groups stayed engaged");
  await expect(page.locator(".sr-digest")).toContainText("Rearranged cones");
  await fits();
  await page.screenshot({path:info.outputPath("memory.png"),fullPage:true});
  await click("Follow-up");
  await expect(page.locator("main")).toContainText("Continued in later seasons");
  await expect(page.locator("main")).toContainText("Open Season 2027");
  await expect(page.locator('[data-sr-action="checkin"]')).toHaveCount(0);
  expect(state.followUps).toHaveLength(1);
  expect(state.followUps[0].history).toHaveLength(1);
  expect(state.document).toBeNull();
});

test("A missed conversation moves only on confirmation and keeps its real check-in date", async ({ page }, info) => {
  const { state, commands, click, field, dialog, fits } = await show(page, 375, {
    homeSeason: "2027", importSeasonId: null,
    seed(model) {
      const apply = cmd => Object.assign(model, applyReviewCommand(model, cmd));
      apply({ type: "reflection", seasonId: "2026", date: "2026-11-04", text: "Testing corners" });
      apply({ type: "activate", seasonId: "2026", items: [{ reflectionId: model.reflections[0].id,
        agreement: "Review corner routines", dueDate: "2026-11-20", blockIds: [] }] });
    },
  });
  await expect(page.locator('[aria-current="page"]')).toHaveText("Reflections");
  await click("Follow-up");
  await expect(page.locator(".sr-content h2")).toHaveText(["Still open from earlier seasons"]);
  await fits();
  await page.screenshot({ path: info.outputPath("missed.png") });
  await click("Reschedule");
  await expect(field("nextDate")).toHaveValue("");
  await expect(field("nextDate")).toHaveAttribute("min", "2027-01-01");
  await click("Cancel");
  expect(commands).toEqual([]);
  expect(state.followUps[0].seasonId).toBe("2026");
  await click("Follow-up");
  await expect(page.locator(".sr-follow")).toContainText("20 Nov 2026");
  await click("Reschedule");
  await field("nextDate").fill("2027-02-12");
  await click("Confirm new date");
  await expect(dialog).toHaveCount(0);
  expect(commands).toHaveLength(1);
  expect(state.followUps[0].seasonId).toBe("2027");
  expect(state.followUps[0].history).toEqual([]);
  await page.locator(".sr-follow-detail > summary").click();
  await expect(page.getByText("Rescheduled (1)")).toBeVisible();
  await expect(page.locator(".sr-follow details")).toContainText("20 Nov 2026");
  await expect(page.locator(".sr-follow details")).toContainText("12 Feb 2027");
  await click("Check in");
  await field("date").fill("2027-02-11");
  await field("action").fill("Compared set pieces");
  await field("effect").fill("Better spacing");
  await page.getByRole("radio", { name: "Close", exact: true }).check();
  await click("Save check-in");
  await expect(dialog).toHaveCount(0);
  expect(state.followUps[0].history[0].date).toBe("2027-02-11");
  await click("Reflections");
  await click("Search");
  await page.getByRole("searchbox").fill("spacing");
  await click("Open follow-up");
  await expect(page.locator("[data-sr-entry]")).toBeFocused();
  await expect(page.locator("[data-sr-entry]")).toContainText("Compared set pieces");
  await click("Back to search");
  await expect(page.getByRole("searchbox")).toHaveValue("spacing");
  await expect(page.getByRole("button", { name: "Open follow-up" })).toBeFocused();
  await fits();
});

test("Search opens the matching historic reason and keeps the new decision intact", async ({ page }, info) => {
  const { state, click, field, dialog, fits } = await show(page, 320, { importSeasonId: null });
  await click("Add Reflection");
  await expect(field("date")).toHaveValue("2026-03-01");
  await expect(field("category")).toBeHidden();
  await field("observation").fill("Adjust the first exercise");
  await fits();
  await page.screenshot({ path: info.outputPath("note.png") });
  await dialog.getByText("More options").click();
  await field("rationale").fill("Earlier kick-off");
  await click("Save reflection");
  await page.locator(".sr-journal-note summary").click();
  await click("Edit");
  await field("rationale").fill("Adjust workload");
  await click("Save changes");
  await expect(dialog).toHaveCount(0);
  await click("Search");
  await page.getByRole("searchbox").fill("kick-off");
  await click("Open reflection");
  await expect(dialog.locator("[data-sr-revision]")).toBeFocused();
  await expect(dialog.locator("[data-sr-revision]")).toContainText("Earlier kick-off");
  await fits();
  await click("Close");
  await expect(page.getByRole("searchbox")).toHaveValue("kick-off");
  expect(state.reflections[0].rationale).toBe("Adjust workload");
  expect(state.reflections[0].revisions).toHaveLength(1);
});

test("Read and select preserve position. Document search returns to the exact result page", async ({ page }, info) => {
  const { commands, click, fits } = await show(page, 390, {
    homeSeason: "2027", document: { seasonId: "2026", text: markdown, createdAt: "2026-12-31" },
  });
  await page.screenshot({ path: info.outputPath("empty-journal.png") });
  await click("Summary");
  await click("Open Season 2026");
  await click("Open document");
  await click("Go to checklist");
  const first = page.locator(".srd-check").first();
  await expect(first).toBeFocused();
  await expect(page.locator(".srd-body input")).toHaveCount(0);
  const before = (await first.boundingBox()).y;
  await page.screenshot({ path: info.outputPath("read.png") });
  await click("Select for follow-up");
  await expect(page.locator(".srd-check input")).toHaveCount(22);
  expect(Math.abs((await first.boundingBox()).y - before)).toBeLessThan(15);
  await first.locator("input").check();
  await click("Read");
  await expect(page.locator(".sr-selection")).toBeHidden();
  await click("Select for follow-up (1)");
  await expect(first.locator("input")).toBeChecked();
  await fits();
  await click("Back to summary");
  await click("Back to Season 2027");
  await click("Reflections");
  await click("Search");
  await page.getByRole("searchbox").fill("survey");
  await expect(page.locator("[data-sr-results] article")).toHaveCount(0);
  await page.getByLabel("Search across seasons").check();
  await click("Next");
  const selected = page.getByRole("button", { name: "Open original" }).nth(6);
  await selected.scrollIntoViewIfNeeded();
  const offset = (await selected.boundingBox()).y;
  await selected.click();
  await expect(page.locator(".srd-check:focus")).toContainText("Survey 16.");
  await expect(page.locator(".srd-body input")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to search" })).toBeInViewport();
  await click("Back to search");
  await expect(page.getByRole("searchbox")).toHaveValue("survey");
  await expect(page.getByLabel("Search across seasons")).toBeChecked();
  await expect(selected).toBeFocused();
  expect(Math.abs((await selected.boundingBox()).y - offset)).toBeLessThan(5);
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  expect(page.url()).not.toContain("survey");
  expect(commands).toEqual([]);
});

test("The journal separates this season’s notes from upcoming and older bookings", async ({ page }, info) => {
  const { commands, click, fits } = await show(page, 1180, {
    homeSeason: "2027", importSeasonId: null,
    seed(model) {
      const apply = cmd => Object.assign(model, applyReviewCommand(model, cmd));
      for (const seasonId of ["2026", "2027"]) {
        for (const day of ["12", "04", "17"]) {
          const date = seasonId + "-02-" + day;
          const text = { "04": "Review our pressing triggers", "12": "Plan the first recovery session", "17": "Check our set pieces" }[day];
          apply({ type: "reflection", seasonId, date, text, category: "Improve" });
          apply({ type: "activate", seasonId, items: [{ reflectionId: model.reflections.at(-1).id,
            agreement: text, dueDate: date, blockIds: [] }] });
        }
      }
    },
  });
  await expect(page.locator('[aria-current="page"]')).toHaveText("Reflections");
  const notes = page.locator(".sr-journal-note");
  await expect(notes).toHaveCount(3);
  await expect(notes.first()).toContainText("17 Feb 2027");
  await expect(notes.last()).toContainText("4 Feb 2027");
  await expect(page.locator(".sr-digest, .sr-follow, .sr-original")).toHaveCount(0);
  await fits();
  await page.screenshot({ path: info.outputPath("journal.png"), fullPage: true });
  await click("Follow-up");
  await expect(page.locator(".sr-follow")).toHaveCount(6);
  const rows = page.locator(".sr-agenda-upcoming .sr-follow");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("4 Feb 2027");
  await expect(rows.last()).toContainText("17 Feb 2027");
  await expect(page.locator(".sr-follow").nth(3)).toContainText("4 Feb 2026");
  await fits();
  await page.screenshot({ path: info.outputPath("busy.png"), fullPage: true });
  expect(commands).toEqual([]);
});

test("Recurring reviews keep one private thread and only advance when confirmed", async ({ page }, info) => {
  const { state, commands, click, field, dialog, fits } = await show(page, 375, {
    homeSeason: "2027", document: { seasonId: "2026", text: markdown, createdAt: "2026-12-31" },
    seed(model) {
      const patterns = ["monthly", "weekly", "fortnightly", "weekly", "matches-5", "matches-5"];
      const items = patterns.map((cadence, i) => ({
        blockIds: ["b" + (i + 1)], agreement: "Practice " + (i + 1), category: "Improve",
        focus: "Which change helped the most?", cadence, dueDate: i > 3 ? "" : "2027-01-0" + (i + 1),
      }));
      Object.assign(model, applyReviewCommand(model, { type: "activate", seasonId: "2027", items }));
    },
  });
  const row = i => page.locator(".sr-follow").filter({ hasText: "Practice " + i });
  const check = i => row(i).getByRole("button", { name: "Check in" }).click();
  await click("Follow-up");
  await expect(page.locator(".sr-content")).not.toContainText("Overdue");
  await expect(page.getByRole("heading", { name: "Match follow-ups" })).toBeVisible();
  const milestone = row(5).locator("summary");
  await expect(milestone).toContainText("After match 5");
  await expect(row(5).locator(".sr-follow-body")).toBeHidden();
  await milestone.press("Enter");
  await expect(milestone).toBeFocused();
  await expect(row(5).locator(".sr-follow-body")).toBeVisible();
  await expect(page.locator("[data-sr-action=carry]")).toHaveCount(0);
  await page.getByText("Carry forward", { exact: true }).click();
  await expect(page.locator(".sr-carry-help small")).toContainText("Admin → Clubs & teams");
  await page.getByText("Carry forward", { exact: true }).click();
  await expect(row(5)).toContainText("Every 5 matches");
  await expect(row(5)).not.toContainText("Overdue");
  await fits();
  await page.screenshot({ path: info.outputPath("repeat.png") });
  await check(5);
  await expect(field("nextDate")).toHaveCount(0);
  await click("Cancel");
  expect(commands).toEqual([]);
  await check(5);
  await expect(dialog).toContainText("Which change helped the most?");
  await field("date").fill("2027-04-20");
  await field("action").fill("Reviewed five games");
  await page.getByRole("radio", { name: "Keep", exact: true }).check();
  await expect(dialog).toContainText("Next review after match 10");
  await fits();
  await click("Save check-in");
  await expect(row(5)).toContainText("After match 10");
  await expect(row(6)).toContainText("After match 5");
  await expect(row(5)).toContainText("Match 5");
  await expect(row(1)).toContainText("Monthly");
  await expect(row(2)).toContainText("Weekly");
  await expect(row(3)).toContainText("Every 2 weeks");
  for (const [i, nextDate] of [[1, "2027-02-01"], [2, "2027-01-09"], [3, "2027-01-17"]]) {
    await check(i);
    await field("date").fill("2027-01-04");
    await field("action").fill("Reviewed a session");
    await page.getByRole("radio", { name: "Adjust", exact: true }).check();
    await expect(field("nextDate")).toHaveValue(nextDate);
    if (i === 1) {
      await field("nextDate").fill("2027-02-03");
      await page.getByRole("radio", { name: "Keep", exact: true }).check();
      await expect(field("nextDate")).toHaveValue("2027-02-03");
    }
    await click("Save check-in");
    await expect(dialog).toHaveCount(0);
  }
  expect(commands).toHaveLength(4);
  expect(state.followUps).toHaveLength(6);
  expect(state.followUps[0].dueDate).toBe("2027-02-03");
  expect(state.followUps[4].history[0].scheduledMatch).toBe(5);
  expect(state.document.text).toEqual(markdown);
});

test("A second original stays separate from an earlier season through preview, search and follow-up", async ({ page }, info) => {
  const original = { seasonId: "2026", text: "# 2026 review\n## Plan\nEarlier source", createdAt: "2026-12-01" };
  const { state, commands, click, dialog, field, fits } = await show(page, 390, {
    homeSeason: "2027", document: original,
    seed(model) {
      model.additionalOriginals = [];
      model.seasons.push({ id: "2028", label: "Season 2028", startsOn: "2028-01-01", endsOn: "2028-12-31" });
    },
  });
  const file = text => page.locator("input[type=file]").setInputFiles({
    name: "reflection.md", mimeType: "text/markdown", buffer: Buffer.from(text),
  });
  await click("Summary");
  await page.getByText("Import season reflection", { exact: true }).click();
  await file("# Wrong season 2026\nAnother source");
  await expect(page.locator("[data-sr-message]")).toContainText("does not match Season 2027");
  const body = "# Part B – 2027 review\n## Plan\nLater source";
  await file("# Part A\nDo not keep this material\n" + body);
  await expect(dialog).toContainText("Later source");
  await expect(dialog).not.toContainText("Do not keep");
  expect(commands).toEqual([]);
  await fits();
  await field("confirmed").check();
  await click("Import privately");
  await expect(dialog).toHaveCount(0);
  expect(state.document).toEqual(original);
  expect(state.additionalOriginals.map(d => d.text)).toEqual([body]);
  await click("Back to summary");
  await expect(page.getByRole("button", { name: "Open document" })).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  await click("Reflections");
  await click("Search");
  await page.getByRole("searchbox").fill("source");
  await page.locator("[name=allSeasons]").check();
  const result = page.locator("[data-sr-results] article");
  await expect(result).toHaveCount(2);
  await result.filter({ hasText: "Earlier" }).getByRole("button", { name: "Open original" }).click();
  await expect(page.locator("#sr-block-b3")).toBeFocused();
  await expect(page.locator("#sr-block-b3")).toContainText("Earlier source");
  await click("Back to search");
  await result.filter({ hasText: "Later" }).getByRole("button", { name: "Open original" }).click();
  await expect(page.locator("#sr-block-b3")).toContainText("Later source");
  await click("Select for follow-up");
  await page.locator('[data-sr-select="b3"]').check();
  await click("Follow up in Season 2028");
  await field("dueDate").fill("2028-01-14");
  await click("Confirm follow-up");
  await expect(dialog).toHaveCount(0);
  expect(state.followUps[0].sourceSeasonId).toBe("2027");
  await click("Check in");
  await expect(dialog.locator("blockquote")).toHaveText("Later source");
  await click("Cancel");
  await page.locator(".sr-follow-detail > summary").click();
  await page.locator('.sr-follow [data-sr-action="original"]').first().click();
  await expect(page.locator("#sr-block-b3")).toContainText("Later source");
  await fits();
  await page.screenshot({ path: info.outputPath("reader.png"), fullPage: true });
});

test("A quick reflection shows only populated season topics and keeps the coach's rationale", async ({ page }, info) => {
  const { state, click, field, fits } = await show(page, 1180, {
    importSeasonId: null, seed(model) { model.additionalOriginals = []; },
  });
  await click("Add Reflection");
  await field("observation").fill("Daily player-led clips");
  await page.getByText("More options", { exact: true }).click();
  for (const name of ["category", "source", "area"]) await expect(field(name)).toHaveCount(0);
  await field("direction").selectOption("Keep");
  await field("lesson").fill("Fewer clips made room for questions");
  await field("rationale").fill("Players asked for this");
  await click("Save reflection");
  await expect(page.locator(".sr-content")).toContainText("Daily player-led clips");
  await click("Summary");
  const summary = page.locator(".sr-digest");
  await expect(summary.locator(".sr-digest-section > summary > strong")).toHaveText(["Keep", "Lessons learned"]);
  await expect(summary).toContainText("Fewer clips made room for questions");
  expect(state.reflections[0].direction).toBe("Keep");
  await page.screenshot({ path: info.outputPath("summary.png"), fullPage: true });
  await summary.locator("summary").first().click();
  await expect(summary.getByText("Players asked for this")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await fits();
  await page.screenshot({ path: info.outputPath("narrow-summary.png"), fullPage: true });
});

test("Same-season rescheduling moves just the reminder, then one selected outcome links back from the summary", async ({page}, info) => {
  const { state, click, dialog, field, commands, fits } = await show(page, 360, {
    seed(model) {
      Object.assign(model, applyReviewCommand(model, { type:"reflection", seasonId:"2026", date:"2026-02-22", text:"Warm up" }));
      Object.assign(model, applyReviewCommand(model, { type:"activate", seasonId:"2026", items:[
        { reflectionId:model.reflections[0].id, blockIds:[], agreement:"Review warm up", dueDate:"2026-02-28", cadence:"weekly" },
      ] }));
    },
  });
  await click("Follow-up");
  await expect(page.locator(".sr-agenda-due")).toContainText("Review warm up");
  await fits();
  await click("Reschedule");
  await click("Tomorrow");
  await expect(field("nextDate")).toHaveValue("2026-03-02");
  await click("Next week");
  await expect(field("nextDate")).toHaveValue("2026-03-08");
  await fits();
  await page.screenshot({path:info.outputPath("rebook.png")});
  page.once("dialog", prompt => prompt.accept());
  await click("Cancel");
  await expect(dialog).toHaveCount(0);
  expect(commands).toEqual([]);
  await click("Reschedule");
  await field("nextDate").fill("2026-03-03");
  await click("Confirm new date");
  await expect(dialog).toHaveCount(0);
  expect(commands[0]).toMatchObject({ type:"rebook", nextDate:"2026-03-03", seasonId:"2026" });
  expect(state.followUps[0]).toMatchObject({ dueDate:"2026-03-03", history:[], cadence:"weekly" });
  await page.locator(".sr-follow-detail > summary").click();
  await expect(page.locator(".sr-follow")).toContainText("Rescheduled (1)");
  await click("Check in");
  await field("action").fill("Tried two groups");
  await field("effect").fill("Shorter queues");
  await page.getByRole("radio", {name:"Keep"}).check();
  await expect(field("nextDate")).toHaveValue("2026-03-10");
  await field("includeSummary").check();
  await field("summaryTopic").selectOption("Lessons learned");
  await expect(field("summaryText")).toHaveValue("Shorter queues");
  await field("summaryText").fill("Two groups cut waiting time");
  await click("Save check-in");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".sr-last-checkin")).toContainText("Shorter queues");
  await click("Summary");
  const digest = page.locator(".sr-digest");
  await digest.locator("summary").filter({hasText:"Lessons learned"}).first().click();
  await expect(digest).toContainText("Two groups cut waiting time");
  await click("View check-in");
  await expect(page.locator("[data-sr-entry]")).toBeFocused();
  await expect(page.locator("[data-sr-entry]")).toContainText("Two groups cut waiting time");
  expect(state.reflections).toHaveLength(1);
  expect(commands).toHaveLength(2);
  await fits();
});

test("Carry forward previews selected existing and new plans, resets consent on Back and saves one private batch", async ({page}, info) => {
  const { state, click, commands, dialog, field, fits } = await show(page, 1180, {
    seed(model) {
      const apply = cmd => Object.assign(model, applyReviewCommand(model, cmd));
      for (const text of ["Change warm up", "Plan passing", "Omit this one"]) {
        apply({ type:"reflection", seasonId:"2026", date:"2026-02-23", text });
      }
      apply({ type:"activate", seasonId:"2026", items:[{
        reflectionId:model.reflections[0].id, blockIds:[], agreement:"Review timing", dueDate:"2026-02-28", cadence:"weekly",
      }] });
      apply({ type:"checkin", id:model.followUps[0].id, date:"2026-03-01", action:"Changed timing", decision:"adjust",
        nextDate:"2026-03-08", summary:{topic:"Next season", text:"Try earlier training"} });
    },
  });
  const id = state.followUps[0].id;
  const before = structuredClone(state);
  await click("Follow-up");
  await click("Carry forward to Season 2027");
  await expect(field("pick")).toHaveCount(3);
  await expect(dialog.getByRole("button",{ name:"Preview" })).toBeDisabled();
  await dialog.getByRole("checkbox",{ name:"Review timing" }).check();
  const row = name => dialog.locator("[data-carry-row]").filter({hasText:name});
  const first = row("Review timing");
  await expect(first.locator("[name=cadence]")).toHaveValue("weekly");
  await first.locator("[name=cadence]").selectOption("custom");
  await first.locator("[name=intervalDays]").fill("10");
  await first.locator("[name=dueDate]").fill("2027-01-08");
  await dialog.getByRole("checkbox",{name:"Plan passing"}).check();
  const second = row("Plan passing");
  await second.locator("[name=cadence]").selectOption("matches-5");
  await second.locator("[name=firstMatch]").fill("10");
  await fits();
  await page.screenshot({path:info.outputPath("picker.png")});
  await click("Preview");
  const preview = dialog.locator("[data-carry-preview]");
  await expect(preview).toContainText("Every 10 days");
  await expect(preview).toContainText("After match 10");
  await expect(preview).not.toContainText("Omit this one");
  await field("confirmed").check();
  await click("Back");
  await expect(first.locator("[name=intervalDays]")).toHaveValue("10");
  await first.locator("[name=dueDate]").fill("2027-01-09");
  await page.setViewportSize({width:320,height:700});
  await fits();
  await click("Preview");
  await expect(field("confirmed")).not.toBeChecked();
  await expect(dialog.getByRole("button",{name:"Confirm follow-ups"})).toBeDisabled();
  await expect(preview).toContainText("9 Jan 2027");
  await fits();
  await page.screenshot({path:info.outputPath("preview.png")});
  expect(state).toEqual(before);
  expect(commands).toEqual([]);
  await field("confirmed").check();
  await click("Confirm follow-ups");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  await expect(page.locator(".sr-follow")).toHaveCount(2);
  await page.locator(".sr-follow-detail > summary").filter({ hasText: "Review timing" }).click();
  await expect(page.locator(".sr-last-checkin")).toBeVisible();
  await expect(page.locator(".sr-last-checkin")).toContainText("Changed timing");
  expect(commands).toHaveLength(1);
  expect(commands[0].type).toBe("carry");
  expect(commands[0].items).toHaveLength(2);
  expect(state.followUps[0]).toMatchObject({ id, seasonId:"2027", dueDate:"2027-01-09", intervalDays:10, history:before.followUps[0].history });
  expect(state.followUps[1]).toMatchObject({ seasonId:"2027", nextMatch:10, cadence:"matches-5" });
  expect(state.reflections).toEqual(before.reflections);
  await fits();
  await click("Back to Season 2026");
  await click("Carry forward to Season 2027");
  await expect(field("pick")).toHaveCount(1);
  await expect(dialog.getByRole("checkbox", {name:"Omit this one"})).toBeVisible();
  await click("Cancel");
  expect(commands).toHaveLength(1);
});

test("Show all due on a narrow Follow-up page keeps keyboard focus, upcoming plans and private data intact", async ({ page }) => {
  const { commands, fits, click } = await show(page, 320, { seed(model) {
    for (let n = 1; n <= 7; n++) {
      Object.assign(model, applyReviewCommand(model, { type: "reflection", seasonId: "2026", date: "2026-02-01", text: "Note " + n }));
    }
    Object.assign(model, applyReviewCommand(model, { type: "activate", seasonId: "2026",
      items: model.reflections.map((note, i) => ({ reflectionId: note.id, blockIds: [], cadence: "weekly",
        agreement: "Plan " + (i + 1), dueDate: i < 6 ? "2026-02-2" + i : "2026-03-02" })),
    }));
  } });
  await click("Follow-up");
  const rows = page.locator(".sr-agenda-due .sr-row");
  const showAll = page.getByRole("button", { name: "Show all 6" });
  await expect(rows).toHaveCount(3);
  await showAll.press("Enter");
  await expect(page.getByRole("button", { name: "Show less" })).toBeFocused();
  await expect(rows).toHaveCount(6);
  await expect(rows.last()).toContainText("Plan 6");
  await expect(page.locator(".sr-agenda-upcoming")).toContainText("Plan 7");
  await fits();
  await page.keyboard.press("Space");
  await expect(showAll).toBeFocused();
  await expect(rows).toHaveCount(3);
  expect(commands).toEqual([]);
});

test("Add, revise and remove a lesson in history without changing the check-in or the viewed season", async ({ page }, info) => {
  const entry = { id: "march", date: "2026-03-01", action: "Try shorter meetings",
    effect: "More discussion", decision: "adjust", nextFocus: "Try pairs", seasonId: "2026" };
  const later = { id: "jan", date: "2027-01-02", action: "Test in pairs", decision: "close", seasonId: "2027" };
  const follow = { id: "agenda", agreement: "Team meetings", sourceSeasonId: "2026", blockIds: ["b2"],
    seasonId: "2027", status: "closed", dueDate: "", history: [entry, later] };
  const { click, dialog, field, commands, state, fits } = await show(page, 320, {
    homeSeason: "2027", document: { seasonId: "2026", text: markdown },
    seed(model) { model.followUps.push(structuredClone(follow)); },
  });
  await click("Follow-up");
  await page.locator(".sr-follow-detail > summary").click();
  await expect(page.getByText("Check-in history (2)")).toBeVisible();
  const first = page.locator('[data-sr-entry="0"]');
  const second = page.locator('[data-sr-entry="1"]');
  const include = { name: "Include in Season Summary", exact: true };
  await second.getByRole("button", include).click();
  await expect(field("summaryText")).toHaveValue(later.action);
  await click("Cancel");
  await first.getByRole("button", include).click();
  await expect(dialog).toContainText("Season 2026");
  await expect(field("summaryText")).toHaveValue(entry.effect);
  await expect(field("summaryTopic")).toHaveValue("");
  await click("Save to summary");
  await expect(dialog).toBeVisible();
  expect(commands).toHaveLength(0);
  await field("summaryTopic").selectOption("Lessons learned");
  await field("summaryText").fill("Invite <more> questions");
  await fits();
  await page.screenshot({ path: info.outputPath("history-summary-mobile.png") });
  await click("Save to summary");
  await expect(first).toBeFocused();
  await expect(first).toContainText("Invite <more> questions");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  expect(commands).toEqual([{ type: "checkin-summary", id: follow.id, entryId: entry.id, seasonId: "2026",
    summary: { topic: "Lessons learned", text: "Invite <more> questions" } }]);
  await click("Edit Season Summary");
  await expect(field("summaryText")).toHaveValue("Invite <more> questions");
  await field("summaryTopic").selectOption("Improve");
  await field("summaryText").fill("Listen first");
  await click("Save to summary");
  await expect(first).toContainText("Improve · Listen first");
  await click("Summary");
  await expect(page.locator(".sr-digest")).not.toContainText("Listen first");
  await click("Open Season 2026");
  await page.locator(".sr-digest-topic > summary").filter({ hasText: "Improve" }).click();
  await expect(page.locator(".sr-digest-takeaway")).toHaveText("Listen first");
  await click("View check-in");
  await expect(first).toBeFocused();
  await click("Edit Season Summary");
  await field("removeSelection").check();
  await expect(field("summaryText")).toBeHidden();
  await field("removeSelection").uncheck();
  await expect(field("summaryText")).toHaveValue("Listen first");
  await field("removeSelection").check();
  await fits();
  await click("Remove selection");
  await expect(first.getByRole("button", include)).toBeVisible();
  expect(commands.at(-1).summary).toBeNull();
  expect(state.followUps).toEqual([follow]);
  await click("Summary");
  await click("Open Season 2026");
  await expect(page.locator(".sr-digest-takeaway")).toHaveCount(0);
  await expect(page.locator(".sr-digest")).toContainText(entry.effect);
});
