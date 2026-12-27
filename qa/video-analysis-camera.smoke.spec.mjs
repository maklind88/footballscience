import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { localVideoIdentifierForFile } from "../src/modules/video-analysis/services/localVideoBridgeService.js";
import path from "node:path";
import os from "node:os";
import ffmpegPath from "ffmpeg-static";

let mediaDirectory, cameraFiles;
const videoSelector = "[data-video-analysis-video]";
const camera = page => page.getByRole("button", { name: "Cameras and media", exact: true });
const panel = page => page.getByRole("dialog", { name: "Cameras and media", exact: true });
const angle = (page, id) => panel(page).locator(`[data-video-analysis-media-action="select-angle"][data-video-analysis-media-angle="${id}"]`);

test.beforeAll(() => {
  mediaDirectory = mkdtempSync(path.join(os.tmpdir(), "fs-camera-qa-"));
  cameraFiles = ["Broadcast", "Tactical"].map(name => {
    const file = path.join(mediaDirectory, `${name}.mp4`);
    execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15",
      "-vf", name === "Tactical" ? "hue=h=90" : "null", "-t", "16", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", file]);
    return file;
  });
});
test.afterAll(() => { if (mediaDirectory) rmSync(mediaDirectory, { recursive: true, force: true }); });

async function open(page, four = false, missingPrimary = "") {
  await page.addInitScript(({ base64, four, missingPrimary }) => {
    const reference = (name, index) => ({
      objectUrl: URL.createObjectURL(new Blob([Uint8Array.from(atob(base64[index]), char => char.charCodeAt(0))], { type: "video/mp4" })),
      displayName: name, localVideoIdentifier: name, durationMs: 16000,
      playbackCompatibility: { status: "supported", canPlay: true },
    });
    const angles = [{ id: "primary", label: "Broadcast", role: "primary", primary: true, localVideoIdentifier: "Broadcast" },
      { id: "unavailable", label: "Not connected", role: "bench" },
      { id: "tactical", label: "Tactical", role: "tactical", syncOffsetMs: 2000, driftPpm: 200, durationMs: 16000 }];
    const angleRefs = { tactical: reference("Tactical", 1) };
    if (four) {
      angles.push({ id: "wide", label: "Wide", durationMs: 16000 },
        { id: "goal", label: "Goal", syncOffsetMs: -5000, durationMs: 16000 });
      angleRefs.wide = reference("Wide", 0);
      angleRefs.goal = reference("Goal", 1);
    }
    window.__videoAnalysisSmokeMediaAngles = angles;
    window.__videoAnalysisInitialState = {
      view: "workspace", status: "ready", activeAnalysisRoomTab: "fs-player",
      match: { id: "camera-match", title: "Camera test" },
      video: { id: "camera-video", match_id: "camera-match", duration_ms: 16000 },
      source: { id: "primary", video_id: "camera-video", match_id: "camera-match", local_video_identifier: "Broadcast" },
      videoRef: reference("Broadcast", 0),
      mediaProduction: { loadedMatchId: "camera-match", primaryAngleId: "primary", activeAngleId: "primary", angles,
        angleRefs, viewMode: "single" },
    };
    if (missingPrimary) {
      Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
      angles[0].localVideoIdentifier = missingPrimary;
      const state = window.__videoAnalysisInitialState;
      state.source.local_video_identifier = missingPrimary;
      state.videoRef = null;
      state.localFileStatus = "linked-unavailable";
      state.mediaProduction.activeAngleId = "tactical";
    }
  }, { base64: cameraFiles.map(file => readFileSync(file).toString("base64")), four, missingPrimary });
  await page.goto("/qa/video-analysis-browser-smoke.html?camera-popup=1");
  await expect.poll(() => page.locator(videoSelector).evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
  await page.locator(videoSelector).evaluate(el => { el.pause(); el.currentTime = 4; });
  await expect.poll(() => page.locator(videoSelector).evaluate(el => el.seeking)).toBe(false);
}

async function decodedFrame(media) {
  await expect.poll(() => media.evaluate(el => el instanceof HTMLImageElement
    ? el.complete && el.naturalWidth > 0
    : !el.seeking && el.readyState >= 2)).toBe(true);
  return media.evaluate(async el => {
    if (el instanceof HTMLImageElement) await el.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 18;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(el, 0, 0, 32, 18);
    return [...ctx.getImageData(0, 0, 32, 18).data];
  });
}

async function chooseFile(page, button, file) {
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  await picker.setFiles(file);
}

test("link a primary video from the popup, reject the same file, then add and compare another recording", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
    window.__videoAnalysisInitialState = { view: "workspace", activeAnalysisRoomTab: "fs-player" };
    window.__videoAnalysisSmokeDistinctMediaSources = true;
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?camera-link=1");
  const video = page.locator(videoSelector);
  await camera(page).click();
  await expect(panel(page).getByRole("status")).toHaveText("No video connected");
  await expect(panel(page).getByText("Main camera")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Add camera" })).toHaveCount(0);
  await panel(page).screenshot({ path: testInfo.outputPath("camera-empty-mobile.png") });
  await chooseFile(page, panel(page).getByRole("button", { name: "Link video Primary angle" }), cameraFiles[0]);
  await expect(video).toBeVisible();
  const label = page.locator(".video-analysis-media-primary-feed > span");
  await expect(page.locator(".video-analysis-player__bar h2")).toHaveText("Match (31 May 2026)");
  await expect(label).toHaveCount(0);
  await expect.poll(() => video.evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(el => { el.pause(); el.currentTime = 4; });
  const primaryFrame = await decodedFrame(video);
  await camera(page).click();
  await expect(panel(page).getByRole("group", { name: "Camera layout" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Sync cameras" })).toHaveCount(0);
  await expect(panel(page).getByRole("status")).toHaveText("1 of 1 connected");
  const add = panel(page).getByRole("button", { name: "Add camera" });
  await chooseFile(page, add, cameraFiles[0]);
  await expect(panel(page).getByRole("alert")).toContainText("This file is already linked");
  await expect(panel(page).getByRole("status")).toHaveText("1 of 1 connected");
  const sourceWrites = () => page.evaluate(() => window.__videoAnalysisRequests.filter(entry => entry.action === "create-local-video-source").length);
  expect(await sourceWrites()).toBe(1);
  await chooseFile(page, add, cameraFiles[1]);
  await expect(panel(page).getByRole("status")).toHaveText("2 of 2 connected");
  await expect(panel(page).locator(".video-analysis-media-angle.is-active")).toContainText("Tactical");
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeCloseTo(4, 1);
  const tacticalFrame = await decodedFrame(video);
  expect(tacticalFrame.filter((value, index) => Math.abs(value - primaryFrame[index]) > 30).length).toBeGreaterThan(300);
  expect(await sourceWrites()).toBe(2);
  await expect(panel(page).getByRole("button", { name: "Multi", exact: true })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Split", exact: true }).click();
  const secondary = page.locator("[data-video-analysis-media-secondary]");
  await expect(secondary).toHaveCount(1);
  await expect(label).toHaveText("Main camera");
  await expect(page.locator(".video-analysis-player__bar h2")).toHaveText("Match (31 May 2026)");
  await expect.poll(() => secondary.evaluate(el => el.currentTime)).toBeCloseTo(4, 1);
  await expect(panel(page).getByLabel("Offset (s)")).toBeHidden();
  await panel(page).getByRole("button", { name: "Angle settings" }).click();
  await expect(panel(page).getByLabel("Offset (s)")).toBeVisible();
  expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel(page).screenshot({ path: testInfo.outputPath("camera-two-mobile.png") });
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(entry => /save-clip|archive-clip|save-tag/.test(entry.action)))).toEqual([]);
  expect(errors).toEqual([]);
});

test("reconnect the main file while another camera is in use without replacing the source", async ({ page }) => {
  const stat = statSync(cameraFiles[0]);
  const id = await localVideoIdentifierForFile({ name: "Broadcast.mp4", size: stat.size, lastModified: Math.floor(stat.mtimeMs), type: "video/mp4" });
  await open(page, false, id);
  const reconnect = panel(page).getByRole("button", { name: "Reconnect Broadcast" });
  await camera(page).click();
  await chooseFile(page, reconnect, cameraFiles[1]);
  await expect(page.getByText("This file does not match the linked video.")).toBeVisible();
  await camera(page).click();
  await chooseFile(page, reconnect, cameraFiles[0]);
  await camera(page).click();
  await expect(angle(page, "primary")).toBeEnabled();
  await expect(angle(page, "tactical")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => (window.__videoAnalysisRequests || []).filter(r => r.action === "create-local-video-source"))).toEqual([]);
});

test("camera panel opens sync, skips missing frames and shares the player's layouts", async ({ page }, info) => {
  await open(page, true);
  await camera(page).click();
  const popup = panel(page);
  await expect(popup).toContainText("Frames at 0:00:04");
  await expect(angle(page, "goal")).toContainText("Outside recording");
  await expect(angle(page, "goal")).toBeDisabled();
  await expect(angle(page, "goal").locator("img")).toHaveCount(0);
  await expect(angle(page, "unavailable").locator("img")).toHaveCount(0);
  await expect(popup.locator("[data-camera-frame]:visible")).toHaveCount(3);
  await expect(popup.getByRole("button", { name: "Sync cameras" })).toBeInViewport();
  await popup.getByRole("button", { name: "Multi", exact: true }).click();
  await expect(page.locator("[data-video-analysis-media-secondary]")).toHaveCount(3);
  await expect(popup.getByRole("button", { name: "Multi", exact: true })).toHaveAttribute("aria-pressed", "true");
  await popup.screenshot({ path: info.outputPath("camera-four.png") });
  await popup.getByRole("button", { name: "Sync cameras" }).click();
  await expect(popup).toBeHidden();
  const dialog = page.getByRole("dialog", { name:"Camera sync" });
  await dialog.getByRole("button", { name:"Add one second to camera 2" }).click();
  const second = dialog.locator("video").nth(1);
  await expect.poll(() => second.evaluate(el => el.currentTime)).toBeCloseTo(7, 1);
  expect(new Set(await decodedFrame(second)).size).toBeGreaterThan(10);
  await dialog.getByText("Apply sync").click();
  await page.locator(".fs-layouts").getByText("Split").click();
  await page.getByLabel("Second camera").selectOption("wide");
  await page.locator('[data-video-analysis-media-secondary="wide"] + button').click();
  await expect(page.locator('[data-video-analysis-media-secondary="primary"]')).toHaveCount(1);
});

test("match two decoded frames, save drift and reopen without changing any tags", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.getByTitle("Camera sync").click();
  const dialog = page.getByRole("dialog", { name:"Camera sync" });
  const clock = dialog.getByRole("slider");
  const seek = ms => clock.evaluate((el,t) => {
    el.value = t;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, ms);
  const other = dialog.locator("article").nth(1);
  await seek(1000);
  await other.locator("[data-mark]").click();
  await dialog.getByText("Apply sync").click();
  await expect(dialog.getByRole("alert")).toContainText("second point");
  await seek(12000);
  await other.locator("[data-fine='40']").click();
  await other.locator("[data-mark]").click();
  await expect(other.getByRole("status").last()).toContainText("Drift");
  expect(await dialog.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByText("Apply sync").click();
  await expect(dialog).toHaveCount(0);
  await page.getByTitle("Camera sync").click();
  await expect(other.getByRole("status").last()).toContainText("Drift");
  await seek(1000);
  await expect.poll(() => other.locator("video").evaluate(el => el.currentTime)).toBeCloseTo(3, 2);
  await seek(12000);
  await expect.poll(() => other.locator("video").evaluate(el => el.currentTime)).toBeCloseTo(14.042, 2);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => (window.__videoAnalysisRequests || []).filter(r => /save-clip|archive-clip|save-tag/.test(r.action)))).toEqual([]);
});

test("four views share the clock and record the chosen angle on a tag", async ({ page }, info) => {
  await open(page, true);
  const layouts = page.locator(".fs-layouts");
  await layouts.getByText("Split").click();
  const feeds = page.locator("[data-video-analysis-media-secondary]");
  await expect(feeds).toHaveCount(1);
  await layouts.getByText("Multi").click();
  await expect(feeds).toHaveCount(3);
  await expect(page.locator(".is-out-of-range")).toContainText("Goal");
  await expect.poll(() => feeds.first().evaluate(v => v.currentTime)).toBeCloseTo(6, 1);
  await page.locator(".video-analysis-media-secondary-feed button").getByText("Tactical").click();
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Tactical");
  await expect.poll(() => page.locator(videoSelector).evaluate(v => v.currentTime)).toBeCloseTo(6, 1);
  await page.locator('[data-video-analysis-player-tag="p1"]').click();
  const clip = await page.evaluate(() => window.__videoAnalysisRequests.find(entry => entry.action === "save-clip").body.clip);
  expect(clip.metadata.cameraAngleId).toBe("tactical");
  expect(clip.startMs).toBeCloseTo(4000, -1);
  for (const id of ["primary", "wide"]) {
    const feed = page.locator('[data-video-analysis-media-secondary="' + id + '"]');
    await expect.poll(() => feed.evaluate(v => v.currentTime)).toBeCloseTo(4, 1);
    expect((await decodedFrame(feed)).filter(v => v > 40).length).toBeGreaterThan(650);
  }
  await page.screenshot({ path: info.outputPath("multi.png") });
  await layouts.getByText("Single").click();
  await expect(feeds).toHaveCount(0);
});

test("camera popup and shortcut preserve paused match time with offset and drift", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await open(page);
  await camera(page).click();
  await expect(angle(page, "unavailable")).toBeDisabled();
  const preview = angle(page, "tactical").locator("img");
  await expect(preview).toHaveAttribute("data-camera-frame", "6001");
  await expect(preview).toBeVisible();
  const snapshot = await decodedFrame(preview);
  await angle(page, "tactical").click();
  const video = page.locator(videoSelector);
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeCloseTo(6.001, 1);
  await expect(video).toHaveJSProperty("paused", true);
  const actual = await decodedFrame(video);
  const error = actual.reduce((sum, value, i) => sum + Math.abs(value - snapshot[i]), 0) / actual.length;
  expect(error).toBeLessThan(14);
  await expect(angle(page, "tactical")).toHaveAttribute("aria-pressed", "true");
  await expect(angle(page, "tactical")).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("camera-selection.png") });
  await video.evaluate(el => { el.currentTime = 9.001; });
  await expect.poll(() => video.evaluate(el => el.seeking)).toBe(false);
  await panel(page).getByTitle("Refresh frames at current time").click();
  await expect(preview).toHaveAttribute("data-camera-frame", "9001");
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(camera(page)).toBeFocused();
  await page.keyboard.press("Alt+Shift+KeyC");
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Broadcast");
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeCloseTo(7, 1);
  await expect(video).toHaveJSProperty("paused", true);
  expect(errors).toEqual([]);
});

