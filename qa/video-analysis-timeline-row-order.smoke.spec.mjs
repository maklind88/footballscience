import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import ffmpegPath from "ffmpeg-static";

const rows = "#analysisRoomWorkspace [data-video-analysis-row-key]";
const label = (page, name) => page.locator(`#analysisRoomWorkspace [data-video-analysis-row-drag="Sub-phase / ${name}"]`);
const order = page => page.locator(rows).evaluateAll(elements => elements.map(row => row.dataset.videoAnalysisRowKey));

async function open(page, count = 4, mixedOwners = false) {
  await page.addInitScript(({ count, mixedOwners }) => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const names = ["Build Up", "High Press", "Finishing Phase", "Throw-ins"];
    window.__videoAnalysisSmokeClips = Array.from({ length: count }, (_, i) => ({
      id: `clip-${i}`, match_id: matchId, video_id: videoId, sub_phase: names[i % names.length],
      phase: "Out of Possession", outcome: "Neutral", start_ms: (i + 1) * 1000, end_ms: (i + 1) * 1000 + 15000,
      players: i < 4 ? [] : [{ player_id: `p-${i}`, player_label: `Player ${String(i).padStart(2, "0")}` }], tags: [], descriptors: [],
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace", activeAnalysisRoomTab: "fs-player", match: { id: matchId, title: "Row order preview" }, video: { id: videoId, match_id: matchId },
      source: { id: "source-1", match_id: matchId, video_id: videoId, local_video_identifier: "existing-video" },
      videoRef: { durationMs: 120000, displayName: "Row order preview" },
      timeline: { laneMode: "all", zoom: 1, playheadMs: 0, selectedClipIds: [], history: [] },
    };
    if (mixedOwners) {
      Object.assign(window.__videoAnalysisSmokeClips[1], { created_by: "other-coach", visibility: "team" });
      window.__videoAnalysisInitialState.timeline.staffIds = [];
    }
  }, { count, mixedOwners });
  await page.goto("/qa/video-analysis-browser-smoke.html?row-order=1");
  await expect(page.locator(rows)).toHaveCount(count);
  await label(page, "High Press").hover({ trial: true });
}

async function beginDrag(page, source, target, after = false) {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const x = from.x + 45, y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 7, y, { steps: 2 });
  await expect(page.locator(".video-analysis-row-ghost")).toBeVisible();
  const targetY = ({ y, height }) => y + height * (after ? 0.75 : 0.25);
  await page.mouse.move(x, targetY(await target.boundingBox()), { steps: 5 });
  // Edge scrolling can move the target during the drag.
  await page.mouse.move(x, targetY(await target.boundingBox()));
}

async function beginRange(page, first, last, modifier) {
  await first.scrollIntoViewIfNeeded();
  await last.scrollIntoViewIfNeeded();
  const from = await first.boundingBox(), to = await last.boundingBox();
  await page.keyboard.down(modifier);
  await page.mouse.move(from.x + 45, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 45, to.y + to.height / 2, { steps: 5 });
}

test("CMD click and reverse drag add rows without reordering, seeking or saving tags", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 772 });
  await open(page);
  const original = await order(page);
  const build = label(page, "Build Up"), high = label(page, "High Press");
  const finishing = label(page, "Finishing Phase"), throws = label(page, "Throw-ins");
  const previews = page.locator(`${rows}.is-row-range-preview`);
  const playhead = page.locator(".video-analysis-fs-player-timeline .video-analysis-playhead");
  const before = await playhead.getAttribute("style");
  await build.click({ modifiers: ["Meta"] });
  await beginRange(page, throws, high, "Meta");
  await expect(previews).toHaveCount(2);
  await expect(high.locator("..")).toHaveClass(/is-row-range-preview/);
  await expect(finishing.locator("..")).not.toHaveClass(/is-row-range-preview/);
  await expect(page.locator(".video-analysis-row-ghost")).toHaveCount(0);
  await expect(throws).toHaveAttribute("aria-pressed", "false");
  await page.screenshot({ path: testInfo.outputPath("row-range-preview.png") });
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(previews).toHaveCount(0);
  for (const picked of [build, high, throws]) await expect(picked).toHaveAttribute("aria-pressed", "true");
  await expect(finishing).toHaveAttribute("aria-pressed", "false");

  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await beginRange(page, build, high, modifier);
  await expect(previews).toHaveCount(3);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.keyboard.up(modifier);
  await expect(previews).toHaveCount(0);
  await expect(finishing).toHaveAttribute("aria-pressed", "false");
  await throws.click({ modifiers: [modifier] });
  await expect(throws).toHaveAttribute("aria-pressed", "false");
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(high).toHaveAttribute("aria-pressed", "true");
  await expect(playhead).toHaveAttribute("style", before);
  expect(await order(page)).toEqual(original);
  await expect(page.locator("[data-video-analysis-clip-editor]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action?.startsWith("save-")))).toEqual([]);
});

