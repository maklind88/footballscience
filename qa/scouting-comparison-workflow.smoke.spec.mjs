import { expect, test } from "@playwright/test";

const workspaceHubKey = "football-workspace-hub-v3";
const scoutingStateKey = "football-scouting-v1";

async function bootComparison(page) {
  await page.addInitScript(({ hubKey, stateKey }) => {
    window.localStorage.setItem(stateKey, JSON.stringify({
      activeTab: "comparison",
      comparisonLab: {
        playerIds: ["", "", "", ""],
        metricId: "",
        metricIds: [],
      },
    }));
    window.localStorage.setItem(hubKey, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, { hubKey: workspaceHubKey, stateKey: scoutingStateKey });
  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Comparison lab", exact: true })).toBeVisible({ timeout: 15_000 });
}

test("Scouting comparison guides player selection and applies metric presets", async ({ page }) => {
  await bootComparison(page);

  const flow = page.getByRole("list", { name: "Comparison progress" });
  await expect(flow).toContainText("Select players");
  await expect(flow).toContainText("Choose metrics");
  await expect(flow).toContainText("Review decision");

  const search = page.getByPlaceholder("Search name, club, league...", { exact: true });
  await page.locator("[data-focus-scouting-comparison-search]").first().click();
  await expect(search).toBeFocused();

  await page.getByRole("button", { name: "Availability", exact: true }).click();
  await expect(page.locator("[data-scouting-comparison-metric-summary]")).toContainText("2 selected");
  await expect(page.locator(".scouting-comparison-presets button.is-active")).toHaveText("Availability");

  const savedMetricIds = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || "{}").comparisonLab?.metricIds, scoutingStateKey);
  expect(savedMetricIds).toEqual(["minutes", "matches"]);
});

test("Scouting comparison remains usable at 390px without document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bootComparison(page);

  await expect(page.locator(".scouting-comparison-flow")).toBeVisible();
  await expect(page.locator(".scouting-comparison-selected-player.is-empty")).toHaveCount(4);
  const layout = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    studioWidth: document.querySelector(".scouting-comparison-studio")?.getBoundingClientRect().width || 0,
  }));

  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.studioWidth).toBeLessThanOrEqual(layout.viewportWidth);
});
