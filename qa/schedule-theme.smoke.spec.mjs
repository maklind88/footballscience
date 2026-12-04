import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { scheduleOtherColors } from "../src/modules/schedule/events.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const eventTones = {
  training: { light: [[0, 113, 227, .14], [10, 61, 114]], dark: [[69, 139, 206, .24], [239, 246, 255]] },
  match: { light: [[255, 59, 48, .15], [143, 29, 24]], dark: [[190, 65, 65, .25], [254, 226, 226]] },
  meeting: { light: [[175, 82, 222, .14], [95, 37, 125]], dark: [[147, 93, 196, .25], [237, 233, 254]] },
  travel: { light: [[255, 149, 0, .16], [122, 67, 0]], dark: [[190, 125, 35, .26], [254, 243, 199]] },
  recovery: { light: [[48, 176, 199, .15], [20, 91, 102]], dark: [[38, 145, 150, .24], [204, 251, 241]] },
  off: { light: [[142, 142, 147, .13], [81, 81, 84]], dark: [[148, 163, 184, .14], [213, 227, 236]] },
};

function cssColor(channels) {
  const prefix = channels.length === 4 ? "rgba" : "rgb";
  return `${prefix}(${channels.join(", ")})`;
}

async function expectFlat(locator) {
  await expect(locator).toHaveCSS("box-shadow", "none");
  await expect(locator).toHaveCSS("filter", "none");
}

async function checkCalendarContrast(board) {
  const metrics = await board.evaluate((element) => {
    const parse = (value) => {
      const parts = value.match(/[\d.]+/g).map(Number);
      return value.startsWith("color(srgb ") ? [...parts.slice(0, 3).map((number) => number * 255), parts[3]] : parts;
    };
    const blend = ([r, g, b, opacity = 1], behind) => [r, g, b].map((value, i) => value * opacity + behind[i] * (1 - opacity));
    const luminance = (channels) => channels.reduce((sum, value, i) => {
      const x = value / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    }, 0);
    const background = (node) => {
      const channels = parse(getComputedStyle(node).backgroundColor);
      if ((channels[3] ?? 1) === 1) return channels.slice(0, 3);
      return blend(channels, node.parentElement ? background(node.parentElement) : [255, 255, 255]);
    };
    const samples = [
      element.querySelector(".schedule-planner-month h3"),
      element.querySelector(".schedule-planner-date span"),
      element.querySelector(".schedule-planner-day:not(.is-today) .schedule-planner-date strong"),
      element.querySelector(".schedule-planner-day.is-today .schedule-planner-date strong"),
      ...element.querySelectorAll(".schedule-planner-event-chip strong"),
    ];
    const ratios = samples.map((sample) => {
      const behind = background(sample);
      const ink = blend(parse(getComputedStyle(sample).color), behind);
      const ends = [luminance(behind), luminance(ink)].sort((a, b) => b - a);
      return (ends[0] + 0.05) / (ends[1] + 0.05);
    });
    const benchmarkTitle = element.querySelector('[data-planner-event-id="theme-training"] strong');
    return {
      ratios,
      overflow: element.scrollWidth - element.clientWidth,
      benchmarkFits: benchmarkTitle.scrollWidth <= benchmarkTitle.clientWidth + 1,
    };
  });
  expect(Math.min(...metrics.ratios)).toBeGreaterThanOrEqual(4.5);
  expect(metrics.overflow).toBeLessThanOrEqual(1);
  expect(metrics.benchmarkFits).toBe(true);
}

