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
    await expect(panel.locator("[data-delivery]")).toHaveCount(0);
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
    expect(requests).toEqual([["GET", `?week=${week}&goalBasis=per-player`]]);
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

async function deliveryFixture(page, width) {
  const { focus, review, panel } = await seed(page, width);
  const days = dates.map((date, i) => ({ date, md: "MD-" + (4 - i), ready: i < 3,
    plan: [["Build Up"], ["High Press", "Defensive Transition"], [], ["Offensive Set Pieces"]][i],
    review: null, history: [], multiple: i === 1 }));
  const mock = { revision: 10, calls: [], writes: [], status: 200 };
  await page.route("**/api/app-state?periodizationDelivery=*", async route => {
    const request = route.request();
    mock.calls.push(request.method());
    if (mock.status !== 200) return route.fulfill({ status: mock.status, json: { ok: false } });
    if (request.method() === "GET") return route.fulfill({ json: {
      ok: true, start: week, revision: mock.revision, scheduleRevision: 5, days,
    } });
    const body = request.postDataJSON();
    mock.writes.push(body);
    const day = days.find(d => d.date === body.date);
    const undo = body.action === "undo";
    const result = undo ? day.history[1]?.result ?? null :
      { status: body.action === "cancel" ? "cancelled" : String(body.delivered) === String(day.plan) ? "same" : "adjusted",
        delivered: body.delivered || [] };
    const review = { result, undo, at: "2027-01-24T15:00:00Z", name: "Sam <Coach>" };
    day.history.unshift(review);
    day.review = result && review;
    day.canUndo = !undo;
    return route.fulfill({ json: { ok: true, start: week, date: day.date, savedRevision: ++mock.revision, review } });
  });
  const prepare = async () => {
    await page.evaluate(initial => {
      window.platformAuthStore.getCurrentUser().role = "coach";
      window.platformAuthStore.getAccessToken = async () => "synthetic-test";
      const bridge = window.footballScienceCentralState;
      const key = "football-periodization-v2";
      let revision = initial;
      bridge.getStatus = () => ({ metadata: { [key]: { revision } } });
      bridge.isHydrated = () => true;
      bridge.hydrate = async options => {
        if (!options.fresh || String(options.keys) !== key) return false;
        revision++;
        window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [key] } }));
        return true;
      };
    }, mock.revision);
    await focus.click();
    await review.click();
  };
  await prepare();
  const toggle = panel.locator("[data-delivery-toggle]");
  const root = panel.locator("[data-delivery-panel]");
  const button = name => root.getByRole("button", { name, exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(mock.calls).toEqual([]);
  await toggle.press("Enter");
  await expect(root).toContainText("0 of 4 days reviewed");
  return { mock, button, toggle, root, prepare };
}

for (const width of [1418, 390]) {
  test("Delivery: review, amend, undo, cancel and reopen a training day at " + width, async ({ page }, info) => {
    const { mock, button, toggle, root, prepare } = await deliveryFixture(page, width);
    const stored = () => page.evaluate(() => localStorage.getItem("football-periodization-v2"));
    const before = await stored();
    const rows = root.locator("[data-delivery-day]");
    await expect(rows).toHaveCount(4);
    await expect(root.locator(width === 390 ? ".pd-mobile" : ".pd-labels")).toBeVisible();
    await expect(root.locator(width === 390 ? ".pd-labels" : ".pd-mobile")).toBeHidden();
    await button("As planned").click();
    await expect(root).toContainText("1 of 4 days reviewed");
    await rows.nth(1).click();
    await expect(root).toContainText("All sessions");
    await button("Adjusted").press("Enter");
    await root.getByRole("checkbox", { name: /Defensive Transition/ }).uncheck();
    await root.locator("select").selectOption({ label: "Box Defending" });
    await expect(root).toContainText("Skipped");
    await expect(root).toContainText("Added");
    await button("Confirm delivery").click();
    await expect(root).toContainText("2 of 4 days reviewed");
    await expect(root.locator("coach")).toHaveCount(0);
    expect(mock.writes[1]).toEqual({ action: "confirm", date: dates[1], revision: 11, scheduleRevision: 5,
      delivered: ["High Press", "Box Defending"] });
    await root.screenshot({ path: info.outputPath("tactical-review.png") });
    expect(await root.evaluate(el => [el, ...el.querySelectorAll("button")].every(n => n.scrollWidth <= n.clientWidth + 1))).toBe(true);
    await button("Edit review").click();
    await button("Day cancelled").click();
    expect(mock.writes).toHaveLength(2);
    await button("Confirm cancellation").click();
    await expect(rows.nth(1)).toContainText("Cancelled");
    await button("Undo").click();
    await expect(rows.nth(1)).toContainText("Adjusted");
    await root.locator("summary").click();
    await expect(root.locator(".pd-log")).toHaveCount(3);
    await rows.nth(2).click();
    await expect(button("As planned")).toHaveCount(0);
    await rows.nth(3).click();
    await expect(root).toContainText("Review after the last training session");
    await expect(root.locator("[data-delivery-action]")).toHaveCount(0);
    expect(await stored()).toEqual(before);
    await page.reload();
    await expect(page.locator('[data-periodization-week-start="' + week + '"]')).toBeVisible();
    await prepare();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(rows.nth(1)).toContainText("Box Defending");
    await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
    await expect(root).toHaveCount(0);
  });
}

test("Delivery: conflict, denied access and lost receipt never show success", async ({ page }) => {
  const { root, toggle, button, mock } = await deliveryFixture(page, 1200);
  for (const [status, text] of [[409, "Schedule or review changed"], [403, "access denied"], [503, "Save not confirmed"]]) {
    mock.status = status;
    await button("As planned").click();
    await expect(root).toContainText(text);
    await expect(root.locator("[data-delivery-day]")).toHaveCount(0);
    mock.status = 200;
    await toggle.click();
    await toggle.click();
    await expect(root).toContainText("0 of 4 days reviewed");
  }
});
