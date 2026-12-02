import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-11-28";
const initialMonday = "2026-11-23";

async function boot(page, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(new Date("2026-11-28T17:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({ key, date }) => {
    if (localStorage.getItem(key)) return;
    const block = { id: "dates", title: "Keep this exercise", label: "Block 1", minutes: 10, diagram: "empty", tacticalElements: [] };
    localStorage.setItem(key, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "session-dates", date, title: "Date navigation QA", selectedBlockId: block.id, blocks: [block] },
      "2028-01-01": { id: "future", date: "2028-01-01", title: "Future session", selectedBlockId: "future-block", blocks: [{ ...block, id: "future-block", title: "Future exercise" }] },
    } }));
  }, { key, date });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  return page.locator(".session-date-strip");
}

const raw = (page) => page.evaluate((key) => localStorage.getItem(key), key);
const exerciseTitle = (page) => page.getByRole("textbox", { name: "New Exercise", exact: true });
const nextWeek = (page) => page.getByRole("button", { name: "Next week", exact: true });
const previousWeek = (page) => page.getByRole("button", { name: "Previous week", exact: true });

async function expectWeek(strip, monday) {
  const cursor = new Date(`${monday}T00:00:00Z`);
  const expected = Array.from({ length: 7 }, () => {
    const day = cursor.toISOString().slice(0, 10);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    return day;
  });
  await expect.poll(() => strip.locator("[data-session-date]").evaluateAll((nodes) =>
    nodes.map((node) => node.dataset.sessionDate)
  )).toEqual(expected);
}

async function expectFullWeekVisible(strip) {
  await expect.poll(() => strip.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return [...element.querySelectorAll("[data-session-date]")].filter((pill) => {
      const rect = pill.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= bounds.left - 1 &&
        rect.right <= Math.min(bounds.right, innerWidth) + 1;
    }).length;
  })).toBe(7);
}

for (const width of [1418, 390]) {
  test(`Monday–Sunday weeks browse beyond a year without switching or saving the session at ${width}px`, async ({ page }) => {
    const strip = await boot(page, width);
    const before = await raw(page);
    await expectWeek(strip, initialMonday);
    await expectFullWeekVisible(strip);
    await expect(strip.locator(`.is-active[data-session-date="${date}"]`)).toBeInViewport();

    await nextWeek(page).click();
    await expectWeek(strip, "2026-11-30");
    await expectFullWeekVisible(strip);
    await expect(strip.locator(".is-active")).toHaveCount(0);
    for (let i = 1; i < 60; i++) await nextWeek(page).click();
    await expectWeek(strip, "2028-01-17");
    await expect(exerciseTitle(page)).toHaveValue("Keep this exercise");
    expect(await raw(page)).toBe(before);

    await page.getByRole("button", { name: "Add exercise", exact: true }).click();
    await expectWeek(strip, "2028-01-17");
    for (let i = 0; i < 120; i++) await previousWeek(page).click();
    await expectWeek(strip, "2025-09-29");
    expect(await raw(page)).toBe(before);

    await page.getByRole("button", { name: "Today", exact: true }).click();
    await expectWeek(strip, initialMonday);
    await expectFullWeekVisible(strip);
    await expect(strip.locator(`.is-active[data-session-date="${date}"]`)).toBeInViewport();
    expect(await raw(page)).toBe(before);
  });
}

test("the Monday–Sunday week crosses New Year and a distant date opens its session", async ({ page }) => {
  const strip = await boot(page, 1418);
  const before = await raw(page);
  await nextWeek(page).evaluate((button) => {
    for (let i = 0; i < 56; i++) button.click();
  });
  await expectWeek(strip, "2027-12-20");
  await nextWeek(page).click();
  await expectWeek(strip, "2027-12-27");
  await nextWeek(page).click();
  await expectWeek(strip, "2028-01-03");
  await previousWeek(page).click();
  await expectWeek(strip, "2027-12-27");

  const target = strip.locator('[data-session-date="2028-01-01"]');
  await expect(target).toHaveClass(/has-session/);
  await target.click();
  await expect(target).toHaveClass(/is-active/);
  await expect(exerciseTitle(page)).toHaveValue("Future exercise");
  expect(await raw(page)).toBe(before);
});

test("rapid arrow presses retain every requested week with motion enabled", async ({ page }) => {
  const strip = await boot(page, 1418);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const before = await raw(page);
  await nextWeek(page).evaluate((button) => {
    for (let i = 0; i < 12; i++) button.click();
  });
  await expectWeek(strip, "2027-02-15");
  expect(await raw(page)).toBe(before);
});
