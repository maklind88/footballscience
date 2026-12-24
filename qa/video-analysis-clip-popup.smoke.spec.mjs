import { expect, test } from "@playwright/test";
import { confirmNewPlaylist } from "./helpers/video-analysis-playlist.mjs";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
const clipSelector = '.video-analysis-clip-block[data-video-analysis-seek="popup-clip"]:not([data-video-analysis-row-key^="playlist:"] *)';
const popupSelector = "[data-video-analysis-clip-editor]";
const field = (page, name) => page.locator(`[data-video-analysis-timeline-edit-field="${name}"]`);
const writes = page => page.evaluate(() => (window.__videoAnalysisRequests || []).filter(r => r.action === "save-clip"));
const edit = page => page.getByRole("button", { name: "Edit clip", exact: true }).click();
const back = page => page.getByRole("button", { name: "Back to video", exact: true }).click();
const expectSaved = async (page, { existing = false } = {}) => {
  await expect(page.locator("#video-analysis-clip-edit-dialog")).not.toBeVisible();
  await expect(page.locator(popupSelector)).toBeVisible();
  await page.getByRole("button", { name: existing ? "Save playlist" : "Add to playlist", exact: true }).click();
  if (!existing) await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
};

async function openTimeline(page, canEdit = true, durationMs = 625000, classification = {}) {
  await page.addInitScript(({ matchId, videoId, canEdit, durationMs, classification }) => {
    window.__videoAnalysisSmokeClips = [{
      id: "popup-clip", revision: 3, match_id: matchId, video_id: videoId,
      video_title: "Seattle 4 July - Match Camera (Wide Angle).mp4",
      start_ms: 67025, end_ms: 82025, sub_phase: "High Press", phase: "Out of Possession", outcome: "Neutral",
      players: [{ player_id: "p1", player_label: "Uno Shiragaki" }],
      tags: ["press"], notes: [{ note: "Original note" }],
      descriptors: [{ type: "unit", value: "Back Line" }],
      metadata: { clipKind: "player", source: "existing-coding" },
      ...classification,
    }];
    window.__videoAnalysisInitialState = {
      view: "workspace", canEdit,
      match: { id: matchId, title: "Seattle 4 July" },
      video: { id: videoId, match_id: matchId },
      source: { id: "source-1", match_id: matchId, video_id: videoId, local_video_identifier: "existing-video" },
      videoRef: { durationMs, displayName: "Seattle 4 July" },
      timeline: { laneMode: classification.metadata?.clipKind === "phase" ? "phase" : "player", selectedClipIds: [], zoom: 1, history: [] },
    };
  }, { matchId, videoId, canEdit, durationMs, classification });
  await page.goto("/qa/video-analysis-browser-smoke.html?clip-popup=1");
  await expect(page.locator(clipSelector)).toBeVisible();
}