const batchIds = (page, action) => page.evaluate(action => window.__videoAnalysisRequests
  .filter(request => request.action === action).map(request => request.body.ids), action);

async function undoRows(page, letToastExpire = false) {
  await expect(page.locator("[data-video-analysis-timeline-undo]")).toBeEnabled();
  await page.locator("[data-video-analysis-player-settings]").click();
  if (letToastExpire) {
    await page.clock.fastForward(2000);
    await expect(page.locator("[data-video-analysis-timeline-undo]")).toBeVisible();
  }
  await page.locator("[data-video-analysis-timeline-undo]").click();
}

test("multi-row Delete can be cancelled and the trash button archives overlapping rows only once", async ({ page }) => {
  await page.clock.install();
  await open(page, 5);
  const original = await order(page);
  for (const name of ["Build Up", "High Press", "Player 04"]) {
    await page.locator(rows + " .video-analysis-lane__label").filter({ hasText: name }).click({ modifiers: ["Meta"] });
  }
  await page.keyboard.press("Delete");
  await expect(page.locator(".platform-confirm-dialog")).toContainText("Delete 3 selected rows?");
  await expect(page.locator(".platform-confirm-message")).toContainText("3 unique tags");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".platform-confirm-dialog")).toHaveCount(0);
  expect(await batchIds(page, "archive-clips")).toEqual([]);
  await page.getByRole("button", { name: "Delete 3 selected rows" }).click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(page.locator(rows)).toHaveCount(2);
  expect((await batchIds(page, "archive-clips")).flat().sort()).toEqual(["clip-0", "clip-1", "clip-4"]);
  await expect(page.locator("[data-fs-delete-rows]")).toHaveCount(0);
  await undoRows(page, true);
  await expect.poll(() => order(page)).toEqual(original);
  expect((await batchIds(page, "restore-clips")).flat().sort()).toEqual(["clip-0", "clip-1", "clip-4"]);
});

test("multi-row modifier drag and Backspace delete the range, not just the last focused row", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 767 });
  await open(page);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await beginRange(page, label(page, "Throw-ins"), label(page, "High Press"), modifier);
  await expect(page.locator(rows + ".is-row-range-preview")).toHaveCount(2);
  await page.mouse.up();
  await page.keyboard.up(modifier);
  await expect(page.locator("[data-fs-delete-rows]")).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".platform-confirm-dialog")).toContainText("Delete 2 selected rows?");
  await page.locator("[data-platform-confirm-ok]").click();
  await expect.poll(() => batchIds(page, "archive-clips").then(ids => ids.flat().sort())).toEqual(["clip-1", "clip-3"]);
  await expect(label(page, "Build Up")).toBeVisible();
  await expect(label(page, "Finishing Phase")).toBeVisible();
});

test("multi-row deletion through Settings in Code mode excludes toggled-off rows", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Code mode", exact: true }).click();
  for (const name of ["Build Up", "High Press", "Throw-ins", "Build Up"]) {
    await label(page, name).click({ modifiers: ["ControlOrMeta"] });
  }
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.locator("[data-video-analysis-timeline-delete-selection]").click();
  await expect(page.locator(".platform-confirm-dialog")).toContainText("Delete 2 selected rows?");
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(page.locator(rows)).toHaveCount(2);
  expect((await batchIds(page, "archive-clips")).flat().sort()).toEqual(["clip-1", "clip-3"]);
});

