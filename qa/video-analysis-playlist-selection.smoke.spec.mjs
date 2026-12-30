import { test, expect } from "@playwright/test";
import { confirmNewPlaylist } from "./helpers/video-analysis-playlist.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { registeredMp4Source } from "./helpers/video-analysis-media.mjs";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
const id = index => `36c70a43-5ee1-43f7-9e56-8e1c1be3a72${index}`;
const row = (page, name) => page.locator(`[data-video-analysis-timeline-category-label="Sub-phase / ${name}"]`);
const clip = (page, name, index) => row(page, name).locator("..").locator(`[data-video-analysis-seek="${id(index)}"]`);
const popup = page => page.locator("dialog.video-analysis-clip-editor");
const queue = page => page.locator("[data-clip-review-select]");
const queueIds = page => queue(page).evaluateAll(items => items.map(item => item.dataset.clipReviewSelect));
const field = (page, name) => page.locator(`[data-video-analysis-timeline-edit-field="${name}"]`);
const writes = page => page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action === "save-timeline"));
const savedList = (page, name) => page.locator(".video-analysis-playlist-library__title").filter({ hasText: name });
const openLibrary = async page => {
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(page.getByRole("region", { name: "Playlist library", exact: true })).toBeVisible();
};
let mediaPath;

test.beforeAll(() => {
  mediaPath = path.join(mkdtempSync(path.join(os.tmpdir(), "fs-playlist-qa-")), "playlist.mp4");
  execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", mediaPath]);
});
test.afterAll(() => { if (mediaPath) rmSync(path.dirname(mediaPath), { recursive: true, force: true }); });