for (const width of [1470, 390, 320]) {
  test(`clip popup opens on double click without a focus panel at ${width}px`, async ({ page }, testInfo) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 772 });
    await openTimeline(page);
    const timeline = page.locator("[data-video-analysis-timeline-module]");
    let timelineBox;
    await expect.poll(async () => {
      timelineBox = await timeline.boundingBox();
      return timelineBox?.height || 0;
    }).toBeGreaterThan(0);
    const height = timelineBox.height;
    await page.locator(clipSelector).click();
    await expect(page.locator(clipSelector)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(popupSelector)).toHaveCount(0);
    await expect(page.locator("[data-video-analysis-timeline-focus]")).toHaveCount(0);
    await expect.poll(async () => (await timeline.boundingBox())?.height).toBe(height);
    // Start a separate double click after the first selection.
    await page.waitForTimeout(460);
    await page.locator(clipSelector).dblclick();
    const popup = page.locator(popupSelector);
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("Uno Shiragaki");
    await expect(field(page, "startMs")).toHaveValue("67");
    await expect(field(page, "endMs")).toHaveValue("82");
    await expect(field(page, "duration")).toHaveValue("15");
    await expect(field(page, "startMs")).toBeHidden();
    const timingToggle = popup.getByRole("button", { name: "Edit clip", exact: true });
    await expect(timingToggle).toHaveAttribute("aria-expanded", "false");
    await expect(timingToggle).toHaveAttribute("title", "Edit clip");
    await expect(timingToggle).toHaveAttribute("aria-haspopup", "dialog");
    await expect(field(page, "phase")).toBeHidden();
    const pencilBox = await timingToggle.boundingBox();
    const closeBox = await popup.getByRole("button", { name: "Close", exact: true }).boundingBox();
    if (width > 760) {
      expect(pencilBox.x + pencilBox.width).toBeLessThanOrEqual(closeBox.x);
      expect(pencilBox.y + pencilBox.height / 2).toBe(closeBox.y + closeBox.height / 2);
    } else expect(pencilBox.y).toBeGreaterThanOrEqual(closeBox.y + closeBox.height);
    await expect(popup.locator("[data-video-analysis-clip-preview]")).toHaveCount(1);
    await expect(popup.getByRole("button", { name: "Reconnect local file" })).toBeVisible();
    await expect(popup.locator("[data-clip-preview-status]")).toHaveText("Video not connected");
    await expect(popup.getByText("Seattle 4 July - Match Camera (Wide Angle).mp4", { exact: true })).toBeInViewport();
    await expect(popup.locator("[data-clip-preview-play]")).toBeDisabled();
    await expect(popup.getByRole("group", { name: "Clip playback" })).toBeHidden();
    await expect(popup.getByRole("button", { name: "Draw", exact: true })).toBeDisabled();
    await expect(popup.getByRole("button", { name: "Previous clip" })).toHaveCount(0);
    await expect(popup.getByRole("button", { name: "Next clip" })).toHaveCount(0);
    await expect(popup.locator("[data-clip-review-current]")).toHaveAttribute("data-clip-review-current", "popup-clip");
    await expect(popup.locator("[data-clip-review-range]")).toHaveText("0:01:07 \u2013 0:01:22");
    const rangeBox = await popup.locator("[data-clip-review-range]").boundingBox();
    const screenBox = await popup.locator(".video-analysis-clip-editor__screen").boundingBox();
    expect(rangeBox.y).toBeGreaterThanOrEqual(screenBox.y + screenBox.height);
    const box = await popup.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(772);
    expect(await popup.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`clip-popup-${width}.png`) });
    await timingToggle.click();
    await expect(field(page, "startMs")).toBeVisible();
    await expect(field(page, "startMs")).toBeFocused();
    const editor = page.getByRole("dialog", { name: "Edit clip", exact: true });
    await expect(editor.getByRole("textbox", { name: "Start (s)", exact: true })).toHaveAttribute("inputmode", "numeric");
    await expect(editor.locator(".video-analysis-clip-editor__seconds > span")).toHaveText(["s", "s", "s"]);
    expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await popup.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const deleteButton = popup.locator("[data-video-analysis-clip-editor-delete]");
    await expect(deleteButton.locator("+ [data-video-analysis-timeline-edit-save]")).toHaveCount(1);
    const deleteBox = await deleteButton.boundingBox();
    const saveBox = await popup.locator("[data-video-analysis-timeline-edit-save]").boundingBox();
    expect(saveBox.x - deleteBox.x - deleteBox.width).toBeCloseTo(8, 1);
    expect(saveBox.y).toBe(deleteBox.y);
    await page.screenshot({ path: testInfo.outputPath(`clip-timing-tool-${width}.png`) });
    await field(page, "duration").fill("16");
    await page.keyboard.press("Escape");
    await expect(field(page, "startMs")).toBeHidden();
    await expect(popup.locator("[data-clip-review-range]")).toHaveText("0:01:07 \u2013 0:01:23");
    await expect(timingToggle).toBeFocused();
    await timingToggle.click();
    await expect(field(page, "duration")).toHaveValue("16");
    await field(page, "note").fill("Unsaved note");
    await page.locator("#video-analysis-clip-edit-dialog").getByRole("button", { name: "Done", exact: true }).focus();
    await page.keyboard.press("Tab");
    expect(await page.locator("#video-analysis-clip-edit-dialog").evaluate(el => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(popup).toBeVisible();
    await expect(timingToggle).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-clip-review-close-confirm]")).toBeVisible();
    await page.locator("[data-clip-review-discard]").click();
    await expect(popup).toHaveCount(0);
    await expect(page.locator(clipSelector)).toBeFocused();
    expect(await writes(page)).toEqual([]);
    await page.keyboard.press("F2");
    await expect(field(page, "note")).toHaveValue("Original note");
    await page.locator(popupSelector).getByRole("button", { name: "Close", exact: true }).click();
    expect(errors).toEqual([]);
  });
}

