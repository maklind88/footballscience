import { test, expect } from "@playwright/test";
import { confirmNewPlaylist } from "./helpers/video-analysis-playlist.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import ffmpegPath from "ffmpeg-static";
import { registeredMp4Source } from "./helpers/video-analysis-media.mjs";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
const clip = '.video-analysis-clip-block[data-video-analysis-seek="preview-clip"]';
const popup = "[data-video-analysis-clip-editor]";
const preview = "[data-video-analysis-clip-preview]";
const field = name => `[data-video-analysis-timeline-edit-field="${name}"]`;
const edit = page => page.getByRole("button", { name: "Edit clip", exact: true }).click();
const back = page => page.getByRole("button", { name: "Back to video", exact: true }).click();
let mediaPath;

test.beforeAll(() => {
  mediaPath = path.join(mkdtempSync(path.join(os.tmpdir(), "fs-clip-preview-qa-")), "clip-preview-test.mp4");
  execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", mediaPath]);
});
test.afterAll(() => { if (mediaPath) rmSync(path.dirname(mediaPath), { recursive: true, force: true }); });

async function open(page, { media = true, canEdit = true, file = mediaPath } = {}) {
  await page.addInitScript(({ matchId, videoId, canEdit, sourceIdentifier }) => {
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
    window.__videoAnalysisSmokeClips = [{
      id: "preview-clip", revision: 3, match_id: matchId, video_id: videoId,
      video_source_identifier: sourceIdentifier,
      start_ms: 1000, end_ms: 3000, phase: "Out of Possession", sub_phase: "High Press",
      outcome: "Neutral", players: [], tags: [], notes: [{ note: "Original note" }],
    }];
    window.__videoAnalysisInitialState = {
      view: "workspace", canEdit, activeAnalysisRoomTab: "fs-player",
      match: { id: matchId, title: "Clip preview test" }, video: { id: videoId, match_id: matchId },
      source: { id: "source-1", match_id: matchId, video_id: videoId },
      videoRef: { durationMs: 5000 },
      timeline: { laneMode: "subPhase", selectedClipIds: [], zoom: 1, history: [] },
    };
  }, { matchId, videoId, canEdit, sourceIdentifier: registeredMp4Source(file) });
  await page.goto("/qa/video-analysis-browser-smoke.html?clip-preview=1");
  if (media) {
    await page.locator("[data-video-analysis-file]").setInputFiles(file);
    await expect.poll(() => page.locator("[data-video-analysis-video]").evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
  }
  await page.locator(clip).dblclick();
  await expect(page.locator(popup)).toBeVisible();
}

for (const [width, height] of [[1470, 844], [1280, 720], [1920, 1080], [844, 390], [390, 844]]) {
  test(`clip preview plays actual video within clip boundaries and fits at ${width}px`, async ({ page }, testInfo) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await open(page);
    const video = page.locator(preview);
    await expect.poll(() => video.evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
    await expect.poll(() => video.evaluate(el => el.currentTime)).toBeGreaterThan(1.1);
    expect(await page.locator("[data-video-analysis-video]").evaluate(el => el.paused)).toBe(true);
    expect(await video.getAttribute("src")).toBe(await page.locator("[data-video-analysis-video]").getAttribute("src"));
    const pixels = await video.evaluate(el => {
      const canvas = document.createElement("canvas");
      canvas.width = 32; canvas.height = 18;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(el, 0, 0, 32, 18);
      return [...ctx.getImageData(0, 0, 32, 18).data].filter((v, i) => i % 4 !== 3 && v > 40).length;
    });
    expect(pixels).toBeGreaterThan(300);
    await expect.poll(() => video.evaluate(el => el.paused && Math.abs(el.currentTime - 3) < .02)).toBe(true);
    await page.locator("[data-clip-preview-play]").click();
    await expect.poll(() => video.evaluate(el => !el.paused && el.currentTime < 2.5)).toBe(true);
    await page.locator("[data-clip-preview-play]").click();
    const seek = page.locator("[data-clip-preview-seek]");
    await seek.fill("750");
    await expect.poll(() => video.evaluate(el => el.currentTime)).toBeCloseTo(1.75, 2);
    await expect(video).toBeVisible();
    const box = await page.locator(popup).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(width - 20);
    expect(box.height).toBeGreaterThanOrEqual(height - 20);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    await expect(page.locator("[data-video-analysis-timeline-edit-save]")).toBeHidden();
    await expect(fieldLocator(page, "phase")).toBeHidden();
    expect(await page.locator(popup).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const screen = await page.locator(".video-analysis-clip-editor__screen").boundingBox();
    if (width >= 1000) {
      expect(screen.width).toBeGreaterThan(width * .95);
      expect(screen.height).toBeGreaterThan(height * .58);
    }
    expect(await video.evaluate(el => getComputedStyle(el).objectFit)).toBe("contain");
    const transport = page.getByRole("group", { name: "Clip playback" });
    const playBox = await transport.locator("button").boundingBox();
    expect(playBox.width).toBe(44);
    expect(playBox.height).toBe(40);
    expect(["rgb(21, 87, 60)", "rgb(16, 63, 44)"])
      .toContain(await transport.locator("button").evaluate(el => getComputedStyle(el).backgroundColor));
    expect(await transport.locator("button").evaluate(el => getComputedStyle(el).color)).toBe("rgb(255, 255, 255)");
    const seekBox = await seek.boundingBox(), timeBox = await transport.locator("output").boundingBox();
    expect(seekBox.x).toBeGreaterThan(playBox.x + playBox.width);
    expect(timeBox.x).toBeGreaterThan(seekBox.x + seekBox.width);
    expect(await transport.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await seek.evaluate(el => el.style.getPropertyValue("--clip-preview-progress"))).toBe("37.5%");
    await page.screenshot({ path: testInfo.outputPath(`clip-preview-${width}.png`) });
    await edit(page);
    await expect(video).toHaveJSProperty("paused", true);
    const editPopup = page.getByRole("dialog", { name: "Edit clip", exact: true });
    await expect(editPopup).toBeVisible();
    const editBox = await editPopup.boundingBox();
    expect(editBox.x).toBeGreaterThanOrEqual(0);
    expect(editBox.y).toBeGreaterThanOrEqual(0);
    expect(editBox.x + editBox.width).toBeLessThanOrEqual(width);
    expect(editBox.y + editBox.height).toBeLessThanOrEqual(height);
    const saveBox = await editPopup.locator("[data-video-analysis-timeline-edit-save]").boundingBox();
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(height);
    expect(await editPopup.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`clip-edit-${width}.png`) });
    await fieldLocator(page, "startMs").fill("2");
    await fieldLocator(page, "duration").fill("2");
    await expect(fieldLocator(page, "endMs")).toHaveValue("4");
    await back(page);
    await seek.fill("1800");
    await expect.poll(() => video.evaluate(el => el.currentTime)).toBeCloseTo(3.8, 2);
    await page.locator("[data-clip-preview-play]").click();
    await expect.poll(() => video.evaluate(el => el.paused && Math.abs(el.currentTime - 4) < .02)).toBe(true);
    await page.keyboard.press("Escape");
    await page.locator("[data-clip-review-discard]").click();
    await expect(page.locator(popup)).toHaveCount(0);
    const main = page.locator("[data-video-analysis-video]");
    await page.locator("[data-video-analysis-play]").first().click();
    await expect.poll(() => main.evaluate(el => !el.paused && el.currentTime > 1.2)).toBe(true);
    expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"))).toEqual([]);
    expect(errors).toEqual([]);
  });
}

