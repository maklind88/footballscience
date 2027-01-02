import { expect, test } from "@playwright/test";

const panel = page => page.getByRole("group", { name: "Slide theme", exact: true });
const openTheme = page => page.getByLabel("Open slide theme picker", { exact: true }).click();
const choose = (page, name) => panel(page).getByRole("button", { name, exact: true }).click();
const saved = page => page.evaluate(() => {
  const { controller, writes } = window.themes;
  return { deck: controller.getDeckForDate(), writes,
    other: controller.getDeckForDate("2027-01-03", "team"),
    tomorrow: controller.getDeckForDate("2027-01-04", "technical") };
});
const content = ({ updatedAt, slideStyles, ...rest }) => rest;

async function open(page, type = "technical") {
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.route("**/theme-scope-test", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><link rel="stylesheet" href="/platform-team-logo.css"><body></body>',
  }));
  await page.goto("/theme-scope-test");
  await page.evaluate(async type => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const date = "2027-01-03";
    const deck = {
      slideOrder: ["review", "cover", "overview", "talk"],
      infoSlides: [{ id: "talk", layout: "bullets", title: "Our standards", body: "Come prepared\nBe concise" },
        { id: "review", title: "Review", layout: "blank" }],
      slideStyles: { review: { theme: "recovery" }, cover: { theme: "classic" } },
      slideTransitions: { review: { effect: "zoom", duration: 900, trigger: "click", delay: 3000 } },
      textFieldStyles: { talk: { "info.body": { fontWeight: 700, motion: [{ effect: "fade-in", duration: 500 }] } } },
    };
    const harness = window.themes = { writes: 0, store: structuredClone({
      decks: { [date]: deck }, meetingDecks: { technical: { [date]: deck, "2027-01-04": deck } },
    }) };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getTeamName: () => "North Carolina Courage",
      getTeamLogoUrl: () => "/assets/team-logos/north-carolina-courage.svg",
      getSessionForDate: () => ({ blocks: [{ id: "drill", label: "Block 1" }] }),
      getBirthdayCalendar: () => ({ items: [{ id: "birthday", name: "Birthday", nextBirthday: date, daysUntil: 0 }] }),
      readJson: (name, fallback) => name === dashboardPresentationStorageKey ? structuredClone(harness.store) : fallback,
      writeJson: (name, value) => {
        if (name === dashboardPresentationStorageKey && !harness.ignore) {
          harness.store = structuredClone(value);
          harness.writes++;
        }
      },
      isEditableTarget: el => !!el.closest("input,textarea,select,[contenteditable=true]"),
    });
    controller.bindInteractions();
    controller.open(date, type);
    harness.controller = controller;
  }, type);
  await page.getByLabel("Go to Cover", { exact: true }).click();
  await openTheme(page);
}

