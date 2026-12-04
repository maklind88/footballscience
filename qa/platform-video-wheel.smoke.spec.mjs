import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";

let mediaDirectory;
let videoBase64;

test.beforeAll(() => {
  mediaDirectory = mkdtempSync(path.join(os.tmpdir(), "fs-video-wheel-"));
  const file = path.join(mediaDirectory, "training.mp4");
  execFileSync(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=128x72:rate=10",
    "-t", "12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file,
  ]);
  videoBase64 = readFileSync(file).toString("base64");
});

test.afterAll(() => {
  if (mediaDirectory) rmSync(mediaDirectory, { recursive: true, force: true });
});

async function boot(page, baseURL) {
  const { origin } = new URL(baseURL);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && !document.querySelector("#hubShell").hidden);
  await page.evaluate(() => document.querySelector(
    "#dashboardModalRoot:not([hidden]) :is([data-dashboard-news-dismiss], [data-dashboard-tutorial-never], [data-dashboard-modal-close])",
  )?.click());
}

async function mountVideoFixture(page, container, markup) {
  await page.locator(container).evaluate(async (root, { markup, videoBase64 }) => {
    const fixture = document.createElement("div");
    fixture.innerHTML = markup;
    root.append(fixture);
    fixture.querySelector("dialog")?.showModal();
    const source = URL.createObjectURL(new Blob([
      Uint8Array.from(atob(videoBase64), (character) => character.charCodeAt(0)),
    ], { type: "video/mp4" }));
    await Promise.all([...fixture.querySelectorAll("video")].map(async (video) => {
      const metadata = new Promise((resolve, reject) => {
        video.addEventListener("loadedmetadata", resolve, { once: true });
        video.addEventListener("error", () => reject(new Error("Synthetic video could not be decoded")), { once: true });
      });
      video.src = source;
      await metadata;
      video.currentTime = 5;
    }));
  }, { markup, videoBase64 });
}

function currentTime(video) {
  return video.evaluate((element) => element.currentTime);
}

function dispatchWheel(target, { handled = false, ...options } = {}) {
  return target.evaluate((element, { handled, options }) => {
    const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 30, ...options });
    if (handled) element.addEventListener("wheel", (event) => event.preventDefault(), { once: true });
    element.dispatchEvent(wheel);
    return wheel.defaultPrevented;
  }, { handled, options });
}

test("the staff shell seeks native video in both directions inside a bounded clip dialog", async ({ page, baseURL }) => {
  await boot(page, baseURL);
  await mountVideoFixture(page, "body", `
    <dialog aria-label="Synthetic clip dialog">
      <h2>Clip heading outside the player</h2>
      <video controls preload="auto" data-idp-clip-preview-video data-start-ms="4000" data-end-ms="6000"></video>
    </dialog>
  `);
  const dialog = page.getByRole("dialog", { name: "Synthetic clip dialog" });
  const video = dialog.locator("video");
  const heading = dialog.getByRole("heading", { name: "Clip heading outside the player" });
  await expect(video).toBeVisible();
  const initialTime = await currentTime(video);
  await video.hover();
  await page.mouse.wheel(30, 0);
  await expect.poll(() => currentTime(video)).toBeGreaterThan(initialTime);
  const forwardTime = await currentTime(video);
  expect(await dispatchWheel(heading, { deltaX: -30 })).toBe(true);
  await expect.poll(() => currentTime(video)).toBeLessThan(forwardTime);

  await video.evaluate((element) => { element.currentTime = 5.9; });
  expect(await dispatchWheel(video, { deltaX: 500 })).toBe(true);
  const upperTime = await currentTime(video);
  expect(upperTime).toBeGreaterThan(5.9);
  expect(upperTime).toBeLessThan(6);
  await video.evaluate((element) => { element.currentTime = 4.01; });
  expect(await dispatchWheel(video, { deltaX: -500 })).toBe(true);
  expect(await currentTime(video)).toBeCloseTo(4, 3);
  expect(await video.evaluate((element) => element.paused)).toBe(true);
});

test("video seeking ignores vertical, pinch, prehandled and ineligible wheel input", async ({ page, baseURL }) => {
  await boot(page, baseURL);
  await mountVideoFixture(page, "body", `
    <video id="qa-video-primary" controls preload="auto"></video>
    <video id="qa-video-hidden" hidden controls preload="auto"></video>
    <video id="qa-video-secondary" data-video-analysis-media-secondary="angle" controls preload="auto"></video>
    <video id="qa-video-camera" data-dashboard-chat-camera-preview controls preload="auto"></video>
  `);
  await mountVideoFixture(page, '[data-workspace-view="idp"]', `
    <video id="qa-video-inactive" controls preload="auto"></video>
  `);

  const video = page.locator("#qa-video-primary");
  const initialTime = await currentTime(video);
  expect(await dispatchWheel(video, { deltaX: 2, deltaY: 40 })).toBe(false);
  expect(await dispatchWheel(video, { ctrlKey: true })).toBe(false);
  expect(await dispatchWheel(video, { handled: true })).toBe(true);
  expect(await currentTime(video)).toBe(initialTime);

  for (const name of ["inactive", "hidden", "secondary", "camera"]) {
    const otherVideo = page.locator(`#qa-video-${name}`);
    const otherTime = await currentTime(otherVideo);
    await dispatchWheel(otherVideo);
    expect(await currentTime(otherVideo), `${name} video should not seek`).toBe(otherTime);
    expect(await currentTime(video), `the ${name} element should not seek the primary video`).toBe(initialTime);
  }
});