test("multi-row deletion never archives another coach's tags or silently deletes a subset", async ({ page }) => {
  await open(page, 4, true);
  await label(page, "High Press").click({ modifiers: ["Meta"] });
  await label(page, "Build Up").click({ modifiers: ["Meta"] });
  await expect(page.locator("[data-fs-delete-rows]")).toHaveCount(0);
  await page.keyboard.press("Delete");
  await expect(page.getByText("Only your own visible tags can be deleted.")).toBeVisible();
  await expect(page.locator(".platform-confirm-dialog")).toHaveCount(0);
  expect(await batchIds(page, "archive-clips")).toEqual([]);
  expect(await batchIds(page, "archive-clip")).toEqual([]);
});

async function openImportedRows(page, interrupt = false) {
  await page.addInitScript(interrupt => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    window.__videoAnalysisSmokeClips = Array.from({ length: 502 }, (_, i) => ({
      id: `tag-${i}`, match_id: matchId, video_id: videoId, phase: "In Possession",
      sub_phase: i ? "Tag" : "Build Up", tags: i ? [i % 2 ? "IP.3 | Creating" : "IP.4 | Finishing"] : [],
      metadata: i ? { source: "sportscode-xml", clipKind: "tag" } : {}, outcome: "Neutral",
      start_ms: i * 10000, end_ms: i * 10000 + 5000, players: [], descriptors: [],
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace", activeAnalysisRoomTab: "fs-player", match: { id: matchId }, video: { id: videoId, match_id: matchId },
      source: { id: "source-1", match_id: matchId, video_id: videoId },
      videoRef: { durationMs: 7200000 }, timeline: { laneMode: "all", selectedClipIds: [], history: [] },
    };
    let batch = 0;
    if (interrupt) window.__videoAnalysisSmokeRequest = url => {
      if (url.searchParams.get("action") === "archive-clips" && ++batch === 2) {
        return Response.json({ ok: false, reason: "Interrupted" }, { status: 400 });
      }
    };
  }, interrupt);
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator('[data-video-analysis-timeline-clip-count="502"]')).toBeVisible();
  for (const name of ["IP.3", "IP.4"]) {
    await page.locator(rows + " .video-analysis-lane__label").filter({ hasText: name }).click({ modifiers: ["Meta"] });
  }
  await page.keyboard.press("Delete");
  await expect(page.locator(".platform-confirm-message")).toContainText("501 unique tags");
  await page.locator("[data-platform-confirm-ok]").click();
}

test("multi-row XML selection over 500 tags deletes and restores in one step", async ({ page }) => {
  await openImportedRows(page);
  await undoRows(page);
  await expect(page.locator('[data-video-analysis-timeline-clip-count="502"]')).toBeVisible();
  const saved = await batchIds(page, "archive-clips");
  expect(saved.every(batch => batch.length <= 500)).toBeTruthy();
  expect(saved.flat().sort()).toEqual(Array.from({ length: 501 }, (_, i) => `tag-${i + 1}`).sort());
  expect(await batchIds(page, "restore-clips")).toEqual(saved);
});

test("multi-row interrupted deletion can undo the confirmed batch", async ({ page }) => {
  await openImportedRows(page, true);
  await expect(page.getByText("100 of 501 tags deleted", { exact: false })).toBeVisible();
  await undoRows(page);
  await expect(page.locator('[data-video-analysis-timeline-clip-count="502"]')).toBeVisible();
  expect(await batchIds(page, "restore-clips")).toEqual((await batchIds(page, "archive-clips")).slice(0, 1));
});

