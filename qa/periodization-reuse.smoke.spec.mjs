import { expect, test } from "@playwright/test";

const date = "2027-01-13", from = "2027-01-06", other = "2027-01-10";
const key = "football-periodization-v2";
const training = { sessionType: "Training", daySchedule: "Training", matchDay: "Match Day -3",
  fieldUpdatedAt: { matchDay: "2026-12-02T12:00:00Z" } };
const focus = { matchPhases: ["Out of Possession"], subPhases: ["High Press"], teamPrinciples: ["Protect <centre>"] };
const target = { ...training, physicalLoad: "Moderate", nutritionPlan: "Chicken & rice", sessionNotes: "Keep notes" };
const plan = { selectedDate: date, selectedYear: 2027, selectedMonthIndex: 0, importVersion: "ncc-2026-periodization-v1",
  days: { [date]: target,
    [from]: { ...training, ...focus, pitchSize: "BSG", physicalLoad: "Hard", nutritionPlan: "Other meal", block1: "Not copied" },
    [other]: { ...training, matchDay: "Match Day +1", matchPhases: ["In Possession"], subPhases: ["Build Up"] },
  } };

for (const width of [1418, 390]) {
  test("Reuse plan protects existing fields, handles stale preview, undo and reload at " + width, async ({ page }, testInfo) => {
    test.setTimeout(100000);
    await page.setViewportSize({ width, height: 810 });
    await page.addInitScript(({ key, plan }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(plan));
    }, { key, plan });
    const calls = [];
    await page.route("**/api/app-state?periodizationReuse=*", async route => {
      expect(route.request().url().endsWith("=" + date)).toBe(true);
      const body = route.request().postDataJSON();
      calls.push(body);
      if (calls.length === 1) return route.fulfill({ status: 409, json: { ok: false } });
      const fields = body.undo ? { matchPhases: [], subPhases: [], teamPrinciples: [], pitchSize: "" } :
        Object.assign({}, ...body.choices.map(choice => choice.fields));
      await page.evaluate(fields => { window.nextFields = fields; }, fields);
      await route.fulfill({ json: { ok: true, date, fields, savedRevision: body.revision + 1 } });
    });
    await page.goto("/?workspace=periodization");
    const card = page.locator('[data-periodization-date="' + date + '"]').first();
    const panel = page.locator("#periodizationBoard .periodization-day-panel");
    const click = name => panel.getByRole("button", { name, exact: true }).click();
    const picker = panel.locator("#periodizationReuse");
    const check = picker.getByRole("checkbox", { name: /Tactical Focus/ });
    const pitch = picker.getByRole("checkbox", { name: /Pitch Size/ });
    const reuse = panel.getByRole("button", { name: "Reuse plan" });
    await card.click();
    await expect(reuse).toHaveCount(0);
    await click("Edit training day");
    await expect(reuse.locator("svg")).toBeVisible();
    await expect(picker).toBeHidden();
    await page.evaluate(({ key, date }) => {
      window.platformAuthStore.getAccessToken = async () => "synthetic-test";
      const bridge = window.footballScienceCentralState;
      const status = bridge.getStatus();
      let revision = 10;
      bridge.isHydrated = () => false;
      bridge.getStatus = () => ({ ...status, metadata: { [key]: { revision } } });
      bridge.hydrate = async options => {
        if (!options.fresh || String(options.keys) !== key) return false;
        const state = JSON.parse(localStorage.getItem(key));
        Object.assign(state.days[date], window.nextFields);
        window.__footballScienceCentralHydrating = true;
        try { localStorage.setItem(key, JSON.stringify(state)); }
        finally { window.__footballScienceCentralHydrating = false; }
        revision++;
        return true;
      };
    }, { key, date });
    await click("Reuse plan");
    await expect(check).toBeChecked();
    await expect(pitch).not.toBeChecked();
    await expect(picker).toContainText("Protect <centre>");
    await expect(picker).not.toContainText("Other meal");
    await expect(picker).toContainText("Chicken & rice");
    await expect(picker.locator("select option:checked")).toContainText("Jan 6, 2027");
    await expect(panel.locator(".periodization-form-grid")).toBeHidden();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("reuse.png") });
    await check.uncheck();
    await expect(picker.locator("[data-reuse-apply]")).toBeDisabled();
    await picker.locator("select").selectOption("1");
    await expect(check).toBeChecked();
    await expect(pitch).toHaveCount(0);
    await click("Cancel");
    await expect(reuse).toBeFocused();
    await click("Reuse plan");
    await page.keyboard.press("Escape");
    await expect(reuse).toBeFocused();
    await click("Reuse plan");
    await click("Apply to Jan 13");
    await expect(picker).toContainText("Finish syncing");
    expect(calls).toHaveLength(0);
    await click("Back to day");
    await page.evaluate(() => { window.footballScienceCentralState.isHydrated = () => true; });
    await click("Reuse plan");
    await click("Apply to Jan 13");
    await expect(picker).toContainText("The plan changed");
    expect(calls[0]).toEqual({ revision: 10, from, choices: [{ id: "focus", fields: focus }] });
    await click("Back to day");
    await click("Reuse plan");
    await pitch.check();
    await click("Apply to Jan 13");
    await expect(picker).toContainText("Plan updated");
    expect(calls[1].choices).toEqual([...calls[0].choices, { id: "pitchSize", fields: { pitchSize: "BSG" } }]);
    await expect(panel.locator('[data-periodization-field="pitchSize"]')).toHaveValue("BSG");
    await click("Undo");
    await expect(picker).toContainText("undone");
    expect(calls[2]).toEqual({ revision: 11, undo: true });
    await expect(panel.locator('[data-periodization-field="pitchSize"]')).toHaveValue("");
    await click("Reuse plan");
    await click("Apply to Jan 13");
    await expect(picker).toContainText("Plan updated");
    await page.reload();
    await card.click();
    await expect(panel).toContainText("High Press");
    await expect(panel).toContainText("Chicken & rice");
    await expect(panel).toContainText("Moderate");
    await expect(panel).not.toContainText("Not copied");
    expect(calls).toHaveLength(4);
  });
}
