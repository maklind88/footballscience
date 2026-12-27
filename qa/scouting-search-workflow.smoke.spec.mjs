import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { waitForScoutingRows } from "./helpers/scouting-database-readiness.mjs";
import { clickScoutingWorkspace } from "./helpers/scouting-workspace-navigation.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const workspaceHubKey = "football-workspace-hub-v3";

async function bootScouting(page, scoutingState = null) {
  await page.addInitScript(({ key, state }) => {
    window.localStorage.removeItem("football-scouting-v1");
    if (state) window.localStorage.setItem("football-scouting-v1", JSON.stringify(state));
    window.localStorage.setItem(key, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, { key: workspaceHubKey, state: scoutingState });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => Boolean(window.footballScienceDataSafety), null, { timeout: 15_000 });
  const dismiss = page.locator("button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-modal-close]").first();
  if (await dismiss.count()) {
    await dismiss.click({ force: true });
  }
  if (!(await page.locator('[data-workspace-view="scouting"].is-active').isVisible())) {
    await clickScoutingWorkspace(page);
  }
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toBeVisible({ timeout: 10_000 });
}

test("Scouting keeps player search in Database and retains its filters", async ({ page }) => {
  test.setTimeout(90_000);
  await bootScouting(page, { activeTab: "lists" });

  const search = page.locator("[data-scouting-database-search-input]");
  const form = page.locator("[data-scouting-database-search-form]");
  await expect(page.getByRole("tab", { name: "Lists" })).toHaveAttribute("aria-selected", "true");
  await expect(form).toHaveCount(0);
  await page.getByRole("tab", { name: "Database" }).click();
  await expect(search).toBeVisible();
  await expect(form).toHaveCount(1);

  await search.fill("Sheridan");
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('[data-scouting-tab="database"]')).toHaveClass(/is-active/);
  await waitForScoutingRows(page, { timeout: 60_000 });

  const queryChip = page.locator('[data-scouting-clear-filter="query"]');
  await expect(queryChip).toBeVisible();
  await expect(queryChip).toContainText("Sheridan");
  await expect(page.locator('[data-scouting-clear-filter="position"]')).toHaveCount(0);
  await expect(page.locator("[data-scouting-record-grid]")).toContainText("Sheridan");

  const position = page.locator('[data-scouting-filter="position"]');
  await position.selectOption("GK");
  await search.fill("Kailen Sheridan");
  await search.press("Enter");
  await expect(queryChip).toContainText("Kailen Sheridan");
  await expect(position).toHaveValue("GK");

  await page.getByRole("tab", { name: "My Team" }).click();
  await expect(form).toHaveCount(0);
  await page.getByRole("tab", { name: "Database" }).click();
  await expect(search).toHaveValue("Kailen Sheridan");
  await expect(position).toHaveValue("GK");

  await queryChip.click();
  await expect(search).toHaveValue("");
  await expect(queryChip).toHaveCount(0);

  await page.locator("[data-scouting-active-content]").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
});