test("clip popup saves playlist timing and tags without editing the original", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "startMs").fill("65");
  await field(page, "duration").fill("20");
  await expect(field(page, "endMs")).toHaveValue("85");
  await field(page, "outcome").selectOption("Positive");
  await field(page, "tags").fill("press, regain");
  await field(page, "note").fill("Playlist note");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page);
  expect(await writes(page)).toEqual([]);
  await expect(field(page, "note")).toHaveValue("Playlist note");
  await page.keyboard.press("Escape");
  await expect(page.locator(popupSelector)).toHaveCount(0);
  await page.locator(clipSelector).dblclick();
  await expect(field(page, "startMs")).toHaveValue("67");
  await expect(field(page, "note")).toHaveValue("Original note");
});

test("saving a note leaves the existing millisecond boundaries intact", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "note").fill("Metadata only");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page);
  const saved = await page.evaluate(() => window.__videoAnalysisRequests.find(request => request.action === "save-timeline").body.timeline);
  expect(saved.rows[0].query.clipEdits["popup-clip"]).toMatchObject({ startMs: 67025, endMs: 82025, note: "Metadata only" });
  expect(await writes(page)).toEqual([]);
});

test("phase-only clips show real sub-phases and preserve the original on a notes-only save", async ({ page }) => {
  await openTimeline(page, true, 625000, { sub_phase: "Out of Possession", metadata: { clipKind: "phase" } });
  await page.locator(clipSelector).dblclick();
  await edit(page);
  const phase = field(page, "phase"), subPhase = field(page, "subPhase");
  await expect(phase).toHaveValue("Out of Possession");
  await expect(subPhase).toHaveValue("");
  await expect(subPhase.locator("option")).toHaveText(["No sub-phase", "High Press vs GK", "High Press", "Block Defending", "Box Defending"]);
  await phase.selectOption("Set Pieces");
  await expect(subPhase.locator("option")).toHaveText(["No sub-phase", "Defensive Set Pieces", "Offensive Set Pieces", "Throw-ins"]);
  await phase.selectOption("Out of Possession");
  await field(page, "note").fill("Phase-only review");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page);
  const lastEdit = () => page.evaluate(() => {
    const save = window.__videoAnalysisRequests.filter(request => request.action === "save-timeline").at(-1);
    return save.body.timeline.rows[0].query.clipEdits["popup-clip"];
  });
  expect(await lastEdit()).toMatchObject({ note: "Phase-only review", startMs: 67025, endMs: 82025 });
  expect(await lastEdit()).not.toHaveProperty("subPhase");

  await edit(page);
  await subPhase.selectOption("Block Defending");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page, { existing: true });
  expect(await lastEdit()).toMatchObject({ phase: "Out of Possession", subPhase: "Block Defending" });
  expect(await writes(page)).toEqual([]);
});