for (const [name, width] of [["wide desktop", 1440], ["marked desktop", 1180], ["mobile", 390], ["small mobile", 320]]) {
  for (const mode of ["light", "dark"]) {
    test(`Schedule theme on ${name} in ${mode} mode preserves event tones`, async ({ page }, testInfo) => {
      const dark = mode === "dark";
      const noteDate = "2026-09-12";
      await page.setViewportSize({ width, height: 840 });
      await page.clock.setFixedTime(new Date("2026-09-12T14:00:00Z"));
      await page.addInitScript(({ mode, noteDate, types, otherColors }) => {
        localStorage.setItem("football-platform-theme-mode-v1", mode);
        localStorage.setItem("football-schedule-v1", JSON.stringify({
          selectedYear: 2026,
          selectedMonthIndex: 8,
          selectedDate: "2026-09-09",
          viewMode: "planner",
          importVersion: "ncc-2026-numbers-v1",
          dayNotes: { [noteDate]: "Staff note" },
          events: [
            ...types.map((type, index) => ({
              id: `theme-${type}`, type, date: `2026-09-${10 + index}`,
              title: type === "training" ? "Benchmarking + Training" : type,
            })),
            ...otherColors.map((color, index) => ({
              id: `theme-other-${color}`, type: "other", color, date: `2026-09-${16 + index}`, title: "Staff event",
            })),
          ],
        }));
      }, { mode, noteDate, types: Object.keys(eventTones), otherColors: Object.keys(scheduleOtherColors) });

      await page.goto("/?workspace=schedule");
      const schedule = page.locator(".platform-schedule-view.is-active");
      const today = schedule.getByRole("button", { name: "Today", exact: true });
      const note = schedule.locator(".schedule-planner-note-indicator").first();
      const board = schedule.locator(".schedule-board-card");
      const panelColor = cssColor(dark ? [36, 39, 45] : [255, 255, 255]);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      await expect(schedule).toHaveCSS("background-color", cssColor(dark ? [16, 17, 18] : [245, 245, 247]));
      await expect(schedule.getByRole("heading", { level: 1 })).toHaveCSS(
        "color", cssColor(dark ? [255, 255, 255] : [17, 24, 39])
      );
      for (const selector of [".schedule-hero-card", ".schedule-board-card", ".schedule-planner-month"]) {
        const panel = schedule.locator(selector).first();
        await expect(panel).toHaveCSS("background-color",
          selector === ".schedule-board-card" ? panelColor : "rgba(0, 0, 0, 0)");
        await expect(panel).toHaveCSS("background-image", "none");
      }

      for (const [type, tones] of Object.entries(eventTones)) {
        const chip = schedule.locator(`[data-planner-event-id="theme-${type}"]`);
        await expect(chip).toHaveCSS("background-color", cssColor(tones[mode][0]));
        await expect(chip).toHaveCSS("color", cssColor(tones[mode][1]));
      }
      await expect(schedule.locator(".schedule-planner-event-chip.is-other")).toHaveCount(Object.keys(scheduleOtherColors).length);

      const selectedDay = board.locator(".schedule-planner-day.is-selected");
      const emptyWeekday = board.locator('.schedule-planner-day[data-schedule-date="2026-09-07"]');
      const weekend = board.locator('.schedule-planner-day[data-schedule-date="2026-09-06"]');
      await expect(emptyWeekday).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(emptyWeekday).toHaveCSS("border-top-color", dark ? cssColor([255, 255, 255, .12]) : cssColor([29, 29, 31, .1]));
      await expect(weekend).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(selectedDay).toHaveCSS("background-color", dark ? cssColor([38, 55, 46]) : cssColor([234, 244, 255]));
      await expect(selectedDay).toHaveCSS("box-shadow", "none");

      await expect(board.locator(".schedule-planner-date span").first()).toHaveCSS("font-size", "10px");
      await expect(board.locator(".schedule-planner-event-chip strong").first()).toHaveCSS("font-size", "12px");
      const months = board.locator(".schedule-planner-month");
      const first = await months.first().boundingBox();
      const next = await months.nth(1).boundingBox();
      const header = await schedule.locator(".schedule-hero-card").boundingBox();
      expect(header.height).toBeLessThanOrEqual(64);
      if (width <= 540) {
        expect(next.y).toBeGreaterThanOrEqual(first.y + first.height);
      } else {
        const title = schedule.getByRole("heading", { level: 1 });
        await expect(title).toHaveText(/^September - /);
        expect(await title.evaluate((el) => el.offsetHeight)).toBeLessThan(31);
        expect(first.y).toBe(next.y);
        expect(Math.abs(first.width - next.width)).toBeLessThan(1);
        const monthEnd = await months.first().locator(".schedule-planner-day").last().boundingBox();
        expect(monthEnd.y + monthEnd.height).toBeLessThanOrEqual(840);
      }
      await checkCalendarContrast(board);
      if ([1180, 390].includes(width)) {
        await page.screenshot({ path: testInfo.outputPath(`schedule-${mode}.png`), animations: "disabled" });
      }

      if (dark) {
        await expectFlat(board);
        await expectFlat(board.locator(".schedule-planner-day").first());
        await expectFlat(schedule);
        await expectFlat(today);
        await today.hover();
        await expectFlat(today);
        await page.keyboard.press("Tab");
        await today.focus();
        await expect(today).toHaveCSS("outline-color", cssColor([120, 181, 255]));
        await expect(today).toHaveCSS("outline-style", "solid");
        await expectFlat(today);

        const match = schedule.locator('[data-planner-event-id="theme-match"]');
        await match.hover();
        await expectFlat(match);
        await expect(match).toHaveCSS("background-color", cssColor(eventTones.match.dark[0]));
        await match.click();
        await expect(match).toHaveAttribute("aria-pressed", "true");
        await expect(match).toHaveCSS("outline-style", "solid");
        await expectFlat(match);
        await match.press("Delete");
        const confirmation = page.locator(".platform-confirm-dialog");
        await expect(confirmation.getByRole("heading", { name: "Delete plan?" })).toBeVisible();
        const deleteButton = confirmation.getByRole("button", { name: "Delete plan", exact: true });
        await expect(deleteButton).toHaveCSS("background-color", cssColor([185, 28, 28]));
        await expectFlat(deleteButton);
        await confirmation.locator("[data-platform-confirm-cancel]").last().click();
        await expect(match).toBeVisible();

        await note.hover();
        await expectFlat(note);
        await note.click();
        const noteDialog = schedule.getByRole("dialog", { name: "Day note" });
        await expect(noteDialog).toHaveCSS("background-color", panelColor);
        await expect(noteDialog.getByRole("textbox")).toHaveValue("Staff note");
        await expectFlat(noteDialog.getByRole("button", { name: "Save" }));
      }
    });
  }
}
