import { test, expect } from "@playwright/test";
import { readSavedPlaylist } from "../src/modules/video-analysis/services/savedPlaylistSource.js";
import { playlistDeliverySources, playlistDeliveryBatch } from "../src/modules/video-analysis/services/playlistDeliveryService.js";

const key = n => `829a87bc-9a8d-4205-966e-fccaa83b623${n}`;
const clip = { id: key(1), matchId: key(2), videoId: key(3), startMs: 1000, endMs: 3000 };
const clips = [clip, { ...clip, id: key(4), startMs: 4000, endMs: 6000 }];
const players = [{ id: "p1", name: "Test Player", eligibleForUnit: true }, { id: "p2", name: "Other Player", eligibleForUnit: true }];
const timeline = { id: key(5), matchId: clip.matchId, revision: 1, title: "Match timeline",
  rows: [1, 2].map(n => ({ id: `row-${n}`, label: "Selected clips", kind: "manual", clipIds: clips.map(c => c.id).reverse(),
    query: { source: "fs-player-playlist", playlistKey: `key-${n}` } })) };

async function setup(page, canEdit = true) {
  await page.addInitScript(({ clips, timeline, players, canEdit }) => {
    window.__videoAnalysisSmokeTimelines = [timeline];
    window.__videoAnalysisSmokeClips = clips.map(c => ({ ...c, video_source_identifier: "local-source", video_title: "Seattle.mp4" }));
    window.__videoAnalysisInitialState = { view: "workspace", activeAnalysisRoomTab: "presentation", canEdit, players,
      match: { id: timeline.matchId }, video: { id: clips[0].videoId }, presentation: { mode: "overview" } };
  }, { clips, timeline, players, canEdit });
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=analysis-room&_build=old");
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play Selected clips", exact: true })).toHaveCount(2);
}

