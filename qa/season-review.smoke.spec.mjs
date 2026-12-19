import { expect, test } from "@playwright/test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";

const markdown = [
  "# Del B – Sample journal 2026", "Fictional material", "## 1. River", "### 1.1 Climate",
  ...Array.from({ length: 5 }, (_, i) => "## " + (i + 2) + ". Region " + i),
  ...Array.from({ length: 77 }, (_, i) => "### Chapter " + i),
  ...Array.from({ length: 20 }, () => "| Tree | Colour |\n|---|---|\n| Maple | Red |\n"),
  ...Array.from({ length: 22 }, (_, i) => "- [ ] Survey " + i + ". Se 1.1."),
].join("\n");

async function show(page, width, { homeSeason = "2026", document = null } = {}) {
  const state = {
    ok: true, actorId: "qa", teamId: "one", actorName: "QA Reader", teamName: "Demo XI", clubId: "abc",
    clubName: "Demo Club", reflections: [], followUps: [], version: 0, document,
    seasons: ["2026", "2027"].map(id => ({ id, label: "Season " + id, startsOn: id + "-01-01", endsOn: id + "-12-31" })),
  };
  const commands = [];
  await page.setViewportSize({ width, height: 812 });
  await page.route("**/qa/isolated-season-review", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/src/modules/season-review/season-review.css">
      <link rel="stylesheet" href="/src/modules/season-review/document.css">
      <main class="season-review platform-module-shell"></main>`,
  }));
  await page.route("**/api/season-review", async route => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer qa-token");
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      expect(body).toMatchObject({ version: state.version, actorId: "qa", teamId: "one", clubId: "abc" });
      commands.push(body.command);
      Object.assign(state, applyReviewCommand(state, body.command), { version: state.version + 1 });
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

test("Opening a previous reflection keeps the Home season and offers a way back", async ({ page }) => {
  const { commands, click, fits } = await show(page, 375, {
    homeSeason: "2027", document: { seasonId: "2026", text: markdown, createdAt: "2026-12-31" },
  });
  await click("Overview");
  await click("Open Season 2026");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2026");
  await fits();
  await click("Back to Season 2027");
  await expect(page.locator(".sr-heading")).toContainText("1 Jan 2027");
  await expect(page.locator('[aria-current="page"]')).toHaveText("Follow-up");
  expect(await page.evaluate(() => localStorage.getItem('football-home-season-v1:["qa","one"]'))).toBe("2027");
  expect(commands).toEqual([]);
});

test("Preview stays local until confirmed. Multiple sources can share one follow-up and preserve history", async ({ page }) => {
  const { state, commands, click, dialog, field, fits } = await show(page, 1280);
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
  await click("Go to checklist");
  await page.locator(".srd-check input").first().check();
  await page.locator(".srd-check input").nth(1).check();
  await click("Follow up in 2027");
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
  await field("decision").selectOption("adjust");
  await field("nextDate").fill("2027-05-04");
  await click("Save check-in");
  await expect(page.locator(".sr-follow")).toContainText("Unknown");
  await click("Check in");
  await field("date").fill("2027-05-04");
  await field("action").fill("Inspected leaves");
  await field("effect").fill("Twice as many green leaves");
  await field("decision").selectOption("close");
  await click("Save check-in");
  await expect(page.locator(".sr-follow")).toContainText("Twice as many");
  expect(state.followUps[0].history).toHaveLength(2);
  expect(state.document.text).toBe(markdown);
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
  await click("Edit");
  await field("category").selectOption("Protect");
  await click("Save changes");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("searchbox").fill("No match");
  await expect(page.locator("[data-sr-results]")).not.toContainText("frost");
  await page.getByRole("searchbox").fill("frost");
  await expect(page.locator("[data-sr-results]")).toContainText("Protect");
  await click("Archive");
  await click("Archive reflection");
  await expect(page.locator("[data-sr-results]")).not.toContainText("frost");
  await page.locator("select[name=archive]").selectOption("archived");
  await expect(page.locator("[data-sr-results]")).toContainText("frost");
  await fits();
  await click("Overview");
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
  expect(commands).toHaveLength(1);
  expect(state.followUps).toEqual([]);
  await field("dueDate").fill("2026-03-12");
  await click("Confirm follow-up");
  await expect(dialog).toHaveCount(0);
  expect(state.followUps[0].reflectionId).toBe(state.reflections[0].id);
  await click("View reflection");
  await expect(dialog).toContainText("Cloud cover");
  await click("Close");
  await click("Check in");
  await field("date").fill("2026-03-12");
  await field("action").fill("Observed the weather");
  await field("decision").selectOption("keep");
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