test("Scouting workbench gives the active view room on desktop and mobile", async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1418, height: 756 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
    await page.setViewportSize(viewport);
    if (viewport.width === 1418) await bootScouting(page, { activeTab: "shadow-xi" });

    await expect(page.locator("[data-scouting-database-search-form]")).toHaveCount(0);
    const settings = page.locator(".scouting-settings-menu > summary[aria-label='Open scouting settings']");
    await expect(settings.locator('svg[aria-hidden="true"]')).toBeVisible();
    const target = await settings.boundingBox();
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(viewport.width > 820 ? 40 : 44);
    await settings.press("Enter");
    await expect(page.locator(".scouting-settings-panel")).toBeVisible();
    await expect(settings).toBeFocused();
    await expect(settings).toHaveCSS("outline-style", "solid");
    await settings.press("Space");
    await expect(page.locator(".scouting-settings-panel")).toBeHidden();
    await expect(settings).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(page.getByRole("tab", { name: "Reports", exact: true })).toBeVisible();
    const layout = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const head = rect(".scouting-workbench > header");
      const settings = rect(".scouting-settings-menu");
      const identity = rect(".scouting-hero .workspace-top-card__identity");
      const tabs = rect(".scouting-tabs");
      const content = rect("#scouting-active-panel");
      return {
        documentWidth: document.documentElement.scrollWidth,
        settingsInsideHeader: settings.left >= head.left && settings.right <= head.right && settings.bottom <= head.bottom,
        sameRow: settings.top < identity.bottom && settings.bottom > identity.top && settings.left >= identity.right,
        navigationAboveContent: head.bottom <= tabs.top && tabs.bottom <= content.top,
        contentTop: content.top,
      };
    });

    expect(layout.documentWidth).toBeLessThanOrEqual(viewport.width + 1);
    expect(layout.settingsInsideHeader).toBe(true);
    expect(layout.sameRow).toBe(true);
    expect(layout.navigationAboveContent).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`scouting-workbench-${viewport.width}.png`) });
    expect(layout.contentTop).toBeLessThan(viewport.width === 1418 ? 175 : 238);
  }
});

for (const theme of ["light", "dark"]) {
  test(`Scouting views share platform styling in ${theme} on desktop and mobile`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await enableSelectablePlatformTheme(page);
    await page.addInitScript((mode) => localStorage.setItem("football-platform-theme-mode-v1", mode), theme);
    await bootScouting(page, { activeTab: "my-team" });
    if (theme === "dark") await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
    const views = [
      ["My Team", ".scouting-my-team-summary"], ["Shadow XI", ".scouting-shadow-summary"],
      ["Database", "[data-scouting-record-grid]"], ["Lists", ".scouting-lists-panel"],
      ["Compare", ".scouting-comparison-studio"], ["Reports", ".scouting-reports-list"],
    ];
    for (const width of [1418, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 756 });
      for (const [name, ready] of views) {
        const tab = page.getByRole("tab", { name, exact: true });
        await tab.click();
        const panel = page.getByRole("tabpanel", { name, exact: true });
        await expect(panel.locator(ready)).toBeVisible({ timeout: 30_000 });
        await expect(page.locator(".scouting-hero form[role=search]")).toHaveCount(0);
        await expect(page.locator("[data-scouting-database-search-form]")).toHaveCount(name === "Database" ? 1 : 0);
        if (name === "Database") await expect(panel.getByRole("searchbox", { name: "Search players", exact: true })).toBeVisible();
        if (name === "Compare") await expect(panel.locator("[data-scouting-comparison-player-search]")).toBeVisible();
        await expect(tab).toHaveCSS("border-bottom-width", "2px");
        await expect(tab).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        const geometry = await panel.evaluate((element) => ({
          document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          panel: element.scrollWidth - element.clientWidth,
        }));
        expect(geometry, `${name} horizontally overflows at ${width}px`).toEqual({ document: 0, panel: 0 });
        if (name === "My Team") {
          const emptySlot = panel.locator(".scouting-my-team-drop-card").first();
          const colors = await emptySlot.evaluate((button) => {
            const [, r, g, b] = getComputedStyle(button).color.match(/rgba?\((\d+), (\d+), (\d+)/) || [];
            return (Number(r) + Number(g) + Number(b)) / 3;
          });
          if (theme === "light") expect(colors).toBeLessThan(70);
          else expect(colors).toBeGreaterThan(180);
        }
        await page.screenshot({ path: testInfo.outputPath(`${name.toLowerCase().replaceAll(" ", "-")}-${width}.png`) });
      }
      await expect(page.getByRole("tab", { name: "My Team", exact: true })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(page.getByRole("button", { name: "Create report", exact: true })).toHaveCSS("background-color",
        theme === "dark" ? midnattColor("action") : "rgb(0, 102, 204)");
    }
    await expect(page.getByRole("button", { name: "Open Shadow XI", exact: true })).toHaveCount(0);
  });
}
