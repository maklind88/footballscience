import { expect, test } from "@playwright/test";
import { basename } from "node:path";
import { registeredMp4Source } from "./helpers/video-analysis-media.mjs";

const pagePath = "/qa/video-analysis-browser-smoke.html?session-source=1";
const seattleFile = process.env.FS_PLAYER_SEATTLE_SOURCE;
const trainingFile = process.env.FS_PLAYER_TRAINING_SOURCE;
const makeDay = (id, title, match_date, event_type, file, clip_count) => ({
  id, title, match_date, event_type, clip_count, video_count: 1,
  latest_video: { id: `${id}-video`, match_id: id, title: file ? basename(file) : `${id}.mp4` },
  latest_source: {
    id: `${id}-source`, match_id: id, video_id: `${id}-video`,
    display_name: file ? basename(file) : `${id}.mp4`,
    local_video_identifier: file ? registeredMp4Source(file) : `${id}-file`,
  },
});
const seattle = makeDay("match-seattle", "NCC - Seattle Reign", "2026-07-04", "match", seattleFile, 38);
const training = makeDay("training-session", "MD-2 Training", "2026-09-16", "training", trainingFile, 0);
const seattleHeading = "NCC - Seattle Reign (4 July 2026)";
const trainingHeading = "Training (16 September 2026)";
const originals = Array.from({ length: 38 }, (_, index) => ({
  id: `clip-${index}`, match_id: seattle.id, video_id: seattle.latest_video.id,
  start_ms: (index + 1) * 12000, end_ms: (index + 1) * 12000 + 15000,
  sub_phase: index < 3 ? "High Press" : "Build Up", phase: "Out of Possession", outcome: "Neutral",
}));
const timeline = page => page.locator("[data-video-analysis-timeline-module]");
const header = page => page.locator(".video-analysis-player h2");
const tagCount = (page, count) => expect(timeline(page)).toHaveAttribute("data-video-analysis-timeline-clip-count", String(count));
async function openDay(page, day) {
  await page.getByRole("searchbox", { name: "Search day, video, match, team or date" }).fill(day.match_date);
  const results = page.getByRole("region", { name: "Search results" });
  await results.locator(`[data-video-analysis-open-library-item="match:${day.id}"]`).click();
}
const overview = page => page.getByRole("button", { name: "Overview", exact: true }).click();

async function setup(page, { disconnect = false } = {}) {
  await page.addInitScript(({ days, originals, disconnect }) => {
    const original = structuredClone(days[0]);
    const markDisconnected = () => Object.assign(days[0], {
      latest_video: null, latest_source: null, video_count: 0, disconnected_video_ids: [original.latest_video.id],
    });
    if (disconnect) {
      if (sessionStorage.getItem("smoke-video-disconnected")) markDisconnected();
      let attempts = 0;
      window.__videoAnalysisSmokeRequest = (url, options) => {
        const action = url.searchParams.get("action");
        if (action === "disconnect-video-link") {
          if (++attempts === 1) return Response.json({ ok: false, reason: "Could not disconnect the video." }, { status: 503 });
          markDisconnected();
          sessionStorage.setItem("smoke-video-disconnected", "1");
          return Response.json({ ok: true });
        }
        if (action === "create-local-video-source") {
          const input = JSON.parse(options.body);
          const video = { id: "replacement-video", match_id: original.id, title: input.displayName, local_video_identifier: input.localVideoIdentifier };
          const source = { id: "replacement-source", match_id: original.id, video_id: video.id, display_name: video.title };
          Object.assign(days[0], { latest_video: video, latest_source: source, video_count: 1 });
          return Response.json({ match: days[0], video, source });
        }
        return null;
      };
    }
    window.__videoAnalysisSmokeMatches = days;
    window.__videoAnalysisSmokeClips = originals;
    window.__videoAnalysisSmokeMediaAngles = [{
      id: original.latest_source.id,
      matchId: original.id,
      videoId: original.latest_video.id,
      label: original.latest_source.display_name,
      role: "primary",
      primary: true,
    }];
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
  }, { days: [seattle, training], originals, disconnect });
  await page.goto(pagePath);
}

test("FS Player uses the linked fixture order and date even while the local file needs reconnecting", async ({ page }) => {
  await page.addInitScript(() => {
    window.__videoAnalysisInitialState = {
      view: "workspace", activeAnalysisRoomTab: "fs-player", status: "ready", localFileStatus: "linked-unavailable",
      match: { id: "away", title: "NCC - Portland", match_date: "2026-10-24", metadata: { scheduleEventId: "portland" } },
      video: { id: "video", match_id: "away", title: "Portland Angle 1.mp4" },
      library: { scheduleCandidates: [
        { scheduleEventId: "portland", eventType: "match", title: "Portland - NCC", matchDate: "2026-10-23" },
      ] },
    };
  });
  await page.goto(pagePath);
  await expect(page.getByRole("button", { name: "Reconnect local file", exact: true })).toBeVisible();
  await expect(header(page)).toHaveText("Portland - NCC (23 October 2026)");
});

