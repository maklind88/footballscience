import { expect, test } from "@playwright/test";
import { focusAddition } from "../src/modules/periodization/periodization-focus.mjs";

const key = "football-periodization-v2", start = "2027-03-01", date = "2027-03-04";
const base = { selectedDate: date, selectedYear: 2027, selectedMonthIndex: 2 };
const training = { daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate",
  nutritionPlan: "Lunch", teamPrinciples: ["Keep <centre>"], subPhases: [], matchPhases: [] };
const plan = { ...base, importVersion: "ncc-2026-periodization-v1", days: {
  "2027-02-24": { ...training, subPhases: ["Block Defending"] },
  "2027-03-02": { ...training, subPhases: ["Build Up", "Creating Phase"], matchPhases: ["In Possession"] },
  "2027-03-03": { ...training, subPhases: ["High Press"], matchPhases: ["Out of Possession"] },
  [date]: training,
  "2027-03-05": { ...training, subPhases: ["Finishing Phase"], matchPhases: ["In Possession"] },
} };

async function prepare(page, width) {
  await page.setViewportSize({ width, height: 865 });
  await page.clock.setFixedTime(new Date("2027-03-03T16:00:00Z"));
  await page.addInitScript(({ key, plan, base }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify(plan));
    const events = [{ date: "2027-03-06", type: "match", id: "match", title: "NCC vs Louisville", time: "18:00" }];
    localStorage.setItem("football-schedule-v1", JSON.stringify({ ...base, events, importVersion: "ncc-2026-numbers-v1" }));
  }, { key, plan, base });
  const days = Object.entries(plan.days).slice(1).map(([date, day], i) => ({
    date, md: "MD-" + (4 - i), matchPhases: day.matchPhases, subPhases: day.subPhases,
  }));
  const calls = [], writes = [];
  const mock = { status: 200, revision: 10 };
  let last;
  await page.route("**/api/app-state?periodizationFocus=*", async route => {
    const req = route.request();
    calls.push(req.method());
    if (mock.status !== 200) return route.fulfill({ status: mock.status, json: { ok: false } });
    if (req.method() === "GET") return route.fulfill({ json: {
      ok: true, start, days, scheduleRevision: 8, revision: mock.revision, canUndo: true,
    } });
    const body = req.postDataJSON();
    writes.push(body);
    const day = days.find(item => item.date === body.date);
    const fields = body.action === "add" ? focusAddition(day, body.label) : last;
    last = Object.fromEntries(Object.keys(fields).map(field => [field, day[field]]));
    Object.assign(day, fields);
    const patches = { [body.date]: fields };
    await page.evaluate(patches => { window.nextPlan = patches; }, patches);
    return route.fulfill({ json: { ok: true, start, savedRevision: ++mock.revision, patches } });
  });
  await page.goto("/?workspace=periodization");
  const week = page.locator('[data-periodization-week-start="' + start + '"]');
  const open = week.getByRole("button", { name: "Weekly Focus" });
  const toggle = week.locator("[data-focus-toggle]");
  const panel = week.locator("[data-focus-panel]");
  await expect(open).toBeVisible();
  await page.evaluate(key => {
    window.platformAuthStore.getAccessToken = async () => "synthetic-test";
    const bridge = window.footballScienceCentralState, status = bridge.getStatus();
    let revision = 10;
    bridge.isHydrated = () => true;
    bridge.getStatus = () => ({ ...status, metadata: { [key]: { revision } } });
    bridge.hydrate = async options => {
      if (!options.fresh || String(options.keys) !== key || window.failRead) return false;
      const state = JSON.parse(localStorage.getItem(key));
      for (const [date, fields] of Object.entries(window.nextPlan)) Object.assign(state.days[date], fields);
      if (window.remoteSelection) Object.assign(state, { selectedDate: "2027-01-15", selectedMonthIndex: 0 });
      window.__footballScienceCentralHydrating = true;
      try { localStorage.setItem(key, JSON.stringify(state)); }
      finally { window.__footballScienceCentralHydrating = false; }
      revision++;
      return true;
    };
  }, key);
  await expect(toggle).toBeHidden();
  await open.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(calls).toEqual([]);
  await toggle.click();
  await expect(panel).toContainText("3 of 4 training days");
  const button = name => panel.getByRole("button", { name, exact: true });
  const pick = panel.getByRole("button", { name: /Thu.*4: Block Defending, add focus, 1 day/ });
  return { mock, calls, writes, week, open, toggle, panel, button, pick };
}