test("clip popup changes phase, sub-phase and principles without creating a new clip", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "phase").selectOption("In Possession");
  await expect(field(page, "subPhase")).toHaveValue("");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expect(page.locator(popupSelector).getByRole("alert")).toContainText("Choose a sub-phase");
  expect(await writes(page)).toEqual([]);
  await field(page, "subPhase").selectOption("Build Up");
  await back(page);
  await page.getByRole("button", { name: "MG Principles", exact: true }).click();
  await page.locator("[data-video-analysis-timeline-edit-principle]").first().check();
  await page.locator("[data-clip-principles-save]").click();
  await edit(page);
  await field(page, "note").fill("Build up with support");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page);
  expect(await writes(page)).toEqual([]);
  await expect(field(page, "note")).toHaveValue("Build up with support");
  await edit(page);
  await expect(field(page, "phase")).toHaveValue("In Possession");
  await expect(page.locator("[data-video-analysis-timeline-edit-principle]:checked")).toHaveCount(1);
  await field(page, "phase").selectOption("Offensive Transition");
  await field(page, "subPhase").selectOption("Offensive Transition");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page, { existing: true });
  await expect(field(page, "phase")).toHaveValue("Offensive Transition");
  expect(await writes(page)).toEqual([]);
});

test("Cancel, close and Escape restore only the current MG Principles selection", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  const tool = page.getByRole("button", { name: "MG Principles", exact: true });
  const picker = page.getByRole("dialog", { name: "MG Principles", exact: true });
  const checkboxes = page.locator("[data-video-analysis-timeline-edit-principle]");
  const first = checkboxes.nth(0), second = checkboxes.nth(1);
  const status = page.locator("[data-playlist-status]");

  await tool.click();
  await first.check();
  await expect(picker.locator("[data-clip-principles-selected]")).toHaveText("1 selected");
  await picker.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(status).toHaveText("Not saved");
  await expect(first).not.toBeChecked();

  await tool.click();
  await first.check();
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  await expect(status).toHaveText("Unsaved");
  await edit(page);
  await field(page, "note").fill("Keep this separate note");
  await back(page);

  for (const dismiss of [
    () => picker.getByRole("button", { name: "Cancel", exact: true }).click(),
    () => picker.getByRole("button", { name: "Close MG Principles", exact: true }).click(),
    () => page.keyboard.press("Escape"),
  ]) {
    await tool.click();
    await first.uncheck();
    await second.check();
    await dismiss();
    await expect(picker).toBeHidden();
    await expect(tool).toBeFocused();
    await expect(first).toBeChecked();
    await expect(second).not.toBeChecked();
    await expect(field(page, "note")).toHaveValue("Keep this separate note");
    await expect(status).toHaveText("Unsaved");
  }

  const acceptedId = await first.getAttribute("value");
  await expectSaved(page);
  const saved = await page.evaluate(() => window.__videoAnalysisRequests.find(request => request.action === "save-timeline").body.timeline);
  expect(saved.rows[0].query.clipEdits["popup-clip"]).toMatchObject({
    note: "Keep this separate note", miniGamePrincipleIds: [acceptedId],
  });
  expect(await writes(page)).toEqual([]);
});

test("clip popup uses the clicked row name in All Tags", async ({ page }) => {
  await openTimeline(page);
  await page.locator("[data-video-analysis-timeline-lane-select]").selectOption("all");
  const lane = page.locator('[data-video-analysis-timeline-category-label="Player / Uno Shiragaki"]').locator("..");
  await lane.locator(clipSelector).dblclick();
  await expect(page.locator(popupSelector).getByRole("heading")).toHaveText("Uno Shiragaki");
});

test("clip popup rejects invalid ranges and cancelling never writes", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  const popup = page.locator(popupSelector);
  await edit(page);
  const done = page.locator("#video-analysis-clip-edit-dialog").getByRole("button", { name: "Done", exact: true });
  for (const [end, message] of [["0:01:07", "Enter whole seconds"], ["82.025", "Enter whole seconds"], ["82,025", "Enter whole seconds"], ["60", "End must be after"], ["900", "End cannot exceed"]]) {
    await field(page, "endMs").fill(end);
    await done.click();
    await expect(popup.getByRole("alert")).toContainText(message);
    await expect(field(page, "endMs")).toBeVisible();
    await expect(field(page, "endMs")).toBeFocused();
  }
  await field(page, "endMs").fill("82");
  await field(page, "duration").fill("15.5");
  await done.click();
  await expect(popup.getByRole("alert")).toContainText("positive whole number");
  await expect(field(page, "duration")).toBeFocused();
  await back(page);
  await page.keyboard.press("Escape");
  await page.locator("[data-clip-review-discard]").click();
  expect(await writes(page)).toEqual([]);
});