function fieldLocator(page, name) { return page.locator(field(name)); }

function movingTarget(info) {
  const file = info.outputPath("movement.mp4");
  execFileSync(ffmpegPath, ["-hide_banner","-loglevel","error","-f","lavfi","-i",
    "color=green:size=640x360:rate=30[bg];color=white:size=12x30:rate=30[fg];[bg][fg]overlay=x=200+32*t:y=164",
    "-t","5","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart","-y",file]);
  return file;
}

test("draw tools undo and redo, cancel a track and follow a moving target inside the clip only", async ({ page }, info) => {
  await open(page,{file:movingTarget(info)});
  const seek = page.locator("[data-clip-preview-seek]");
  await seek.fill("500");
  const button = name => page.getByRole("button",{name,exact:true});
  await button("Draw").click();
  const overlay = page.locator("[data-clip-drawing-overlay]");
  const box = await overlay.boundingBox();
  for (const tool of ["Circle","Area"]) {
    await button(tool).click();
    await page.mouse.move(box.x+box.width*.2,box.y+box.height*.5);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.4,box.y+box.height*.7);
    await page.mouse.up();
  }
  await expect(overlay.locator("ellipse, rect")).toHaveCount(2);
  await button("Undo drawing").click();
  await expect(overlay.locator("rect")).toHaveCount(0);
  await button("Redo drawing").click();
  await expect(overlay.locator("rect")).toHaveCount(1);
  await button("Clear drawings on this frame").click();
  await button("Track").click();
  await expect(page.locator("[data-clip-drawing-pause]")).toBeHidden();
  const target = () => page.mouse.click(box.x+box.width*254/640,box.y+box.height*.5);
  await target();
  await page.locator("[data-follow-cancel]").click({timeout: 2500});
  await expect(overlay.locator("ellipse")).toHaveCount(0);
  // Local files use a paused decoder at fixed timestamps, without playback callbacks.
  await expect(page.locator(preview)).toHaveAttribute("src", /^blob:/);
  await target();
  await checkTrackedClip(page, box);
});

