import { expect, test } from "@playwright/test";

const date = "2027-01-06";
const key = "football-periodization-v2";
const plan = { selectedDate: date, selectedYear: 2027, selectedMonthIndex: 0, importVersion: "ncc-2026-periodization-v1",
  days: { [date]: { physicalLoad: "Hard", nutritionPlan: "Pasta", sessionType: "Training", daySchedule: "Training" } } };
const items = [
  { name: "Sam Lee", role: "performance", at: "2027-01-05T16:18:00Z", revision: 14,
    changes: [{ field: "nutritionPlan", before: "Team lunch", after: "Pasta" }] },
  { name: "Alex Reed", role: "coach", at: "2027-01-05T13:50:00Z", revision: 13,
    changes: [{ field: "physicalLoad", before: "Moderate", after: "Hard" }, { field: "pitchSize", before: "MSG", after: "BSG" }] },
  { name: "Jo Ellis", role: "coach", at: "2027-01-04T16:00:00Z", revision: 12,
    changes: [{ field: "mainFocus", before: "<strong>Focus</strong>", after: "Build Up" }] },
];

for (const width of [1418, 390]) {
  test("Day change history: preview, conflict, restore and reopen at " + width, async ({ page }, testInfo) => {
    test.setTimeout(120000);
    const calls = [];
    const data = { ok: true, date, canRestore: true, items: [...items],
      current: { physicalLoad: { value: "Hard", version: "first" }, nutritionPlan: { value: "Pasta", version: "next" } } };
    await page.setViewportSize({ width, height: 810 });
    await page.addInitScript(({ key, plan }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(plan));
    }, { key, plan });
    await page.route("**/api/app-state?periodizationHistory=*", async route => {
      expect(route.request().url().endsWith("=" + date)).toBe(true);
      if (route.request().method() === "POST") {
        calls.push(route.request().postDataJSON());
        if (calls.length === 1) return route.fulfill({ status: 409, json: { ok: false } });
        data.current.physicalLoad = { value: "Moderate", version: "last" };
        data.items.unshift({ ...items[1], restored: true, revision: 15, at: "2027-01-05T17:00:00Z",
          changes: [{ field: "physicalLoad", before: "Hard", after: "Moderate" }] });
        return route.fulfill({ json: { ...data, savedRevision: 15 } });
      }
      await route.fulfill({ json: data });
    });
    await page.goto("/?workspace=periodization");
    const day = page.locator('[data-periodization-date="' + date + '"]');
    await day.click();
    await page.evaluate(({ key, date }) => {
      window.platformAuthStore.getAccessToken = async () => "synthetic-history-test";
      const bridge = window.footballScienceCentralState;
      const status = bridge.getStatus();
      bridge.isHydrated = () => false;
      bridge.hydrate = async options => {
        if (!options.fresh || String(options.keys) !== key) return false;
        const state = JSON.parse(localStorage.getItem(key));
        state.days[date].physicalLoad = "Moderate";
        window.__footballScienceCentralHydrating = true;
        try { localStorage.setItem(key, JSON.stringify(state)); }
        finally { window.__footballScienceCentralHydrating = false; }
        return true;
      };
      bridge.getStatus = () => ({ ...status, metadata: { [key]: { revision: 15 } } });
    }, { key, date });
    const panel = page.locator("#periodizationBoard .periodization-day-view-panel");
    const history = panel.locator("#periodizationHistory");
    const click = name => panel.getByRole("button", { name, exact: true }).click();
    await expect(history).toBeHidden();
    await click("Change History");
    await expect(history).toContainText("Sam Lee");
    await expect(history).toContainText("<strong>Focus</strong>");
    await expect(panel.locator(".periodization-day-view-hero")).toBeHidden();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("timeline.png") });
    await click("Preview restore of Physical Load");
    await expect(history).toContainText("Restore toModerate");
    await page.screenshot({ path: testInfo.outputPath("preview.png") });
    await click("Cancel");
    expect(calls).toHaveLength(0);
    await click("Preview restore of Physical Load");
    await click("Restore field");
    await expect(history).toContainText("Finish syncing");
    expect(calls).toHaveLength(0);
    await page.evaluate(() => { window.footballScienceCentralState.isHydrated = () => true; });
    await click("Refresh history");
    await click("Preview restore of Physical Load");
    await click("Restore field");
    await expect(history).toContainText("The plan changed");
    await click("Refresh history");
    await click("Preview restore of Physical Load");
    await click("Restore field");
    await expect(history).toContainText("Physical Load restored.");
    expect(calls).toEqual(Array(2).fill({ field: "physicalLoad", revision: 13, expected: "first" }));
    await click("Day view");
    await expect(panel).toContainText("Pasta");
    await expect(panel.locator(".periodization-view-load")).toContainText("Moderate");
    await page.reload();
    await day.click();
    await expect(history).toBeHidden();
    await expect(panel.locator(".periodization-view-load")).toContainText("Moderate");
    await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-history-test"; });
    data.canRestore = false;
    await click("Change History");
    await expect(history).toContainText("Restored field");
    await expect(history.locator("[data-ph-preview]")).toHaveCount(0);
    await click("Next day");
    await expect(history).toBeHidden();
    await expect(panel).not.toContainText("Sam Lee");
    await click("Previous day");
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/api/app-state?periodizationHistory=*", async route => {
      await gate;
      await route.fulfill({ json: data });
    });
    const requested = page.waitForRequest(req => req.url().includes("periodizationHistory="));
    await click("Change History");
    await requested;
    await click("Next day");
    const replied = page.waitForResponse(res => res.url().includes("periodizationHistory="));
    release();
    await replied;
    await expect(history).toBeHidden();
    await expect(panel).not.toContainText("Sam Lee");
  });
}