for (const width of [1418, 390]) {
  test("Tactical Focus Planner: preview, preserve, undo, re-open and reload at " + width, async ({ page }, info) => {
    const { writes, week, open, toggle, panel, button, pick } = await prepare(page, width);
    const saved = () => page.evaluate(({ key, date }) => JSON.parse(localStorage.getItem(key)).days[date], { key, date });
    const before = await saved();
    await expect(panel.locator(width === 390 ? ".pf-list" : ".pf-matrix")).toBeVisible();
    await expect(panel.locator(width === 390 ? ".pf-matrix" : ".pf-list")).toBeHidden();
    if (width === 390) await panel.locator("[data-pf-day]").first().click();
    await expect(panel.getByRole("button", { name: /Tue.*2: Build Up, planned/ })).toBeDisabled();
    if (width === 390) await panel.locator("[data-pf-day]").nth(2).click();
    await pick.press("Enter");
    await expect(panel).toContainText("Also adds Out of Possession");
    expect(await page.evaluate(() => window.footballScienceOverlayStability.hasActiveWork())).toBe(true);
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [] } }));
    });
    await expect(panel).toContainText("Also adds Out of Possession");
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user: window.platformAuthStore.getCurrentUser() } }));
    });
    await expect(panel).toContainText("Also adds Out of Possession");
    await button("Cancel").click();
    await expect(pick).toBeFocused();
    expect(await saved()).toEqual(before);
    expect(writes).toHaveLength(0);
    await pick.click();
    await expect(button("Add focus")).toBeInViewport();
    expect(await panel.evaluate(el => [el, ...el.querySelectorAll("button")].every(n =>
      n.scrollWidth <= n.clientWidth + 1))).toBe(true);
    await page.screenshot({ path: info.outputPath("focus.png") });
    await button("Add focus").click();
    await expect(panel).toContainText("4 of 4 training days");
    expect(writes).toEqual([{ date, action: "add", revision: 10, scheduleRevision: 8, label: "Block Defending" }]);
    expect(await saved()).toMatchObject({ nutritionPlan: "Lunch", teamPrinciples: ["Keep <centre>"],
      matchPhases: ["Out of Possession"], subPhases: ["Block Defending"] });
    await button("Undo").click();
    await expect(panel).toContainText("Undone");
    expect(await saved()).toEqual(before);
    await button("Done").click();
    await week.locator("[data-week-mode=coverage]").click();
    await expect(panel).toBeEmpty();
    await week.locator("[data-week-mode=plan]").click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await pick.click();
    await button("Add focus").click();
    await expect(button("Undo")).toBeVisible();
    await page.reload();
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await week.locator('[data-periodization-date="' + date + '"]').click();
    await expect(page.locator("#periodizationBoard .periodization-day-panel")).toContainText("Block Defending");
  });
}

test("Tactical Focus Planner: conflicts, denial, and unverified refresh never claim success", async ({ page }) => {
  const { mock, panel, toggle, pick, button } = await prepare(page, 1200);
  for (const [status, message] of [[409, "Schedule changed"], [403, "access denied"], [503, "Save not confirmed"],
    [200, "Saved centrally. Refresh"]]) {
    await pick.click();
    mock.status = status;
    if (status === 200) await page.evaluate(() => { window.failRead = true; });
    await button("Add focus").click();
    await expect(panel).toContainText(message);
    await expect(button("Undo")).toHaveCount(0);
    if (status !== 200) {
      mock.status = 200;
      await toggle.click();
      await toggle.click();
    }
  }
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(panel).toBeEmpty();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("Tactical Focus Planner: keep local month, reject stale preview, preserve choices across resize", async ({ page }) => {
  const { pick, panel, toggle, writes, button } = await prepare(page, 1250);
  await pick.click();
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(panel.locator(".pf-list .pf-confirm")).toBeVisible();
  await expect(button("Add focus")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button("Add focus")).toHaveCount(0);
  await pick.click();
  await page.evaluate(() => {
    window.remoteSelection = true;
    window.footballScienceCentralState.isHydrated = () => false;
  });
  await button("Add focus").click();
  await expect(panel).toContainText("Schedule changed");
  expect(writes).toHaveLength(0);
  await page.evaluate(() => { window.footballScienceCentralState.isHydrated = () => true; });
  await toggle.click();
  await toggle.click();
  await pick.click();
  await button("Add focus").click();
  await expect(button("Undo")).toBeVisible();
  await expect(page.locator("#periodizationHeading")).toHaveText("March 2027");
});
