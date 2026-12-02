import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const injured = "qa-squad-theme-injured";
const available = "qa-squad-theme-available";
const cssRgb = (channels) => `${"rgb"}(${channels.join(", ")})`;
const cssRgba = (channels) => `${"rgba"}(${channels.join(", ")})`;

function colorRatio(fg, bg) {
  const luminance = (value) => value.match(/[\d.]+/g).slice(0, 3).map((v) => Number(v) / 255)
    .map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const values = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}

async function contrast(locator, surface, pseudo = null) {
  const fg = await locator.evaluate((node, pseudo) => getComputedStyle(node, pseudo).color, pseudo);
  const bg = await surface.evaluate((node) => getComputedStyle(node).backgroundColor);
  return colorRatio(fg, bg);
}

async function openSquad(page, mode, width) {
  await page.setViewportSize({ width, height: 850 });
  await page.emulateMedia({ colorScheme: mode });
  await page.clock.setFixedTime(new Date("2026-09-15T16:00:00Z"));
  await page.addInitScript(({ injured, available }) => {
    const players = [
      { id: injured, name: "Contrast QA Injured", primaryRole: "CB" },
      { id: available, name: "Contrast QA Available", primaryRole: "CB" },
    ].map((entry, rosterOrder) => ({
      ...entry, position: "Defender", rosterType: "squad", countsInSquad: true,
      rosterOrder: rosterOrder + 1, status: "available",
    }));
    localStorage.setItem("football-platform-theme-mode-v1", "auto");
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-squad-theme", selectedPlayerId: injured,
      players, removedPlayerIds: [],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      players, records: [], selectedDate: "2026-09-15",
      injuryPlans: [{
        id: "qa-squad-theme-plan", playerId: injured, startDate: "2026-09-01", endDate: "2026-09-30",
        duration: 30, durationUnit: "days", status: "unavailable", participation: 0,
        rtpPhase: "medical-restriction", injuryType: "QA plan", createdAt: "2026-09-01T08:00:00Z",
      }],
    }));
  }, { injured, available });
  await page.goto("/?workspace=player-profiles");
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
  const view = page.locator(".platform-player-profiles-view.is-active");
  const search = view.getByRole("searchbox", { name: "Search squad" });
  await expect(view.locator(`[data-player-profile-select="${injured}"]`)).toBeVisible();
  return { view, search };
}

for (const width of [1440, 1024, 390, 320]) {
  for (const mode of ["light", "dark"]) {
    test(`Squad theme keeps controls readable and return dates contained at ${width}px in ${mode}`, async ({ page }, testInfo) => {
      const dark = mode === "dark";
      const mobile = width <= 820;
      const { view, search } = await openSquad(page, mode, width);
      const heading = view.locator(".squad-command-title h1");
      const topline = view.locator(".squad-command-bar");
      const add = view.getByRole("button", { name: "Add player", exact: true });
      const panel = cssRgb(dark ? [36, 39, 45] : [255, 255, 255]);
      const focus = cssRgb(dark ? [120, 181, 255] : [0, 102, 204]);
      await expect(topline).toHaveCSS("background-color", panel);
      expect(await contrast(heading, topline)).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(search, search, "::placeholder")).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(add, add)).toBeGreaterThanOrEqual(4.5);
      if (!mobile) {
        const headerColors = await view.locator(".squad-table th:visible").evaluateAll((headers) => headers.map((header) => {
          const { color, backgroundColor } = getComputedStyle(header);
          return [color, backgroundColor];
        }));
        expect(headerColors.length).toBeGreaterThanOrEqual(7);
        expect(Math.min(...headerColors.map(([fg, bg]) => colorRatio(fg, bg)))).toBeGreaterThanOrEqual(4.5);
      }
      const day = view.locator(`[data-player-profile-select="${injured}"]`);
      const badge = day.locator(".squad-return-date");
      const correct = view.locator(`[data-player-profile-select="${available}"] .squad-status-pill`);
      await expect(badge).toContainText("Expected back");
      await expect(day.locator(".squad-status-pill")).toHaveCSS("background-color",
        dark ? cssRgba([150, 37, 37, .24]) : cssRgb([253, 226, 221]));
      await expect(correct).toHaveCSS("color", cssRgb(dark ? [142, 216, 173] : [13, 59, 42]));
      const bounds = await badge.evaluate((badge) => {
        const box = badge.getBoundingClientRect();
        const cell = badge.closest("td").getBoundingClientRect();
        const next = badge.closest("tr").querySelector(".squad-table-idp").getBoundingClientRect();
        return { contained: box.left >= cell.left - 1 && box.right <= cell.right + 1,
          idpRight: box.right <= next.left + 1, idpBelow: box.bottom <= next.top + 1 };
      });
      expect(bounds.contained).toBe(true);
      expect(mobile ? bounds.idpBelow : bounds.idpRight).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

      await search.press("Tab");
      const roleFilter = view.getByLabel("Filter by role group");
      await expect(roleFilter).toBeFocused();
      await expect(roleFilter).toHaveCSS("outline-color", focus);
      await expect(roleFilter).toHaveCSS("outline-style", "solid");
      await expect(roleFilter).toHaveCSS("box-shadow", "none");
      await add.hover();
      if (dark) await expect(add).toHaveCSS("box-shadow", "none");
      await search.fill("Contrast QA");
      await expect(view.locator(".squad-table tbody .squad-player-row")).toHaveCount(2);
      await page.screenshot({ path: testInfo.outputPath("roster.png"), animations: "disabled" });

      await day.press("Enter");
      const dialog = view.locator(".squad-profile-modal[role=dialog]");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS("background-color", panel);
      const activeTab = dialog.locator(".squad-profile-tabs [aria-current=true]");
      await expect(activeTab).toHaveText("Overview");
      await expect(activeTab).toHaveCSS("background-color", cssRgb(dark ? [38, 62, 91] : [234, 244, 255]));
      expect(await contrast(activeTab, activeTab)).toBeGreaterThanOrEqual(4.5);
      const roleLegend = dialog.locator(".squad-secondary-role-field > legend");
      expect(await contrast(roleLegend, dialog.locator(".squad-editor-section"))).toBeGreaterThanOrEqual(4.5);
      if (dark) await expect(dialog.locator(".squad-profile-modal-close")).toHaveCSS("box-shadow", "none");
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: testInfo.outputPath("profile.png"), animations: "disabled" });
      }
      await dialog.locator(".squad-profile-modal-close").click();
      await expect(dialog).toBeHidden();
    });
  }
}