test("playlist save failure retains local edits and prevents duplicate requests", async ({ page }) => {
  await openTimeline(page);
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      if (String(args[0]).includes("action=save-timeline")) {
        window.__popupSaveAttempts = (window.__popupSaveAttempts || 0) + 1;
        await new Promise(resolve => setTimeout(resolve, 150));
        return Response.json({ ok: false, reason: "Save unavailable" }, { status: 503 });
      }
      return original(...args);
    };
  });
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "note").fill("Keep this draft");
  await back(page);
  await page.locator("[data-playlist-save]").dispatchEvent("click");
  await page.locator("[data-playlist-save]").dispatchEvent("click");
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-review-playlist] [role=alert]")).toHaveText("Save unavailable");
  await expect(field(page, "note")).toHaveValue("Keep this draft");
  expect(await page.evaluate(() => window.__popupSaveAttempts)).toBe(1);
  expect(await writes(page)).toEqual([]);
});

test("clip popup is read only without editing permission", async ({ page }) => {
  await openTimeline(page, false);
  await page.locator(clipSelector).dblclick();
  await expect(field(page, "startMs")).toBeDisabled();
  await expect(page.locator("[data-clip-edit-open]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-timeline-edit-save]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-clip-editor-delete]")).toHaveCount(0);
  await page.getByRole("button", { name: "Clip details", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Clip details", exact: true })).toBeVisible();
  await expect(field(page, "note")).toBeVisible();
  await expect(field(page, "note")).toBeDisabled();
  await expect(field(page, "note")).toHaveValue("Original note");
  await back(page);
  await page.keyboard.press("Escape");
  expect(await writes(page)).toEqual([]);
});

test("removing the final playlist clip does not archive the original", async ({ page }) => {
  await openTimeline(page);
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await page.locator("[data-video-analysis-clip-editor-delete]").click();
  await page.locator("[data-video-analysis-clip-editor-delete-confirm]").click();
  await expect(page.locator("#video-analysis-clip-edit-dialog [role=alert]")).toContainText("Keep at least one");
  await expect(page.locator(clipSelector)).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "archive-clip"))).toEqual([]);
});

test("clip popup preserves code mode and keeps keyboard tagging out of the editor", async ({ page }) => {
  await openTimeline(page);
  await page.locator("[data-video-analysis-code-mode]").click();
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "note").fill("Press high");
  await field(page, "note").press("Enter");
  await field(page, "note").pressSequentially("Keep the unit together");
  await page.keyboard.press("Escape");
  await expect(page.locator("#video-analysis-clip-edit-dialog")).not.toBeVisible();
  await expect(page.locator(popupSelector)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-clip-review-close-confirm]")).toBeVisible();
  await page.locator("[data-clip-review-discard]").click();
  await expect(page.locator(popupSelector)).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  expect(await writes(page)).toEqual([]);
});

test("clip popup can extend the last clip when media duration is unknown", async ({ page }) => {
  await openTimeline(page, true, 0);
  await page.locator(clipSelector).dblclick();
  await edit(page);
  await field(page, "endMs").fill("120");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await expectSaved(page);
  await expect(field(page, "endMs")).toHaveValue("120");
  expect(await writes(page)).toEqual([]);
});

test("clip popup opens with two taps on a touch screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 772 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  try {
    await openTimeline(page);
    await page.locator(clipSelector).tap();
    await page.locator(clipSelector).tap();
    await expect(page.locator(popupSelector)).toBeVisible();
    expect(await writes(page)).toEqual([]);
  } finally { await context.close(); }
});