test("stream tracking retries a decoder gap without moving the visible clip", async ({ page }, info) => {
  const file = movingTarget(info);
  // Register the same MP4 as a non-blob source to exercise playback callbacks offline.
  await page.addInitScript(src => {
    const create = URL.createObjectURL;
    URL.createObjectURL = file => file.name === "movement.mp4" ? src : create.call(URL, file);
  }, "data:video/mp4;base64," + readFileSync(file).toString("base64"));
  await open(page,{file});
  await expect(page.locator(preview)).toHaveAttribute("src", /^data:video/);
  await page.locator("[data-clip-preview-seek]").fill("500");
  await page.getByRole("button", {name:"Draw",exact:true}).click();
  await page.getByRole("button", {name:"Track",exact:true}).click();
  const box = await page.locator("[data-clip-drawing-overlay]").boundingBox();
  // Withhold the first 300 ms of decoder callbacks on the detached scan.
  // The visible player must not seek when the scanner retries the interval.
  await page.evaluate(() => {
    const native = HTMLVideoElement.prototype.requestVideoFrameCallback;
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      if (this.isConnected || this.playbackRate <= 1) return native.call(this,callback);
      HTMLVideoElement.prototype.requestVideoFrameCallback = native;
      const deliver = (time, info) => {
        if (info.mediaTime < 1.8) native.call(this,deliver);
        else {
          window.scanGapSimulated = true;
          callback(time,info);
        }
      };
      return native.call(this,deliver);
    };
  });
  await page.mouse.click(box.x+box.width*254/640,box.y+box.height*.5);
  await checkTrackedClip(page, box);
  expect(await page.evaluate(() => window.scanGapSimulated)).toBe(true);
});