async function setup(page, { media = false, canEdit = true, durationMs = 6000 } = {}) {
  await page.addInitScript(({ matchId, videoId, canEdit, sourceIdentifier, durationMs }) => {
    window.__videoAnalysisSmokeClips = [1, 2, 3, 4].map(index => ({
      id: `36c70a43-5ee1-43f7-9e56-8e1c1be3a72${index}`, revision: 3, match_id: matchId, video_id: videoId,
      video_source_identifier: sourceIdentifier,
      start_ms: index * 1000, end_ms: index * 1000 + 600,
      phase: index <= 2 ? "Out of Possession" : "In Possession", sub_phase: index <= 2 ? "High Press" : "Build Up",
      outcome: "Neutral", tags: ["original"], notes: [{ note: `Original ${index}` }],
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace", canEdit, activeAnalysisRoomTab: "fs-player",
      match: { id: matchId, title: "Playlist test" }, video: { id: videoId, match_id: matchId },
      source: { id: "source-1", match_id: matchId, video_id: videoId }, videoRef: { durationMs },
      timeline: { laneMode: "all", selectedClipIds: [], history: [] },
    };
  }, { matchId, videoId, canEdit, durationMs, sourceIdentifier: registeredMp4Source(mediaPath) });
  await page.goto("/qa/video-analysis-browser-smoke.html?playlist-selection=1");
  await expect(row(page, "High Press")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__videoAnalysisRequests.some(request => request.action === "timelines"))).toBe(true);
  if (media) {
    await page.locator("[data-video-analysis-file]").setInputFiles(mediaPath);
    await expect.poll(() => page.locator("[data-video-analysis-video]").evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  }
}

// The default fixture advertises selected-frame analysis. These cases specifically
// exercise an older Companion that only supports full-source object tracking.
async function setupWithoutMotion(page) {
  await page.addInitScript(() => {
    window.__videoAnalysisSmokeRequest = url => {
      if (url.origin === "http://127.0.0.1:47831" && url.pathname === "/capabilities") {
        return Response.json({ ok: true, capabilities: ["track-object", "track-objects"] });
      }
    };
  });
  await setup(page, { media: true });
}

test("Body Motion opens at the playhead, seeks the entire original and never writes a tag", async ({ page }) => {
  await setupWithoutMotion(page);
  const saves=()=>page.evaluate(()=>window.__videoAnalysisRequests.filter(r=>r.action?.startsWith("save")).length);
  const before=await saves();
  await page.locator("[data-video-analysis-video]").evaluate(v=>{v.pause();v.currentTime=2;});
  await page.locator("[data-fs-motion]").click();
  const modal=page.locator("dialog.fs-video-motion");
  const start=modal.getByLabel("Go to video time");
  await expect(start).toHaveValue("0:00:02");
  await expect(modal.locator("[data-player-pair-status]")).toHaveText("Body Motion is not installed in FS Companion");
  await modal.getByLabel("Next interval").click();
  await expect(start).toHaveValue("0:00:03");
  await expect(modal.getByLabel("Analysis time")).toHaveAttribute("max","6000");
  await start.fill("0:01");
  await start.press("Enter");
  await expect(start).toHaveValue("0:00:01");
  await modal.getByRole("button", {name:"5 s", exact:true}).click();
  await expect(modal.getByLabel("Analysis length")).toHaveValue("5");
  await expect(modal.getByLabel("Analysis time")).toHaveAttribute("min","1000");
  await expect(modal.getByLabel("Analysis time")).toHaveAttribute("max","6000");
  await expect(modal.locator("[data-fs-motion-detail]")).toBeHidden();
  await page.setViewportSize({width:390,height:758});
  await modal.getByLabel("Analysis length").selectOption("15");
  await expect(start).toHaveValue("0:00:00");
  expect(await modal.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  expect(await saves()).toBe(before);
});

test("Match bench stays in the current review, updates one row and never sends or writes", async ({page}) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  const open = page.getByTitle("Match bench");
  const bench = page.getByRole("dialog", {name:"Match bench"});
  const changes = () => page.evaluate(() => window.__videoAnalysisRequests.filter(r=>/save|share|send/.test(r.action)));
  const before = await changes();
  await open.click();
  await bench.getByLabel("Bench", {exact:true}).check();
  await bench.locator("textarea").fill("<img src=x> Press earlier");
  await bench.locator("[data-add]").click();
  await bench.locator("[data-add]").click();
  await expect(bench.locator("li")).toHaveCount(1);
  await expect(bench.locator("li")).toContainText("Bench");
  await expect(bench.locator("img")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await queue(page).nth(1).click();
  await open.click();
  await bench.locator("[data-add]").click();
  await expect(bench.locator("li")).toHaveCount(2);
  await page.setViewportSize({width:320,height:720});
  expect(await bench.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
  await bench.locator("li button").first().click();
  await expect(queue(page).first()).toHaveAttribute("aria-pressed","true");
  await open.click();
  await bench.getByTitle("Remove from queue").first().click();
  await expect(bench.locator("li")).toHaveCount(1);
  await bench.getByTitle("Close bench").click();
  await popup(page).getByRole("button",{name:"Close",exact:true}).click();
  await page.setViewportSize({width:1418,height:758});
  await row(page, "High Press").dblclick();
  await open.click();
  await expect(bench.locator("li")).toHaveCount(0);
  expect(await changes()).toEqual(before);
});

test("XML preview matches existing clips, validates times and seeks without saving", async ({page}) => {
  await setup(page, {media:true});
  const saves = () => page.evaluate(() => window.__videoAnalysisRequests.filter(r=>r.action?.startsWith("save")));
  const before = await saves();
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.getByRole("menuitem",{name:"Import events"}).click();
  const modal = page.getByRole("dialog",{name:"Import events"});
  const input = modal.locator("input[type=file]");
  const load = xml => input.setInputFiles({ name:"match.xml", mimeType:"application/xml", buffer:Buffer.from(xml) });
  const row = (code,start,end,label="") => `<instance><code>${code}</code><start>${start}</start><end>${end}</end>${label}</instance>`;
  const entry = row("Build &amp; Go", "2.4", 3, "<label><group>Player</group><text>&lt;img src=x&gt;</text></label>");
  await load(`<file><ALL_INSTANCES>${row("High Press",1,1.6)}${entry}${entry}${row("A",3,2)}${row("B",5,7)}</ALL_INSTANCES></file>`);
  await expect(modal.locator("output")).toHaveText("1 new · 2 duplicates · 2 invalid");
  await modal.getByRole("button", { name: "Events 1" }).click();
  const entryLabel = modal.locator("label").filter({
    has: page.getByRole("checkbox", { name: /^Select row \d+: Build & Go$/ }),
  });
  await expect(entryLabel).toContainText("<img src=x>");
  await expect(modal.locator("img")).toHaveCount(0);
  await modal.getByRole("button", { name: "Import options" }).click();
  await modal.getByLabel("Player names in notes").selectOption("");
  await modal.getByRole("button", { name: "Events 1" }).click();
  await expect(entryLabel).toHaveText("Build & Go");
  await modal.getByLabel("When names match").selectOption("phase");
  await expect(modal.locator("output")).toHaveText("2 new · 1 duplicate · 2 invalid");
  await modal.getByRole("button", { name: "Events 2" }).click();
  await page.setViewportSize({width:320,height:720});
  expect(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
  await modal.getByRole("button", { name: "Close preview and go to event: Build & Go", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect.poll(()=>page.locator("[data-video-analysis-video]").evaluate(v=>v.currentTime)).toBeCloseTo(2.4);
  expect(await saves()).toEqual(before);
});

test("XML preview rejects invalid, unsupported and oversized files", async ({page}) => {
  await setup(page);
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.getByRole("menuitem",{name:"Import events"}).click();
  const modal = page.getByRole("dialog",{name:"Import events"});
  for (const [xml,expected] of [["<file>","Invalid XML"],["<file/>","No Sportscode"],
    ["<!DOCTYPE file><file/>","plain event XML"],["x".repeat(5242881),"Maximum file size"]]) {
    await modal.locator("input[type=file]").setInputFiles({name:"events.xml",mimeType:"application/xml",buffer:Buffer.from(xml)});
    await expect(modal.locator("output")).toContainText(expected);
    await expect(modal.getByRole("button", { name: /^Close preview and go to event:/ })).toHaveCount(0);
  }
});

async function previewXml(page, rows) {
  await page.evaluate(() => {
    if (window.xmlViewer) return;
    window.xmlViewer = "smoke-analyst";
    const original = window.fetch;
    window.fetch = async (url, options) => {
      const response = await original(url,options);
      if (!String(url).includes("timeline=load")) return response;
      return Response.json({ ...await response.json(), viewerId:window.xmlViewer, versions:[] });
    };
  });
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.getByRole("menuitem", { name:"Import events" }).click();
  const dialog = page.getByRole("dialog", { name:"Import events" });
  const instances = rows.map(([code,start,end]) => `<instance><code>${code}</code><start>${start}</start><end>${end}</end>
    <label><group>Player</group><text>QA Player</text></label></instance>`);
  await dialog.locator("input[type=file]").setInputFiles({
    name:"training.xml", mimeType:"application/xml",
    buffer:Buffer.from(`<file><ALL_INSTANCES>${instances.join("")}</ALL_INSTANCES></file>`),
  });
  await expect(dialog.locator("output")).toContainText("new");
  return dialog;
}

const xmlWrites = page => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip").map(r => r.body.clip));

test("XML import saves only selected rows, supports editing the original timeline and skips reimports", async ({ page }, testInfo) => {
  await setup(page);
  const rows = [["block defending",1.234,3],["block defending",1.234,3],["Build Up",2,4],["Corner",3,5],["Bad",4,3]];
  const dialog = await previewXml(page,rows);
  await expect(dialog.locator("output")).toHaveText("3 new · 1 duplicate · 1 invalid");
  await expect(dialog.locator("[data-save]")).toBeDisabled();
  await dialog.getByLabel("Phase for custom tags").selectOption("Set Pieces");
  await dialog.getByRole("button", { name: "Events 3" }).click();
  await dialog.getByLabel("Select row 3: Build Up").uncheck();
  expect(await xmlWrites(page)).toHaveLength(0);
  await dialog.screenshot({ path:testInfo.outputPath("xml-import.png") });
  await dialog.getByRole("button",{name:"Save 2 to timeline"}).click();
  await expect(dialog).toHaveCount(0);
  const imported = page.locator('[data-video-analysis-seek="clip-5"]');
  await expect(imported).toBeVisible();
  await expect(page.locator('[data-video-analysis-timeline-category-label="Tag / Corner"]')).toBeVisible();
  expect(await xmlWrites(page)).toMatchObject([
    { startMs:1234, endMs:3000, phase:"Out of Possession", subPhase:"Block Defending", players:[], note:"Players: QA Player", videoId, matchId },
    { startMs:3000, endMs:5000, phase:"Set Pieces", tags:["Corner"], videoId, matchId },
  ]);
  await imported.dblclick();
  await page.getByRole("button", { name:"Edit clip", exact:true }).click();
  await field(page,"note").fill("Updated original");
  await field(page,"startMs").fill("2");
  await field(page,"subPhase").selectOption("High Press vs GK");
  await page.locator("#video-analysis-clip-edit-dialog").screenshot({ path:testInfo.outputPath("xml-edit.png") });
  await page.getByRole("button",{name:"Update timeline"}).click();
  await expect(page.locator("#video-analysis-clip-edit-dialog")).not.toBeVisible();
  await popup(page).getByRole("button",{name:"Close",exact:true}).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(imported).toHaveAttribute("title", /High Press vs GK/);
  expect((await xmlWrites(page)).at(-1)).toMatchObject({ id:"clip-5", expectedRevision:1, startMs:2000, subPhase:"High Press vs GK", note:"Updated original" });
  expect(await writes(page)).toEqual([]);
  await previewXml(page,rows);
  await expect(dialog.locator("output")).toHaveText("1 new · 3 duplicates · 1 invalid");
  await dialog.getByRole("button",{name:"Cancel"}).click();
  expect(await xmlWrites(page)).toHaveLength(3);
});

test("XML import previews the timeline result for each code and retains its original reimport key", async ({ page }, testInfo) => {
  await setup(page);
  const creating = "IP.3 | Creating", defending = "OP | Defensive Sequences";
  const input = [[creating, 1250, 3250], [defending, 3400, 4800]];
  const modal = await previewXml(page, input);
  await expect(modal.locator("output")).toContainText("2 invalid");
  await modal.getByRole("button", { name: "Import options" }).click();
  await modal.getByLabel("Time unit in file").selectOption("1");
  await expect(modal.locator("[data-example=time]")).toContainText("0:00:01");
  await expect(modal.locator("[data-example=notes]")).toHaveText("Players: QA Player");
  await modal.getByLabel("Player names in notes").selectOption("");
  await expect(modal.locator("[data-example=notes]")).toHaveText("No player notes");
  await modal.getByLabel("Player names in notes").selectOption("Player");
  const target = modal.getByLabel("Save " + creating + " as");
  await expect(target).toHaveValue("tag");
  await target.selectOption("Creating Phase");
  await expect(modal.locator("span.fs-event-phase")).toHaveText("In Possession");
  await modal.getByLabel("Save " + defending + " as").selectOption("phase");
  await modal.screenshot({ path: testInfo.outputPath("destinations.png") });
  await expect(modal.getByLabel("Phase for " + defending)).toHaveValue("Out of Possession");
  expect(await xmlWrites(page)).toHaveLength(0);
  await modal.getByRole("button", { name: "Save 2 to timeline" }).click();
  await expect(modal).toHaveCount(0);
  expect(await xmlWrites(page)).toMatchObject([
    { startMs: 1250, endMs: 3250, subPhase: "Creating Phase", phase: "In Possession", tags: [],
      metadata: { clipKind: "subPhase", sportscodeEvent: { code: creating } }, note: "Players: QA Player" },
    { phase: "Out of Possession", subPhase: "Out of Possession", tags: [],
      metadata: { clipKind: "phase", sportscodeEvent: { code: defending } } },
  ]);
  const again = await previewXml(page, input);
  await again.getByRole("button", { name: "Import options" }).click();
  await again.getByLabel("Time unit in file").selectOption("1");
  await expect(again.locator("output")).toHaveText("0 new · 2 duplicates · 0 invalid");
});

test("XML import keeps the file spelling when overriding an automatic sub-phase match", async ({ page }) => {
  await setup(page);
  const name = "Build Up With GK";
  const modal = await previewXml(page, [[name, 1, 3]]);
  const choice = modal.getByLabel("Save " + name + " as");
  await expect(choice).toHaveValue("Build With GK");
  await choice.selectOption("tag");
  await modal.locator("[data-save]").click();
  await expect(modal).toHaveCount(0);
  expect(await xmlWrites(page)).toMatchObject([{ tags: [name], metadata: { sportscodeEvent: { code: name } } }]);
  const again = await previewXml(page, [[name, 1, 3]]);
  await expect(again.locator("output")).toHaveText("0 new · 1 duplicate · 0 invalid");
});

test("XML import applies name matching only to defaults and assigns missing phases without replacing explicit choices", async ({ page }) => {
  await setup(page);
  const modal = await previewXml(page, [["Build Up", 1, 2], ["Custom", 2, 3]]);
  await modal.getByRole("button", { name: "Import options" }).click();
  const auto = modal.getByLabel("Save Build Up as");
  await expect(auto).toHaveValue("Build Up");
  await modal.getByLabel("Save Custom as").selectOption("High Press");
  await modal.getByLabel("When names match").selectOption("tags");
  await expect(auto).toHaveValue("tag");
  await expect(modal.getByLabel("Save Custom as")).toHaveValue("High Press");
  await expect(modal.locator("[data-save]")).toBeDisabled();
  await modal.getByLabel("Phase for custom tags").selectOption("Set Pieces");
  await expect(modal.locator(".fs-event-required")).toBeHidden();
  await modal.locator("[data-save]").click();
  await expect(modal).toHaveCount(0);
  expect(await xmlWrites(page)).toMatchObject([
    { phase: "Set Pieces", tags: ["Build Up"], metadata: { clipKind: "tag" } },
    { phase: "Out of Possession", subPhase: "High Press", metadata: { clipKind: "subPhase" } },
  ]);
});

test("XML import groups codes, waits for the rate guard and resumes a partial batch without duplicate writes", async ({ page }, testInfo) => {
  await setup(page, { durationMs: 6_600_000 });
  const codes = ["OP | Defensive Sequences", "IP.1 | Building F/ Goalkeeper", "IP | Offensive Sequences",
    "IP.3 | Creating", "IP.4 | Finishing", "IP.4 | Goal Attempts", "Custom"];
  const rows = Array.from({ length: 669 }, (_, i) => [codes[i % codes.length], i + 1, i + 6]);
  const modal = await previewXml(page, [...rows, ...rows.slice(0, 79)]);
  await expect(modal.locator("output")).toHaveText("669 new · 79 duplicates · 0 invalid");
  await expect(modal.locator("[data-save]")).toBeDisabled();
  await expect(modal.getByLabel("Phase for OP | Defensive Sequences")).toHaveValue("Out of Possession");
  await modal.getByLabel("Phase for IP.4 | Goal Attempts").selectOption("Set Pieces");
  await modal.getByLabel("Save IP.3 | Creating as").selectOption("Creating Phase");
  await modal.getByLabel("Phase for custom tags").selectOption("Offensive Transition");
  await expect(modal.getByLabel("Phase for OP | Defensive Sequences")).toHaveValue("Out of Possession");
  await modal.screenshot({ path: testInfo.outputPath("codes.png") });
  await modal.getByLabel("Search preview").fill("creating");
  await modal.getByLabel("Select all matching events").uncheck();
  await expect(modal.locator("[data-selection]")).toHaveText("573 of 669 selected");
  await modal.getByLabel("Select all matching events").check();
  await modal.getByLabel("Search preview").clear();
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(modal.locator("[data-save]")).toBeInViewport();
  expect(await modal.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight)).toBe(true);
  await modal.screenshot({ path: testInfo.outputPath("codes-mobile.png") });
  await page.setViewportSize({ width: 1470, height: 753 });
  await modal.getByRole("button", { name: "Events 669" }).click();
  await modal.getByRole("button", { name: "Next page" }).click();
  await expect(modal.locator("[data-page]")).toHaveText("51 - 100 of 669");
  await page.evaluate(() => {
    const original = window.fetch;
    window.batches = [];
    window.fetch = async (url, options) => {
      if (!String(url).includes("action=import-events")) return original(url, options);
      const { clips, viewerId } = JSON.parse(options.body);
      if (viewerId !== window.xmlViewer) throw new Error("Account mismatch");
      const n = window.batches.push(clips.length);
      if (n === 1) return Response.json({ ok: false }, { status: 429, headers: { "Retry-After": "1" } });
      const savedIds = [];
      for (const clip of n === 3 ? clips.slice(0, 30) : clips) {
        const result = await original("/api/video-analysis?action=save-clip", {
          method: "POST", body: JSON.stringify({ action: "save-clip", clip }),
        });
        savedIds.push((await result.json()).clip.id);
      }
      return Response.json({ savedIds, failure: n === 3 ? "Partial import" : undefined });
    };
  });
  await modal.locator("[data-save]").click();
  await expect(modal.locator("[data-selection]")).toContainText("Resuming in");
  await expect(modal.getByRole("alert")).toContainText("62 of 669 saved");
  await modal.getByRole("button", { name: "Save 607 to timeline" }).click();
  await expect(modal).toHaveCount(0);
  const batches = await page.evaluate(() => window.batches);
  expect(batches.length).toBe(22); // 1 rejected + 2 accepted + 19 remaining
  expect(Math.max(...batches)).toBe(32);
  const saved = await xmlWrites(page);
  expect(saved.length).toBe(669);
  expect(new Set(saved.map(item => item.startMs)).size).toBe(669);
  expect(saved[0]).toMatchObject({ phase: "Out of Possession", tags: [codes[0]] });
  expect(saved[1]).toMatchObject({ phase: "In Possession", tags: [codes[1]] });
  expect(saved[3]).toMatchObject({ phase: "In Possession", subPhase: "Creating Phase", tags: [] });
  expect(saved.at(-1)).toMatchObject({ phase: "In Possession" });
  expect(saved[5].phase).toBe("Set Pieces");
  expect(saved[6].phase).toBe("Offensive Transition");
});

test("XML import refuses to write when another staff account becomes active", async ({ page }) => {
  await setup(page);
  const modal = await previewXml(page,[["Build Up",1,2]]);
  await page.evaluate(() => { window.xmlViewer = "another-analyst"; });
  await modal.locator("[data-save]").click();
  await expect(modal.getByRole("alert")).toContainText("0 of 1 saved");
  expect(await xmlWrites(page)).toHaveLength(0);
});

test("XML import stops between saves and resumes without duplicating saved events", async ({ page }) => {
  await setup(page);
  const modal = await previewXml(page,[["Build Up",1,2],["High Press",3,4]]);
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (url,options) => {
      if (String(url).includes("action=save-clip") && !window.finishFirstEvent) {
        await new Promise(resolve => { window.finishFirstEvent = resolve; });
      }
      return original(url,options);
    };
  });
  await modal.locator("[data-save]").click();
  await expect.poll(() => page.evaluate(() => Boolean(window.finishFirstEvent))).toBe(true);
  await modal.getByRole("button",{name:"Stop",exact:true}).click();
  await page.evaluate(() => window.finishFirstEvent());
  await expect(modal.getByRole("alert")).toContainText("1 of 2 saved");
  await modal.getByRole("button",{name:"Save 1 to timeline"}).click();
  await expect(modal).toHaveCount(0);
  expect((await xmlWrites(page)).map(clip => clip.startMs)).toEqual([1000,3000]);
});

test("3D never substitutes simulated players for a missing original video", async ({ page }) => {
  await setup(page);
  await row(page,"High Press").dblclick();
  await page.getByTitle("3D replay").click();
  await expect(page.locator("[data-player-pair-status]")).toHaveText("Reconnect the original video");
  await expect(page.locator("dialog.fs-pitch-replay")).toHaveCount(0);
});

for (const width of [1418,390,320]) test("FS replay camera, rendered pixels and controls at " + width, async ({ page }, info) => {
  await page.setViewportSize({width,height:758});
  await setupWithoutMotion(page);
  await row(page,"High Press").dblclick();
  if (width > 1000) {
    await page.getByTitle("Playlist sidebar").click();
    await expect.poll(() => queue(page).nth(1).evaluate(el => el.getBoundingClientRect().top > el.closest("ol").querySelector("button").getBoundingClientRect().top)).toBe(true);
    await queue(page).nth(1).click();
    await expect(queue(page).nth(1)).toHaveAttribute("aria-pressed","true");
  }
  await page.getByTitle("3D replay").click();
  await expect(page.locator("[data-player-pair-status]")).toHaveText("Body Motion is not installed in FS Companion");
  await expect(page.locator("dialog.fs-pitch-replay")).toHaveCount(0);
  await page.evaluate(async base64 => {
    const {openPitchReplay} = await import("/src/modules/video-analysis/timeline/timeline.pitch-replay.js");
    const file = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], "playlist.mp4", { type: "video/mp4" });
    const replay = openPitchReplay(document,{
      range:{startMs:500,endMs:5000}, at:500, sourceRange:{start:500,end:5000},
      file, isCurrent:()=>true,
      frame:ms=>({length:105,width:68,estimated:true,positions:[[ms/140,5],[0,-5]]}),
    });
    if (!replay?.open) throw new Error("Pitch replay did not open with the test video");
  }, readFileSync(mediaPath, "base64"));
  const panel = page.locator("dialog.fs-pitch-replay");
  const canvas = panel.locator("canvas");
  await expect(canvas).toBeVisible();
  const sample = () => canvas.evaluate(el => {
    const c = document.createElement("canvas");
    c.width=160; c.height=100;
    const ctx=c.getContext("2d");
    ctx.drawImage(el,0,0,160,100);
    const pixels = new Uint32Array(ctx.getImageData(0,0,160,100).data.buffer);
    return [new Set(pixels).size, pixels.reduce((n,x) => (n*31+x)>>>0,0)];
  });
  const before = await sample();
  expect(before[0]).toBeGreaterThan(20);
  await panel.getByText("Behind goal").click();
  expect((await sample())[1]).not.toBe(before[1]);
  await panel.getByText("Reverse", {exact:true}).click();
  await expect(panel.getByText("Reverse", {exact:true})).toHaveAttribute("aria-pressed", "true");
  await panel.getByText("Original", {exact:true}).click();
  await expect(panel.locator("video")).toBeVisible();
  await panel.getByLabel("Playback speed").selectOption("0.5");
  await expect(panel.locator("video")).toHaveJSProperty("playbackRate", 0.5);
  await panel.getByText("Overhead").click();
  await panel.getByText("Distance").click();
  await expect(panel.locator("output")).toContainText("m");
  await expect(panel.locator("header small")).toHaveText("Estimated pitch position");
  await panel.getByTitle("Play",{exact:true}).click();
  const moving = (await sample())[1];
  await expect.poll(async () => (await sample())[1]).not.toBe(moving);
  await panel.getByTitle("Pause").click();
  const currentMs = await panel.locator("video").evaluate(video => video.currentTime * 1000);
  expect(Math.abs(currentMs - Number(await panel.getByLabel("Replay time").inputValue()))).toBeLessThan(100);
  await panel.getByTitle("Reset view").click();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("pitch.png")});
  await panel.getByLabel("Loop").check();
  await panel.getByLabel("Playback speed").selectOption("2");
  await panel.getByLabel("Replay time").evaluate(input => {
    input.value = "4600";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => panel.locator("video").evaluate(el=>!el.seeking && el.currentTime>4.5)).toBe(true);
  await panel.getByTitle("Play",{exact:true}).click();
  await expect.poll(() => panel.locator("video").evaluate(el=>!el.paused && el.currentTime>=.5 && el.currentTime<3)).toBe(true);
  await panel.getByTitle("Pause").click();
  await panel.getByTitle("Close 3D replay").click();
  await expect(panel).toHaveCount(0);
});

test("CMD rows toggle selection and double-click opens every selected row", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").click();
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await expect(row(page, "High Press")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Build Up")).toHaveAttribute("aria-pressed", "true");
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await expect(row(page, "Build Up")).toHaveAttribute("aria-pressed", "false");
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await row(page, "High Press").dblclick();
  await expect(queue(page)).toHaveCount(4);
  expect(await queueIds(page)).toEqual([id(1), id(2), id(3), id(4)]);
});

test("CMD clips across rows retain selection through double-click; mixed row selection deduplicates", async ({ page }) => {
  await setup(page);
  await clip(page, "High Press", 2).click();
  await clip(page, "Build Up", 3).click({ modifiers: ["Meta"] });
  await clip(page, "High Press", 2).dblclick();
  expect(await queueIds(page)).toEqual([id(2), id(3)]);
  await expect(page.locator(`[data-clip-review-select="${id(2)}"]`)).toHaveAttribute("aria-pressed", "true");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await row(page, "High Press").click({ modifiers: ["Meta"] });
  await row(page, "High Press").dblclick();
  expect(await queueIds(page)).toEqual([id(1), id(2), id(3)]);
});

test("review chooses a new name or appends only missing clips without replacing earlier edits", async ({ page }, info) => {
  await setup(page);
  const add = popup(page).getByRole("button", { name: "Add to playlist", exact: true });
  const chooser = page.getByRole("dialog", { name: "Add to playlist", exact: true });
  const name = chooser.getByRole("textbox", { name: "Playlist name" });
  const select = chooser.getByRole("combobox");
  await row(page, "High Press").dblclick();
  await add.click();
  await expect(name).toHaveValue("High Press");
  await name.fill("   ");
  await expect(chooser.getByRole("button", { name: "Create & add 2 clips" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(chooser).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(await writes(page)).toEqual([]);
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("First review only");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await add.click();
  await name.fill("  Team meeting  ");
  await chooser.getByRole("button", { name: "Create & add 2 clips" }).click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await expect(page.locator("[data-playlist-name]")).toHaveValue("Team meeting");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();

  await row(page, "High Press").click();
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await row(page, "High Press").dblclick();
  await add.click();
  await expect(select).toHaveValue("");
  await expect(chooser.getByRole("button", { name: "Add 4 clips" })).toBeDisabled();
  await select.selectOption({ index: 1 });
  await expect(chooser.getByRole("status")).toHaveText("2 already in this playlist");
  await chooser.getByRole("button", { name: "Cancel" }).click();
  await expect(chooser).toHaveCount(0);
  expect(await writes(page)).toHaveLength(1);
  await add.click();
  await select.selectOption({ index: 1 });
  await page.screenshot({ path: info.outputPath("destination.png") });
  await chooser.getByRole("button", { name: "Add 2 clips" }).click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect(await queueIds(page)).toEqual([id(1), id(2), id(3), id(4)]);
  await expect(field(page, "note")).toHaveValue("First review only");
  await page.locator("[data-playlist-name]").fill("Meeting 2");
  await popup(page).getByRole("button", { name: "Save playlist" }).click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  const requests = await writes(page);
  expect(requests).toHaveLength(3);
  const rows = requests.at(-1).body.timeline.rows;
  expect(rows).toHaveLength(1);
  expect(rows[0].clipIds).toEqual([id(1), id(2), id(3), id(4)]);
  expect(rows[0].query.clipEdits[id(1)].note).toBe("First review only");
  expect(await page.evaluate(() => window.__videoAnalysisRequests.some(r => r.action === "save-clip"))).toBe(false);
});

test("one clip appends to the chosen playlist and keeps its original clips in order", async ({ page }) => {
  await setup(page);
  const add = popup(page).getByRole("button", { name: "Add to playlist", exact: true });
  const chooser = page.getByRole("dialog", { name: "Add to playlist", exact: true });
  await row(page, "High Press").dblclick();
  await queue(page).nth(1).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await add.click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await clip(page, "Build Up", 3).dblclick();
  await expect(page.locator("[data-clip-review-current]")).toHaveAttribute("data-clip-review-current", id(3));
  await add.click();
  await chooser.getByRole("combobox").selectOption({ index: 1 });
  await chooser.getByRole("button", { name: "Add clip", exact: true }).click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect(await queueIds(page)).toEqual([id(2), id(1), id(3)]);
  await expect(queue(page).nth(2)).toHaveAttribute("aria-pressed", "true");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await row(page, "High Press").dblclick();
  await add.click();
  await chooser.getByRole("button", { name: "Existing playlist" }).click();
  await expect(chooser.getByRole("combobox").locator("option").nth(1)).toHaveJSProperty("disabled", true);
  await expect(chooser.getByRole("button", { name: "Add 2 clips" })).toBeDisabled();
  await expect(chooser.getByRole("combobox")).toContainText("Already added");
  expect(await writes(page)).toHaveLength(2);
});

test("saved playlist preserves ordering and local edits after reopening without changing originals", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").click();
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Team meeting");
  await queue(page).nth(3).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowLeft");
  expect(await queueIds(page)).toEqual([id(1), id(4), id(2), id(3)]);
  await page.locator(`[data-clip-review-select="${id(1)}"]`).click();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("Only in this playlist");
  await field(page, "tags").fill("presentation, coaching");
  await field(page, "startMs").fill("0");
  await field(page, "duration").fill("1");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Unsaved");
  expect(await writes(page)).toEqual([]);
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect(await writes(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action === "save-clip"))).toEqual([]);
  const saved = (await writes(page)).at(-1).body.timeline;
  expect(saved.rows.at(-1).clipIds).toEqual([id(1), id(4), id(2), id(3)]);
  expect(saved.rows.at(-1).query.clipEdits[id(1)]).toMatchObject({
    note: "Only in this playlist", startMs: 0, endMs: 1000,
  });
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-video-analysis-playlist-row]")).toHaveCount(0);
  await openLibrary(page);
  const savedRow = savedList(page, "Team meeting");
  await expect(savedRow).toBeVisible();
  await savedRow.click();
  await expect(popup(page)).toBeVisible();
  expect(await queueIds(page)).toEqual([id(1), id(4), id(2), id(3)]);
  await expect(field(page, "note")).toHaveValue("Only in this playlist");
  await expect(field(page, "startMs")).toHaveValue("0");
  await expect(field(page, "endMs")).toHaveValue("1");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await savedRow.focus();
  await page.keyboard.press("Delete");
  await expect(page.locator(".platform-confirm-dialog")).toHaveCount(0);
  await savedRow.click();
  await page.locator("[data-playlist-name]").fill("Renamed meeting");
  await page.locator("[data-playlist-save]").click();
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect((await writes(page)).at(-1).body.timeline.rows).toHaveLength(1);
  await page.locator("[data-playlist-copy]").click();
  await page.locator("[data-playlist-name]").fill("Renamed meeting");
  await expect(page.locator("[data-playlist-status]")).toHaveText("Unsaved");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-clip-review-close-confirm]")).toBeVisible();
  await page.locator("[data-clip-review-keep]").click();
  await page.locator("[data-playlist-name]").fill("Player meeting");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect((await writes(page)).at(-1).body.timeline.rows).toHaveLength(2);
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "FS Player", exact: true }).click();
  await clip(page, "High Press", 1).click({ modifiers: ["Meta"] });
  await clip(page, "High Press", 1).dblclick();
  await expect(field(page, "note")).toHaveValue("Original 1");
  await expect(field(page, "tags")).toHaveValue("original");
  await expect(field(page, "startMs")).toHaveValue("1");
});