test("drag moves the whole row, persists after reload and leaves clip times untouched", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1470, height: 772 });
  await open(page);
  const original = await order(page);
  const geometry = () => page.locator(rows).evaluateAll(elements => Object.fromEntries(elements.map(row => [row.dataset.videoAnalysisRowKey,
    [...row.querySelectorAll("[data-video-analysis-seek]")].map(clip => ({ id: clip.dataset.videoAnalysisSeek,
      left: clip.style.left, width: clip.style.width, title: clip.title }))])));
  const before = await geometry();
  const press = label(page, "High Press");
  await beginDrag(page, press, label(page, "Build Up"));
  const sourceColumns = await press.locator("..").evaluate(row => getComputedStyle(row).gridTemplateColumns);
  expect(await page.locator(".video-analysis-row-ghost").evaluate(row => getComputedStyle(row).gridTemplateColumns)).toBe(sourceColumns);
  await page.screenshot({ path: testInfo.outputPath("drag-desktop.png") });
  await page.mouse.up();
  const expected = ["Sub-phase / High Press", ...original.filter(key => key !== "Sub-phase / High Press")];
  await expect.poll(() => order(page)).toEqual(expected);
  expect(await geometry()).toEqual(before);
  await expect(page.locator("[data-video-analysis-clip-editor]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-row-order-status]")).toContainText("position 1 of 4");
  await page.reload();
  await expect.poll(() => order(page)).toEqual(expected);
  expect(await geometry()).toEqual(before);
  await press.click();
  await expect(press).toHaveAttribute("aria-pressed", "true");
  await press.dblclick();
  await expect(page.locator("[data-video-analysis-clip-editor]")).toBeVisible();
  await expect(page.locator("[data-video-analysis-clip-editor]").getByRole("heading")).toHaveText("High Press");
  await page.locator("[data-video-analysis-clip-editor]").getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(press).toBeFocused();
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action === "save-clip"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("keyboard reorders in both directions and maintains focus at boundaries", async ({ page }) => {
  await open(page);
  const original = await order(page);
  const build = label(page, "Build Up");
  await build.focus();
  await page.keyboard.press("Alt+ArrowUp");
  expect(await order(page)).toEqual(original);
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => order(page)).toEqual([original[1], original[0], ...original.slice(2)]);
  await expect(build).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => order(page)).toEqual(original);
  await expect(build).toBeFocused();
});

test("clip navigation follows the reordered rows", async ({ page }) => {
  await open(page);
  await beginDrag(page, label(page, "High Press"), label(page, "Build Up"));
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(["Sub-phase / High Press", "Sub-phase / Build Up", "Sub-phase / Finishing Phase", "Sub-phase / Throw-ins"]);
  const clip = id => page.locator(`#analysisRoomWorkspace [data-video-analysis-seek="clip-${id}"]`);
  await clip(1).focus();
  await page.keyboard.press("Enter");
  await expect(clip(1)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(clip(0)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(clip(1)).toHaveAttribute("aria-pressed", "true");
});

test("escape and outside drops cancel without saving or opening the row", async ({ page }) => {
  await open(page);
  const original = await order(page);
  await beginDrag(page, label(page, "High Press"), label(page, "Build Up"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".video-analysis-row-ghost")).toHaveCount(0);
  expect(await order(page)).toEqual(original);
  await beginDrag(page, label(page, "High Press"), label(page, "Build Up"));
  await page.mouse.move(1, 1);
  await page.mouse.up();
  expect(await order(page)).toEqual(original);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(":row-order:")))).toEqual([]);
  await expect(page.locator("[data-video-analysis-clip-editor]")).toHaveCount(0);
});

test("mobile grip supports touch drag and code mode keeps the label readable", async ({ browser }, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  const original = await order(page);
  const press = label(page, "High Press"), build = label(page, "Build Up");
  await press.scrollIntoViewIfNeeded();
  const from = await press.locator("[data-video-analysis-row-grip]").boundingBox(), to = await build.boundingBox();
  const cdp = await context.newCDPSession(page);
  const point = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x, y: to.y + 2 }] });
  await expect(page.locator(".video-analysis-row-ghost")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("drag-mobile.png") });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => order(page)).toEqual(["Sub-phase / High Press", ...original.filter(key => key !== "Sub-phase / High Press")]);
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await expect.poll(() => press.evaluate(element => getComputedStyle(element).paddingLeft)).toBe("26px");
  await page.screenshot({ path: testInfo.outputPath("ordered-mobile-code-mode.png") });
  await context.close();
});