async function checkTrackedClip(page, box) {
  const overlay = page.locator("[data-clip-drawing-overlay]");
  const seek = page.locator("[data-clip-preview-seek]");
  await expect(page.locator("[data-clip-drawing-markers] .is-follow")).toHaveCount(1);
  expect(await page.locator(preview).evaluate(v => [v.paused,v.currentTime])).toEqual([true,1.5]);
  await page.getByRole("button", {name:"Done drawing",exact:true}).click();
  const startX = Number(await overlay.locator("ellipse").getAttribute("cx"));
  await seek.fill("1200");
  await expect.poll(async () => Number(await overlay.locator("ellipse").getAttribute("cx"))).toBeGreaterThan(startX + box.width*.02);
  await seek.fill("0");
  await expect(overlay.locator("ellipse")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect.poll(() => page.locator(preview).evaluate(v => v.currentTime)).toBeGreaterThan(1.7);
  await expect(overlay.locator("ellipse")).toHaveCount(1);
}

test("correct a track, measure two moving players, and rewind the 2D training area", async ({ page }, info) => {
  const file = info.outputPath("pair.mp4");
  execFileSync(ffmpegPath, ["-hide_banner","-loglevel","error","-f","lavfi","-i",
    "color=green:size=640x360:rate=30,drawbox=x=64:y=48:w=512:h=264:c=white:t=2,"+
    "drawbox=x=330:y=226:w=6:h=6:c=white:t=fill,drawbox=x=408:y=164:w=12:h=30:c=yellow:t=fill[bg];color=white:size=12x30:rate=30[fg];"+
    "[bg][fg]overlay=x=200+32*t:y=164,drawbox=x=263:y=158:w=27:h=44:c=red:t=fill:enable='between(t,2.17,2.4)'",
    "-t","5","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart","-y",file]);
  await open(page,{file});
  const seek=page.locator("[data-clip-preview-seek]");
  const button=name=>page.getByRole("button",{name,exact:true});
  // Start on frame 46, not 45. Both have centre x=254 in YUV420,
  // but only frame 46 puts frame 60 (2 s) on the 15 Hz tracking grid.
  const startMs=Math.ceil(46*1000/30);
  const startOffset=String(startMs-1000);
  await seek.fill(startOffset);
  await expect.poll(()=>page.locator(preview).evaluate(v=>
    v.paused && !v.seeking && v.readyState>=2 && Math.round(v.currentTime*1000))).toBe(startMs);
  await button("Draw").click();
  await button("Track").click();
  const overlay=page.locator("[data-clip-drawing-overlay]");
  const marker=page.locator("[data-clip-drawing-markers] .is-follow");
  const field=page.locator("[data-track-field]");
  const metres=page.locator("[data-pitch-metres]");
  let box=await overlay.boundingBox();
  const X=x=>box.x+box.width*x/640, Y=y=>box.y+box.height*y/360;
  await page.mouse.click(X(254),Y(180));
  await expect(marker).toHaveCount(1);
  await page.mouse.click(X(414),Y(180));
  await expect(marker).toHaveCount(2);
  await button("Undo drawing").click();
  await expect(marker).toHaveCount(1);
  await button("Redo drawing").click();
  await expect(marker).toHaveCount(2);
  await button("Distance").click();
  const calibration=page.getByRole("dialog",{name:"Pitch calibration"});
  await calibration.getByLabel("Surface").selectOption({label:"Training area"});
  await calibration.getByLabel("Length (m)").fill("32");
  const canvas=calibration.locator("canvas");
  await expect(canvas).toBeVisible();
  for(const [u,v] of [[64,48],[576,48],[576,312],[64,312]]) {
    const frame=await canvas.boundingBox();
    await page.mouse.click(frame.x+frame.width*u/640,frame.y+frame.height*v/360);
  }
  await button("Apply estimate").click();
  await expect(field.locator("[data-position]")).toHaveCount(2);
  await expect(metres).toHaveText("≈ 10.0 m");
  await seek.fill("1300");
  await expect(page.locator("[data-pitch-message]")).toHaveText("A · Occluded");
  await expect(field.locator("[data-position]")).toHaveCount(1);
  await expect(overlay.locator("ellipse")).toHaveCount(1);
  await expect(metres).toHaveCount(0);
  await seek.fill("1800");
  await expect(field.locator("[data-position]")).toHaveCount(2);
  await expect(metres).toHaveText("≈ 7.5 m");
  // A real decimetre difference must still be visible between observations.
  await seek.fill("966");
  await expect(metres).toHaveText("≈ 9.1 m");
  await seek.fill("1000");
  // At 2 s the measured centres are 270 and 414. 144 px / 16 px per metre = 9 m.
  await expect(metres).toHaveText("≈ 9.0 m");
  const panel=page.locator("[data-track-pitch]");
  const originalView=await field.getAttribute("viewBox");
  await panel.getByTitle("Zoom in").click();
  await expect(field).not.toHaveAttribute("viewBox",originalView);
  await panel.getByTitle("Reset zoom").click();
  await expect(field).toHaveAttribute("viewBox",originalView);
  await panel.getByTitle("3D pitch position").click();
  await expect(panel.locator("[data-focus-pitch] canvas")).toBeVisible();
  await panel.getByTitle("2D pitch").click();
  await expect(field).toBeVisible();
  await expect(metres).toHaveText("≈ 9.0 m");
  // The pitch now occupies a separate column, so use the resized image.
  box=await overlay.boundingBox();
  expect(box.x+box.width).toBeLessThanOrEqual((await panel.boundingBox()).x+1);
  await button("Adjust").click();
  await page.mouse.move(X(270),Y(180));
  await page.mouse.down();
  await page.mouse.move(X(275),Y(180),{steps:3});
  await page.mouse.up();
  await expect(button("Adjust")).toHaveAttribute("aria-pressed","false");
  await expect(marker).toHaveCount(2);
  await expect(metres).toHaveText("≈ 8.7 m");
  await button("Undo drawing").click();
  await expect(metres).toHaveText("≈ 9.0 m");
  await button("Redo drawing").click();
  await expect(metres).toHaveText("≈ 8.7 m");
  await seek.fill(startOffset);
  await expect(metres).toHaveText("≈ 10.0 m");
  await button("Ball").click();
  await page.mouse.click(X(333),Y(229));
  await expect(overlay.locator("[data-vision-ball]")).toHaveCount(1);
  await expect(field.locator("[data-ball-position]")).toHaveCount(1);
  await expect(marker).toHaveCount(2);
  await button("3D replay").click();
  const replay=page.locator("dialog.fs-pitch-replay");
  await expect(replay.locator("main canvas")).toBeVisible();
  await replay.getByText("Distance",{exact:true}).click();
  await expect(replay.locator("output")).toContainText("10.0 m");
  await expect(replay.locator(".fs-vision-id:visible")).toHaveText(["A","B"]);
  await replay.getByLabel("Replay time").fill("2300");
  await expect(replay.locator("output")).toBeHidden();
  await expect(replay.locator(".fs-vision-id:visible")).toHaveText(["B"]);
  await replay.getByLabel("Replay time").fill(String(startMs));
  await expect(replay.locator("output")).toBeVisible();
  await replay.getByTitle("Close 3D replay").click();
  await expect(metres).toHaveText("≈ 10.0 m");
  await button("Draw").click();
  await button("Clear ball track").click();
  await expect(field.locator("[data-ball-position]")).toHaveCount(0);
  await expect(marker).toHaveCount(2);
  await seek.fill("0");
  await expect(metres).toHaveCount(0);
  await expect(field.locator("[data-position]")).toHaveCount(0);
  await button("Close 2D").click();
  await expect(field).toBeHidden();
});

test("precision drawing edits one curve or tactical zone at a time without moving the video", async ({page},info)=>{
  await page.setViewportSize({width:1470,height:763});
  await open(page);
  await page.locator("[data-clip-preview-seek]").fill("500");
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  await click("Draw");
  const overlay=page.locator("[data-clip-drawing-overlay]");
  const tools=page.locator("[data-clip-drawing-tools]");
  const box=await overlay.boundingBox();
  const at=(x,y)=>[box.x+x*box.width,box.y+y*box.height];
  async function drag(from,to){
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to,{steps:6});
    await page.mouse.up();
  }
  const center=async id=>{
    const b=await overlay.locator('[data-handle="'+id+'"]').boundingBox();
    return [b.x+b.width/2,b.y+b.height/2];
  };
  await click("Curved arrow");
  await drag(at(.2,.62),at(.5,.4));
  const curve=overlay.locator("path");
  const original=await curve.getAttribute("d");
  await drag(await center("bend"),at(.35,.32));
  const bent=await curve.getAttribute("d");
  expect(bent).not.toEqual(original);
  await click("Bold stroke");
  await click("Red");
  await expect(curve).toHaveAttribute("stroke-width","5");
  await expect(curve).toHaveAttribute("stroke","#ff5746");
  await click("Area");
  await click("Teal");
  await drag(at(.58,.48),at(.8,.74));
  await drag(await center(3),at(.76,.39));
  await expect(overlay.locator("polygon")).toHaveCount(1);
  await click("Select and edit");
  await page.mouse.click(...at(.35,.32));
  await expect(curve).toHaveAttribute("d",bent);
  await page.keyboard.press("ArrowRight");
  expect(await curve.getAttribute("d")).not.toEqual(bent);
  await page.keyboard.press("Control+z");
  await expect(curve).toHaveAttribute("d",bent);
  await page.mouse.click(...at(.35,.32));
  await click("Duplicate selected drawing");
  await expect(curve).toHaveCount(2);
  await click("Delete selected drawing");
  await expect(curve).toHaveCount(1);
  await click("Undo drawing");
  await expect(curve).toHaveCount(2);
  await click("Redo drawing");
  await expect(curve).toHaveCount(1);
  await drag(at(.68,.57),at(.70,.64));
  await page.screenshot({path:info.outputPath("precision.png")});
  await page.keyboard.press("Backspace");
  await expect(overlay.locator("polygon")).toHaveCount(0);
  await expect(curve).toHaveCount(1);
  await click("Undo drawing");
  await expect(overlay.locator("polygon")).toHaveCount(1);
  await click("Arrow");
  await page.keyboard.down("Shift");
  await drag(at(.16,.76),at(.4,.72));
  await page.keyboard.up("Shift");
  const line=overlay.locator("line");
  expect(await line.getAttribute("y2")).toBe(await line.getAttribute("y1"));
  await click("Undo drawing");
  await expect(line).toHaveCount(0);
  const before=await tools.boundingBox();
  await click("Move drawing toolbar");
  expect((await tools.boundingBox()).y).toBeGreaterThan(before.y);
  for (const [width,height] of [[390,844],[320,700],[844,390]]) {
    await page.setViewportSize({width,height});
    await expect.poll(async()=>{
      const b=await tools.boundingBox();
      return b.x>=0 && b.y>=0 && b.x+b.width<=width && b.y+b.height<=height;
    }).toBe(true);
    await page.screenshot({path:info.outputPath("precision-"+width+".png")});
  }
  await click("Done drawing");
  await expect(overlay.locator("[data-handle]")).toHaveCount(0);
  await expect(page.locator(preview)).toHaveJSProperty("currentTime",1.5);
});