test("persisted playlists hydrate on a new page with their own order and tags", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Saved review");
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("Retained on reload");
  await field(page, "tags").fill("saved-tag");
  await page.getByRole("button", { name: "Back to video", exact: true }).click();
  await queue(page).first().focus();
  await page.keyboard.press("Alt+ArrowRight");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  const snapshot = await page.evaluate(async () => (await (await fetch("/api/video-analysis?action=timelines")).json()).timelines);
  await page.addInitScript(timelines => { window.__videoAnalysisSmokeTimelines = timelines; }, snapshot);
  await page.reload();
  await openLibrary(page);
  const savedRow = savedList(page, "Saved review");
  await expect(savedRow).toBeVisible();
  await savedRow.click();
  await expect(popup(page)).toBeVisible();
  expect(await queueIds(page)).toEqual([id(2), id(1)]);
  await page.locator(`[data-clip-review-select="${id(1)}"]`).click();
  await expect(field(page, "note")).toHaveValue("Retained on reload");
  await expect(field(page, "tags")).toHaveValue("saved-tag");
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
});

test("removal affects the playlist only and a failed save keeps changes available", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await page.locator("[data-video-analysis-clip-editor-delete]").click();
  await page.locator("[data-video-analysis-clip-editor-delete-confirm]").click();
  await expect(page.locator("[data-clip-review-current]")).toHaveAttribute("data-clip-review-current", id(2));
  await page.locator("[data-playlist-name]").fill("One clip");
  await page.evaluate(() => {
    const original = window.fetch;
    let fail = true;
    window.fetch = (url, options) => {
      if (fail && String(url).includes("action=save-timeline")) {
        fail = false;
        return Promise.resolve(Response.json({ ok: false, reason: "Timeline revision conflict" }, { status: 409 }));
      }
      return original(url, options);
    };
  });
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-review-playlist] [role=alert]")).toContainText("revision conflict");
  await expect(page.locator("[data-playlist-name]")).toHaveValue("One clip");
  await expect(page.locator("[data-clip-review-current]")).toHaveAttribute("data-clip-review-current", id(2));
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => ["archive-clip", "delete-clip", "save-clip"].includes(request.action)))).toEqual([]);
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(row(page, "High Press")).toContainText("(2)");
  await expect(clip(page, "High Press", 1)).toBeVisible();
});