test("a missed first paint does not become a cached black camera preview", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    // An offscreen video can report seeked before it supplies pixels to drawImage.
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (source instanceof HTMLVideoElement && !source.isConnected && source.currentTime > 5) {
        CanvasRenderingContext2D.prototype.drawImage = draw;
        window.__missedCameraFrame = true;
        return;
      }
      return draw.call(this, source, ...args);
    };
  });
  await camera(page).click();
  const preview = angle(page, "tactical").locator("img");
  await expect(preview).toBeVisible();
  expect(await page.evaluate(() => window.__missedCameraFrame)).toBe(true);
  expect(new Set(await decodedFrame(preview)).size).toBeGreaterThan(10);
});

test("camera shortcut keeps actual video playing and skips missing cameras", async ({ page }) => {
  await open(page);
  const video = page.locator(videoSelector);
  await video.evaluate(el => { el.muted = true; return el.play(); });
  await camera(page).focus();
  const before = await video.evaluate(el => el.currentTime);
  await page.keyboard.press("Alt+KeyC");
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Tactical");
  await expect.poll(() => video.evaluate(el => el.readyState >= 2 && !el.paused && el.currentTime > 6)).toBe(true);
  const after = await video.evaluate(el => el.currentTime);
  expect(after - 2).toBeGreaterThanOrEqual(before - .1);
  expect(after - 2).toBeLessThan(before + 2);
  await video.evaluate(el => el.pause());
  const pixels = await video.evaluate(el => {
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 18;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(el, 0, 0, 32, 18);
    return [...ctx.getImageData(0, 0, 32, 18).data].filter((v, i) => i % 4 !== 3 && v > 40).length;
  });
  expect(pixels).toBeGreaterThan(300);
  await expect(panel(page)).toBeHidden();
});

test("camera popup owns keyboard focus without triggering tags and reopens to angles", async ({ page }) => {
  await open(page);
  await camera(page).click();
  await panel(page).getByRole("button", { name: "Angle settings" }).click();
  const name = panel(page).getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Camera draft");
  await name.press("Alt+KeyC");
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Broadcast");
  await expect(name).toHaveValue("Camera draft");
  await name.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement.closest("dialog[open]")))).toBe(true);
  await page.locator('[data-video-analysis-media-panel="proxy"]').click();
  await page.keyboard.press("Escape");
  await camera(page).click();
  await expect(angle(page, "primary")).toBeVisible();
  const requests = await page.evaluate(() => window.__videoAnalysisRequests || []);
  expect(requests.filter(request => /save-clip|archive-clip/.test(request.action))).toEqual([]);
});
