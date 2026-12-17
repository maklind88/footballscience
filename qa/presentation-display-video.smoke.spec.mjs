import { expect, test } from "@playwright/test";

async function videoHarness(page) {
  await page.route("**/display-video-harness", route => route.fulfill({
    contentType: "text/html", body: '<!doctype html><section><video controls></video><video controls></video></section>',
  }));
  await page.goto("/display-video-harness");
  await page.evaluate(async () => {
    window.syncVideo = await import("/src/modules/presentation-mode/presentation-display-video.mjs");
    window.bus = new BroadcastChannel("presentation-video-check");
  });
}

async function recordClip(page) {
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const frames = [];
    recorder.ondataavailable = e => frames.push(e.data);
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    const pen = canvas.getContext("2d");
    recorder.start();
    const timer = setInterval(() => {
      pen.fillStyle = "#132938";
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.fillStyle = "#ffffff";
      pen.fillText(String(performance.now()), 5, 30);
    }, 80);
    await new Promise(resolve => setTimeout(resolve, 3000));
    clearInterval(timer);
    recorder.stop();
    await done;
    stream.getTracks().forEach(track => track.stop());
    return URL.createObjectURL(new Blob(frames, { type: "video/webm" }));
  });
}

test("Coach controls synchronize two clips across independent windows with only one audio source", async ({ page, context }) => {
  await videoHarness(page);
  const url = await recordClip(page);
  const audience = await context.newPage();
  const errors = [];
  audience.on("pageerror", e => errors.push(e.message));
  await videoHarness(audience);
  await audience.evaluate(() => {
    window.viewer = syncVideo.bindAudienceVideo(document.querySelector("section"));
    bus.onmessage = ({ data }) => {
      window.received = data;
      viewer.apply(data);
    };
  });
  await page.evaluate(async src => {
    for (const video of document.querySelectorAll("video")) {
      video.src = src;
      await new Promise(resolve => { video.onloadedmetadata = resolve; });
    }
    const clip = document.querySelectorAll("video")[1];
    clip.currentTime = .6;
    clip.playbackRate = .5;
    window.coach = syncVideo.bindDisplayVideo(document.querySelector("section"), state => bus.postMessage(state));
  }, url);

  // Receive a seek before metadata, then load the coach's blob URL in the second window.
  await expect.poll(() => audience.evaluate(() => window.received?.videos[1].time)).toBeCloseTo(.6);
  const packet = await audience.evaluate(() => window.received);
  expect(Object.keys(packet).sort()).toEqual(["at", "videos"]);
  expect(Object.keys(packet.videos[1]).sort()).toEqual(["playing", "rate", "time"]);
  await audience.evaluate(src => {
    for (const video of document.querySelectorAll("video")) video.src = src;
  }, url);
  const clip = audience.locator("video").nth(1);
  await expect.poll(() => clip.evaluate(v => v.currentTime)).toBeCloseTo(.6);
  await expect(clip).toHaveJSProperty("playbackRate", .5);
  await expect(clip).toHaveJSProperty("controls", false);
  await expect(clip).toHaveJSProperty("muted", true);
  const source = page.locator("video").nth(1);
  await expect(source).toHaveJSProperty("muted", false);
  await source.evaluate(v => v.play());
  await expect.poll(() => clip.evaluate(v => !v.paused && v.currentTime > .7)).toBe(true);
  await expect(audience.locator("video").first()).toHaveJSProperty("paused", true);
  const pausedAt = await source.evaluate(v => { v.pause(); return v.currentTime; });
  await expect(clip).toHaveJSProperty("paused", true);
  await expect.poll(() => clip.evaluate(v => v.currentTime)).toBeCloseTo(pausedAt);

  // A viewer that has drifted away from the coach catches up on refresh.
  await clip.evaluate(v => { v.currentTime = 0; });
  await page.evaluate(() => coach.refresh());
  await expect.poll(() => clip.evaluate(v => v.currentTime)).toBeCloseTo(pausedAt);
  await page.evaluate(() => coach.stop());
  await source.evaluate(v => { v.currentTime = .2; });
  await page.evaluate(() => coach.refresh());
  await audience.evaluate(() => viewer.stop());
  await expect(clip).toHaveJSProperty("paused", true);
  expect(errors).toEqual([]);
});

test("Playback interruption and slide changes never resume a detached audience video", async ({ page }) => {
  await videoHarness(page);
  const result = await page.evaluate(async () => {
    const slide = document.createElement("section");
    const video = document.createElement("video");
    slide.append(video);
    let calls = 0;
    Object.defineProperties(video, {
      readyState: { value: 4 }, duration: { value: 20 }, currentTime: { value: 1, writable: true },
      play: { value: () => { calls++; return Promise.reject(new DOMException("interrupted", "AbortError")); } },
    });
    const viewer = syncVideo.bindAudienceVideo(slide);
    const payload = { at: Date.now() - 300, videos: [{ time: 3, rate: 1, playing: true }] };
    viewer.apply(payload);
    const aligned = video.currentTime;
    viewer.stop();
    viewer.apply(payload);
    video.dispatchEvent(new Event("loadedmetadata"));
    await Promise.resolve();
    return { aligned, calls };
  });
  expect(result.aligned).toBeGreaterThanOrEqual(3.29);
  expect(result.calls).toBe(1);
});

test("A local video slide plays inside the actual audience viewer and stops at slide change", async ({ page }) => {
  await videoHarness(page);
  const url = await recordClip(page);
  await page.addStyleTag({ url: "/presentation-mode.css" });
  await page.evaluate(async src => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    const file = new File([await (await fetch(src)).blob()], "Test.webm", { type: "video/webm" });
    document.body.replaceChildren();
    const date = "2026-12-17";
    const deck = {
      infoSlides: [{ id: "clip", title: "Pressing", layout: "video", mediaKind: "video",
        mediaName: file.name, mediaId: "sample", mediaLocal: true }],
      slideOrder: ["cover", "clip", "overview"],
    };
    localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: deck } }));
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "qa",
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      localMediaStore: { resolve: async () => ({ status: "ready", file }) },
    });
    controller.bindInteractions();
    controller.open(date, "team");
  }, url);
  await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator('[data-mode="display"]').click();
  const audience = await created;
  await expect(audience.locator(".presentation-slide-cover")).toBeVisible();
  await page.locator("[data-presentation-next]").click();
  const source = page.locator(".presentation-slide video");
  const mirror = audience.locator(".presentation-slide video");
  await expect(mirror).toHaveJSProperty("muted", true);
  await expect(mirror).toHaveJSProperty("controls", false);
  await source.evaluate(v => v.play());
  await expect.poll(() => mirror.evaluate(v => !v.paused && v.currentTime > .1)).toBe(true);
  await source.evaluate(v => { v.pause(); v.currentTime = 1.25; });
  await expect.poll(() => mirror.evaluate(v => v.paused && v.currentTime)).toBeCloseTo(1.25);
  await page.locator("[data-presentation-next]").click();
  await expect(audience.locator(".presentation-slide-overview")).toBeVisible();
  await expect(mirror).toHaveCount(0);
  await page.locator("[data-presentation-exit-fullscreen]").click();
});
