import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";

const cards = ".video-analysis-clip-library-card";
const editor = "dialog.video-analysis-clip-editor";
const row = (page, id) => page.locator(`${cards}[data-video-analysis-clip="${id}"]`);
const archiveRequests = page => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action.startsWith("archive")));

async function openLibrary(page, withVideo = false, groupBy = "none") {
  const movie = withVideo ? execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=256x144:rate=25",
    "-t", "9", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]) : null;
  await page.addInitScript(({ data, groupBy }) => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const common = { matchId, videoId, matchTitle: "NCC - Denver", matchDate: "2026-11-01", eventType: "match",
      phase: "In Possession", subPhase: "Build Up", revision: 4 };
    window.__videoAnalysisSmokeClips = [
      { ...common, id: "a", startMs: 6000, endMs: 7300, players: [{ name: "A" }, { name: "B" }] },
      { ...common, id: "b", startMs: 1000, endMs: 2900, players: [{ name: "B" }] },
      { ...common, id: "c", startMs: 4000, endMs: 5000, created_by: "other-staff" },
      { ...common, id: "d", startMs: 3000, endMs: 4000, videoId: "other", videoSourceIdentifier: "other", videoTitle: "Away.mp4" },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace", status: "ready", activeAnalysisRoomTab: "match-report",
      clipLibrary: { groupBy, selectedClipIds: [] },
      match: { id: matchId }, video: { id: videoId, match_id: matchId, duration_ms: 9000 },
      videoRef: data ? { objectUrl: URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))],
        { type: "video/mp4" })), displayName: "Main.mp4", durationMs: 9000, localVideoIdentifier: "main" } : null,
    };
  }, { data: movie?.toString("base64"), groupBy });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator(cards)).toHaveCount(groupBy === "player" ? 5 : 4);
}

test("Clip Library keeps time near the date and gives principles the widest column", async ({ page }) => {
  await openLibrary(page);
  const headings = page.locator(".video-analysis-clip-library-columns > span");
  await expect(headings).toHaveText(["Clip / Date", "Time / Length", "Sub-phase", "Player", "Principles / Notes"]);
  const clip = row(page, "a");
  const measure = () => clip.evaluate(card => ["body", "timing", "phase", "players", "meta"].map(key => {
    const { x, y, width } = card.querySelector(".video-analysis-clip-library-card__" + key).getBoundingClientRect();
    return { x, y, width };
  }));
  for (const width of [1470, 1180, 1920]) {
    await page.setViewportSize({ width, height: 753 });
    const cells = await measure();
    expect(cells.map(c => c.x)).toEqual(await headings.evaluateAll(items => items.map(h => h.getBoundingClientRect().x)));
    expect(cells[1].x - cells[0].x).toBeLessThan(230);
    expect(cells[4].width).toBeGreaterThan(Math.max(...cells.slice(0, 4).map(c => c.width)));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const [, time, phase, player] = await measure();
  expect(time.y).toBeLessThan(phase.y);
  expect(phase.y).toBeLessThan(player.y);
});

async function drag(page, first, last, cancel = false) {
  const from = await first.boundingBox(), to = await last.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 3 });
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up();
}

async function expectSelected(page, ids) {
  await expect.poll(() => page.locator(`${cards}.is-selected`).evaluateAll(rows => rows.map(r => r.dataset.videoAnalysisClip))).toEqual(ids);
  await expect(page.locator(`${cards} input:checked`)).toHaveCount(ids.length);
  await expect(page.locator(editor)).toHaveCount(0);
}

