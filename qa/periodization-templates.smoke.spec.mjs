import { expect, test } from "@playwright/test";
import { weekDates } from "../src/modules/periodization/periodization-templates.mjs";

const key = "football-periodization-v2", from = "2027-01-04", to = "2027-01-11", date = "2027-01-14";
const focus = { matchPhases: ["Out of Possession"], subPhases: ["High Press"], teamPrinciples: ["Protect <centre>"] };
const fields = { ...focus, physicalLoad: "Hard", pitchSize: "BSG" };
const training = { daySchedule: "Training", sessionType: "Training", matchDay: "Match Day -3",
  fieldUpdatedAt: { matchDay: "2026-12-02T12:00:00Z" } };
const plan = { selectedDate: date, selectedYear: 2027, selectedMonthIndex: 0, importVersion: "ncc-2026-periodization-v1",
  days: { [date]: { ...training, physicalLoad: "Moderate", nutritionPlan: "Pasta" },
    "2027-01-06": { ...training, ...fields } } };

function week(start) {
  return weekDates(start).map((day, i) => {
    const offset = i - (start === from ? 5 : 6);
    const eligible = [-2, -3].includes(offset);
    return { date: day, activity: eligible ? "Training" : offset === 0 ? "Match" : i === 5 ? "Travel" : "Off",
      md: String(offset), offset, eligible, fields: offset === -3 ? start === from ? fields : { physicalLoad: "Moderate" } : {} };
  });
}

for (const width of [1418, 390]) {
  test("Week preview: save, MD alignment, scope, cancel, undo, reload at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 810 });
    await page.addInitScript(({ key, plan }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(plan));
    }, { key, plan });
    const calls = [], templates = [];
    let revision = 10;
    await page.route("**/api/app-state?periodizationTemplates=*", async route => {
      const start = new URL(route.request().url()).searchParams.get("periodizationTemplates");
      if (route.request().method() === "GET") return route.fulfill({ json: {
        ok: true, revision, scheduleRevision: 7, start, templates, days: week(start),
      } });
      const body = route.request().postDataJSON();
      calls.push(body);
      let patches;
      if (body.action === "save") templates.push({ id: "own", name: body.name, source: start, slots: { "-3": fields } });
      else if (body.action === "undo") patches = { [date]: { matchPhases: [], subPhases: [], teamPrinciples: [], pitchSize: "" } };
      else patches = { [date]: { ...focus, ...(body.groups.includes("pitchSize") ? { pitchSize: "BSG" } : {}) } };
      await page.evaluate(p => { window.nextWeek = p; }, patches || {});
      await route.fulfill({ json: { ok: true, start, patches, savedRevision: ++revision } });
    });
    await page.goto("/?workspace=periodization");
    const weekCard = start => page.locator('[data-periodization-week-start="' + start + '"]').first();
    const toggle = start => weekCard(start).getByRole("button", { name: "Microcycle templates" });
    const panel = weekCard(to).locator(".periodization-templates");
    await expect(toggle(from).locator("svg")).toBeVisible();
    await page.evaluate(key => {
      window.platformAuthStore.getAccessToken = async () => "synthetic-test";
      const bridge = window.footballScienceCentralState, status = bridge.getStatus();
      let revision = 10;
      bridge.isHydrated = () => true;
      bridge.getStatus = () => ({ ...status, metadata: { [key]: { revision } } });
      bridge.hydrate = async options => {
        if (!options.fresh || String(options.keys) !== key) return false;
        const state = JSON.parse(localStorage.getItem(key));
        for (const [date, fields] of Object.entries(window.nextWeek)) Object.assign(state.days[date], fields);
        window.__footballScienceCentralHydrating = true;
        try { localStorage.setItem(key, JSON.stringify(state)); }
        finally { window.__footballScienceCentralHydrating = false; }
        revision++;
        return true;
      };
    }, key);
    await toggle(from).click();
    await weekCard(from).getByLabel("Template name").fill("Saturday press");
    await weekCard(from).getByRole("button", { name: "Save template" }).click();
    await expect(weekCard(from)).toContainText("Template saved");
    expect(calls).toEqual([{ action: "save", revision: 10, scheduleRevision: 7, name: "Saturday press" }]);
    await toggle(to).click();
    await expect(panel.getByLabel("Tactical Focus")).toBeChecked();
    await expect(panel.getByLabel("Physical Load")).not.toBeChecked();
    await expect(panel.getByLabel("Pitch Size")).not.toBeChecked();
    await expect(panel.locator("li")).toHaveCount(7);
    await expect(panel.locator("li").nth(3)).toContainText("High Press");
    await expect(panel.locator(".wt-keep")).toContainText("Moderate");
    await expect(panel).not.toContainText("Pasta");
    await expect(panel).not.toContainText("BSG");
    await expect(weekCard(to).locator(".periodization-week-grid")).toBeHidden();
    await panel.getByLabel("Pitch Size").check();
    await expect(panel).toContainText("BSG");
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await weekCard(to).screenshot({ path: testInfo.outputPath("week.png") });
    await page.keyboard.press("Escape");
    await expect(toggle(to)).toBeFocused();
    expect(calls).toHaveLength(1);
    await toggle(to).click();
    await panel.getByLabel("Pitch Size").check();
    await panel.getByText("Apply to 1 day").click();
    await expect(panel).toContainText("Week template applied");
    expect(calls[1]).toEqual({ action: "apply", revision: 11, scheduleRevision: 7, id: "own", groups: ["focus", "pitchSize"] });
    await panel.getByText("Undo").click();
    await expect(panel).toContainText("undone");
    expect(calls[2]).toEqual({ action: "undo", revision: 12, scheduleRevision: 7 });
    await panel.getByText("Close").click();
    await toggle(to).click();
    await panel.getByText("Apply to 1 day").click();
    await expect(panel).toContainText("Week template applied");
    await page.reload();
    await page.locator('[data-periodization-date="' + date + '"]').first().click();
    const day = page.locator("#periodizationBoard .periodization-day-panel");
    await expect(day).toContainText("High Press");
    await expect(day).toContainText("Pasta");
    await expect(day).toContainText("Moderate");
    await expect(day).not.toContainText("BSG");
  });
}
