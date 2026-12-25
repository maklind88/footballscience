import { expect, test } from "@playwright/test";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
const otherVideoId = "36c70a43-5ee1-43f7-9e56-8e1c1be3a725";

function analysisClips() {
  return [
    {
      id: "clip-high-positive",
      matchId,
      videoId,
      matchTitle: "First team v City",
      matchDate: "2026-08-20",
      eventType: "match",
      startMs: 12000,
      endMs: 27000,
      period: "1",
      phase: "Out of Possession",
      subPhase: "High Press",
      outcome: "Positive",
      players: [{ player_id: "player-ks", player_label: "KS" }],
      labels: [{ label_type: "mini_game_principle", label_value: "trigger", label_text: "Trigger" }],
      descriptors: [{ descriptor_type: "unit", descriptor_value: "Front line" }],
    },
    {
      id: "clip-high-development",
      matchId,
      videoId,
      matchTitle: "First team v City",
      matchDate: "2026-08-20",
      eventType: "match",
      startMs: 42000,
      endMs: 57000,
      period: "1",
      phase: "Out of Possession",
      subPhase: "High Press",
      outcome: "Development",
      players: [{ player_id: "player-ks", player_label: "KS" }],
    },
    {
      id: "clip-build-positive",
      matchId: "3a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      videoId: otherVideoId,
      matchTitle: "First team v United",
      matchDate: "2026-08-12",
      eventType: "match",
      startMs: 17000,
      endMs: 32000,
      period: "2",
      phase: "In Possession",
      subPhase: "Build Up",
      outcome: "Positive",
      players: [{ player_id: "player-mb", player_label: "MB" }],
    },
    {
      id: "clip-build-development",
      matchId: "3a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      videoId: otherVideoId,
      matchTitle: "First team v United",
      matchDate: "2026-08-12",
      eventType: "match",
      startMs: 64000,
      endMs: 79000,
      period: "2",
      phase: "In Possession",
      subPhase: "Build Up",
      outcome: "Development",
      players: [{ player_id: "player-mb", player_label: "MB" }],
    },
  ];
}

async function openIntelligence(page, clips = analysisClips()) {
  await page.addInitScript(({ clips, matchId, videoId }) => {
    window.__videoAnalysisSmokeClips = clips;
    window.__videoAnalysisInitialState = {
      status: "ready",
      view: "workspace",
      activeAnalysisRoomTab: "match-report",
      canEdit: true,
      match: { id: matchId, title: "First team v City" },
      video: { id: videoId, match_id: matchId },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 100000, displayName: "city.mp4" },
      localFileStatus: "native-ready",
      nativePlaybackReady: true,
      players: [{ id: "player-ks", name: "KS" }, { id: "player-mb", name: "MB" }],
      clips,
      savedSearches: [{ id: "saved-analysis", title: "Saved analysis", search_json: {
        intelligence: { queryText: "Positive High Press" },
      } }],
    };
  }, { clips, matchId, videoId });
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=1", { waitUntil: "domcontentloaded" });
}

test("Clip Library, matrix and report agree on a positive transition with two tags", async ({ page }) => {
  const action = { ...analysisClips()[0], phase: "Offensive Transition", subPhase: "Offensive Transition",
    metadata: { momentKey: "transition", clipKind: "subPhase" } };
  const phase = { ...action, id: "transition-phase", outcome: "Neutral",
    metadata: { momentKey: "transition", clipKind: "phase" } };
  await openIntelligence(page, [action, phase]);
  const organizer = page.getByRole("region", { name: "Clip organizer" });
  await expect(organizer).toContainText("1 situation");
  await expect(organizer).toContainText("2 tags · 0:00:15 video");
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  const panel = page.getByRole("region", { name: "Analysis views", exact: true });
  await expect(panel.getByRole("status")).toContainText("1 situation");
  await expect(panel.getByRole("status")).toContainText("2 tags");
  await panel.getByRole("button", { name: "Custom table" }).click();
  await expect(panel.locator(".video-analysis-matrix-cell.has-value")).toHaveCount(1);
  await panel.getByRole("button", { name: "Offensive Transition, Positive, 1" }).click();
  const drilldown = panel.getByRole("region", { name: "Matrix drilldown" });
  await expect(drilldown).toContainText("100%");
  await panel.getByRole("button", { name: "Build analysis report" }).click();
  const report = page.locator("[data-video-analysis-report-summary] .video-analysis-report-kpis");
  await expect(report.locator("strong")).toHaveText(["1", "2", "0:00:15", "100%", "0%"]);
});

