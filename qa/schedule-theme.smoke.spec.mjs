import { expect, test } from "@playwright/test";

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

for (const [name, width] of [["desktop", 1440], ["mobile", 390]]) {
  for (const mode of ["light", "dark"]) {
    test(`Schedule theme on ${name} in ${mode} mode preserves event tones`, async ({ page }) => {
      const dark = mode === "dark";
      const noteDate = "2026-05-12";
      await page.setViewportSize({ width, height: 840 });
      await page.clock.setFixedTime(new Date("2026-05-12T14:00:00Z"));
      await page.addInitScript(({ mode, noteDate, types }) => {
        localStorage.setItem("football-platform-theme-mode-v1", mode);
        localStorage.setItem("football-schedule-v1", JSON.stringify({
          selectedYear: 2026,
          selectedMonthIndex: 4,
          selectedDate: "2026-05-09",
          viewMode: "planner",
          importVersion: "ncc-2026-numbers-v1",
          dayNotes: { [noteDate]: "Staff note" },
          events: types.map((type, index) => ({
            id: `theme-${type}`, type, date: `2026-05-${10 + index}`, title: type,
          })),
        }));
      }, { mode, noteDate, types: Object.keys(eventTones) });

      await page.goto("/?workspace=schedule");
      const schedule = page.locator(".platform-schedule-view.is-active");
      const today = schedule.getByRole("button", { name: "Today", exact: true });
      const note = schedule.locator(".schedule-planner-note-indicator").first();
      const panelColor = cssColor(dark ? [36, 39, 45] : [255, 255, 255]);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      await expect(schedule).toHaveCSS("background-color", cssColor(dark ? [16, 17, 18] : [245, 245, 247]));
      await expect(schedule.getByRole("heading", { level: 1 })).toHaveCSS(
        "color", cssColor(dark ? [255, 255, 255] : [17, 24, 39])
      );
      for (const selector of [".schedule-hero-card", ".schedule-board-card", ".schedule-planner-month"]) {
        const panel = schedule.locator(selector).first();
        await expect(panel).toHaveCSS("background-color", panelColor);
        await expect(panel).toHaveCSS("background-image", "none");
      }

      for (const [type, tones] of Object.entries(eventTones)) {
        const chip = schedule.locator(`[data-planner-event-id="theme-${type}"]`);
        await expect(chip).toHaveCSS("background-color", cssColor(tones[mode][0]));
        await expect(chip).toHaveCSS("color", cssColor(tones[mode][1]));
      }

      if (dark) {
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