test("a long timeline scrolls to its last row without adding a second page scrollbar", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await open(page, 20);
  // Reproduce the platform's viewport-sized scroll container around the standalone fixture.
  await page.addStyleTag({ content: `
    body { margin: 0; }
    #analysisRoomWorkspace { height: 100vh; overflow: auto; }
  ` });
  const bottom = await page.locator(rows).last().evaluate(row => {
    const workspace = row.closest("#analysisRoomWorkspace");
    workspace.scrollTop = workspace.scrollHeight;
    return {
      scroll: workspace.scrollTop,
      gap: innerHeight - row.getBoundingClientRect().bottom,
      pageOverflow: document.scrollingElement.scrollHeight - innerHeight,
    };
  });
  expect(bottom.scroll).toBeGreaterThan(0);
  expect(bottom.gap).toBeGreaterThanOrEqual(0);
  expect(bottom.gap).toBeLessThan(32);
  expect(bottom.pageOverflow).toBe(0);
});

test("long timelines auto-scroll while dragging and escape preserves code mode", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 772 });
  await open(page, 40);
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  const station = page.locator("[data-video-analysis-fs-player-workstation]");
  await expect(station).toHaveClass(/is-code-mode/);
  const build = label(page, "Build Up");
  await build.hover({ trial: true });
  const scrollParent = await build.evaluate(element => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
        node.dataset.rowOrderTestScroll = "true";
        const rect = node.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, scrollTop: node.scrollTop };
      }
    }
    return null;
  });
  expect(scrollParent).not.toBeNull();
  const before = await order(page);
  const rect = await build.boundingBox();
  await page.mouse.move(rect.x + 45, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + 45, Math.min(scrollParent.bottom, 772) - 5, { steps: 5 });
  await expect(page.locator(".video-analysis-row-ghost")).toBeVisible();
  const scroll = page.locator('[data-row-order-test-scroll="true"]');
  await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeGreaterThan(scrollParent.scrollTop + 100);
  await page.screenshot({ path: testInfo.outputPath("drag-auto-scroll.png") });
  await page.mouse.up();
  await expect.poll(() => order(page)).not.toEqual(before);
  const after = await order(page);
  // A partly clipped row has a bounding box but may not receive pointerdown.
  await build.hover({ position: { x: 45, y: 8 } });
  const moved = await build.boundingBox();
  await page.mouse.down();
  await page.mouse.move(moved.x + 45, moved.y - 10, { steps: 2 });
  await expect(page.locator(".video-analysis-row-ghost")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(station).toHaveClass(/is-code-mode/);
  expect(await order(page)).toEqual(after);
  await expect(page.locator(".video-analysis-row-ghost")).toHaveCount(0);
});

test("reordering during video playback keeps the same video playing at its current time", async ({ page }) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "fs-row-order-media-"));
  try {
    const media = path.join(directory, "row-order.mp4");
    execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15",
      "-t", "20", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", media]);
    await open(page);
    await page.locator("[data-video-analysis-file]").setInputFiles(media);
    const video = page.locator("[data-video-analysis-video]");
    // Dismissing the file-link toast redraws the timeline rows.
    const linkNotice = page.locator(".video-analysis-toast");
    await expect(linkNotice).toHaveText("Video metadata saved.");
    await expect(linkNotice).toHaveCount(0);
    await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
    await page.locator("[data-video-analysis-play]").click();
    await expect.poll(() => video.evaluate(element => element.paused)).toBe(false);
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(.3);
    await video.evaluate(element => { window.__rowOrderOriginalVideo = element; });
    const initial = await video.evaluate(element => element.currentTime);
    const original = await order(page);
    await beginDrag(page, label(page, "Build Up"), label(page, "High Press"), true);
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(initial + .3);
    await expect(page.locator(".video-analysis-row-ghost")).toBeVisible();
    const beforeDrop = await video.evaluate(element => element.currentTime);
    await page.mouse.up();
    await expect.poll(() => order(page)).not.toEqual(original);
    expect(await video.evaluate(element => element === window.__rowOrderOriginalVideo)).toBe(true);
    await expect.poll(() => video.evaluate(element => element.paused)).toBe(false);
    expect(await video.evaluate(element => element.currentTime)).toBeGreaterThanOrEqual(beforeDrop - .05);
    expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action === "save-clip"))).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