test("a drawing frame holds once in real seconds, rearms on rewind and releases early with Space", async ({ page }) => {
  await open(page);
  const video = page.locator(preview);
  const seek = page.locator("[data-clip-preview-seek]");
  const arrows = page.locator("[data-clip-drawing-overlay] polyline");
  const duration = page.getByRole("combobox", { name: "Drawing pause" });
  const readyAt = ms => expect.poll(() => video.evaluate(el =>
    el.paused && !el.seeking && el.readyState >= 2 && Math.round(el.currentTime * 1000)), { intervals: [25] }).toBe(ms);
  await seek.fill("500");
  await readyAt(1500);
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(duration).toHaveValue("3");
  const box = await page.locator("[data-clip-drawing-overlay]").boundingBox();
  for (const x of [.3, .6]) {
    await page.mouse.move(box.x + box.width * x, box.y + box.height * .4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * (x + .1), box.y + box.height * .6);
    await page.mouse.up();
  }
  await expect(arrows).toHaveCount(2);
  await duration.selectOption("1");
  await page.getByRole("button", { name: "Done drawing" }).click();
  const replay = async () => {
    await seek.fill("0");
    await readyAt(1000);
    await page.keyboard.press("Space");
    await readyAt(1500);
    await expect(arrows).toHaveCount(2);
  };
  await video.evaluate(el => { el.playbackRate = 2; });
  await replay();
  const elapsed = await video.evaluate(el => new Promise(resolve => {
    const start = performance.now();
    el.addEventListener("play", () => resolve(performance.now() - start), { once: true });
  }));
  expect(elapsed).toBeGreaterThan(800);
  expect(elapsed).toBeLessThan(1700);
  await expect(arrows).toHaveCount(0);
  await readyAt(3000);
  await replay();
  await page.keyboard.press("Space");
  await expect(video).toHaveJSProperty("paused", false, { timeout: 500 });
  await expect(arrows).toHaveCount(0);
  await page.keyboard.press("Space");
  const pausedAt = await video.evaluate(el => el.currentTime);
  await page.waitForTimeout(1150);
  expect(await video.evaluate(el => [el.paused, el.currentTime])).toEqual([true, pausedAt]);
  await replay();
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(duration).toHaveValue("1");
  await page.waitForTimeout(1150);
  await readyAt(1500);
  await expect(duration).toBeVisible();
});