test("drag reorders the bottom playlist and closing unsaved work asks before discarding", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  const second = page.locator(`[data-clip-review-select="${id(2)}"]`);
  const first = page.locator(`[data-clip-review-select="${id(1)}"]`);
  await second.dragTo(first, { targetPosition: { x: 5, y: 20 } });
  expect(await queueIds(page)).toEqual([id(2), id(1)]);
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-clip-review-close-confirm]")).toBeVisible();
  await page.locator("[data-clip-review-keep]").click();
  await expect(queue(page)).toHaveCount(2);
});

test("Tab follows the review order without reconnecting or leaving an edit or confirmation", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").click();
  await row(page, "Build Up").click({ modifiers: ["Meta"] });
  await row(page, "High Press").dblclick();
  const review = popup(page);
  const selected = index => expect(review).toHaveAttribute("data-video-analysis-clip-editor", id(index));
  await expect(queue(page)).toHaveCount(4);
  await expect(review.getByText("Video not connected", { exact: true })).toBeVisible();
  await review.locator("[data-playlist-copy]").focus();
  await page.keyboard.down("Tab");
  await selected(2);
  await expect(queue(page).nth(1)).toBeFocused();
  await page.keyboard.down("Tab");
  await page.keyboard.up("Tab");
  await selected(2);
  await page.keyboard.press("Shift+Tab");
  await selected(1);
  await page.keyboard.press("Alt+ArrowRight");
  expect(await queueIds(page)).toEqual([id(2), id(1), id(3), id(4)]);
  await page.keyboard.press("Tab");
  await selected(3);
  const name = review.locator("[data-playlist-name]");
  await name.fill("My clips");
  await name.press("Tab");
  await expect(name).not.toBeFocused();
  await selected(3);
  await review.locator("[data-clip-edit-open]").click();
  await field(page, "note").fill("Third clip draft");
  await field(page, "note").press("Tab");
  await selected(3);
  await review.getByRole("button", { name: "Back to video" }).click();
  await page.keyboard.press("Tab");
  await selected(4);
  await page.keyboard.press("Tab");
  await selected(4);
  await queue(page).last().press("Shift+Tab");
  await selected(3);
  await expect(field(page, "note")).toHaveValue("Third clip draft");
  await expect(name).toHaveValue("My clips");
  await page.keyboard.press("Escape");
  await review.locator("[data-clip-review-keep]").press("Tab");
  await expect(review.locator("[data-clip-review-close-confirm]")).toBeVisible();
  await selected(3);
  expect(await writes(page)).toEqual([]);
});

