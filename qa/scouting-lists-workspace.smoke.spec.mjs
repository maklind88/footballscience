import { expect, test } from "@playwright/test";

const workspaceHubKey = "football-workspace-hub-v3";
const scoutingStateKey = "football-scouting-v1";

const scoutingState = {
  activeTab: "lists",
  favoriteRecordIds: ["player-sheridan"],
  lists: [
    { id: "priority-watch", name: "Priority watch", recordIds: ["player-williams", "player-sanchez"] },
    { id: "summer-window", name: "Summer window", recordIds: [] },
  ],
  playerSnapshots: {
    "player-sheridan": {
      recordId: "player-sheridan",
      name: "Kailen Sheridan",
      club: "North Carolina Courage",
      league: "NWSL",
      position: "GK",
    },
    "player-williams": {
      recordId: "player-williams",
      name: "Ryan Williams",
      club: "North Carolina Courage",
      league: "NWSL",
      position: "RB",
    },
    "player-sanchez": {
      recordId: "player-sanchez",
      name: "Ashley Sanchez",
      club: "North Carolina Courage",
      league: "NWSL",
      position: "LW",
    },
  },
};

async function bootLists(page) {
  await page.addInitScript(({ hubKey, stateKey, state }) => {
    window.localStorage.setItem(stateKey, JSON.stringify(state));
    window.localStorage.setItem(hubKey, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, { hubKey: workspaceHubKey, state: scoutingState, stateKey: scoutingStateKey });
  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".scouting-lists-workspace")).toBeVisible({ timeout: 15_000 });
}

test("Scouting Lists supports collection navigation, local search and precise removal", async ({ page }) => {
  await bootLists(page);

  await expect(page.getByRole("heading", { name: "Saved players", exact: true })).toBeVisible();
  await expect(page.locator('[data-scouting-select-list="favorites"]')).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "Open Kailen Sheridan", exact: true })).toBeVisible();

  const search = page.getByPlaceholder("Search this list", { exact: true });
  await search.fill("Williams");
  await expect(page.locator("[data-scouting-list-empty]")).toContainText("No saved player matches");
  await page.getByRole("button", { name: "Clear saved player search", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Kailen Sheridan", exact: true })).toBeVisible();

  await page.locator('[data-scouting-select-list="priority-watch"]').click();
  await expect(page.getByRole("heading", { name: "Priority watch", exact: true })).toBeVisible();
  await expect(page.locator("[data-scouting-saved-player]")).toHaveCount(2);

  await page.getByLabel("Sort saved players", { exact: true }).selectOption("name");
  await expect(page.locator("[data-scouting-saved-player]").first()).toContainText("Ashley Sanchez");

  await page.getByRole("button", { name: "Remove Ashley Sanchez from Priority watch", exact: true }).click();
  await expect(page.locator("[data-scouting-saved-player]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Open Ryan Williams", exact: true })).toBeVisible();
});

test("Scouting Lists remains usable at 390px without document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bootLists(page);

  await expect(page.locator(".scouting-collection-nav")).toBeVisible();
  await expect(page.getByPlaceholder("Search this list", { exact: true })).toBeVisible();
  const layout = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    workspaceWidth: document.querySelector(".scouting-lists-workspace")?.getBoundingClientRect().width || 0,
  }));

  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.workspaceWidth).toBeLessThanOrEqual(layout.viewportWidth);
});