test("Clip / Date uses the scheduled day, preserves fixture order and never borrows the open video's date", async ({ page }) => {
  await page.addInitScript(() => {
    const matches = [
      { id: "home", title: "NCC - Orlando", match_date: "2026-04-11", event_type: "match" },
      { id: "away", title: "NCC - Orlando", match_date: "2026-05-09", event_type: "match", schedule_event_id: "away-game" },
      { id: "session", title: "Seattle.mp4", match_date: "2026-05-01", schedule_event_id: "schedule-training-1" },
    ];
    const scheduleCandidates = [
      { scheduleEventId: "away-game", eventType: "match", title: "Orlando - NCC", matchDate: "2026-05-10" },
      { scheduleEventId: "schedule-training-1", eventType: "training", title: "MD+2 Training", matchDate: "2026-06-02" },
    ];
    window.__videoAnalysisSmokeClips = ["home", "away", "session", "unknown", "file"].map((id, i) => ({
      id, match_id: id, video_id: id, video_title: "Angle 1.mp4", match_title: "Angle 1.mp4",
      event_type: id === "unknown" ? "training" : "match", created_at: "2026-12-25",
      start_ms: i * 20000, end_ms: i * 20000 + 5000,
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace", status: "ready", activeAnalysisRoomTab: "match-report", match: matches[0],
      library: { status: "ready", matches, scheduleCandidates },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  for (const [id, title, date] of [
    ["home", "NCC - Orlando", "(11 April 2026)"],
    ["away", "Orlando - NCC", "(10 May 2026)"],
    ["session", "Training", "(2 June 2026)"],
    ["unknown", "Training", "No date"],
    ["file", "Match", "No date"],
  ]) {
    const cell = row(page, id).locator(".video-analysis-clip-library-card__body");
    await expect(cell.locator("strong")).toHaveText(title);
    await expect(cell.locator("p")).toHaveText(date);
  }
});

test("All videos filters by scheduled fixtures, separate training times and undated sessions", async ({ page }) => {
  await page.addInitScript(() => {
    const matches = ["game", "morning", "evening", "first", "second"].map((key, index) => ({
      id: "047ae189-107b-408c-9736-aba75171503" + index, title: key + ".mp4",
      schedule_event_id: key, event_type: index < 3 ? "match" : "training", clip_count: index + 1,
    }));
    const scheduleCandidates = [
      { scheduleEventId: "game", title: "Orlando - NCC", eventType: "match", matchDate: "2026-04-12" },
      { scheduleEventId: "morning", title: "MD-1", eventType: "training", matchDate: "2026-04-11", time: "09:00" },
      { scheduleEventId: "evening", title: "Recovery", eventType: "training", matchDate: "2026-04-11", time: "17:00" },
    ];
    window.__videoAnalysisSmokeMatches = matches;
    window.__videoAnalysisSmokeClips = matches.map(match => ({
      id: match.schedule_event_id, match_id: match.id, video_id: match.id, match_title: match.title,
      event_type: match.event_type, start_ms: 100, end_ms: 5100,
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace", status: "ready", activeAnalysisRoomTab: "match-report",
      library: { status: "ready", matches, scheduleCandidates },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  const source = page.getByRole("combobox", { name: "Search source" });
  const choices = [
    ["Orlando - NCC (12 April 2026)", "game"],
    ["Training (11 April 2026) · 09:00", "morning"],
    ["Training (11 April 2026) · 17:00", "evening"],
    ["Training (No date) · 4 clips", "first"],
    ["Training (No date) · 5 clips", "second"],
  ];
  await expect(source.locator("optgroup option")).toHaveText(choices.map(([label]) => label));
  for (const [label, id] of choices) {
    await source.selectOption({ label });
    await expect(page.locator(cards)).toHaveCount(1);
    await expect(row(page, id)).toBeVisible();
  }
  await source.selectOption("training");
  await expect(page.locator(cards)).toHaveCount(4);
  await source.selectOption("match");
  await expect(page.locator(cards)).toHaveCount(1);
  await expect(row(page, "game")).toBeVisible();
  await source.selectOption("all");
  await expect(page.locator(cards)).toHaveCount(5);
});

test("library supports toggle, ranges, reverse drag, additive drag, Escape and ordinary clicks", async ({ page }) => {
  await openLibrary(page);
  const a = row(page, "a"), b = row(page, "b"), c = row(page, "c"), d = row(page, "d");
  await a.click({ modifiers: ["Meta"] });
  await c.click({ modifiers: ["ControlOrMeta"] });
  await expectSelected(page, ["a", "c"]);
  await c.click({ modifiers: ["Meta"] });
  await expectSelected(page, ["a"]);
  // On macOS a physical Control-click invokes the context menu.
  await c.dispatchEvent("click", { ctrlKey: true });
  await expectSelected(page, ["a", "c"]);
  await c.dispatchEvent("click", { ctrlKey: true });
  await b.getByRole("checkbox").check();
  await d.getByRole("checkbox").click({ modifiers: ["Shift"] });
  await expectSelected(page, ["b", "c", "d"]);
  await drag(page, c, a, true);
  await expectSelected(page, ["b", "c", "d"]);
  await drag(page, c.getByRole("checkbox"), b);
  await expectSelected(page, ["b", "c"]);
  await page.keyboard.down("Meta");
  await drag(page, c, d);
  await page.keyboard.up("Meta");
  await expectSelected(page, ["b", "c", "d"]);
  await page.getByRole("button", { name: "Clear selection" }).click();
  await drag(page, a, d);
  await expectSelected(page, ["a", "b", "c", "d"]);
  await c.click();
  await expect(page.locator(editor)).toHaveAttribute("data-video-analysis-clip-editor", "c");
  await page.keyboard.press("Escape");
  await expectSelected(page, ["a", "b", "c", "d"]);
});

test("select all marks visible results without a grouping selector", async ({ page }) => {
  await openLibrary(page);
  await expect(page.getByLabel("Group clips by")).toHaveCount(0);
  const all = page.getByRole("checkbox", { name: "Select all visible clips" });
  await row(page, "c").getByRole("checkbox").check();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.click();
  await expectSelected(page, ["a", "b", "c", "d"]);
  await all.uncheck();
  await expectSelected(page, []);
});

test("pre-grouped selection keeps unrelated rows", async ({ page }) => {
  await openLibrary(page, false, "player");
  await row(page, "c").getByRole("checkbox").check();
  const group = page.getByRole("checkbox", { name: "Select all clips in B", exact: true });
  await group.check();
  await expect(page.getByRole("region", { name: "Clip organizer" })).toContainText("3 selected");
  await group.uncheck();
  await expectSelected(page, ["c"]);
});

test("Tab plays the next selected clip in display order and leaves the library selection intact", async ({ page }) => {
  await openLibrary(page, true);
  for (const id of ["d", "b", "a"]) await row(page, id).click({ modifiers: ["Meta"] });
  await page.getByRole("button", { name: "Play selected" }).click();
  const review = page.locator(editor);
  const video = review.locator("[data-video-analysis-clip-preview]");
  await expect(video).toHaveJSProperty("paused", false);
  await video.evaluate(el => { el.playbackRate = 0.25; });
  await expect.poll(() => video.evaluate(el => el.currentTime)).toBeGreaterThanOrEqual(6);
  await review.locator("[data-clip-preview-seek]").press("Tab");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "b");
  await expect(video).toHaveJSProperty("paused", false);
  await expect.poll(() => video.evaluate(el => el.currentTime >= 1 && el.currentTime < 2.9)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "d");
  await expect(review.getByText("Video not connected", { exact: true })).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "b");
  await page.keyboard.press("Escape");
  await expectSelected(page, ["a", "b", "d"]);
  expect(await archiveRequests(page)).toEqual([]);
});

test("Play selected respects displayed order, advances and never skips an unlinked source", async ({ page }) => {
  await openLibrary(page, true);
  for (const id of ["d", "b", "a"]) await row(page, id).click({ modifiers: ["Meta"] });
  await page.getByRole("button", { name: "Play selected" }).click();
  const review = page.locator(editor);
  await expect(review.locator("[data-clip-review-select]")).toHaveCount(3);
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "a");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "b");
  await expect(review).toHaveAttribute("data-video-analysis-clip-editor", "d");
  await expect(review.getByText("Video not connected", { exact: true })).toBeVisible();
  await expect(review.getByText("Away.mp4", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectSelected(page, ["a", "b", "d"]);
});

test("grouped rows can be selected together without playing duplicate clips", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 670 });
  await openLibrary(page, false, "player");
  await expect(row(page, "a")).toHaveCount(2);
  const first = await page.locator(cards).first().boundingBox();
  await page.mouse.move(first.x + 90, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + 90, 665, { steps: 5 });
  await expect(page.locator(`${cards} input:checked`)).toHaveCount(5);
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Play selected" })).toBeInViewport();
  await page.getByRole("button", { name: "Play selected" }).click();
  await expect(page.locator("[data-clip-review-select]")).toHaveCount(4);
});

test("only own clips can be deleted, cancel is inert, and deletion archives one revision only", async ({ page }) => {
  await openLibrary(page);
  await drag(page, row(page, "a"), row(page, "c"));
  const remove = id => row(page, id).getByRole("button", { name: "Delete clip" });
  const dialog = page.getByRole("alertdialog");
  await expect(remove("c")).toHaveCount(0);
  await remove("b").click();
  await expect(dialog).toContainText("NCC - Denver");
  await expect(dialog).toContainText("0:00:01");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await archiveRequests(page)).toEqual([]);
  await expectSelected(page, ["a", "b", "c"]);
  await remove("b").click();
  await dialog.getByRole("button", { name: "Delete clip" }).click();
  await expect(row(page, "b")).toHaveCount(0);
  await expect(page.locator(cards)).toHaveCount(3);
  await expectSelected(page, ["a", "c"]);
  expect(await archiveRequests(page)).toMatchObject([{ action: "archive-clip", body: { id: "b", expectedRevision: 4 } }]);
});

test("a rejected archive leaves the clip and selection intact", async ({ page }) => {
  await openLibrary(page);
  await page.evaluate(() => {
    window.__videoAnalysisSmokeRequest = url => url.searchParams.get("action") === "archive-clip"
      ? Response.json({ ok: false, reason: "Clip revision conflict" }, { status: 409 }) : null;
  });
  await row(page, "a").getByRole("checkbox").check();
  await row(page, "a").getByRole("button", { name: "Delete clip" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete clip" }).click();
  await expect(page.locator(".video-analysis-clip-library [role=alert]")).toBeVisible();
  await expectSelected(page, ["a"]);
});
