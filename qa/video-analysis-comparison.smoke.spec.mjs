import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";

async function open(page, missing = false) {
  const bytes = execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=256x144:rate=25",
    "-t", "9", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]);
  await page.addInitScript(({ data, missing }) => {
    const file = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type:"video/mp4" });
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const base = { matchId, videoId, phase:"In Possession", subPhase:"Build Up", outcome:"Neutral" };
    window.__videoAnalysisSmokeClips = [
      { ...base, id:"short", startMs:1000, endMs:2000 },
      { ...base, id:"long", startMs:4000, endMs:7000, ...(missing ? { videoId:"missing", videoSourceIdentifier:"expected" } : {}) },
    ];
    window.__videoAnalysisInitialState = {
      view:"workspace", status:"ready", activeAnalysisRoomTab:"match-report",
      match:{ id:matchId }, video:{ id:videoId, match_id:matchId, duration_ms:9000 },
      videoRef:{ objectUrl:URL.createObjectURL(file), displayName:"Test", durationMs:9000, localVideoIdentifier:"main" },
    };
  }, { data:bytes.toString("base64"), missing });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  for (const id of ["short", "long"]) await page.locator(`[data-video-analysis-clip-library-select="${id}"]`).check({force:true});
  await page.locator("[data-video-analysis-clip-library-compare]").click();
  await expect(page.locator(".video-analysis-clip-comparison")).toBeVisible();
}

test("comparison shares elapsed time, stops each original independently and leaves tags intact", async ({ page }) => {
  await open(page);
  const play = page.locator("[data-compare-play]");
  const short = page.locator('[data-compare-clip="short"] video');
  const long = page.locator('[data-compare-clip="long"] video');
  await expect(short).toBeVisible();
  await expect(long).toBeVisible();
  await page.locator('[data-compare-clip="long"] input[type=number]').fill("0.25");
  await expect.poll(() => long.evaluate(v=>v.currentTime)).toBeCloseTo(4.25,2);
  await play.click();
  await expect.poll(() => long.evaluate(v=>v.currentTime)).toBeGreaterThan(5.45);
  await expect.poll(() => short.evaluate(v=>v.paused)).toBe(true);
  expect(await short.evaluate(v=>v.currentTime)).toBeLessThanOrEqual(2);
  await expect.poll(() => long.evaluate(v=>v.paused)).toBe(true);
  expect(await long.evaluate(v=>v.currentTime)).toBeCloseTo(7,1);
  await page.locator("[data-compare-reset]").click();
  await expect.poll(() => long.evaluate(v=>v.currentTime)).toBeCloseTo(4,2);
  await page.locator("[data-compare-replay]").click();
  await expect.poll(() => long.evaluate(v=>v.paused)).toBe(false);
  const close = page.locator("[data-video-analysis-clip-library-close-output]");
  await close.press("Space");
  await expect(short).toHaveJSProperty("paused", true);
  await expect(long).toHaveJSProperty("paused", true);
  await close.press("Space");
  await expect(short).toHaveJSProperty("paused", false);
  await expect(long).toHaveJSProperty("paused", false);
  await page.evaluate(()=>{ window.compareVideos = [...document.querySelectorAll("[data-compare-clip] video")]; });
  await close.click();
  expect(await page.evaluate(()=>window.compareVideos.every(v=>v.paused && !v.hasAttribute("src")))).toBe(true);
  expect(await page.evaluate(() => (window.__videoAnalysisRequests || []).filter(r=>r.action==="save-clip"))).toEqual([]);
});

test("comparison never substitutes a different active recording", async ({page}) => {
  await page.setViewportSize({width:390,height:758});
  await open(page, true);
  const other = page.locator('[data-compare-clip="long"]');
  await expect(other.locator("video")).not.toHaveAttribute("src", /.+/);
  await expect(page.locator("[data-compare-play]")).toBeDisabled();
  await other.locator("[type=file]").setInputFiles({ name:"wrong.mp4", mimeType:"video/mp4", buffer:Buffer.from("wrong") });
  await expect(other.getByRole("status")).toContainText("not the source");
  await expect(other.locator("video")).not.toHaveAttribute("src", /.+/);
  expect(await page.locator(".video-analysis-clip-comparison").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});
