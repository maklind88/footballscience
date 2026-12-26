import { test, expect } from "@playwright/test";

async function setup(page, admin = true, sameLibrary = false) {
  await page.addInitScript(({ admin, sameLibrary }) => {
    if (admin) window.__videoAnalysisSmokeUser = {
      id: "manager", role: "admin", clubId: "club-ncc", teamId: "team-ncc-first", status: "active",
    };
    const matchId = "829a87bc-9a8d-4205-966e-fccaa83b6231";
    const clip = { id: "example-clip", matchId, videoId: "example-video", startMs: 1000, endMs: 3000 };
    window.__videoAnalysisSmokeClips = [clip];
    window.__videoAnalysisSmokeTimelines = [{ id: "demo", matchId, revision: 1, title: "Timeline",
      rows: [{ id: "list", label: "Team clips", kind: "manual", clipIds: [clip.id],
        query: { source: "fs-player-playlist", playlistKey: "key" } }] }];
    window.__videoAnalysisInitialState = { view: "library", canEdit: true, match: { id: matchId }, video: { id: clip.videoId } };
    const staff = [
      { id: "a", name: "Alex Lind", role: "coach", hasAccess: false },
      { id: "b", name: "Sam Berg", role: "analyst", hasAccess: true },
      ...Array.from({ length: 7 }, (_, i) => ({ id: "c" + i, name: "Long name with multiple family names " + i, role: "coach", hasAccess: false })),
    ];
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      if (action === "playlist-staff") return Response.json({ staff });
      if (action === "playlist-inbox") return Response.json({ shares: [{
        reference: sameLibrary ? "timeline:demo:key" : "timeline:other:saved",
        reviewId: "shared", title: "Defending", clipCount: 1, sharedBy: "Sam Berg",
      }] });
      if (action === "playlist-review" && url.searchParams.get("id") === "shared") {
        return Response.json({ title: "Defending", clips: [{ ...clip, matchId: "other-match", videoId: "other-video",
          videoTitle: "Review.mp4", videoSourceIdentifier: "local-video-" + "a".repeat(40) }] });
      }
      if (action === "share-playlist") {
        const data = JSON.parse(options.body);
        return data.includeOwnPrivate
          ? Response.json({ shared: data.recipientIds.length })
          : Response.json({ reason: "Include your private clips?" }, { status: 412 });
      }
    };
  }, { admin, sameLibrary });
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=analysis-room");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
}

const button = (root, name) => root.getByRole("button", { name, exact: true });
for (const width of [1470, 360]) test("share a list, not the library, at " + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 763 });
  await setup(page);
  await expect(button(page, "Library access")).toHaveCount(0);
  await button(page, "Playlists").click();
  await button(page, "Share Team clips").click();
  const share = page.getByRole("dialog", { name: "Share playlist" });
  await expect(button(share, "Library access")).toHaveCount(0);
  const coach = share.getByRole("checkbox", { name: /Alex/ });
  await coach.check();
  await button(share, "Share with 1").click();
  await expect(share.getByText("Include your private clips?")).toBeVisible();
  await page.screenshot({ path: info.outputPath("staff-confirmation.png") });
  expect(await share.evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector("form").scrollWidth <= el.querySelector("form").clientWidth)).toBe(true);
  await coach.uncheck();
  await share.getByRole("checkbox", { name: /Sam/ }).check();
  await button(share, "Share with 1").click();
  await button(share, "Include my private clips").click();
  await expect(share.getByText("Shared with Sam Berg.")).toBeVisible();
  const requests = await page.evaluate(() => window.__videoAnalysisRequests);
  expect(requests.filter(r => r.action === "share-playlist").map(r => [r.body.recipientIds, !!r.body.includeOwnPrivate]))
    .toEqual([[["a"], false], [["b"], false], [["b"], true]]);
  expect(requests.some(r => r.action === "fs-player-library")).toBe(false);
});

test("staff can play a received list without importing the sender's library", async ({ page }) => {
  await setup(page, false);
  await button(page, "Playlists").click();
  await button(page, "Shared with me (1)").click();
  await expect(page.getByText("Shared by Sam Berg")).toBeVisible();
  await expect(page.locator("[data-playlist-delete], [data-playlist-share]")).toHaveCount(0);
  await button(page, "Play Defending").click();
  const review = page.getByRole("dialog", { name: "Defending" });
  await expect(review).toBeVisible();
  await expect(review.getByText("Review.mp4", { exact: true })).toBeVisible();
  await expect(button(review, "Present")).toBeVisible();
  await expect(review.locator("[data-playlist-save], [data-playlist-copy], [data-clip-share-player]")).toHaveCount(0);
  await expect(button(review, "Edit clip")).toHaveCount(0);
  await button(review, "Close").click();
  await expect(button(page, "Play Defending")).toBeVisible();
});

test("receiving a review leaves the existing original in All playlists", async ({ page }) => {
  await setup(page, true, true);
  await button(page, "Playlists").click();
  await expect(button(page, "Shared with me (1)")).toBeVisible();
  await expect(button(page, "Share Team clips")).toBeVisible();
  await expect(page.locator("[data-playlist-library-item]").filter({ hasText: "Shared by Sam Berg" })).toHaveCount(1);
  await expect(button(page, "Play Defending")).toHaveCount(0);
  await button(page, "Shared with me (1)").click();
  await expect(button(page, "Play Defending")).toBeVisible();
  await expect(page.locator("[data-playlist-delete], [data-playlist-share]")).toHaveCount(0);
});

test("ordinary staff have no admin control", async ({ page }) => {
  await setup(page, false);
  await expect(page.locator("[data-library-access]")).toHaveCount(0);
  await button(page, "Playlists").click();
  await button(page, "Share Team clips").click();
  await expect(page.getByRole("dialog", { name: "Share playlist" })).toBeVisible();
  await expect(page.locator("[data-library-access]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.some(row => row.action === "fs-player-library"))).toBe(false);
});
