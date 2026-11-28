import { expect, test } from "@playwright/test";

const key = "football-session-planner-v3";
const date = "2026-11-28";
async function boot(page, width) {
  await page.setViewportSize({ width, height: 900 });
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
const dates = (strip) => strip.locator("[data-session-date]").evaluateAll((nodes) => nodes.map((node) => node.dataset.sessionDate));
const raw = (page) => page.evaluate((key) => localStorage.getItem(key), key);

for (const width of [1418, 390]) {
  test(`date arrows browse beyond a year without switching or saving the session at ${width}px`, async ({ page }) => {
    const strip = await boot(page, width);
    const before = await raw(page);
    for (let i = 0; i < 60; i++) await page.getByRole("button", { name: "Next dates", exact: true }).click();
    expect((await dates(strip)).at(-1) > "2028-01-01").toBe(true);
    expect((await dates(strip)).length).toBeLessThanOrEqual(77);
    await expect(page.getByRole("textbox", { name: "New Exercise", exact: true })).toHaveValue("Keep this exercise");
    expect(await raw(page)).toBe(before);
    // Re-rendering the selected exercise must retain a browsed window even when its selected day is outside the window.
    await page.getByRole("button", { name: "Add exercise", exact: true }).click();
    expect((await dates(strip)).at(-1) > "2028-01-01").toBe(true);
    for (let i = 0; i < 120; i++) await page.getByRole("button", { name: "Previous dates", exact: true }).click();
    expect((await dates(strip))[0] < "2025-11-28").toBe(true);
    expect((await dates(strip)).length).toBeLessThanOrEqual(77);
    expect(await raw(page)).toBe(before);
    await page.getByRole("button", { name: "Today", exact: true }).click();
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; });
    await expect(strip.locator(`.is-active[data-session-date="${today}"]`)).toBeInViewport();
  });
}

test("edge scrolling adds earlier and later dates and selecting a distant date loads that session", async ({ page }) => {
  const strip = await boot(page, 1418);
  for (let i = 0; i < 20; i++) {
    const previousLast = (await dates(strip)).at(-1);
    await strip.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
    await expect.poll(async () => (await dates(strip)).at(-1)).not.toBe(previousLast);
  }
  expect((await dates(strip)).at(-1) > "2028-01-01").toBe(true);
  for (let i = 0; i < 20; i++) {
    const previousFirst = (await dates(strip))[0];
    await strip.evaluate((node) => { node.scrollLeft = 0; });
    await expect.poll(async () => (await dates(strip))[0]).not.toBe(previousFirst);
  }
  // Choose an actually rendered date, not Today, and verify explicit selection.
  const target = (await dates(strip))[10];
  await strip.locator(`[data-session-date="${target}"]`).click();
  await expect(strip.locator(`.is-active[data-session-date="${target}"]`)).toBeInViewport();
  await expect(page.getByRole("textbox", { name: "New Exercise", exact: true })).toHaveCount(0);
});

test("rapid arrows during smooth scrolling retain every requested week", async ({ page }) => {
  const strip = await boot(page, 1418);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const before = await raw(page);
  await page.getByRole("button", { name: "Next dates", exact: true }).evaluate((button) => {
    for (let i = 0; i < 12; i++) button.click();
  });
  await expect.poll(async () => strip.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return [...node.querySelectorAll("[data-session-date]")].some((pill) => {
      const box = pill.getBoundingClientRect();
      return pill.dataset.sessionDate >= "2027-02-01" && box.left >= bounds.left && box.right <= bounds.right;
    });
  })).toBe(true);
  expect((await dates(strip)).length).toBeLessThanOrEqual(77);
  expect(await raw(page)).toBe(before);
});
