import { expect, test } from "@playwright/test";
import { waitForScoutingRows } from "./helpers/scouting-database-readiness.mjs";
import { clickScoutingWorkspace } from "./helpers/scouting-workspace-navigation.mjs";

const workspaceHubKey = "football-workspace-hub-v3";

async function bootScouting(page) {
  await page.addInitScript((key) => {
    window.localStorage.removeItem("football-scouting-v1");
    window.localStorage.setItem(key, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, workspaceHubKey);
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

test("Scouting global player search moves from any view to filtered Database results", async ({ page }) => {
  test.setTimeout(90_000);
  await bootScouting(page);

  const search = page.locator("[data-scouting-database-search-input]");
  const form = page.locator("[data-scouting-database-search-form]");
  await expect(search).toBeVisible();
  await expect(form).toHaveCount(1);

  await search.fill("Sheridan");
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('[data-scouting-tab="database"]')).toHaveClass(/is-active/);
  await waitForScoutingRows(page, { timeout: 60_000 });

  const queryChip = page.locator('[data-scouting-clear-filter="query"]');
  await expect(queryChip).toBeVisible();
  await expect(queryChip).toContainText("Sheridan");

  await queryChip.click();
  await expect(search).toHaveValue("");
  await expect(queryChip).toHaveCount(0);

  await page.locator("[data-scouting-active-content]").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
});

test("Scouting global search and tabs fit a mobile viewport without document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bootScouting(page);

  await expect(page.locator("[data-scouting-database-search-form]")).toBeVisible();
  const layout = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    searchWidth: document.querySelector("[data-scouting-database-search-form]")?.getBoundingClientRect().width || 0,
  }));

  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.searchWidth).toBeGreaterThan(240);
  expect(layout.searchWidth).toBeLessThanOrEqual(layout.viewportWidth);
});