test("replaying includes a first-frame drawing and still ends after the final drawing", async ({ page }) => {
  await open(page);
  const video = page.locator(preview);
  const seek = page.locator("[data-clip-preview-seek]");
  const overlay = page.locator("[data-clip-drawing-overlay]");
  const readyAt = ms => expect.poll(() => video.evaluate(el =>
    el.paused && !el.seeking && el.readyState >= 2 && Math.round(el.currentTime * 1000)), { intervals: [40] }).toBe(ms);
  for (const offset of [0, 1950]) {
    await seek.fill(String(offset));
    await readyAt(1000 + offset);
    await page.getByRole("button", { name: "Draw", exact: true }).click();
    await page.getByRole("combobox", { name: "Drawing pause" }).selectOption("1");
    await page.getByRole("button", { name: "Spotlight", exact: true }).click();
    await overlay.click();
    await expect(overlay.locator(".is-spotlight")).toHaveCount(1);
    await page.getByRole("button", { name: "Done drawing" }).click();
  }
  await seek.fill("2000");
  await readyAt(3000);
  for (let pass = 0; pass < 2; pass++) {
    await page.keyboard.press("Space");
    await readyAt(1000);
    await expect(overlay.locator(".is-spotlight")).toHaveCount(1);
    await page.keyboard.press("Space");
    await readyAt(2950);
    await expect(overlay.locator(".is-spotlight")).toHaveCount(1);
    await readyAt(3000);
    await expect(overlay.locator(".is-spotlight")).toHaveCount(0);
  }
});

test("editing pauses a shuttle and Done returns to the same video without resetting position", async ({ page }) => {
  await open(page);
  const video = page.locator(preview);
  await page.locator("[data-clip-preview-seek]").fill("1000");
  const main = page.locator("[data-video-analysis-video]");
  const mainTime = await main.evaluate(el => el.currentTime);
  await page.locator(".video-analysis-clip-editor__screen").hover();
  await page.mouse.wheel(8, 0);
  await edit(page);
  await expect(page.locator(".video-analysis-clip-editor__media")).not.toHaveClass(/is-clip-shuttling/);
  await expect(video).toHaveJSProperty("paused", true);
  const position = await video.evaluate(el => el.currentTime);
  await fieldLocator(page, "note").fill("Review the space");
  await page.waitForTimeout(550);
  expect(await video.evaluate(el => el.currentTime)).toBe(position);
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expect(page.locator("#video-analysis-clip-edit-dialog")).not.toBeVisible();
  await expect(page.locator(popup)).toBeVisible();
  await expect(page.locator("[data-clip-edit-open]")).toBeFocused();
  expect(await video.evaluate(el => el.currentTime)).toBe(position);
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await page.getByRole("button", { name: "Play clip", exact: true }).click();
  await expect.poll(() => video.evaluate(el => !el.paused)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(popup)).toHaveCount(0);
  expect(await main.evaluate(el => ({ paused: el.paused, time: el.currentTime })))
    .toEqual({ paused: true, time: mainTime });
});

test("clip preview reconnects from the modal and preserves unsaved fields across repaint", async ({ page }) => {
  await open(page, { media: false });
  const transport = page.getByRole("group", { name: "Clip playback" });
  await expect(transport).toBeHidden();
  await edit(page);
  await fieldLocator(page, "note").fill("Keep my draft");
  await back(page);
  const chooser = page.waitForEvent("filechooser");
  await page.locator(popup).getByRole("button", { name: "Reconnect local file" }).click();
  await (await chooser).setFiles(mediaPath);
  await expect.poll(() => page.locator(preview).evaluate(el => el.readyState)).toBeGreaterThanOrEqual(2);
  await expect(transport).toBeVisible();
  await expect(fieldLocator(page, "note")).toHaveValue("Keep my draft");
  await edit(page);
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expect(page.getByRole("dialog", { name: "Edit clip", exact: true })).toBeHidden();
  await expect(page.locator(popup)).toBeVisible();
  const writes = await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"));
  expect(writes).toHaveLength(0);
  await expect(fieldLocator(page, "note")).toHaveValue("Keep my draft");
  await expect(page.locator("[data-playlist-status]")).toHaveText("Unsaved");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
});