test("Tab navigates the presenter queue without intercepting modified shortcuts", async ({ page }) => {
  await page.addInitScript(() => {
    const items = ["a", "b", "c"].map(id => ({ id, clipId: id, title: id, startMs: 100, endMs: 300 }));
    window.__videoAnalysisInitialState = {
      view: "workspace", activeAnalysisRoomTab: "presentation",
      presentation: { mode: "presenter", selectedItemId: "a", current: { id: "review", sections: [{ id: "s", items }] } },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  const frame = page.locator(".video-analysis-presenter-frame");
  const next = page.locator("[data-video-analysis-presenter-next]");
  await expect(frame).toContainText("Clip 1 of 3");
  for (const key of ["ctrlKey", "metaKey", "altKey", "isComposing"]) {
    expect(await next.evaluate((button, key) => button.dispatchEvent(new KeyboardEvent("keydown",
      { key: "Tab", [key]: true, bubbles: true, cancelable: true })), key)).toBe(true);
  }
  await expect(frame).toContainText("Clip 1 of 3");
  await next.press("Tab");
  await expect(frame).toContainText("Clip 2 of 3");
  await page.keyboard.press("Shift+Tab");
  await expect(frame).toContainText("Clip 1 of 3");
});

test("Space never advances or exits a playlist and still types in its name", async ({ page }) => {
  await setup(page, { media: true });
  await row(page, "High Press").dblclick();
  const review = popup(page);
  const video = review.locator("[data-video-analysis-clip-preview]");
  await review.locator("[data-clip-preview-seek]").fill("0");
  const name = review.locator("[data-playlist-name]");
  await name.fill("Team");
  await name.press("Space");
  await name.pressSequentially("review");
  await expect(name).toHaveValue("Team review");
  await expect(video).toHaveJSProperty("paused", true);
  await review.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(review.locator("[data-playlist-status]")).toHaveText("Saved");
  await expect(review.locator("[data-clip-preview-play]")).toBeEnabled();
  await video.evaluate(el => { el.playbackRate = 0.25; });
  await review.locator("[data-playlist-present]").click();
  await expect(video).toHaveJSProperty("paused", false);
  await review.getByRole("button", { name: "Next clip" }).press("Space");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", id(1));
  await expect(video).toHaveJSProperty("paused", true);
  await review.locator("[data-playlist-end-presentation]").press("Space");
  await expect(review).toHaveClass(/is-presenting/);
  await expect(video).toHaveJSProperty("paused", false);
});

test("Present shows one title, plays saved order and restores the review controls", async ({ page }) => {
  await setup(page, { media: true });
  await row(page, "High Press").dblclick();
  const review = popup(page);
  const name = "Coaching review";
  await review.getByRole("textbox", { name: "Playlist name" }).fill(name);
  await queue(page).nth(1).dragTo(queue(page).nth(0), { targetPosition: { x: 7, y: 18 } });
  await expect.poll(() => queueIds(page)).toEqual([id(2), id(1)]);
  await review.getByRole("button", { name: "Add to playlist", exact: true }).click();
  await confirmNewPlaylist(page);
  await expect(review.locator("[data-playlist-status]")).toHaveText("Saved");
  await expect.poll(() => review.locator("[data-video-analysis-clip-preview]").evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await review.getByRole("button", { name: "Present", exact: true }).click();
  const stage = review.locator(".video-analysis-clip-editor__stage");
  const isFullscreen = () => stage.evaluate(el => el === el.ownerDocument.fullscreenElement);
  await expect.poll(isFullscreen).toBe(true);
  await expect(review.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(review.getByRole("textbox", { name: "Playlist name" })).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Draw", exact: true })).not.toBeVisible();
  const selected = () => review.getAttribute("data-video-analysis-clip-editor");
  await expect.poll(selected).toBe(id(2));
  await expect.poll(selected).toBe(id(1));
  expect(await isFullscreen()).toBe(true);
  await expect(review.getByRole("button", { name: "Present", exact: true })).toBeEnabled();
  await expect.poll(isFullscreen).toBe(false);
  await expect(review.getByRole("textbox", { name: "Playlist name" })).toHaveValue(name);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => /^(save|archive)-clips?$/.test(request.action)))).toEqual([]);
});

for (const [width, height, native] of [[1440, 820, true], [390, 844, false], [320, 640, false]]) test(`Present fills the screen and exits back to review at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height });
  if (!native) await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error("Fullscreen not allowed"));
  });
  await setup(page);
  await row(page, "High Press").dblclick();
  const review = popup(page);
  const stage = review.locator(".video-analysis-clip-editor__stage");
  const media = review.locator(".video-analysis-clip-editor__media");
  const present = review.getByRole("button", { name: "Present", exact: true });
  const exit = review.getByRole("button", { name: "Exit presentation", exact: true });
  const current = review.locator(".video-analysis-clip-review__now-playing");
  await review.getByRole("button", { name: "Add to playlist", exact: true }).click();
  await confirmNewPlaylist(page);
  await present.click();
  await expect(media).toBeFocused();
  await expect(exit).toBeVisible();
  await expect(review.getByRole("button", { name: "Close", exact: true })).not.toBeVisible();
  await expect(queue(page).first()).not.toBeVisible();
  await expect(current).toContainText("Clip 1 of 2");
  await expect(review.getByRole("button", { name: "Reconnect local file" })).toBeInViewport();
  await expect.poll(() => stage.evaluate(el => {
    const doc = el.ownerDocument;
    const { innerWidth, innerHeight } = doc.defaultView;
    const rect = el.getBoundingClientRect();
    return {
      native: doc.fullscreenElement === el,
      coversViewport: Math.abs(rect.width - innerWidth) <= 1 && Math.abs(rect.height - innerHeight) <= 1,
      overflow: [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight],
    };
  })).toEqual({ native, coversViewport: true, overflow: [0, 0] });
  await page.screenshot({ path: testInfo.outputPath("present-fullscreen.png") });
  await page.keyboard.press("Tab");
  await expect(current).toContainText("Clip 2 of 2");
  await page.keyboard.press("Shift+Tab");
  await expect(current).toContainText("Clip 1 of 2");
  await review.getByRole("button", { name: "Next clip" }).click();
  await expect(current).toContainText("Clip 2 of 2");
  if (native) {
    expect(await stage.evaluate(el => el === el.ownerDocument.fullscreenElement)).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
  } else await page.keyboard.press("Escape");
  await expect(present).toBeFocused();
  await expect(review.getByRole("textbox", { name: "Playlist name" })).toHaveValue("High Press");
  await expect(queue(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  await present.click();
  await expect(current).toContainText("Clip 1 of 2");
  await exit.click();
  await expect(present).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  expect(await writes(page)).toHaveLength(1);
});

for (const [width, height] of [[1470, 772], [390, 844], [320, 640]]) test(`playlist controls sit above the video and the queue stays below at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await setup(page, { media: true });
  await row(page, "High Press").dblclick();
  const header = popup(page).locator(".video-analysis-clip-editor__stage > header");
  await header.getByRole("button", { name: "Add to playlist", exact: true }).click();
  await confirmNewPlaylist(page);
  const tools = header.getByRole("group", { name: "Playlist controls" });
  const identity = header.locator("[data-playlist-identity]");
  await expect(identity.getByRole("textbox", { name: "Playlist name" })).toHaveValue("High Press");
  await expect(identity.getByRole("status")).toHaveText("Saved");
  await expect(identity.getByRole("heading")).toHaveText("High Press (2)");
  await expect(popup(page).locator("[data-playlist-status]")).toHaveCount(1);
  await expect(tools.getByRole("button", { name: "Copy playlist" })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Save playlist" })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Present", exact: true })).toBeEnabled();
  await expect(header.getByRole("button", { name: "Close", exact: true })).toBeInViewport();
  await expect(queue(page).first().locator(".video-analysis-clip-review__clip-name")).toHaveText("High Press");
  await expect.poll(() => page.locator("[data-video-analysis-clip-preview]").evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  const screen = await page.locator(".video-analysis-clip-editor__screen").boundingBox();
  const strip = await page.locator("[data-review-playlist]").boundingBox();
  const headerBounds = await header.boundingBox();
  const toolBounds = await tools.boundingBox();
  expect(headerBounds.y + headerBounds.height).toBeLessThanOrEqual(screen.y);
  expect(toolBounds.x + toolBounds.width).toBeLessThanOrEqual(headerBounds.x + headerBounds.width);
  expect(await tools.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(strip.y).toBeGreaterThan(screen.y + screen.height);
  expect(strip.y + strip.height).toBeLessThanOrEqual(height);
  expect(await page.locator("[data-review-playlist]").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await popup(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (width > 1000) expect(screen.height).toBeGreaterThan(height * .58);
  const pixels = await page.locator("[data-video-analysis-clip-preview]").evaluate(video => {
    const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 18;
    const ctx = canvas.getContext("2d"); ctx.drawImage(video, 0, 0, 32, 18);
    return [...ctx.getImageData(0, 0, 32, 18).data].filter(value => value > 30).length;
  });
  expect(pixels).toBeGreaterThan(700);
  await page.screenshot({ path: testInfo.outputPath(`playlist-${width}.png`) });
  expect(errors).toEqual([]);
});

test("read-only review does not expose playlist writes", async ({ page }) => {
  await setup(page, { canEdit: false });
  await row(page, "High Press").dblclick();
  await expect(page.locator("[data-playlist-save]")).toHaveCount(0);
  await expect(page.locator("[data-playlist-name]")).toBeDisabled();
});

test("saving the playlist freezes controls, rejects duplicate submits and retains a failed draft", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Team review");
  await page.evaluate(() => {
    const original = window.fetch;
    window.__saveAttempts = 0;
    window.fetch = async (url, options) => {
      if (String(url).includes("action=save-timeline") && ++window.__saveAttempts === 1) {
        await new Promise(resolve => { window.__finishFailedSave = resolve; });
        return Response.json({ ok: false, reason: "Save unavailable" }, { status: 503 });
      }
      return original(url, options);
    };
  });
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("Retain this draft");
  const editor = page.locator("#video-analysis-clip-edit-dialog");
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect(editor).not.toBeVisible();
  expect(await page.evaluate(() => window.__saveAttempts)).toBe(0);
  const save = page.locator("[data-playlist-save]");
  await save.click();
  await confirmNewPlaylist(page);
  await expect(save).toBeDisabled();
  await expect(page.locator("[data-playlist-name]")).toBeDisabled();
  await save.dispatchEvent("click");
  await expect.poll(() => page.evaluate(() => window.__saveAttempts)).toBe(1);
  await page.evaluate(() => window.__finishFailedSave());
  await expect(page.locator("[data-review-playlist] [role=alert]")).toHaveText("Save unavailable");
  await expect(save).toBeEnabled();
  await expect(field(page, "note")).toHaveValue("Retain this draft");
  await expect(page.locator("[data-playlist-status]")).toHaveText("Unsaved");
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("Retried draft");
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await save.click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect((await writes(page)).at(-1).body.timeline.rows[0].query.clipEdits[id(1)].note).toBe("Retried draft");
});

test("a later invalid draft cannot partially apply earlier edits", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "note").fill("First draft");
  await field(page, "startMs").fill("0");
  await page.getByRole("button", { name: "Back to video", exact: true }).click();
  await queue(page).nth(1).click();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "endMs").fill("invalid");
  await page.getByRole("button", { name: "Back to video", exact: true }).click();
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-review-playlist] [role=alert]")).toContainText("start and end");
  expect(await writes(page)).toEqual([]);
  await expect(queue(page).first().locator("[data-clip-review-dirty]")).toBeVisible();
  await queue(page).first().click();
  await expect(field(page, "note")).toHaveValue("First draft");
  await expect(field(page, "startMs")).toHaveValue("0");
  await queue(page).nth(1).click();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await field(page, "endMs").fill("4");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect((await writes(page))[0].body.timeline.rows[0].query.clipEdits[id(1)].note).toBe("First draft");
});

