import { expect, test } from "@playwright/test";

const week = "2027-01-18";
const dates = ["2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22"];
const targets = { distance: 6200, hsr: 420, sprint: 110 };
const result = {
  ok: true, week, planningSources: { playerIds: ["p1", "p2"], activityIds: ["a", "b", "c", "d", "e"] },
  records: ["a", "b", "c", "d", "e"].map(activityId => ({ kind: "plan", activityId, subjectKey: "player:p1", targets })),
  gpsActuals: { status: "ready", rows: ["a", "b", "c", "e"].map((activityId, index) => ({
    playerId: "p1", activityId, comparable: ["distance", "hsr", "sprint"],
    metrics: { distance: 6100, hsr: 344 + index, sprint: 90 },
  })) },
};

async function seed(page, width) {
  await page.setViewportSize({ width, height: 815 });
  await page.clock.setFixedTime(new Date("2027-01-24T16:00:00Z"));
  await page.addInitScript(dates => {
    if (localStorage.getItem("football-periodization-v2")) return;
    const base = { selectedDate: dates[1], selectedYear: 2027, selectedMonthIndex: 0 };
    const days = Object.fromEntries(dates.map((date, i) => [date, {
      daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate",
      subPhases: [["Build Up"], ["High Press"], ["Transitions"], ["Set Pieces"]][i],
    }]));
    localStorage.setItem("football-periodization-v2", JSON.stringify({ ...base, days, importVersion: "ncc-2026-periodization-v1" }));
    const training = (id, index, time = "10:00") => ({ id, date: dates[index], type: "training", title: "Training", time });
    const events = [training("a", 0), training("b", 1), training("c", 1, "15:30"), training("d", 2), training("e", 3),
      { ...training("lift", 2), title: "Lift" }, { id: "match", type: "match", date: "2027-01-23", title: "Home match", time: "15:00" }];
    localStorage.setItem("football-schedule-v1", JSON.stringify({ ...base, events, importVersion: "ncc-2026-numbers-v1" }));
    const blocks = [
      { id: "block-1", label: "Block 1", title: "11v11", minutes: 40, postSessionNotes: "Reset the front line." },
      { id: "block-2", label: "Block 2", title: "Pressing", minutes: 20, postSessionNotes: "Protect <centre> & cover." },
    ];
    localStorage.setItem("football-session-planner-v3", JSON.stringify({
      selectedDate: dates[1], sessions: { [dates[1]]: { date: dates[1], blocks } },
    }));
  }, dates);
  await page.goto("/?workspace=periodization");
  const card = page.locator('[data-periodization-week-start="' + week + '"]');
  const focus = card.getByRole("button", { name: "Weekly Focus" });
  const review = card.locator("[data-week-mode=review]");
  const panel = card.locator("[data-week-review]");
  await expect(focus).toBeVisible();
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-test"; });
  return { card, focus, review, panel };
}