for (const type of ["team", "technical"]) test(`Featured themes use the real slide and keep ${type} builds, order and dates`, async ({ page }) => {
  await open(page, type);
  const initial = await saved(page);
  const cards = panel(page).locator("button[data-theme-group=featured]");
  const ready = panel(page).locator(".presentation-theme-mini[data-ready]");
  await expect(cards).toHaveText(["Navy", "White", "Graphite", "Paper"]);
  await expect(ready).toHaveCount(4);
  expect(await saved(page)).toEqual(initial);
  await choose(page, "All slides");
  for (const [name, id] of [["Navy", "club-dark"], ["White", "club-light"], ["Graphite", "graphite"], ["Paper", "paper"]]) {
    await choose(page, "Use " + name + " theme");
    await expect(ready).toHaveCount(4);
    const result = await saved(page);
    expect(content(result.deck)).toEqual(content(initial.deck));
    expect(result.tomorrow).toEqual(initial.tomorrow);
    if (type === "technical") expect(result.other).toEqual(initial.other);
    const styles = result.deck.slideStyles;
    expect(styles.talk).not.toHaveProperty("titleFirst");
    expect(Object.keys(styles).sort()).toEqual(["cover", "drill", "overview", "review", "talk"]);
    for (const style of Object.values(styles)) expect(style.theme).toBe(id);
    await expect(page.locator(".presentation-slide[data-title-first]")).toHaveCSS("background-image", "none");
    const title = await page.locator(".presentation-cover-copy h1").boundingBox();
    const crest = await page.locator(".presentation-cover-mark").boundingBox();
    expect(title.x + title.width).toBeLessThanOrEqual(crest.x);
    const slide = await page.locator(".presentation-slide").boundingBox();
    expect(slide.x + slide.width).toBeLessThan((await panel(page).boundingBox()).x);
    if (type === "technical" && name === "Navy") {
      expect(styles.cover.backgroundColor).toBe("#091f35");
      await page.screenshot({ path: test.info().outputPath("navy-menu.png") });
    }
  }
  await page.keyboard.press("Escape");
  await expect(page.locator(".presentation-theme-mini[data-ready]")).toHaveCount(0);
  await page.getByLabel("Undo", { exact: true }).click();
  expect((await saved(page)).deck.slideStyles.cover.theme).toBe("graphite");
  await page.getByLabel("Redo", { exact: true }).click();
  await page.getByLabel("Close presentation", { exact: true }).click();
  await page.evaluate(type => window.themes.controller.open("2027-01-03", type), type);
  await page.getByLabel("Go to Our standards", { exact: true }).click();
  await expect(page.locator(".presentation-slide.is-theme-paper .presentation-slide-footer")).toHaveAttribute("data-page", /0[4-6]/);
  await expect(page.locator(".presentation-info-body")).toHaveValue("Come prepared\nBe concise");
  expect(content((await saved(page)).deck)).toEqual(content(initial.deck));
});

test("Previewing another theme leaves the active slide and history untouched", async ({ page }) => {
  await open(page);
  await choose(page, "Dark");
  const before = await saved(page);
  const tile = page.locator(".presentation-theme-preview[data-ready]");
  const slide = page.locator(".presentation-stage > .presentation-slide");
  await panel(page).getByRole("button", { name: "Use Film Room theme" }).hover();
  await expect(tile).toHaveAttribute("data-preview-theme", "filmroom");
  await expect(slide).toHaveCSS("opacity", "0");
  await expect(tile).toHaveAttribute("inert", "");
  const rect = await tile.boundingBox();
  expect(rect.width).toBeGreaterThan(800);
  expect(rect.x + rect.width).toBeLessThan((await panel(page).boundingBox()).x);
  await panel(page).getByRole("button", { name: "Use Match Day theme" }).hover();
  await expect(tile).toHaveAttribute("data-preview-theme", "matchday");
  await page.keyboard.press("Escape");
  await expect(tile).toHaveCount(0);
  await expect(slide).toHaveCSS("opacity", "1");
  await expect(page.getByLabel("Undo", { exact: true })).toBeDisabled();
  expect(await saved(page)).toEqual(before);
});

