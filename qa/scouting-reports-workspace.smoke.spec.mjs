import { expect, test } from "@playwright/test";

const workspaceHubKey = "football-workspace-hub-v3";
const scoutingStateKey = "football-scouting-v1";

const reportState = {
  activeTab: "reports",
  playerSnapshots: {
    "player-sheridan": {
      recordId: "player-sheridan",
      name: "Kailen Sheridan",
      club: "North Carolina Courage",
      league: "NWSL",
      position: "GK",
    },
    "player-sanchez": {
      recordId: "player-sanchez",
      name: "Ashley Sanchez",
      club: "North Carolina Courage",
      league: "NWSL",
      position: "LW",
    },
  },
  targets: [
    {
      id: "target-sheridan",
      recordId: "player-sheridan",
      name: "Kailen Sheridan",
      club: "North Carolina Courage",
      position: "GK",
      status: "shortlist",
      priority: "high",
      nextAction: "Second live observation",
    },
    {
      id: "target-sanchez",
      recordId: "player-sanchez",
      name: "Ashley Sanchez",
      club: "North Carolina Courage",
      position: "LW",
      status: "monitoring",
      priority: "normal",
    },
  ],
  reports: [
    {
      id: "report-sheridan",
      title: "Starting goalkeeper decision",
      type: "player",
      targetId: "target-sheridan",
      summary: "Assessment: High-level distributor with clear role fit.\n\nStrengths: Box control and first pass.\n\nRisks / questions: Confirm high-line coverage live.\n\nNext step: Second live observation.",
      assessment: "High-level distributor with clear role fit.",
      strengths: "Box control and first pass.",
      risks: "Confirm high-line coverage live.",
      nextStep: "Second live observation.",
      recommendation: "shortlist",
      confidence: 4,
      technical: 4,
      tactical: 5,
      physical: 4,
      psychological: 4,
      scoutType: "Live + video",
      createdAt: "2026-12-01T10:00:00.000Z",
    },
  ],
  marketIntel: {
    "player-sheridan": {
      recordId: "player-sheridan",
      contractStatus: "under-contract",
      estimatedFee: "TBD",
    },
  },
};

async function bootReports(page) {
  await page.addInitScript(({ hubKey, stateKey, state }) => {
    window.localStorage.setItem(stateKey, JSON.stringify(state));
    window.localStorage.setItem(hubKey, JSON.stringify({
      activeWorkspaceId: "scouting",
      workspaceAccess: {
        home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
        scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
      },
    }));
  }, { hubKey: workspaceHubKey, state: reportState, stateKey: scoutingStateKey });
  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".scouting-reports-command")).toBeVisible({ timeout: 15_000 });
}

test("Scouting Reports links briefs, decision evidence and pipeline in one workspace", async ({ page }) => {
  await bootReports(page);

  await expect(page.getByRole("heading", { name: "Decisions", exact: true })).toBeVisible();
  await expect(page.locator('[data-select-scouting-report="report-sheridan"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".scouting-report-inspector")).toContainText("Kailen Sheridan");
  await expect(page.locator(".scouting-report-inspector")).toContainText("4/4 complete");
  await expect(page.locator(".scouting-report-queue")).toContainText("Ashley Sanchez");

  const search = page.getByPlaceholder("Search reports or players", { exact: true });
  await search.fill("missing player");
  await expect(page.locator(".scouting-report-index-empty")).toContainText("No matching reports");
  await search.fill("Sheridan");
  await expect(page.locator('[data-select-scouting-report="report-sheridan"]')).toBeVisible();

  await page.getByRole("tab", { name: /Pipeline/ }).click();
  await expect(page.locator('[data-scouting-reports-active-view="pipeline"] .scouting-target-board')).toBeVisible();
  await page.getByRole("tab", { name: /Budget/ }).click();
  await expect(page.locator('[data-scouting-reports-active-view="budget"] .scouting-budget-board')).toBeVisible();

  await page.getByRole("tab", { name: /Briefs/ }).click();
  await page.locator('[data-report-target-id="target-sanchez"]').first().click();
  const targetSelect = page.locator('[data-scouting-report-form] select[name="targetId"]');
  await expect(targetSelect).toHaveValue("target-sanchez");
});

test("Scouting Reports remains usable at 390px without document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bootReports(page);

  await expect(page.locator(".scouting-reports-modes")).toBeVisible();
  await expect(page.locator(".scouting-report-inspector")).toBeVisible();
  const layout = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    commandWidth: document.querySelector(".scouting-reports-command")?.getBoundingClientRect().width || 0,
  }));

  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.commandWidth).toBeLessThanOrEqual(layout.viewportWidth);
});