test("readonly clip preview still plays but cannot edit or save", async ({ page }) => {
  await open(page, { canEdit: false });
  await expect.poll(() => page.locator(preview).evaluate(el => el.currentTime)).toBeGreaterThan(1.1);
  await expect(fieldLocator(page, "phase")).toBeDisabled();
  await expect(fieldLocator(page, "note")).toBeDisabled();
  await expect(page.locator("[data-video-analysis-timeline-edit-save]")).toHaveCount(0);
});

test("blocked autoplay leaves a usable Play button and media errors allow reconnection", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.matches("[data-video-analysis-clip-preview]") && !this.dataset.attempted) {
        this.dataset.attempted = "true";
        return Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError"));
      }
      return original.call(this);
    };
  });
  await open(page);
  await expect(page.locator("[data-clip-preview-play]")).toBeEnabled();
  expect(await page.locator(preview).evaluate(el => el.paused)).toBe(true);
  await page.locator("[data-clip-preview-play]").click();
  await expect.poll(() => page.locator(preview).evaluate(el => el.currentTime)).toBeGreaterThan(1.1);
  await page.locator(preview).evaluate(el => { el.src = "data:video/mp4;base64,AAAA"; el.load(); });
  await expect(page.locator("[data-clip-preview-status]")).toHaveText("Video unavailable");
  await expect(page.locator(popup).getByRole("button", { name: "Reconnect local file" })).toBeVisible();
  await expect(page.locator("[data-clip-preview-play]")).toBeDisabled();
  await edit(page);
  await expect(fieldLocator(page, "note")).toBeEditable();
});

test("preview shows a recoverable missing source and closes when the selected video changes", async ({ page }) => {
  await open(page, { media: false });
  await expect(page.locator("[data-clip-preview-play]")).toBeDisabled();
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (!String(args[0]).includes("action=create-local-video-source")) return response;
      const payload = await response.json();
      payload.video.id = "different-video";
      return Response.json(payload);
    };
  });
  await page.locator("[data-video-analysis-file]").setInputFiles(mediaPath);
  await expect(page.locator(popup)).toHaveCount(0);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"))).toEqual([]);
});

test("clip transport shuttles both ways, stops at clip boundaries and leaves the main player untouched", async ({ page }) => {
  await open(page);
  const video = page.locator(preview), seek = page.locator("[data-clip-preview-seek]");
  const surface = page.locator(".video-analysis-clip-editor__media");
  await expect(seek).toBeEnabled();
  await seek.fill("1000");
  const mainTime = await page.locator("[data-video-analysis-video]").evaluate(el => el.currentTime);
  await page.getByRole("group", { name: "Clip playback" }).hover();
  await page.mouse.wheel(60, 0);
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeGreaterThan(2.2);
  await expect.poll(() => video.evaluate(el => el.paused && Math.abs(el.currentTime - 3) < .01)).toBe(true);
  await expect(surface).not.toHaveClass(/is-clip-shuttling/);
  await page.locator(".video-analysis-clip-editor__screen").hover();
  await page.mouse.wheel(-60, 0);
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeLessThan(2.5);
  await expect.poll(() => video.evaluate(el => el.paused && Math.abs(el.currentTime - 1) < .01)).toBe(true);
  await expect(surface).not.toHaveClass(/is-clip-shuttling/);
  expect(await video.evaluate(el => ({ rate: el.playbackRate, muted: el.muted }))).toEqual({ rate: 1, muted: false });
  expect(await page.locator("[data-video-analysis-video]").evaluate(el => el.currentTime)).toBe(mainTime);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"))).toEqual([]);
});

test("shuttle restores playback after idle and Pause interrupts an active gesture", async ({ page }) => {
  await open(page);
  const video = page.locator(preview), surface = page.locator(".video-analysis-clip-editor__media");
  await edit(page);
  await fieldLocator(page, "duration").fill("4");
  await back(page);
  await page.locator("[data-clip-preview-seek]").fill("50");
  await video.evaluate(el => { el.playbackRate = 1.25; el.muted = true; });
  await page.getByRole("button", { name: "Play clip", exact: true }).click();
  await page.locator(".video-analysis-clip-editor__screen").hover();
  await page.mouse.wheel(8, 0);
  await expect(surface).toHaveClass(/is-clip-shuttling/);
  await expect(surface).not.toHaveClass(/is-clip-shuttling/);
  expect(await video.evaluate(el => ({ paused: el.paused, rate: el.playbackRate, muted: el.muted })))
    .toEqual({ paused: false, rate: 1.25, muted: true });
  await page.mouse.wheel(-8, 0);
  await expect(surface).toHaveClass(/is-clip-shuttling/);
  await page.getByRole("button", { name: "Pause clip", exact: true }).click();
  await expect(surface).not.toHaveClass(/is-clip-shuttling/);
  const stoppedAt = await video.evaluate(el => el.currentTime);
  await page.waitForTimeout(650);
  expect(await video.evaluate(el => el.currentTime)).toBeCloseTo(stoppedAt, 2);
  expect(await video.evaluate(el => el.paused)).toBe(true);
});