test("Settings disconnects the selected link without deleting tags and accepts a replacement after reload", async ({ page }) => {
  await setup(page, { disconnect: true });
  await openDay(page, seattle);
  await tagCount(page, 38);
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const dialog = page.getByRole("dialog", { name: "Disconnect video?" });
  const askToDisconnect = async () => {
    await settings.click();
    await page.getByRole("menuitem", { name: "Disconnect video" }).click();
    await expect(dialog).toContainText(seattle.latest_video.title);
  };
  const requests = () => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "disconnect-video-link"));
  await askToDisconnect();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await requests()).toEqual([]);
  await expect(header(page)).toHaveText(seattleHeading);

  await askToDisconnect();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByText("Could not disconnect the video.", { exact: true })).toBeVisible();
  await expect(header(page)).toHaveText(seattleHeading);
  await askToDisconnect();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByRole("button", { name: "Load local match video" })).toBeVisible();
  await expect(header(page)).toHaveText(seattleHeading);
  await tagCount(page, 38);
  expect((await requests()).at(-1).body).toEqual({
    action: "disconnect-video-link", matchId: seattle.id, videoId: seattle.latest_video.id,
  });

  await page.reload();
  await openDay(page, seattle);
  await expect(page.getByRole("button", { name: "Load local match video" })).toBeVisible();
  await page.getByRole("button", { name: "Cameras and media", exact: true }).click();
  const cameras = page.getByRole("dialog", { name: "Cameras and media", exact: true });
  await expect(cameras).toBeVisible();
  await expect(cameras).not.toContainText(seattle.latest_video.title);
  await page.keyboard.press("Escape");
  await tagCount(page, 38);
  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "correct-seattle.mp4", mimeType: "video/mp4",
    buffer: Buffer.from("ftypisommp42moovtrakmdiahdlrstsdavc1"),
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await expect(header(page)).toHaveText(seattleHeading);
  const writes = await page.evaluate(() => window.__videoAnalysisRequests.filter(r => /^(create-local-video-source|save-tag|save-clip|save-presentation|save-timeline|archive-)/.test(r.action)));
  expect(writes.map(r => r.action)).toEqual(["create-local-video-source"]);
  expect(writes[0].body).toMatchObject({ matchId: seattle.id, displayName: "correct-seattle.mp4" });
  await overview(page);
  await openDay(page, training);
  await expect(header(page)).toHaveText(trainingHeading);
});

test("first opening Seattle loads tags without waiting for a local file handle", async ({ page }) => {
  await setup(page);
  // Model a browser with a pending local handle request, not an API failure.
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, ...args) => name === "football-science-video-handles" ? {} : open(name, ...args);
  });
  await openDay(page, seattle);
  await expect(header(page)).toHaveText(seattleHeading);
  await tagCount(page, 38);
  await expect(timeline(page).getByRole("button", { name: "High Press (3)", exact: true })).toBeVisible();
});

test("a previous session's delayed clips and cameras cannot replace the newly selected session", async ({ page }) => {
  await setup(page);
  await page.evaluate(matchId => {
    const hold = new Promise(resolve => { window.releaseSeattleClips = resolve; });
    window.__videoAnalysisSmokeRequest = async url => {
      if (url.searchParams.get("action") !== "clips" || url.searchParams.get("matchId") !== matchId) return;
      window.seattleClipsRequested = true;
      await hold;
    };
  }, seattle.id);
  await openDay(page, seattle);
  await expect.poll(() => page.evaluate(() => window.seattleClipsRequested)).toBe(true);
  await expect(page.getByRole("combobox", { name: "Timeline view" })).toBeDisabled();
  await expect(page.getByRole("option", { name: "Loading tags..." })).toBeAttached();
  await page.getByRole("button", { name: "Cameras and media", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Cameras and media", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await overview(page);
  await openDay(page, training);
  await expect(header(page)).toHaveText(trainingHeading);
  await tagCount(page, 0);
  await page.evaluate(async () => {
    window.releaseSeattleClips();
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  await tagCount(page, 0);
  await expect.poll(() => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "clips").length)).toBeGreaterThanOrEqual(2);
  // The library starts across all videos. Its current-video filter must still target training.
  await page.getByRole("button", { name: "Clip Library", exact: true }).click();
  const library = page.getByRole("region", { name: "Clip library", exact: true });
  const source = library.getByRole("combobox", { name: "Search source" });
  await expect(source).toHaveValue("all");
  await expect(library.locator("[data-video-analysis-clip]")).toHaveCount(originals.length);
  await source.selectOption("current");
  await expect(library.getByRole("heading", { name: "No clips found", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "FS Player", exact: true }).click();
  await expect(header(page)).toHaveText(trainingHeading);
  await tagCount(page, 0);
});

test("reload and reconnect each real file without rewriting any registered metadata", async ({ page, context }) => {
  test.skip(!seattleFile || !trainingFile, "Provide the July 4 Seattle and September 16 training recordings.");
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, route => route.abort());
  await setup(page);
  for (const [day, file, wrongFile] of [[seattle, seattleFile, trainingFile], [training, trainingFile, seattleFile]]) {
    await openDay(page, day);
    await tagCount(page, day.clip_count);
    await expect(header(page)).toHaveText(day === seattle ? seattleHeading : trainingHeading);
    if (day === seattle) {
      const wrongChoice = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Reconnect local file", exact: true }).click();
      await (await wrongChoice).setFiles(wrongFile);
      await expect(page.getByText("This file does not match the linked video.", { exact: true })).toBeVisible();
      await expect(page.locator("[data-video-analysis-video]")).toHaveCount(0);
    }
    const choice = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Reconnect local file", exact: true }).click();
    await (await choice).setFiles(file);
    const video = page.locator("[data-video-analysis-video]");
    await expect(video).toHaveCount(1);
    await expect.poll(() => video.evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
    const duration = await video.evaluate(el => el.duration);
    expect(duration).toBeGreaterThan(30);
    if (day === seattle) expect(duration).toBeCloseTo(7167.23, 0);
    await tagCount(page, day.clip_count);
    expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => /^(create-local-video-source|save-|archive-)/.test(r.action)))).toEqual([]);
    await page.reload();
    await openDay(page, day);
    await expect(header(page)).toHaveText(day === seattle ? seattleHeading : trainingHeading);
    await tagCount(page, day.clip_count);
    if (day === seattle) await overview(page);
  }
});
