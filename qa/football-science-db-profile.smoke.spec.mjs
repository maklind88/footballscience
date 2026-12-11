import { expect, test } from "@playwright/test";
import { clickScoutingWorkspace } from "./helpers/scouting-workspace-navigation.mjs";
import { openScoutingDatabaseTab, startScoutingDatabaseLoad, waitForScoutingRows } from "./helpers/scouting-database-readiness.mjs";

const workspaceHubKey = "football-workspace-hub-v3";

async function dismissDashboardModal(page) {
  const closeButton = page
    .locator(
      "button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-tutorial-save], button[data-dashboard-modal-close], [data-dashboard-news-dismiss]"
    )
    .first();
  if ((await closeButton.count()) > 0) {
    await closeButton.click({ force: true }).catch(() => {});
  }
}

async function bootApp(page) {
  await page.addInitScript((key) => {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        activeWorkspaceId: "home",
        workspaceAccess: {
          home: { view: ["admin"], edit: ["admin"] },
          scouting: { view: ["admin"], edit: ["admin"] },
        },
      })
    );
  }, workspaceHubKey);

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  await page.waitForFunction(() => Boolean(window.platformAuthStore), null, { timeout: 15_000 });
  await page.evaluate(() => {
    window.platformAuthStore.getAccessToken = async () => "qa-fsdb-token";
    window.platformAuthStore.refreshAccessToken = async () => "qa-fsdb-token";
  });
  await dismissDashboardModal(page);
}

function mockScoutingDatabase(route) {
  const params = new URL(route.request().url()).searchParams;
  const action = params.get("action");
  const base = { ok: true, enabled: true, source: "api" };
  if (action === "status") {
    return route.fulfill({ json: { ...base, dataset: { available: true, ready: true, readMode: "versioned" } } });
  }
  const player = {
    id: "11111111-1111-4111-8111-111111111111",
    fsdbId: "fsdb_padaexample",
    name: "Ada Example",
    fullName: "Ada Lovelace Example",
    dateOfBirth: "2001-04-12",
    birthYear: 2001,
    genderSegment: "women",
    nationality: "Norway",
    primaryPosition: "Forward",
    positionGroup: "FW",
    currentTeam: "Example FC",
    currentCompetition: "Toppserien",
    sourceConfidence: 94,
    sourceLinkCount: 2,
    rosterEntryCount: 1,
    seasonStatCount: 1,
    metricCount: 6,
    nameQuality: "full",
    identityStatus: "verified",
    dedupeKeyPresent: true,
    dataReadiness: {
      tier: "spider_ready",
      label: "Spider ready",
      rosterReady: true,
      statsReady: true,
      spiderReady: true,
      missing: [],
    },
  };
  const profile = {
    ok: true,
    player,
    review: { status: "spider_ready", label: "Spider ready", reasons: [] },
    aliases: [{ alias: "Ada Example", aliasType: "display", sourceSystem: "qa", confidence: 100, status: "active" }],
    sourceLinks: [
      {
        sourceSystem: "qa-source",
        sourceEntityId: "qa-ada",
        sourceUrl: "https://example.com/ada",
        confidence: 100,
        verifiedStatus: "linked",
      },
    ],
    rosters: [{ season: "2025/2026", team: "Example FC", competition: "Toppserien", position: "FW", rosterStatus: "active" }],
    stats: [
      {
        season: "2025/2026",
        team: "Example FC",
        competition: "Toppserien",
        position: "FW",
        matches: 10,
        starts: 8,
        minutes: 720,
        metricCount: 6,
        metrics: {
          goals: 0.42,
          assists: 0.21,
          shots: 3.4,
          progressiveRuns: 2.2,
        },
      },
    ],
  };

  const { currentCompetition, currentTeam, nationality } = player;
  const { season, matches, minutes } = profile.stats[0];
  const options = { leagues: [currentCompetition], seasons: [season], positions: ["CF"], teams: [currentTeam] };
  if (action === "options") return route.fulfill({ json: { ...base, options } });
  const record = ["qa-ada", player.name, currentTeam, currentTeam, currentCompetition, season,
    "CF", 24, matches, minutes, nationality, nationality, "", "", {}];
  if (action === "profile") {
    expect(params.get("recordId")).toBe(record[0]);
    return route.fulfill({ json: {
      ...base, record, seasons: [record], player: { canonicalName: player.name },
      footballScienceDb: { ok: true, linkStatus: "linked", profile },
    } });
  }
  expect(action).toBe("snapshot");
  return route.fulfill({ json: {
    ...base, options, records: [record], metrics: [],
    page: { offset: 0, limit: 20, returned: 1, total: 1, hasMore: false },
  } });
}

test("Source enrichment stays behind the unified Scouting database", async ({ page }) => {
  const standaloneRequests = [];
  await page.route("**/api/football-science-db**", route => {
    standaloneRequests.push(route.request().url());
    return route.abort();
  });
  await page.route("**/api/scouting**", mockScoutingDatabase);
  await bootApp(page);
  await clickScoutingWorkspace(page);
  await openScoutingDatabaseTab(page);
  const activeScoutingWorkspace = page.locator('[data-workspace-view="scouting"].is-active');
  await expect(activeScoutingWorkspace.locator("[data-scouting-load-fsdb]")).toHaveCount(0);

  // Database may already be loaded. Check the linked source inside the actual profile.
  await startScoutingDatabaseLoad(page);
  const player = await waitForScoutingRows(page, { timeout: 15_000 });
  await expect(player).toBeVisible();
  await expect(player).toContainText("Ada Example");
  await player.click();
  const profile = activeScoutingWorkspace.getByRole("dialog", { name: /Ada Example/ });
  await profile.getByRole("tab", { name: "History", exact: true }).click();
  const history = profile.locator("[data-scouting-profile-api-panel]");
  await expect(history.getByText("Source enrichment linked", { exact: true })).toBeVisible();
  await expect(history).toContainText("Ada Lovelace Example · Spider ready");
  await expect(history).toContainText("2 source links · 6 metrics");
  await expect(activeScoutingWorkspace.locator("[data-scouting-load-fsdb]")).toHaveCount(0);
  expect(standaloneRequests).toEqual([]);
});