for (const width of [1418, 390]) {
  test("Weekly Review: admin sees paired GPS averages but no block notes at " + width, async ({ page }, testInfo) => {
    const requests = [];
    const notes = [];
    await page.route("**/api/app-state?periodizationInsights=*", route => {
      const date = new URL(route.request().url()).searchParams.get("periodizationInsights");
      notes.push([route.request().method(), date]);
      return route.fulfill({ json: { ok: true, date, notes: date === dates[1] ? [
        { label: "Block 1", title: "11v11", note: "Reset the front line." },
        { label: "Block 2", title: "Pressing", note: "Protect <centre> & cover." },
      ] : [] } });
    });
    await page.route("**/api/performance-load-plan**", route => {
      requests.push([route.request().method(), new URL(route.request().url()).search]);
      return route.fulfill({ json: result });
    });
    const { card, focus, review, panel } = await seed(page, width);
    const stored = () => page.evaluate(() => ["football-periodization-v2", "football-session-planner-v3",
      "football-schedule-v1"].map(key => localStorage.getItem(key)));
    const before = await stored();
    await expect(review).toBeHidden();
    await focus.click();
    await expect(panel).toBeHidden();
    await expect(card.getByRole("button", { name: "Plan", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(requests).toHaveLength(0);
    await review.press("Enter");
    await expect(panel).toContainText("4 of 5 sessions comparable");
    const rows = panel.locator("[data-week-session]");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(3)).toContainText("No linked GPS");
    await expect(rows.nth(3)).toContainText("420 m");
    await rows.nth(1).click();
    await expect(rows.nth(1)).toContainText("345 m");
    await expect(rows.nth(1)).toContainText("−75 m");
    await expect(rows.nth(2)).toContainText("346 m");
    await expect(panel.locator("[data-insight-fold]")).toHaveCount(0);
    await expect(panel).not.toContainText("Reset the front line.");
    expect(notes).toEqual([]);
    await expect(page.locator(".periodization-day-overlay")).toHaveCount(0);
    const select = card.locator("[data-week-metric]");
    await select.selectOption("distance");
    await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(rows.nth(1)).toContainText("6.1 km");
    await expect(rows.nth(1)).toContainText("−0.1 km");
    await select.selectOption("sprint");
    await expect(rows.nth(1)).toContainText("−20 m");
    await select.selectOption("hsr");
    const section = card.locator("[data-week-focus]");
    expect(await section.evaluate(el => [el, ...el.querySelectorAll("button,select")].every(n => n.scrollWidth <= n.clientWidth + 1))).toBe(true);
    await section.screenshot({ path: testInfo.outputPath("week-review.png") });
    await rows.nth(0).click();
    expect(notes).toEqual([]);
    await expect(panel).not.toContainText("Reset the front line.");
    await focus.click();
    await focus.click();
    await expect(panel).toBeHidden();
    await expect(panel).toBeEmpty();
    expect(requests).toEqual([["GET", "?week=" + week]]);
    expect(await stored()).toEqual(before);
    await page.reload();
    await expect(review).toBeHidden();
    await expect(focus).toHaveAttribute("aria-expanded", "false");
  });
}

test("Weekly Review: Coach reads one shared disclosure for double training without Performance access", async ({ page }) => {
  const requests = [];
  await page.route("**/api/performance-load-plan**", route => { requests.push("GPS"); return route.abort(); });
  await page.route("**/api/app-state?periodizationInsights=*", route => {
    const date = new URL(route.request().url()).searchParams.get("periodizationInsights");
    requests.push([route.request().method(), date]);
    return route.fulfill({ json: { ok: true, date, notes: date === dates[1] ? [
      { label: "Block 2", title: "Pressing", note: "Protect <centre> & cover." },
    ] : [] } });
  });
  const { focus, review, panel, card } = await seed(page, 390);
  await page.evaluate(() => { window.platformAuthStore.getCurrentUser().role = "coach"; });
  await focus.click();
  await review.click();
  await expect(card.locator("[data-week-metric]")).toBeHidden();
  await expect(panel.locator("[data-insight-fold]")).toHaveCount(4);
  await expect(panel).not.toContainText("Protect <centre>");
  expect(requests).toEqual([]);
  await panel.getByText(/Shared day notes/).click();
  await expect(panel).toContainText("Protect <centre> & cover.");
  await expect(panel.locator("centre")).toHaveCount(0);
  await panel.locator("summary").first().click();
  await expect(panel).toContainText("No block notes for this day");
  expect(requests).toEqual([["GET", dates[1]], ["GET", dates[0]]]);
  await focus.click();
  await expect(panel).toBeEmpty();
});

test("Weekly Review: disregard late GPS and hide sensitive content on scope change", async ({ page }) => {
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  await page.route("**/api/performance-load-plan**", async route => {
    await gate;
    await route.fulfill({ json: result });
  });
  const { card, focus, review, panel } = await seed(page, 1200);
  await focus.click();
  const request = page.waitForRequest("**/api/performance-load-plan**");
  await review.click();
  await request;
  await card.locator("[data-week-mode=coverage]").click();
  const done = page.waitForResponse("**/api/performance-load-plan**");
  finish();
  await done;
  await expect(panel).toBeHidden();
  await expect(panel).toBeEmpty();
  await expect(card.locator("[data-week-coverage]")).toContainText("No planned training days");
  await expect(card.locator("[data-week-metric]")).toBeHidden();
  await card.locator("[data-week-mode=plan]").click();
  await expect(card.locator("[data-week-coverage]")).toBeEmpty();
  await review.click();
  await expect(panel).toContainText("345 m");
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(panel).toBeHidden();
  await expect(panel).toBeEmpty();
});