test("save and close retains failed work and closes only after verified persistence", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Save and close", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Add to playlist", exact: true });
  await expect(chooser.getByRole("button", { name: /^Create & add/ })).toBeDisabled();
  await chooser.getByRole("button", { name: "Cancel" }).click();
  await expect(popup(page)).toBeVisible();
  await expect(page.locator("[data-clip-review-close-confirm]")).toBeVisible();
  expect(await writes(page)).toEqual([]);
  await page.locator("[data-clip-review-keep]").click();
  await page.locator("[data-playlist-name]").fill("Saved before closing");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Save and close", exact: true }).click();
  await confirmNewPlaylist(page);
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-playlist-row]")).toHaveCount(0);
  await openLibrary(page);
  await expect(savedList(page, "Saved before closing")).toBeVisible();
  expect(await writes(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => ["save-clip", "archive-clip", "delete-clip"].includes(request.action)))).toEqual([]);
});

for (const width of [1418, 390, 320]) test(`Playlists preserves old lists, search, sorting and pagination at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(({ matchId, clipId }) => {
    window.__videoAnalysisSmokeTimelines = [{
      id: "9a4e615e-f3e7-4fc7-bb70-a02db63c9152", matchId, title: "Match timeline", revision: 8, updatedAt: "2026-11-12T12:00:00Z",
      rows: Array.from({ length: 75 }, (_, index) => ({
        id: `saved-${index}`, label: `Saved meeting ${String(index).padStart(2, "0")}`, kind: "manual", hidden: index === 74,
        clipIds: [clipId], query: { source: "fs-player-playlist", playlistKey: `key-${index}`, clipEdits: { [clipId]: { note: `Retained ${index}` } } },
      })),
    }];
  }, { matchId, clipId: id(1) });
  await setup(page);
  await expect(page.locator("[data-video-analysis-playlist-row]")).toHaveCount(0);
  await openLibrary(page);
  const library = page.getByRole("region", { name: "Playlist library" });
  await expect(library.getByText("76 playlists", { exact: true })).toBeVisible();
  await expect(library.getByRole("button", { name: "New playlist", exact: true })).toBeEnabled();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(50);
  await page.getByRole("combobox", { name: "Sort playlists" }).focus();
  await page.getByRole("combobox", { name: "Sort playlists" }).selectOption("name");
  await expect(page.getByRole("combobox", { name: "Sort playlists" })).toBeFocused();
  await expect(page.locator(".video-analysis-playlist-library__title").first()).toContainText("Football Science Review");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(26);
  await expect(library.getByRole("navigation", { name: "Playlist pages" })).toContainText("51\u201376 of 76");
  const search = library.getByRole("searchbox", { name: "Search playlists" });
  await search.fill("No such saved meeting");
  await expect(library.getByText("No matching playlists", { exact: true })).toBeVisible();
  await expect(search).toBeFocused();
  await search.fill("Saved meeting 74");
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(1);
  await expect(library.getByText("1 of 76 playlists", { exact: true })).toBeVisible();
  const item = library.locator("[data-playlist-library-item]");
  await expect(item.getByText("1 clip", { exact: true })).toBeVisible();
  await expect(item.getByText(/Nov.*2026/)).toBeVisible();
  await expect(item.getByRole("button", { name: "Play Saved meeting 74", exact: true })).toBeVisible();
  await savedList(page, "Saved meeting 74").click();
  await expect(popup(page)).toBeVisible();
  await expect(field(page, "note")).toHaveValue("Retained 74");
  await expect(popup(page).getByRole("button", { name: "Close", exact: true })).toHaveAttribute("title", "Close and return to Playlists");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(savedList(page, "Saved meeting 74")).toBeFocused();
  await page.getByRole("searchbox", { name: "Search playlists" }).fill("");
  await expect(page.locator("[data-playlist-library-item]")).toHaveCount(50);
  expect(await library.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`playlist-library-${width}.png`), fullPage: true });
  expect(await writes(page)).toEqual([]);
  await page.locator('[data-video-analysis-presentation-open="presentation-1"]').click();
  await expect(page.locator(".video-analysis-presentation-builder-v2")).toBeVisible();
});

test("a saved playlist from another match opens from Playlists without inheriting timeline selection", async ({ page }) => {
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Earlier match review");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  const snapshot = await page.evaluate(async () => (await (await fetch("/api/video-analysis?action=timelines")).json()).timelines);
  await page.addInitScript(timelines => {
    window.__videoAnalysisSmokeTimelines = timelines;
    window.__videoAnalysisInitialState.match = { id: "11111111-1111-4111-8111-111111111111", title: "Different match" };
    window.__videoAnalysisInitialState.video = null;
  }, snapshot);
  await page.reload();
  await openLibrary(page);
  await savedList(page, "Earlier match review").click();
  await expect(popup(page)).toBeVisible();
  expect(await queueIds(page)).toEqual([id(1), id(2)]);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  expect(await writes(page)).toEqual([]);
});

test("saved library playback uses the existing video preview", async ({ page }) => {
  await setup(page, { media: true });
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Playable review");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await openLibrary(page);
  await page.getByRole("button", { name: "Play Playable review", exact: true }).click();
  const preview = page.locator("[data-video-analysis-clip-preview]");
  await expect.poll(() => preview.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: "Play clip", exact: true }).click();
  await expect.poll(() => preview.evaluate(video => video.currentTime)).toBeGreaterThan(1);
  await expect(page.getByRole("button", { name: "Pause clip", exact: true })).toBeVisible();
});

test("Clip Library opens one row and plays its original video at the clip range", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }));
  await setup(page);
  await page.getByRole("button", { name: "Clip Library", exact: true }).click();
  const entry = page.locator(`[data-video-analysis-clip="${id(1)}"]`);
  await entry.locator(".video-analysis-clip-library-card__source").click();
  const review = popup(page);
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", id(1));
  const chooser = page.waitForEvent("filechooser");
  await review.getByRole("button", { name: "Reconnect local file", exact: true }).click();
  await (await chooser).setFiles(mediaPath);
  const video = review.locator("[data-video-analysis-clip-preview]");
  const pausedAt = () => video.evaluate(element => element.paused && !element.seeking && element.currentTime);
  await expect.poll(pausedAt).toBeCloseTo(1.6, 2);
  await review.getByRole("slider", { name: "Clip position" }).press("Home");
  await expect.poll(pausedAt).toBeCloseTo(1, 2);
  await review.getByRole("button", { name: "Play clip", exact: true }).click();
  await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(1.05);
  await expect.poll(pausedAt).toBeCloseTo(1.6, 2);
  await review.getByRole("button", { name: "Close", exact: true }).click();
  await expect(entry.getByRole("button", { name: /Open High Press/ })).toBeFocused();
  expect(await writes(page)).toEqual([]);
});

test("Clip Library shares from the row with the tagged player and the matching original only", async ({ page }) => {
  const original = path.join(path.dirname(mediaPath), "away.mp4");
  execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=blue:size=160x90:rate=8",
    "-t", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", original]);
  const awayMatch = "933247d2-1104-47d2-9241-495ac5c872e1";
  const awayVideo = "933247d2-1104-47d2-9241-495ac5c872e2";
  const clipId = "933247d2-1104-47d2-9241-495ac5c872e3";
  await page.addInitScript(({ matchId, videoId, awayMatch, awayVideo, clipId, sourceIdentifier }) => {
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
    window.__videoAnalysisInitialState = {
      status: "ready", view: "workspace", activeAnalysisRoomTab: "match-report", canEdit: true,
      match: { id: matchId, title: "Home" }, video: { id: videoId, match_id: matchId },
      players: [{ id: "p1", name: "Alex Morgan" }],
    };
    window.__videoAnalysisSmokeClips = [{ id: clipId, match_id: awayMatch, video_id: awayVideo, video_duration_ms: 0,
      video_source_identifier: sourceIdentifier, start_ms: 5000, end_ms: 30000, players: [{ player_id: "p1", player_label: "Alex Morgan" }] }];
    window.__videoAnalysisSmokeRequest = (url) => {
      const action = url.searchParams.get("action");
      if (action === "player-clip-delivery-status") return Response.json({ deliveries: [] });
      if (action === "media-workspace" && url.searchParams.get("matchId") === awayMatch) return Response.json({ angles: [
        { matchId: awayMatch, videoId: awayVideo, localVideoIdentifier: sourceIdentifier, sourceId: "933247d2-1104-47d2-9241-495ac5c872e4" },
      ] });
    };
  }, { matchId, videoId, awayMatch, awayVideo, clipId, sourceIdentifier: registeredMp4Source(original) });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  const entry = page.locator(`[data-video-analysis-clip="${clipId}"]`);
  const trigger = entry.getByRole("button", { name: "Share with player", exact: true });
  await expect(entry.getByRole("button", { name: "Open source", exact: true })).toHaveCount(0);
  await trigger.click();
  const share = page.getByRole("dialog", { name: "Share with a player" });
  await expect(share.getByRole("combobox", { name: "Player", exact: true })).toHaveValue("p1");
  await share.getByText("Player app preview").click();
  await share.locator("textarea").fill("Good positioning");
  await expect(share.locator(".fs-delivery-preview")).toContainText("Alex Morgan");
  await expect(share.locator(".fs-delivery-preview")).toContainText("Good positioning");
  await page.evaluate(() => {
    Object.defineProperty(window, "showOpenFilePicker", { value: async () => { throw new DOMException("Dismissed", "AbortError"); } });
  });
  await share.getByRole("button", { name: "Reconnect original video" }).click();
  await expect(share.getByRole("button", { name: "Reconnect original video" })).toBeEnabled();
  await expect(share.getByRole("button", { name: "Review & share", exact: true })).toBeDisabled();
  const choose = async (file) => {
    const chooser = page.waitForEvent("filechooser");
    await share.getByRole("button", { name: "Reconnect original video" }).click();
    await (await chooser).setFiles(file);
  };
  await choose(mediaPath);
  await expect(share.getByText("This file is not the source for this clip.")).toBeVisible();
  await expect(share.getByRole("button", { name: "Review & share", exact: true })).toBeDisabled();
  await choose(original);
  await expect(share.getByRole("button", { name: "Review & share", exact: true })).toBeEnabled();
  await expect(share.getByRole("button", { name: "Reconnect original video" })).toBeHidden();
  await expect(share.locator("[data-player-clip-delivery-range]")).toHaveText("0:00:05 – 0:00:30 · 25 seconds");
  await share.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => /^(save-export-manifest|reserve-portable-media|complete-portable-media)$/.test(request.action)))).toEqual([]);
});

test("reconnecting video in a saved playlist returns to the same list entry", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }));
  await setup(page);
  await row(page, "High Press").dblclick();
  await page.locator("[data-playlist-name]").fill("Reconnect review");
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await openLibrary(page);
  const entry = savedList(page, "Reconnect review");
  await entry.click();
  const chooser = page.waitForEvent("filechooser");
  await popup(page).getByRole("button", { name: "Reconnect local file", exact: true }).click();
  await (await chooser).setFiles(mediaPath);
  await expect.poll(() => popup(page).locator("[data-video-analysis-clip-preview]").evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(entry).toBeFocused();
  expect(await writes(page)).toHaveLength(1);
});
