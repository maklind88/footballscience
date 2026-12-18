import { expect, test } from "@playwright/test";

const dates = ["2027-02-03", "2027-02-17", "2027-02-24"];
const endpoint = "**/api/app-state?periodizationInsights=*";
async function seed(page, width, role = "coach") {
  await page.setViewportSize({ width, height: 850 });
  await page.clock.setFixedTime(new Date("2027-03-03T16:00:00Z"));
  await page.addInitScript(dates => {
    const base = { selectedDate: "2027-03-03", selectedYear: 2027, selectedMonthIndex: 2 };
    const days = Object.fromEntries([...dates, base.selectedDate].map(date => [date, {
      daySchedule: "Training", sessionType: "Training", subPhases: ["High Press"],
      teamPrinciples: ["Protect the centre first and then win the ball"], matchDay: "Match Day -3",
      sessionNotes: "Ordinary note",
    }]));
    const events = Object.keys(days).map(date => ({ date, type: "training", title: "Training", id: date, time: "10:00" }));
    const sessions = Object.fromEntries(Object.keys(days).map(date => [date, {
      date, blocks: [{ id: "block-1", label: "Block 1", title: "Press", postSessionNotes: "Private local copy" }],
    }]));
    localStorage.setItem("football-periodization-v2", JSON.stringify({ ...base, days, importVersion: "ncc-2026-periodization-v1" }));
    localStorage.setItem("football-schedule-v1", JSON.stringify({ ...base, events, importVersion: "ncc-2026-numbers-v1" }));
    localStorage.setItem("football-session-planner-v3", JSON.stringify({ ...base, sessions }));
  }, dates);
  await page.goto("/?workspace=periodization");
  const card = page.locator('[data-periodization-week-start="2027-03-01"]');
  const panel = card.locator("[data-week-coverage]");
  const focus = card.getByRole("button", { name: "Weekly Focus" });
  await expect(focus).toBeVisible({ timeout: 30000 });
  await page.evaluate(role => {
    window.platformAuthStore.getCurrentUser().role = role;
    window.platformAuthStore.getAccessToken = async () => "coach-test";
  }, role);
  const open = async () => {
    await focus.click();
    await card.locator("[data-week-mode=coverage]").click();
    await panel.locator("[data-coverage-level]").selectOption("teamPrinciples");
    await panel.getByRole("button", { name: /^Protect the centre/ }).press("Enter");
  };
  return { card, panel, focus, open };
}

for (const width of [1418, 390]) {
  test("Insights: explicit date, safe full-day text, no persistence, collapse and user change at " + width, async ({ page }, info) => {
    const requests = [];
    await page.route(endpoint, route => {
      const req = route.request();
      const date = new URL(req.url()).searchParams.get("periodizationInsights");
      requests.push([req.method(), date, req.headers().authorization]);
      return route.fulfill({ json: { ok: true, date, notes: date === dates[1] ? [] : [
        { label: "Block 1", title: "Press & cover", note: "Keep <compact>\nClose the centre." },
        { label: "Block 2", title: "8v8", note: "Stay together." },
      ] } });
    });
    const { card, panel, focus, open } = await seed(page, width);
    const stored = () => page.evaluate(() => ["football-periodization-v2", "football-session-planner-v3"].map(key => localStorage.getItem(key)));
    const before = await stored();
    await open();
    const picks = panel.locator("[data-insight-date]");
    await expect(picks).toHaveCount(3);
    await expect(panel).not.toContainText("Private local copy");
    expect(requests).toEqual([]);
    await picks.first().press("Enter");
    await expect(panel).toContainText("Feb 24 · Full day");
    await expect(panel).toContainText("Keep <compact>");
    await expect(panel).toContainText("Stay together.");
    await expect(panel.locator("compact")).toHaveCount(0);
    expect(requests).toEqual([["GET", dates[2], "Bearer coach-test"]]);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await panel.screenshot({ path: info.outputPath("insights.png") });
    await picks.nth(1).click();
    await expect(panel).toContainText("No block notes for this day.");
    await expect(panel).not.toContainText("Stay together.");
    await picks.nth(1).click();
    await expect(panel.locator("[data-insight-content]")).toBeEmpty();
    await focus.click();
    await expect(panel).toBeEmpty();
    expect(await stored()).toEqual(before);
    await card.locator('[data-periodization-date="2027-03-03"]').click();
    const day = page.locator("#periodizationBoard .periodization-day-view-panel");
    await expect(day).not.toContainText("Private local copy");
    await expect(day).toContainText("Ordinary note");
    const fold = day.locator("[data-insight-fold] summary");
    await fold.click();
    await expect(day).toContainText("Stay together.");
    await fold.click();
    await expect(day).not.toContainText("Stay together.");
    await fold.click();
    await expect(day).toContainText("Stay together.");
    await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
    await expect(page.locator("#periodizationBoard")).not.toContainText("Stay together.");
  });
}

test("Insights: admin sees regular dates and day notes, never local block notes or restricted controls", async ({ page }) => {
  const reads = [];
  await page.route(endpoint, route => { reads.push(1); return route.abort(); });
  const { panel, open, card } = await seed(page, 1200, "admin");
  await open();
  await expect(panel.locator("time")).toHaveCount(3);
  await expect(panel.locator("[data-insight-date]")).toHaveCount(0);
  await card.locator('[data-periodization-date="2027-03-03"]').click();
  const day = page.locator("#periodizationBoard .periodization-day-view-panel");
  await expect(day).toContainText("Ordinary note");
  await expect(day).not.toContainText("Private local copy");
  await expect(day.locator("[data-insight-fold]")).toHaveCount(0);
  expect(reads).toEqual([]);
});

test("Insights: reject delayed answers and never fall back to the local copy on denial", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, async route => {
    const date = new URL(route.request().url()).searchParams.get("periodizationInsights");
    if (date !== dates[2]) return route.fulfill({ status: 403, json: { ok: false } });
    await gate;
    await route.fulfill({ json: { ok: true, date, notes: [{ note: "Late private answer" }] } });
  });
  const { panel, open, focus } = await seed(page, 1200);
  await open();
  const request = page.waitForRequest(endpoint);
  await panel.locator("[data-insight-date]").first().click();
  await request;
  await focus.click();
  const done = page.waitForResponse(endpoint);
  release();
  await done;
  await open();
  await panel.locator("[data-insight-date]").last().click();
  await expect(panel.locator("[data-insight-dates]")).toBeHidden();
  await expect(panel.locator("time")).toHaveCount(3);
  await expect(panel).not.toContainText("Late private answer");
  await expect(panel).not.toContainText("Private local copy");
});