test("preview keeps vertical scrolling, pinch gestures and note entry independent of playback", async ({ page }) => {
  await open(page);
  await expect(page.locator(".video-analysis-clip-editor__media")).toBeFocused();
  const video = page.locator(preview);
  await page.locator("[data-clip-preview-seek]").fill("1000");
  const surface = page.locator(".video-analysis-clip-editor__screen");
  for (const values of [{ deltaX: 0, deltaY: 80 }, { deltaX: 60, ctrlKey: true }, { deltaX: 60, metaKey: true }]) {
    expect(await surface.evaluate((el, values) => el.dispatchEvent(new WheelEvent("wheel", { ...values, bubbles: true, cancelable: true })), values)).toBe(true);
  }
  await edit(page);
  await fieldLocator(page, "note").fill("My note");
  await page.keyboard.press("Space");
  await expect(fieldLocator(page, "note")).toHaveValue("My note ");
  expect(await video.evaluate(el => el.currentTime)).toBeCloseTo(2, 2);
  await back(page);
  await video.focus();
  await page.keyboard.press("Space");
  await expect.poll(() => video.evaluate(el => el.paused)).toBe(false);
  await page.keyboard.press("Space");
  await expect.poll(() => video.evaluate(el => el.paused)).toBe(true);
});

test("Space controls only the foreground video even on Close, the scrubber and a focused tag", async ({ page }) => {
  await open(page);
  const main = page.locator("[data-video-analysis-video]");
  const video = page.locator(preview);
  const seek = page.locator("[data-clip-preview-seek]");
  await seek.fill("100");
  const close = page.locator(popup).getByRole("button", { name: "Close", exact: true });
  await close.focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator(popup)).toBeVisible();
  await expect(video).toHaveJSProperty("paused", false);
  await expect(main).toHaveJSProperty("paused", true);
  await seek.press("Space");
  await expect(video).toHaveJSProperty("paused", true);
  await expect(main).toHaveJSProperty("paused", true);
  await close.press("Enter");
  await expect(page.locator(popup)).toHaveCount(0);

  await page.locator(clip).focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(main).toHaveJSProperty("paused", false);
  await page.getByRole("combobox", { name: "Playback speed" }).press("Space");
  await expect(main).toHaveJSProperty("paused", true);
  await expect(page.locator(popup)).toHaveCount(0);
});

test("closing during a shuttle cancels its timers and does not resume the main video", async ({ page }) => {
  await open(page);
  await page.locator("[data-clip-preview-seek]").fill("1000");
  const main = page.locator("[data-video-analysis-video]");
  const mainTime = await main.evaluate(el => el.currentTime);
  await page.locator(".video-analysis-clip-editor__screen").hover();
  await page.mouse.wheel(8, 0);
  await expect(page.locator(".video-analysis-clip-editor__media")).toHaveClass(/is-clip-shuttling/);
  await page.keyboard.press("Escape");
  await expect(page.locator(popup)).toHaveCount(0);
  await page.waitForTimeout(650);
  expect(await main.evaluate(el => ({ paused: el.paused, time: el.currentTime, rate: el.playbackRate })))
    .toEqual({ paused: true, time: mainTime, rate: 1 });
});

test("two-finger touch swipes seek the preview without moving the page", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  await page.locator("[data-clip-preview-seek]").fill("1000");
  const screen = page.locator(".video-analysis-clip-editor__screen");
  await screen.scrollIntoViewIfNeeded();
  const box = await screen.boundingBox();
  const cdp = await context.newCDPSession(page);
  const points = [{ x: box.x + box.width / 2 - 40, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2 + 40, y: box.y + box.height / 2 }];
  const scroll = await page.locator(popup).evaluate(el => el.scrollTop);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points.map(point => ({ ...point, x: point.x - 24 })) });
  await expect.poll(() => page.locator(preview).evaluate(el => el.currentTime)).toBeGreaterThan(2.05);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => page.locator(preview).evaluate(el => el.paused)).toBe(true);
  expect(await page.locator(popup).evaluate(el => el.scrollTop)).toBe(scroll);
  await context.close();
});
