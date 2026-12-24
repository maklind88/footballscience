import { midnatt } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

test("Periodization coach editor keeps open sections and active text across a refresh without overwriting newer data", async ({ page }) => {
  await page.route("**/editor-check", route => route.fulfill({
    contentType: "text/html",
    body: '<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/periodization-overrides.css"><div id="periodizationBoard"></div>',
  }));
  await page.goto("/editor-check");
  await page.evaluate(async () => {
    const { createPeriodizationRenderer } = await import("/src/modules/periodization/periodization-renderer.mjs");
    const { createPeriodizationRuntimeBindings } = await import("/src/modules/periodization/periodization-runtime-bindings.mjs");
    const selectedDate = "2026-12-01";
    const day = { daySchedule: "Training", sessionNotes: "Before" };
    const state = { selectedYear: 2026, selectedMonthIndex: 11, selectedDate, days: { [selectedDate]: day } };
    const board = document.getElementById("periodizationBoard");
    const getDay = date => state.days[date] || {};
    const options = {
      ui: { periodizationBoard: board, periodizationShell: document.body, periodizationHeading: document.createElement("h1") },
      win: window, canEdit: () => true, getState: () => state, getPeriodizationState: () => state,
      getDraftScope: () => "coach", getDay, getPeriodizationDay: getDay,
      getOverlayState: () => ({ open: true, mode: "edit" }),
      formatDateValue: date => date.toISOString().slice(0, 10),
      writeDay: (date, patch) => Object.assign(state.days[date], patch),
    };
    const runtime = createPeriodizationRuntimeBindings({ ...options, renderer: createPeriodizationRenderer(options) });
    runtime.periodizationWorkspaceController.bind();
    window.refreshEditor = value => {
      if (value) day.sessionNotes = value;
      runtime.renderPeriodizationWorkspace();
      return day.sessionNotes;
    };
    window.refreshEditor();
  });
  const panel = page.locator(".periodization-coach-edit");
  await expect(panel.locator(".pe-week .periodization-microcycle-metric strong").first()).toHaveText("0");
  await panel.locator('[data-edit-section="blocks"] summary').click();
  const notes = panel.locator('[data-periodization-field="sessionNotes"]');
  await notes.fill("Still typing");
  await notes.evaluate(el => { el.scrollIntoView({ block: "center" }); el.setSelectionRange(4, 4); });
  const scroll = await panel.evaluate(el => el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await page.evaluate(() => window.refreshEditor());
  await expect(notes).toBeVisible();
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue("Still typing");
  expect(await notes.evaluate(el => el.selectionStart)).toBe(4);
  expect(await panel.evaluate(el => el.scrollTop)).toBe(scroll);
  await notes.fill("Local draft");
  expect(await page.evaluate(() => window.refreshEditor("Newer note"))).toBe("Newer note");
  await expect(notes).toHaveValue("Newer note");
  await expect(notes).toHaveAttribute("data-periodization-draft-conflict", "");
});

const days = {
  "2026-05-04": { daySchedule: "Training", physicalLoad: "Hard", pitchSize: "SSG", matchPhases: ["In Possession"],
    preTrainingVideo: "Set pieces", teamPrinciples: ["Break the press"] },
  "2026-05-05": { daySchedule: "Travel", physicalLoad: "Moderate" },
  "2026-05-06": { daySchedule: "Match", sessionType: "Match", physicalLoad: "Match" },
  "2026-05-07": { daySchedule: "Recovery", physicalLoad: "Low" },
  "2026-05-09": { daySchedule: "Off", sessionType: "Off", physicalLoad: "Off" },
};

const calendarTones = {
  light: { travel: [255, 149, 0, .16], recovery: [48, 176, 199, .13] },
  dark: { travel: [...midnatt.warning, .11], recovery: [...midnatt.success, .11] },
};

function cssColor(values) {
  const name = values.length === 4 ? "rgba" : "rgb";
  return `${name}(${values.join(", ")})`;
}

async function expectFlat(control) {
  await expect(control).toHaveCSS("box-shadow", "none");
  await expect(control).toHaveCSS("filter", "none");
}

for (const [layout, width] of [["desktop", 1180], ["mobile", 390]]) {
  for (const mode of ["light", "dark"]) {
    test(`Periodization theme on ${layout} in ${mode} mode preserves calendar and load colors`, async ({ page }, testInfo) => {
      const dark = mode === "dark";
      const panelColor = cssColor(dark ? midnatt.panel : [255, 255, 255]);
      const focusColor = cssColor(dark ? midnatt.action : [0, 102, 204]);
      await page.setViewportSize({ width, height: 844 });
      await page.clock.setFixedTime(new Date("2026-05-06T16:00:00Z"));
      await page.addInitScript(({ mode, days }) => {
        localStorage.setItem("football-platform-theme-mode-v1", mode);
        localStorage.setItem("football-periodization-v2", JSON.stringify({
          selectedYear: 2026, selectedMonthIndex: 4, selectedDate: "2026-05-03",
          importVersion: "ncc-2026-periodization-v1", days,
        }));
        localStorage.setItem("football-schedule-v1", JSON.stringify({
          selectedYear: 2026, selectedMonthIndex: 4, selectedDate: "2026-05-03",
          importVersion: "ncc-2026-numbers-v1",
          events: [
            { id: "period-theme-training", type: "training", date: "2026-05-04", title: "Training", time: "09:30-10:10" },
            { id: "period-theme-match", type: "match", date: "2026-05-06", title: "QA Match" },
          ],
        }));
        localStorage.setItem("football-session-planner-v3", JSON.stringify({
          selectedDate: "2026-05-04", sessions: { "2026-05-04": { date: "2026-05-04", blocks: [
            { id: "block-1", label: "Block 1", title: "Pressing", minutes: 15 },
            { id: "block-2", label: "Block 2", title: "Passing game", minutes: 25 },
          ] } },
        }));
      }, { mode, days });

      await page.goto("/?workspace=periodization");
      await page.locator('body[data-app-ready="true"]').waitFor({ state: "attached" });
      const period = page.locator(".platform-periodization-view.is-active");
      const week = period.locator('[data-periodization-week-start="2026-05-04"]');
      const training = week.locator('[data-periodization-date="2026-05-04"]');
      const month = period.locator("#periodizationMonthSelect");
      const today = period.getByRole("button", { name: "Today", exact: true });
      const matchTag = week.locator(".periodization-day-card.is-match .periodization-day-md");
      const off = week.locator(".periodization-day-card.is-off").first();
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      const pageColor = cssColor(dark ? midnatt.page : [245, 245, 247]);
      await expect(period).toHaveCSS("background-color", pageColor);
      for (const selector of [".periodization-hero-card", ".periodization-board", ".periodization-microcycle-card"]) {
        const panel = period.locator(selector).first();
        await expect(panel).toHaveCSS("background-color", selector === ".periodization-hero-card" ? pageColor : panelColor);
        await expect(panel).toHaveCSS("background-image", "none");
      }
      const weekGrid = week.locator(".periodization-week-grid");
      await expect(weekGrid.locator('[aria-current="date"]')).toHaveAttribute("data-periodization-date", "2026-05-06");
      const cards = weekGrid.locator(".periodization-day-card");
      await expect(cards).toHaveCount(7);
      expect(await weekGrid.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      const rects = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
      for (const [index, rect] of rects.slice(1).entries()) {
        if (layout === "mobile") expect(rect.top).toBeGreaterThanOrEqual(rects[index].bottom - 1);
        else expect(rect.left).toBeGreaterThanOrEqual(rects[index].right - 1);
      }
      await expect(training.locator(".pw-focus")).toHaveText("In Possession");
      expect(await training.evaluate(day => {
        const size = selector => parseFloat(getComputedStyle(day.querySelector(selector)).fontSize);
        return size(".pw-focus") > size(".periodization-day-main");
      })).toBe(true);
      await expect(training.locator(".pw-video svg")).toBeVisible();
      await expect(training.locator(".periodization-load-gauge")).toBeVisible();
      await expect(training.locator(".periodization-pitch-icon")).toBeVisible();
      await week.screenshot({ path: testInfo.outputPath("periodization-week.png") });
      for (const [tone, values] of Object.entries(calendarTones[mode])) {
        const image = await week.locator(`.periodization-day-card.is-${tone}`).first().evaluate((e) => getComputedStyle(e).backgroundImage);
        expect(image).toContain(cssColor(values));
      }
      await expect(matchTag).toHaveText("QA Match");
      await expect(matchTag).toHaveCSS("background-color", cssColor([0, 0, 0, 0]));
      await expect(off).toHaveCSS("background-color", cssColor(dark ? midnatt.surface : [246, 247, 249]));
      const match = week.locator(".periodization-day-card.is-match");
      await expect(match).toHaveCSS(layout === "mobile" ? "border-left-width" : "border-top-width", "3px");
      const relative = training.locator(".periodization-day-md");
      await expect(relative).toHaveText("MD -2");
      expect(await relative.evaluate(el => getComputedStyle(el).color)).not.toBe(await matchTag.evaluate(el => getComputedStyle(el).color));
      const rail = week.locator('[aria-label="Microcycle load rhythm"]');
      const matchBar = rail.locator(".periodization-microcycle-load-day.is-match i");
      const offBar = rail.locator(".periodization-microcycle-load-day.is-off i").first();
      const mutedColor = cssColor(dark ? midnatt.mutedText : [110, 110, 115]);
      await expectFlat(rail);
      await expect(rail).toHaveCSS("background-color", cssColor([0, 0, 0, 0]));
      await expect(rail.locator("small")).toHaveText(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
      await expect(rail.locator("small").first()).toHaveCSS("color", mutedColor);
      await expect(rail.locator(".is-match")).toHaveAttribute("title", "Wed, May 6: Peak");
      await expect(matchBar).toHaveCSS("background-color", cssColor([220, 70, 87]));
      await expect(rail.locator(".is-score-3 i").first()).toHaveCSS("background-color", cssColor([241, 207, 82]));
      await expect(offBar).toHaveCSS("background-color", mutedColor);
      const railBounds = await rail.boundingBox();
      const headBounds = await rail.locator("..").boundingBox();
      expect(railBounds.width).toBeLessThanOrEqual(256);
      expect(railBounds.x + railBounds.width).toBeLessThanOrEqual(headBounds.x + headBounds.width);
      expect((await matchBar.boundingBox()).height).toBeGreaterThan((await offBar.boundingBox()).height);
      await expect(training.locator(".periodization-load-pin")).toHaveCSS("background-color", cssColor([245, 124, 43]));
      await expect(training.locator(".periodization-pitch-icon")).toHaveCSS("background-color", cssColor([34, 131, 75]));

      if (dark) {
        await expect(match).toHaveCSS(layout === "mobile" ? "border-left-color" : "border-top-color", cssColor(midnatt.danger));
        await expect(off.locator(".periodization-day-main")).toHaveCSS("color", cssColor(midnatt.mutedText));
        await expectFlat(period);
        await today.hover();
        await expectFlat(today);
        await page.keyboard.press("Tab");
        await month.focus();
        await expect(period.locator(".periodization-month-picker")).toHaveCSS("outline-style", "solid");
        await expect(month).toHaveCSS("outline-color", focusColor);
        await expect(month).toHaveCSS("outline-style", "solid");
        await expectFlat(month);
        await expectFlat(period.locator(".periodization-day-card.is-selected"));
        await expect(period.locator(".periodization-day-card.is-selected")).toHaveCSS("outline-color", focusColor);
      }

      await training.locator(".periodization-day-main").click();
      const panel = period.getByRole("complementary", { name: "Selected training day" });
      const edit = panel.getByRole("button", { name: "Edit training day" });
      await expect(panel).toHaveCSS("background-color", panelColor);
      await expect(panel.locator(".periodization-load-gauge")).toBeVisible();
      await expect(panel.locator(".periodization-pitch-icon")).toBeVisible();
      await expect(panel.locator(".pv-priorities")).toContainText("In Possession");
      const heading = panel.locator(".periodization-day-panel-head > div:first-child");
      const summary = panel.locator(".periodization-day-view-hero");
      const viewHeading = await heading.innerText();
      const viewSummary = await summary.innerText();
      await expect(summary.locator(".periodization-day-md")).toHaveText("MD -2");
      await expect(panel.locator(".pv-order time")).toHaveText(["09:30", "09:45"]);
      await expect(panel.locator(".pv-order strong")).toHaveText(["Pressing", "Passing game"]);
      await expect(panel.locator(".pv-order li > small")).toHaveText(["15 min", "25 min"]);
      await expect(panel.getByText("Break the press")).toBeHidden();
      await expect(panel.getByText("Set pieces")).toBeHidden();
      const preparation = panel.locator("summary").filter({ hasText: "Preparation" });
      await preparation.press("Enter");
      await expect(panel.getByText("Set pieces")).toBeVisible();
      await preparation.press("Enter");
      expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      await expect(edit).toBeVisible();
      await expect(edit).toHaveText("");
      await expect(edit).toHaveAttribute("title", "Edit training day");
      await expect(edit.locator("svg")).toHaveCount(1);
      await expect(edit).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const editBounds = await edit.boundingBox();
      expect(editBounds.width).toBeGreaterThanOrEqual(44);
      expect(editBounds.height).toBeGreaterThanOrEqual(44);
      expect(editBounds.x).toBeGreaterThanOrEqual(0);
      expect(editBounds.x + editBounds.width).toBeLessThanOrEqual(width);
      await page.keyboard.press("Tab");
      await edit.focus();
      await expect(edit).toBeFocused();
      await expect(edit).toHaveCSS("outline-style", "solid");
      await page.screenshot({ path: testInfo.outputPath("periodization-edit-icon.png") });
      if (dark) await expectFlat(edit);
      await edit.click();
      await expect(heading).toHaveText(viewHeading, { useInnerText: true });
      await expect(summary).toHaveText(viewSummary, { useInnerText: true });
      await expect(panel.getByRole("group", { name: "Weekly summary" })).toContainText("Weekly load");
      await expect(panel.locator("[data-edit-section] > :is(h3,summary)")).toHaveText([
        "Day setup", "Tactical focus", "Preparation", "Training blocks", "Links",
      ]);
      await expect(panel.locator("details[open]")).toHaveCount(0);
      await expect(panel.locator(".periodization-microcycle-load-day")).toHaveCount(7);
      await expect(panel.locator(".pe-preview .is-level-4")).toBeVisible();
      await expect(panel.locator(".pe-preview .is-ssg")).toBeVisible();
      await expect(panel.locator("[data-periodization-field=nutritionPlan]")).toBeVisible();
      expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      await panel.screenshot({ path: testInfo.outputPath("periodization-coach-edit.png") });
      await preparation.press("Enter");
      const field = panel.locator('[data-periodization-field="preTrainingNotes"]');
      await expect(field).toBeVisible();
      const choices = panel.locator(".periodization-multi-trigger").first();
      await expect(field).toHaveCSS("background-color", cssColor(dark ? midnatt.elevated : [255, 255, 255]));
      if (dark) {
        await expectFlat(choices);
        await expectFlat(field);
      }
      await choices.click();
      await expect(panel.locator(".periodization-choice-menu").first()).toHaveCSS("background-color", panelColor);
      await expect(panel.locator('[data-periodization-custom-field="matchPhases"]')).toBeVisible();
      await choices.press("Enter");
      await expect(choices).toBeFocused();
      await expect(panel.locator(".periodization-choice-menu")).toHaveCount(0);
      await panel.locator("[data-periodization-field=physicalLoad]").fill("Low");
      await expect(panel.locator(".pe-preview .is-level-2")).toBeVisible();
      await panel.locator("[data-periodization-field=pitchSize]").fill("MSG");
      await expect(summary.locator(".periodization-load-label")).toHaveText("Low");
      await expect(panel.locator(".pe-preview .is-msg")).toBeVisible();
      await panel.locator("[data-periodization-field=pitchSize]").blur();
      await expect(summary.locator(".periodization-view-pitch .is-msg")).toBeVisible();
      await panel.locator("[data-periodization-field=pitchSize]").fill("Gym / Recovery");
      const pitch = panel.locator("[data-periodization-field=pitchSize]");
      expect(await pitch.evaluate(input => input.scrollWidth <= input.clientWidth + 1)).toBe(true);
      await expect(field).toBeVisible();
      await panel.locator('[data-edit-section="links"] summary').press("Enter");
      await expect(panel.locator('[data-edit-section="links"] input')).toHaveCount(3);
      await expect(panel.locator('[data-periodization-field="sessionGpsReportLink"]')).toBeVisible();
      expect(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      await panel.getByRole("button", { name: "Close training day" }).click();
      await expect(panel).toHaveCount(0);
    });
  }
}
