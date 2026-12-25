import { expect, test } from "@playwright/test";

const id = n => `829a87bc-9a8d-4205-966e-fccaa83b623${n}`;
const playlist = n => ({
  id: id(n), label: "Selected clips", kind: "manual", clipIds: [id(1), id(2)], sortOrder: n,
  query: { source: "fs-player-playlist", playlistKey: `key-${n}` },
});
const timeline = {
  id: id(3), matchId: id(4), title: "NCC - Denver", revision: 5, settings: { zoom: 2 },
  rows: [playlist(5), playlist(6), { ...playlist(7), locked: true },
    { id: id(8), kind: "player", label: "Player", clipIds: [id(1)], sortOrder: 8 }],
};
const presentation = { id: id(9), title: "Team review", metadata: { clipCount: 2 } };
const writes = page => page.evaluate(() => window.__videoAnalysisRequests.filter(item => item.body?.action));
const row = (page, n) => page.locator(`[data-playlist-library-item$="${id(n)}"]`);
const confirm = page => page.locator("[data-platform-confirm-ok]");

async function open(page, options = {}) {
  await page.addInitScript(({ timeline, presentation, options }) => {
    window.__videoAnalysisSmokeTimelines = [options.last ? { ...timeline, rows: timeline.rows.slice(0, 1) } : timeline];
    window.__videoAnalysisSmokePresentations = [presentation];
    window.__videoAnalysisInitialState = { view: "workspace", activeAnalysisRoomTab: "presentation",
      canEdit: !options.readOnly, match: { id: timeline.matchId }, video: { id: timeline.id },
      presentation: { mode: "overview", presentations: [presentation] } };
    if (options.draft) window.__videoAnalysisInitialState.presentation.current = {
      title: "Unsaved", sections: [{ id: "one", items: [{ clipId: "clip" }] }],
    };
    window.__videoAnalysisSmokeRequest = (url, request) => {
      const action = url.searchParams.get("action");
      if (action === "archive-presentation") {
        if (options.fail) return Response.json({ presentation: null });
        window.__videoAnalysisSmokePresentations = [];
        return Response.json({ presentation: { id: JSON.parse(request.body).id, status: "archived" } });
      }
      if (action === "save-timeline" && options.conflict) {
        return Response.json({ error: "revision conflict" }, { status: 409 });
      }
    };
  }, { timeline, presentation, options });
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=analysis-room");
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(options.last ? 2 : options.draft ? 5 : 4);
}

for (const width of [1180, 360]) test(`delete only the confirmed playlist, not its namesake or original clips at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 763 });
  await open(page);
  const remove = row(page, 6).getByRole("button", { name: "Delete playlist: Selected clips" });
  await expect(remove).toBeEnabled();
  const play = row(page, 6).getByRole("button", { name: "Play Selected clips" });
  const share = row(page, 6).getByRole("button", { name: "Share Selected clips" });
  await row(page, 6).locator(".video-analysis-playlist-library__title").focus();
  for (const action of [play, share, remove]) {
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
  }
  expect((await play.boundingBox()).x).toBeLessThan((await share.boundingBox()).x);
  expect((await share.boundingBox()).x).toBeLessThan((await remove.boundingBox()).x);
  await expect(row(page, 7).locator("[data-playlist-delete]")).toHaveCount(0);
  expect(await row(page, 6).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`library-${width}.png`) });
  await remove.click();
  await expect(page.getByText('Delete "Selected clips"?', { exact: true })).toBeVisible();
  await expect(page.getByText(/Original clips and tags/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm(page)).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
  await remove.click();
  await expect(confirm(page)).toBeVisible();
  await expect(page.locator(".platform-confirm-layer")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: info.outputPath(`confirm-${width}.png`) });
  await confirm(page).click();
  await expect(row(page, 6)).toHaveCount(0);
  await expect(row(page, 5)).toBeVisible();
  await expect(page.getByText("3 playlists", { exact: true })).toBeVisible();
  const requests = await writes(page);
  expect(requests.map(request => request.action)).toEqual(["save-timeline"]);
  const saved = requests[0].body.timeline;
  expect(saved).toMatchObject({ id: timeline.id, matchId: timeline.matchId, revision: 5, settings: timeline.settings });
  expect(saved.rows.map(item => [item.id, item.clipIds])).toEqual(timeline.rows.filter(item => item.id !== id(6)).map(item => [item.id, item.clipIds]));
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(row(page, 6)).toHaveCount(0);
});

test("a presentation archives by id only after confirmation and keeps timeline playlists", async ({ page }) => {
  await open(page);
  const remove = row(page, 9).locator("[data-playlist-delete]");
  await remove.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm(page)).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
  await remove.click();
  await confirm(page).click();
  await expect(row(page, 9)).toHaveCount(0);
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(3);
  expect((await writes(page)).map(item => item.body)).toEqual([{ action: "archive-presentation", id: presentation.id }]);
});

test("read-only staff cannot remove playlists", async ({ page }) => {
  await open(page, { readOnly: true });
  await expect(page.locator("[data-playlist-delete]")).toHaveCount(0);
});

test("removing the last playlist row preserves the empty match timeline", async ({ page }) => {
  await open(page, { last: true });
  await row(page, 5).locator("[data-playlist-delete]").click();
  await confirm(page).click();
  await expect(row(page, 5)).toHaveCount(0);
  await expect(row(page, 9)).toBeVisible();
  expect((await writes(page)).map(item => item.body.timeline)).toMatchObject([
    { id: timeline.id, matchId: timeline.matchId, rows: [] },
  ]);
});

test("discarding a draft does not write to any saved playlist", async ({ page }) => {
  await open(page, { draft: true });
  await page.getByRole("button", { name: "Discard draft: Unsaved" }).click();
  await confirm(page).click();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(4);
  await expect(row(page, 9)).toBeVisible();
  expect(await writes(page)).toEqual([]);
});

for (const n of [6, 9]) test(`a conflicting or unverified request keeps playlist ${n} visible`, async ({ page }) => {
  await open(page, { conflict: true, fail: true });
  await row(page, n).locator("[data-playlist-delete]").click();
  await confirm(page).click();
  await expect(page.locator(".video-analysis-playlist-library [role=alert]")).toBeVisible();
  await expect(row(page, n)).toBeVisible();
  expect(await writes(page)).toHaveLength(1);
});