test("One write and one undo for the current meeting, then only the current slide", async ({ page }) => {
  await open(page);
  const initial = await saved(page);
  expect(initial.deck.slideStyles.cover).toMatchObject({ backgroundColor: "#08120f" });
  await expect(page.locator(".presentation-slide")).not.toHaveAttribute("data-theme-treatment");
  await choose(page, "All slides");
  await expect(panel(page).locator("[data-theme-scope=all]")).toContainText("5");
  expect(await saved(page)).toEqual(initial);
  await choose(page, "Light");
  await choose(page, "Use Recovery theme");
  await expect(panel(page).getByRole("status")).toHaveText("Applied to 5 slides.");
  await expect(panel(page).locator("[data-theme-scope=all]")).toHaveAttribute("aria-pressed", "true");
  const after = await saved(page);
  expect(after.writes).toEqual(initial.writes + 1);
  expect(content(after.deck)).toEqual(content(initial.deck));
  expect(after.other).toEqual(initial.other);
  expect(after.tomorrow).toEqual(initial.tomorrow);
  expect(Object.keys(after.deck.slideStyles).sort()).toEqual(["cover", "drill", "overview", "review", "talk"]);
  for (const style of Object.values(after.deck.slideStyles)) {
    expect(style).toMatchObject({ theme: "recovery", treatment: "editorial" });
  }
  const title = page.getByLabel("Cover title", { exact: true });
  await expect(title).toHaveCSS("font-family", /Georgia/);
  await page.keyboard.press("Escape");
  await page.getByLabel("Undo", { exact: true }).click();
  expect((await saved(page)).deck.slideStyles).toEqual(initial.deck.slideStyles);
  await page.getByLabel("Redo", { exact: true }).click();
  expect((await saved(page)).deck.slideStyles).toEqual(after.deck.slideStyles);
  await openTheme(page);
  await choose(page, "Light");
  await choose(page, "Use Clean Light theme");
  expect((await saved(page)).deck.slideStyles).toEqual({ ...after.deck.slideStyles,
    cover: expect.objectContaining({ theme: "clean", treatment: "minimal" }) });
  await page.keyboard.press("Escape");
  await page.getByLabel("Go to Our standards", { exact: true }).click();
  await expect(page.locator(".presentation-info-title")).toHaveCSS("font-family", /Georgia/);
  await expect(page.locator(".presentation-info-body")).toHaveValue("Come prepared\nBe concise");
});

test("Closing disarms All slides, custom colors skip the locked birthday and survive reopening", async ({ page }) => {
  await open(page, "team");
  await choose(page, "All slides");
  await expect(panel(page)).toContainText("1 locked slide excluded");
  await page.keyboard.press("Escape");
  await openTheme(page);
  await expect(panel(page).locator("[data-theme-scope=current]")).toHaveAttribute("aria-pressed", "true");
  await choose(page, "All slides");
  await panel(page).getByText("Customize colors", { exact: true }).click();
  const beforeColors = await saved(page);
  await panel(page).getByLabel("Slide background color").fill("#052635");
  await panel(page).getByLabel("Accent HEX").fill("ABCDEF");
  expect(await saved(page)).toEqual(beforeColors);
  await choose(page, "Apply colors");
  const { deck: { slideStyles } } = await saved(page);
  expect(Object.keys(slideStyles).sort()).toEqual(["cover", "drill", "overview", "review", "talk"]);
  for (const style of Object.values(slideStyles)) expect(style).toMatchObject({ theme: "custom", accentColor: "#abcdef", backgroundColor: "#052635" });
  await page.keyboard.press("Escape");
  await page.getByLabel("Close presentation", { exact: true }).click();
  await page.evaluate(() => window.themes.controller.open("2027-01-03", "team"));
  expect((await saved(page)).deck.slideStyles).toEqual(slideStyles);
});

test("A missed write or concurrent theme change cannot silently replace the other slides", async ({ page }) => {
  await open(page);
  await choose(page, "Dark");
  const initial = await saved(page);
  await choose(page, "All slides");
  await page.evaluate(() => window.themes.ignore = true);
  await choose(page, "Use Match Day theme");
  await expect(panel(page).getByRole("status")).toContainText("could not be saved");
  await expect(page.getByLabel("Undo", { exact: true })).toBeDisabled();
  expect(await saved(page)).toEqual(initial);
  await page.evaluate(() => {
    window.themes.ignore = false;
    window.themes.store.meetingDecks.technical["2027-01-03"].slideStyles.review = { theme: "filmroom" };
  });
  await choose(page, "Use Match Day theme");
  await expect(panel(page).getByRole("status")).toContainText("Slides changed");
  const { writes, deck } = await saved(page);
  expect(writes).toEqual(initial.writes);
  expect(deck.slideStyles.cover).toEqual(initial.deck.slideStyles.cover);
  expect(deck.slideStyles.review.theme).toBe("filmroom");
});
