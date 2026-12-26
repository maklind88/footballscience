import { expect, test } from "@playwright/test";
import {
  buildVideoLibraryItems, filterVideoLibraryItems, mergeScheduleCandidates, normalizeContextScheduleCandidates,
} from "../src/modules/video-analysis/services/videoLibraryService.js";

test("Overview search excludes non-football schedule entries without hiding existing recordings or calendar days", () => {
  const events = ["meeting", "off", "travel", "recovery", "other", "match", "training"].map((type, i) => ({
    id: type, type, title: type, date: "2026-07-0" + (i + 1),
  }));
  const schedule = normalizeContextScheduleCandidates({ getScheduleState: () => ({ events }) });
  const recording = { id: "film", schedule_event_id: "meeting", latest_video: { id: "video" }, event_type: "training" };
  const library = { matches: [recording], scheduleCandidates: mergeScheduleCandidates(schedule) };
  const calendar = buildVideoLibraryItems({ library });
  expect(calendar).toHaveLength(events.length);
  const results = filterVideoLibraryItems(calendar, {}, "2026-07-07");
  expect(results.map(row => row.key)).toEqual(["match:film", "schedule:training", "schedule:match"]);
  expect(filterVideoLibraryItems(calendar, { type: "training" })).toHaveLength(2);
});

async function openSearch(page) {
  await page.clock.setFixedTime(new Date("2026-07-15T12:00:00Z"));
  await page.addInitScript(() => {
    window.__videoAnalysisSmokeMatches = [
      ...Array.from({ length: 50 }, (_, i) => ({
        id: "plan-" + i, title: "Preseason " + (i + 1), event_type: "training",
        match_date: new Date(Date.UTC(2027, 0, i + 1)).toISOString().slice(0, 10),
      })),
      { id: "match", title: "Angle 1.mp4", event_type: "match", match_date: "2026-05-31",
        schedule_event_id: "schedule-match-1", latest_video: { id: "angel", title: "Wide angle" } },
      { id: "session", title: "Rondo", event_type: "training", match_date: "2026-07-02",
        latest_source: { id: "session-source", display_name: "Coach.mp4" }, clip_count: 2 },
      { id: "older", title: "Team video", event_type: "training", match_date: "2026-07-12",
        latest_video: { id: "training" } },
      { id: "work", title: "Tagged", event_type: "training", clip_count: 1 },
      { id: "today", title: "Recovery", event_type: "training", match_date: "2026-07-15" },
      { id: "next", title: "NCC - Angel City", event_type: "match", match_date: "2026-07-16" },
    ];
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1");
  const query = page.getByRole("searchbox", { name: "Search day, video, match, team or date" });
  await query.click();
  const results = page.getByRole("region", { name: "Search results" });
  await expect(results.getByRole("status")).toHaveText("24 of 57 results");
  return { results, query, rows: results.locator(".video-analysis-library-row__main") };
}

test("Overview search puts recordings and saved work before the nearest schedule days", async ({ page }) => {
  const { rows, results, query } = await openSearch(page);
  const keys = () => rows.evaluateAll(buttons => buttons.map(b => b.dataset.videoAnalysisOpenLibraryItem));
  expect((await keys()).slice(0, 6)).toEqual([
    "match:older", "match:session", "match:match", "match:work", "match:today", "match:next",
  ]);
  await query.fill("Angel City");
  expect(await keys()).toEqual(["match:match", "match:next"]);
  await expect(rows.first()).toContainText("Angel City away");
  await query.fill("angel needs video");
  await expect(rows).toHaveAttribute("data-video-analysis-open-library-item", "match:next");
  for (const term of ["maj Angel 2026", "match 31 May", "wide city", "2026-05-31"]) {
    await query.fill(term);
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute("data-video-analysis-open-library-item", "match:match");
  }
  for (const term of ["träning 2 juli", "July 02", "2/7", "02/07/2026", "Coach.mp4"]) {
    await query.fill(term);
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute("data-video-analysis-open-library-item", "match:session");
  }
  await query.fill("idag");
  await expect(rows).toContainText("Recovery");
  await query.fill("video");
  await expect(rows).toHaveCount(3);
  await results.getByRole("combobox", { name: "Filter by type" }).selectOption("match");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Angle 1.mp4");
});

test("Overview search can reach all results and resets the page for a new search", async ({ page }) => {
  const { rows, query, results } = await openSearch(page);
  const more = results.getByRole("button", { name: "Show more" });
  await rows.nth(23).press("ArrowDown");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(48);
  await expect(rows.nth(24)).toBeFocused();
  await more.click();
  await expect(rows).toHaveCount(57);
  await expect(more).toHaveCount(0);
  await query.fill("preseason");
  await expect(results.getByRole("status")).toHaveText("24 of 50 results");
  await expect(rows.first()).toBeInViewport();
  await expect(rows.first()).toContainText("Preseason 1");
  await query.fill("preseason 50");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Preseason 50");
});