test("Clip Library analysis keeps quick search and clip preview under Clips", async ({ page }, testInfo) => {
  await openIntelligence(page);
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  const panel = page.locator("[data-video-analysis-intelligence]");
  await panel.getByRole("button", { name: "Clips", exact: true }).click();
  const results = panel.getByRole("region", { name: "Clip results" });
  const query = panel.getByRole("searchbox", { name: "Search clips" });
  await expect(panel.getByRole("button", { name: "Clips", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("region", { name: "Clip matrix" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Refresh clips" })).toBeVisible();
  await expect(results.getByRole("listitem")).toHaveCount(4);

  await panel.getByRole("group", { name: "Quick searches" }).getByRole("button", { name: "High Press" }).click();
  await expect(query).toHaveValue("High Press");
  await expect(results.getByRole("status")).toHaveText("2 clips");
  await expect(results.getByRole("listitem").first()).toContainText("0:00:12");
  await expect(results.getByRole("listitem").last()).toContainText("Development");
  await expect(panel.getByRole("region", { name: "Clip matrix" })).toHaveCount(0);
  await panel.screenshot({ path: testInfo.outputPath("clip-intelligence-simple-desktop.png") });
  await page.setViewportSize({ width: 320, height: 780 });
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(results.getByRole("button", { name: /^Open High Press at 0:00:12/ })).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("clip-intelligence-simple-mobile.png") });

  await query.fill("unknownopponent");
  await query.press("Enter");
  await expect(results.getByText("No matching clips")).toBeVisible();
  await expect(results.getByRole("button", { name: "Select results" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Clear search" }).click();
  await expect(query).toHaveValue("");
  await expect(results.getByRole("listitem")).toHaveCount(4);

  await query.fill("Positive High Press");
  await panel.getByRole("button", { name: "Search", exact: true }).click();
  await expect(results.getByRole("status")).toHaveText("1 clip");
  await results.getByRole("button", { name: /^Open High Press at 0:00:12/ }).click();
  await expect(page.getByRole("region", { name: "Clip organizer" })).toContainText("1 selected");
  const preview = page.getByRole("dialog", { name: "Clip preview" });
  await expect(preview).toContainText("0:00:12 - 0:00:27");
  await preview.getByRole("button", { name: "Close clip preview" }).click();
});

test("Clip Intelligence distinguishes a team load failure from an empty team result", async ({ page }) => {
  await openIntelligence(page);
  await page.evaluate(() => {
    const fixtureFetch = window.fetch;
    let attempts = 0;
    window.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (url.searchParams.get("action") !== "analysis-facts") return fixtureFetch(input, options);
      return Promise.resolve(++attempts === 1
        ? Response.json({ error: "synthetic failure" }, { status: 503 })
        : Response.json({ facts: [], hasMore: false }));
    };
  });
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  const panel = page.locator("[data-video-analysis-intelligence]");
  const results = panel.getByRole("region", { name: "Clip results" });
  await expect(panel.getByText("Team clips are unavailable. Showing clips from Clip Library.")).toBeVisible();
  await panel.getByRole("button", { name: "Clips", exact: true }).click();
  await expect(results.getByRole("status")).toHaveText("4 clips");
  await panel.getByRole("button", { name: "High Press", exact: true }).click();
  await expect(results.getByText("No matching clips")).toBeVisible();
  await expect(results.getByRole("status")).toHaveText("0 clips");
  await expect(panel.getByText(/Team clips are unavailable/)).toHaveCount(0);
});

test("analysis opens matching situations directly and compares two searches without matrix setup", async ({ page }, testInfo) => {
  await openIntelligence(page);
  const analysis = page.getByRole("button", { name: "Analysis", exact: true });
  await analysis.click();
  const panel = page.getByRole("region", { name: "Analysis views", exact: true });
  const overview = panel.getByRole("button", { name: "Overview", exact: true });
  await expect(overview).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Advanced analysis" })).toHaveCount(0);
  await expect(panel.getByRole("region", { name: "Clip results" })).toHaveCount(0);
  await expect(panel.getByRole("status")).toContainText("4 situations");
  await expect(panel.getByRole("region", { name: "Clip matrix" })).toHaveCount(0);
  await expect(panel.getByText(/Use search as group/)).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Save search" })).toHaveCount(0);
  const subPhase = panel.getByRole("button", { name: "Sub-phase", exact: true });
  const phase = panel.getByRole("button", { name: "Phase", exact: true });
  await expect(subPhase).toHaveAttribute("aria-pressed", "true");
  await expect(phase).toHaveAttribute("aria-pressed", "false");
  await page.screenshot({ path: testInfo.outputPath("analysis-overview.png") });
  await panel.getByRole("button", { name: "High Press, 2 situations, view clips" }).click();
  await expect(page.getByRole("region", { name: "Analysis results" })).toContainText("High Press");
  await expect(page.getByRole("region", { name: "Clip organizer" })).toContainText("2 selected");
  await expect(page.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await expect(page.locator('[data-clip-library-open-clip="clip-build-positive"]')).toHaveCount(0);
  await analysis.click();
  await expect(subPhase).toHaveAttribute("aria-pressed", "true");
  await phase.click();
  await expect(phase).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("button", { name: "Out of Possession, 2 situations, view clips" })).toBeVisible();
  await page.getByRole("button", { name: "Back to clips" }).click();
  await analysis.click();
  await expect(subPhase).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("button", { name: "High Press, 2 situations, view clips" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await panel.getByRole("button", { name: "Player", exact: true }).click();
  await expect(panel.getByRole("button", { name: "KS, 2 situations, view clips" })).toBeVisible();
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("analysis-mobile.png"), fullPage: true });
  await panel.getByRole("button", { name: "Compare searches" }).click();
  await panel.getByRole("searchbox", { name: "First search" }).fill("High Press");
  await panel.getByRole("searchbox", { name: "Second search" }).fill("Build Up");
  await panel.getByRole("button", { name: "Compare", exact: true }).click();
  const comparison = panel.getByRole("region", { name: "Cohort comparison" });
  await expect(comparison).toContainText("High Press");
  await expect(comparison).toContainText("Build Up");
  await panel.getByRole("button", { name: "Clear searches" }).click();
  await expect(comparison).toHaveCount(0);
  await expect(panel.getByRole("searchbox", { name: "First search" })).toHaveValue("");
  await page.getByRole("button", { name: "Back to clips" }).click();
  await analysis.click();
  await expect(overview).toHaveAttribute("aria-pressed", "true");
  await expect(subPhase).toHaveAttribute("aria-pressed", "true");
});

test("Advanced analysis in Clip Library preserves saved searches, matrix selection, comparison and reports", async ({ page }, testInfo) => {
  await openIntelligence(page);
  const nav = page.getByRole("navigation", { name: "Analysis Room sections" });
  const libraryTab = nav.getByRole("button", { name: "Clip Library", exact: true });
  const simplePanel = page.locator("[data-video-analysis-intelligence]");
  const library = page.getByRole("region", { name: "Clip library", exact: true });
  const panel = library.getByRole("region", { name: "Team analysis", exact: true });
  const overview = panel.getByRole("button", { name: "Overview", exact: true });
  const clips = panel.getByRole("button", { name: "Clips", exact: true });
  await expect(nav.getByRole("button")).toHaveText(["Overview", "FS Player", "Playlists", "Clip Library"]);
  await expect(libraryTab).toHaveAttribute("aria-current", "page");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Saved analysis" })).toHaveCount(0);
  await library.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(simplePanel).toBeVisible();
  await expect(libraryTab).toHaveAttribute("aria-current", "page");
  await expect(library.getByRole("searchbox")).toHaveCount(1);
  await expect(overview).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Custom table" }).click();
  await expect(panel).toContainText("Phase x Outcome");

  const query = panel.getByRole("searchbox", { name: "Search analysis clips", exact: true });
  await panel.getByRole("button", { name: "Saved analysis" }).click();
  await expect(query).toHaveValue("Positive High Press");
  await expect(panel.locator(".video-analysis-matrix-cell.has-value")).toHaveText(["1"]);
  await query.fill("Visa positiv hög press med KS");
  await query.press("Enter");
  await expect(panel.locator(".video-analysis-intelligence-chips")).toContainText("High Press");
  await expect(panel.locator(".video-analysis-intelligence-chips")).toContainText("Positive");
  await expect(library.locator(".video-analysis-clip-library-groups")).toHaveCount(0);
  await panel.getByRole("button", { name: "Save search", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__videoAnalysisRequests.find(request => request.action === "save-search")?.body.search.search.intelligence?.queryText))
    .toBe("Visa positiv hög press med KS");
  await clips.click();
  await expect(panel.getByRole("region", { name: "Clip matrix" })).toHaveCount(0);
  await expect(simplePanel.getByRole("searchbox", { name: "Search clips" })).toHaveValue("Visa positiv hög press med KS");
  await expect(simplePanel.locator(".video-analysis-intelligence-status")).toHaveText("1 clip");
  await panel.getByRole("button", { name: "Custom table" }).click();
  await expect(query).toHaveValue("Visa positiv hög press med KS");

  await page.locator('[data-video-analysis-matrix-config="rowAxis"]').selectOption("subPhase");
  await page.locator('[data-video-analysis-matrix-config="metric"]').selectOption("duration");
  await expect(panel.locator(".video-analysis-matrix__row")).toContainText("High Press");
  await expect(panel.locator(".video-analysis-intelligence-drilldown")).toContainText("100%");
  await panel.locator(".video-analysis-matrix-cell.has-value").click();
  await panel.getByRole("button", { name: "View selected clips" }).click();
  await expect(libraryTab).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Analysis results" })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Clip organizer" })).toContainText("1 selected");
  await expect(page.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await page.locator('[data-clip-library-open-clip="clip-high-positive"]').click();
  const review = page.locator('dialog[data-video-analysis-clip-editor="clip-high-positive"]');
  await expect(review.locator("[data-clip-review-range]")).toHaveText("0:00:12 – 0:00:27");
  await review.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Back to search" }).click();
  await expect(page.getByRole("searchbox", { name: "Search clips", exact: true })).toBeVisible();
  await library.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(overview).toHaveAttribute("aria-pressed", "true");
  await expect(query).toHaveValue("Visa positiv hög press med KS");
  await query.fill("Jämför hög press med build up");
  await panel.getByRole("button", { name: "Search", exact: true }).click();
  await expect(panel.locator(".video-analysis-intelligence-comparison")).toBeVisible();
  await expect(panel.getByRole("searchbox", { name: "First search" })).toHaveValue("hög press");
  await expect(panel.locator(".video-analysis-intelligence-comparison")).toContainText("High Press");
  await expect(panel.locator(".video-analysis-intelligence-comparison")).toContainText("Build Up");
  await page.screenshot({ path: testInfo.outputPath("clip-intelligence-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(panel.getByRole("button", { name: "Build analysis report" })).toBeVisible();
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await panel.getByRole("button", { name: "Custom table" }).click();
  await expect(panel.getByRole("region", { name: "Clip matrix" })).toHaveCSS("overflow-x", "auto");
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await panel.getByRole("button", { name: "Compare searches" }).click();
  await clips.click();
  await expect(simplePanel.getByRole("region", { name: "Cohort comparison" })).toHaveCount(0);
  await simplePanel.getByRole("button", { name: "Select results", exact: true }).click();
  await expect(page.locator('[data-clip-library-open-clip="clip-build-positive"]')).toBeVisible();
  await library.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(overview).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Compare searches" }).click();
  await expect(panel.getByRole("region", { name: "Cohort comparison" })).toBeVisible();

  await page.locator('[data-video-analysis-intelligence-action="report"]').click();
  await expect(page.locator("[data-video-analysis-report-summary]")).toBeVisible();
  await expect(page.locator("[data-video-analysis-report-summary]")).toContainText("Analysis report");
  await expect(page.locator("[data-video-analysis-report-summary]")).toContainText("High Press");
  await expect(page.locator("[data-video-analysis-report-print]")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.locator("#analysisRoomWorkspace").evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  await page.locator("[data-video-analysis-report-summary]").screenshot({ path: testInfo.outputPath("analysis-report-mobile.png") });
});