for (const width of [1470, 320]) test(`private staff link and disconnected player sharing at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 763 });
  await setup(page);
  const share = page.getByRole("button", { name: "Share Selected clips" }).last();
  await share.click();
  const dialog = page.getByRole("dialog", { name: "Share playlist" });
  const url = new URL(await dialog.getByLabel("Staff playlist link").inputValue());
  expect([...url.searchParams]).toEqual([["workspace", "analysis-room"], ["playlist", `timeline:${timeline.id}:key-2`]]);
  await page.screenshot({ path: info.outputPath(`share-staff-${width}.png`) });
  await dialog.getByText("Players", { exact: true }).click();
  await expect(dialog.getByText("Reconnect: Seattle.mp4")).toBeVisible();
  await dialog.getByRole("checkbox").first().check();
  await expect(dialog.getByText("Review", { exact: true })).toBeDisabled();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector("form").scrollWidth <= el.querySelector("form").clientWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath(`share-players-${width}.png`) });
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(item => /save|reserve|complete/.test(item.action) && !/search/.test(item.action)))).toEqual([]);
  await page.goto(url.href);
  await expect(page.getByRole("heading", { name: "Shared playlist" })).toBeVisible();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(1);
  await expect(page.locator("[data-playlist-library-item]")).toHaveAttribute("data-playlist-library-item", /row-2$/);
  await page.getByText("All playlists", { exact: true }).click();
  await expect(page.locator("[data-playlist-share]")).not.toHaveCount(1);
  expect(page.url()).not.toContain("playlist=");
  url.searchParams.set("playlist", "timeline:another-team:hidden");
  await page.goto(url.href);
  await expect(page.getByText("This playlist is unavailable for this team.")).toBeVisible();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(0);
});

test("read-only staff cannot send lists", async ({ page }) => {
  await setup(page, false);
  await expect(page.locator("[data-playlist-share]")).toHaveCount(0);
});

test("saved presentations keep their order and any retimed item blocks the entire delivery", async () => {
  const presentation = { id: key(6), title: "Team", sections: [{ id: "one", items: [...clips].reverse().map(clip => ({ clip, clipId: clip.id })) }] };
  const run = { presentations: { get: async () => ({ presentation }) }, clips: { list: async () => ({ clips }) } };
  const { items } = await readSavedPlaylist(run, { presentation });
  expect(items.map(item => item.clip.id)).toEqual([key(4), key(1)]);
  expect(playlistDeliverySources(items, players).size).toBe(1);
  items[1].edits.startMs = 500;
  expect(() => playlistDeliverySources(items, players)).toThrow(/Clip 2 has custom timing/);
  run.clips.list = async () => ({ clips: [clip] });
  await expect(readSavedPlaylist(run, { presentation })).rejects.toThrow(/unavailable/);
});

test("retry reuses the incomplete reservation and skips confirmed clips", async () => {
  const calls = [];
  const batch = playlistDeliveryBatch(clips.map(clip => ({ clip })), { canSend: () => true }, async ({ clip, attempt }) => {
    calls.push(clip.id);
    if (calls.length === 2) { attempt.current = "reserved"; throw new Error("offline"); }
    if (calls.length === 3) expect(attempt.current).toBe("reserved");
  });
  await expect(batch.send()).rejects.toThrow("offline");
  expect(batch.confirmed).toBe(1);
  await batch.send();
  expect(batch.confirmed).toBe(2);
  expect(calls).toEqual([clip.id, key(4), key(4)]);
});

test("a pause stops after the current clip, resuming checks permission again", async () => {
  let permitted = true;
  const sent = [];
  const batch = playlistDeliveryBatch(clips.map(clip => ({ clip })), { canSend: () => permitted }, async ({ clip }) => {
    sent.push(clip.id);
    batch.pause();
  });
  await batch.send();
  expect(batch.confirmed).toBe(1);
  permitted = false;
  await expect(batch.send()).rejects.toThrow(/access/);
  expect(sent).toEqual([key(1)]);
  permitted = true;
  await batch.send();
  expect(sent).toEqual([key(1), key(4)]);
});

test("confirmed sharing renders both clips in saved order for only the chosen player", async ({ page }) => {
  const deliveries = [];
  await page.route("**/__playlist", route => route.fulfill({ contentType: "text/html",
    body: '<link rel="stylesheet" href="/src/modules/video-analysis/video-analysis.css"><button data-playlist-share>Share</button>' }));
  await page.route("**/api/video-analysis?*", route => {
    const request = route.request().postDataJSON();
    if (request.action === "save-export-manifest") return route.fulfill({ json: { exportManifest: { id: key(7) } } });
    if (request.action === "reserve-portable-media") {
      deliveries.push(request.portableMedia);
      return route.fulfill({ json: { asset: { id: key(8), status: "uploading" }, upload: { assetId: key(8) } } });
    }
    expect(request.action).toBe("complete-portable-media");
    return route.fulfill({ json: { asset: {
      id: key(8), clipId: deliveries.at(-1).clipId, status: "ready", visibility: "targets", targetCount: 1,
      manifest: { delivery: "player-clip", shareMode: "unit" },
    } } });
  });
  await page.route("**/__bridge/**", route => {
    const responses = {
      session: { sessionToken: "mock", expiresAt: "2099-01-01T00:00:00Z" },
      capabilities: { capabilities: ["render-export", "publish-export"] },
      "jobs/render-export": { statusUrl: "/__bridge/render" },
      render: { job: { status: "succeeded", result: { artifactId: "test", fileName: "clip.mp4", sizeBytes: 500, sha256: "a".repeat(64) } } },
      "jobs/publish-export": { statusUrl: "/__bridge/publish" }, publish: { job: { status: "succeeded" } },
    };
    return route.fulfill({ json: responses[route.request().url().split("/__bridge/")[1]] });
  });
  await page.goto("/__playlist");
  await page.evaluate(async ({ clips, players, timeline, sourceId }) => {
    const { openPlaylistShare } = await import("/src/modules/video-analysis/controllers/playlistShareController.js");
    const { createMediaProductionRepository } = await import("/src/modules/video-analysis/repositories/mediaProductionRepository.js");
    const { localVideoIdentifierForFile } = await import("/src/modules/video-analysis/services/localVideoBridgeService.js");
    window.FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL = location.origin + "/__bridge";
    const trigger = document.querySelector("button");
    trigger.dataset.playlistShare = `timeline:${timeline.id}:row-1`;
    const file = new File(["test"], "source.mp4", { type: "video/mp4" });
    const identifier = await localVideoIdentifierForFile(file);
    const { matchId, videoId } = clips[0];
    const state = { canEdit: true, players, playlistLibrary: { timelines: [timeline] },
      match: { id: matchId }, video: { id: videoId, local_video_identifier: identifier },
      videoRef: { file, localVideoIdentifier: identifier, objectUrl: URL.createObjectURL(file), durationMs: 10000 },
      source: { id: sourceId, matchId, videoId, localVideoIdentifier: identifier } };
    const run = { store: { getState: () => state }, context: { win: window }, mediaProduction: createMediaProductionRepository(),
      timelineWorkspaceRuntime: { repository: { list: async () => ({ timelines: [timeline] }) } },
      clips: { list: async () => ({ clips: clips.map(c => ({ ...c, videoSourceIdentifier: identifier })) }) } };
    openPlaylistShare(run, trigger, () => true);
  }, { clips, players, timeline, sourceId: key(6) });
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Players", { exact: true }).click();
  await dialog.getByRole("checkbox", { name: "Test Player" }).check();
  await dialog.locator("textarea").fill("One message");
  await dialog.getByText("Review", { exact: true }).click();
  await expect(dialog.locator(".fs-clip-names")).toHaveText("Test Player");
  await expect(dialog.locator(".fs-share-order li").first()).toContainText("0:00:04");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByText("Review", { exact: true }).click();
  expect(deliveries).toHaveLength(0);
  await dialog.getByText("Send clips").click();
  await expect(dialog.getByRole("status")).toHaveText("Shared 2 of 2 clips.");
  expect(deliveries.map(item => item.clipId)).toEqual([key(4), key(1)]);
  expect(deliveries.map(item => item.title)).toEqual(["1/2 · Selected clips", "2/2 · Selected clips"]);
  for (const item of deliveries) {
    expect(item.coachMessage).toBe("One message");
    expect(item.shareTargets).toEqual([{ targetType: "player", targetId: "p1", accessLevel: "view" }]);
  }
});
