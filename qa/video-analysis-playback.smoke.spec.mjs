import { expect, test } from "@playwright/test";
import { confirmNewPlaylist } from "./helpers/video-analysis-playlist.mjs";
import { chooseVideoLibraryDate } from "./helpers/video-library-date.mjs";

const h264Mp4Fixture = Buffer.from("ftypisommp42moovtrakmdiahdlrstsdavc1", "latin1");

async function undoTimelineChange(page) {
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.locator("[data-video-analysis-timeline-undo]").click();
}

async function installDeterministicMedia(page) {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "error", {
      configurable: true,
      get() {
        return this.__videoAnalysisForcedError || null;
      },
    });
    const nativeLoad = HTMLMediaElement.prototype.load;
    HTMLMediaElement.prototype.load = function load() {
      if (this.matches?.("[data-video-analysis-video]")) return;
      return nativeLoad?.call(this);
    };
    const nativeAddEventListener = HTMLMediaElement.prototype.addEventListener;
    HTMLMediaElement.prototype.addEventListener = function addEventListener(type, listener, options) {
      if (type !== "error" || !this.matches?.("[data-video-analysis-video]") || typeof listener !== "function") {
        return nativeAddEventListener.call(this, type, listener, options);
      }
      const once = typeof options === "object" && options?.once === true;
      const wrapped = (event) => {
        if (!this.__videoAnalysisForcedError) return;
        listener.call(this, event);
        if (once) this.removeEventListener(type, wrapped, options);
      };
      const nextOptions = typeof options === "object" ? { ...options, once: false } : options;
      return nativeAddEventListener.call(this, type, wrapped, nextOptions);
    };
  });
}

async function installPreloadedVideoFixture(page, initializeState) {
  await installDeterministicMedia(page);
  await page.addInitScript(initializeState);
}

async function markVideoMetadataReady(page, duration = 55.5) {
  await page.evaluate((durationSeconds) => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "duration", { configurable: true, value: durationSeconds });
    video.dispatchEvent(new Event("loadedmetadata"));
  }, duration);
}

async function confirmPlatformDialog(page, expectedTitle = "") {
  const dialog = page.locator(".platform-confirm-dialog");
  await expect(dialog).toBeVisible();
  if (expectedTitle) {
    await expect(dialog.locator("h2")).toHaveText(expectedTitle);
  }
  await dialog.locator("[data-platform-confirm-ok]").click();
  await expect(dialog).toHaveCount(0);
}

async function installFixedDate(page, fixedIso = "2026-06-15T12:00:00.000Z") {
  await page.addInitScript((value) => {
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [value]));
      }

      static now() {
        return new RealDate(value).getTime();
      }

      static parse(input) {
        return RealDate.parse(input);
      }

      static UTC(...args) {
        return RealDate.UTC(...args);
      }
    }
    window.Date = FixedDate;
  }, fixedIso);
}

async function openScheduleDayForLocalVideo(page) {
  await expect(page.locator("[data-video-analysis-library]")).toBeVisible();
  await chooseVideoLibraryDate(page, "2026-06-02");
  const scheduleDay = page.getByLabel("Selected date, 02/06/2026").getByRole("button", { name: /MD\+2 Training/ });
  await expect(scheduleDay).toBeVisible();
  await scheduleDay.click();
  await expect(page.locator("[data-video-analysis-file]")).toHaveCount(1);
}

test("Video Analysis keeps the local video element stable after metadata loads", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await installDeterministicMedia(page);
  await page.addInitScript(() => {
    window.__videoPlayCalls = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        window.__videoPlayCalls += 1;
        return Promise.resolve();
      },
    });
  });

  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "match.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });

  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await markVideoMetadataReady(page);
  await expect(page.locator(".video-analysis-player__meta")).toContainText("Native playback ready");
  await expect(page.locator(".video-analysis-player__actions [data-video-analysis-prepare-playback]")).toHaveCount(0);

  await expect(page.locator(".video-analysis-player__meta")).toContainText("Native playback ready");
  await expect(page.locator(".video-analysis-player__actions [data-video-analysis-prepare-playback]")).toHaveCount(0);

  const stableAfterSameMetadata = await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.dispatchEvent(new Event("loadedmetadata"));
    return video === document.querySelector("[data-video-analysis-video]");
  });
  expect(stableAfterSameMetadata).toBe(true);

  const playButton = page.locator(".video-analysis-player [data-video-analysis-play]");
  await expect(playButton).toContainText("Play");
  await page.locator("[data-video-analysis-play]").click();
  await expect.poll(() => page.evaluate(() => window.__videoPlayCalls)).toBe(1);
  await expect(playButton).toContainText("Pause");
  await expect(playButton).toHaveAttribute("aria-label", "Pause");
  await page.evaluate(() => {
    document.querySelector("[data-video-analysis-video]")?.dispatchEvent(new Event("pause"));
  });
  await expect(playButton).toContainText("Play");
  await expect(playButton).toHaveAttribute("aria-label", "Play");

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisForcedError = { code: 4 };
    video.dispatchEvent(new Event("error"));
  });
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("Prepare a local H.264 playback copy");
  await expect(page.locator(".video-analysis-error[role='alert'] [data-video-analysis-prepare-playback]")).toBeVisible();
  await expect(page.locator(".video-analysis-toast")).toHaveCount(0);
  await expect(page.locator(".video-analysis-notifications")).toHaveCSS("position", "fixed");

  expect(pageErrors).toEqual([]);
});

test("Video Analysis pauses FS Player and ignores shortcuts after leaving Analysis Room", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.addInitScript(() => {
    window.__videoPlayCalls = 0;
    window.__videoPauseCalls = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get() {
        return this.__videoAnalysisPaused !== false;
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        this.__videoAnalysisPaused = false;
        window.__videoPlayCalls += 1;
        return Promise.resolve();
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value() {
        this.__videoAnalysisPaused = true;
        window.__videoPauseCalls += 1;
      },
    });
  });

  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);
  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "match.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  const linkNotice = page.locator(".video-analysis-toast");
  await expect(linkNotice).toHaveText("Video metadata saved.");
  await markVideoMetadataReady(page, 120);
  await expect(page.locator(".video-analysis-player__meta")).toContainText("Native playback ready");
  // File linking and dismissing its notice redraw the player and can resume an already-playing video.
  await expect(linkNotice).toHaveCount(0);

  await page.keyboard.press("Space");
  await expect.poll(() => page.evaluate(() => window.__videoPlayCalls)).toBe(1);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.paused)).toBe(false);

  await page.evaluate(() => {
    document.querySelector('[data-workspace-view="analysis-room"]')?.classList.remove("is-active");
  });
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.paused)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__videoPauseCalls)).toBeGreaterThan(0);

  await page.evaluate(() => { window.__videoPlayCalls = 0; document.body.focus(); });
  await page.keyboard.press("Space");
  await expect.poll(() => page.evaluate(() => window.__videoPlayCalls)).toBe(0);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.paused)).toBe(true);
});

test("Video Analysis contains horizontal trackpad swipes across FS Player modes", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get() {
        return this.__videoAnalysisPaused !== false;
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        this.__videoAnalysisPaused = false;
        return Promise.resolve();
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value() {
        this.__videoAnalysisPaused = true;
      },
    });
  });

  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);
  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "match.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await markVideoMetadataReady(page, 120);
  await expect(page.locator("body")).toHaveClass(/is-video-analysis-fs-player-active/);

  const dispatchHorizontalWheel = async (selector) => page.evaluate((targetSelector) => {
    const target = document.querySelector(targetSelector);
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -90,
      deltaY: 1,
      deltaMode: 0,
      clientX: 240,
      clientY: 160,
    });
    target.dispatchEvent(event);
    return {
      defaultPrevented: event.defaultPrevented,
      handled: Boolean(event.__videoAnalysisHandled),
      fsPlayerActive: document.body.classList.contains("is-video-analysis-fs-player-active"),
      fsPlayerCodeMode: document.body.classList.contains("is-video-analysis-fs-player-code-mode"),
    };
  }, selector);

  const videoFrameWheel = await dispatchHorizontalWheel(".video-analysis-video-frame");
  expect(videoFrameWheel.defaultPrevented).toBe(true);
  expect(videoFrameWheel.handled).toBe(true);
  expect(videoFrameWheel.fsPlayerActive).toBe(true);

  const historyGuard = await page.evaluate(async () => {
    const target = document.querySelector(".video-analysis-video-frame");
    target.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const beforeHref = window.location.href;
    const armedBefore = Boolean(window.history.state?.__footballScienceFsPlayerHistoryGuard);
    const depthBefore = Number(window.history.state?.__footballScienceFsPlayerHistoryGuardDepth || 0);
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 120));
    const afterFirstBackHref = window.location.href;
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 120));
    return {
      beforeHref,
      afterHref: window.location.href,
      armedBefore,
      depthBefore,
      afterFirstBackHref,
      armedAfter: Boolean(window.history.state?.__footballScienceFsPlayerHistoryGuard),
      depthAfter: Number(window.history.state?.__footballScienceFsPlayerHistoryGuardDepth || 0),
      fsPlayerActive: document.body.classList.contains("is-video-analysis-fs-player-active"),
      fsPlayerActiveOnHtml: document.documentElement.classList.contains("is-video-analysis-fs-player-active"),
    };
  });
  expect(historyGuard.armedBefore).toBe(true);
  expect(historyGuard.depthBefore).toBeGreaterThanOrEqual(3);
  expect(historyGuard.afterFirstBackHref).toBe(historyGuard.beforeHref);
  expect(historyGuard.afterHref).toBe(historyGuard.beforeHref);
  expect(historyGuard.armedAfter).toBe(true);
  expect(historyGuard.depthAfter).toBeGreaterThanOrEqual(3);
  expect(historyGuard.fsPlayerActive).toBe(true);
  expect(historyGuard.fsPlayerActiveOnHtml).toBe(true);

  const timelineWheel = await dispatchHorizontalWheel(".video-analysis-fs-player-timeline [data-video-analysis-timeline-pan]");
  expect(timelineWheel.defaultPrevented).toBe(true);

  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("body")).toHaveClass(/is-video-analysis-fs-player-code-mode/);
  const codeModeWheel = await dispatchHorizontalWheel(".video-analysis-code-window-dock");
  expect(codeModeWheel.defaultPrevented).toBe(true);
  expect(codeModeWheel.handled).toBe(true);
  expect(codeModeWheel.fsPlayerCodeMode).toBe(true);
});

test("Video Analysis tries native H264 MP4 playback before offering bridge prepare", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });

  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await expect(page.locator(".video-analysis-player__meta")).toContainText("H.264 / MP4");
  await expect(page.locator(".video-analysis-player__actions [data-video-analysis-prepare-playback]")).toHaveCount(0);

  await markVideoMetadataReady(page);
  await expect(page.locator(".video-analysis-player__meta")).toContainText("Native playback ready");
  await expect(page.locator(".video-analysis-player__actions [data-video-analysis-prepare-playback]")).toHaveCount(0);

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisForcedError = { code: 4 };
    video.dispatchEvent(new Event("error"));
  });
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("Prepare a local H.264 playback copy");
  await expect(page.locator(".video-analysis-error[role='alert'] [data-video-analysis-prepare-playback]")).toBeVisible();
});

test("Overview opens a compact search overlay from the calendar header", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1418, height: 766 });
  await installFixedDate(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1", { waitUntil: "domcontentloaded" });
  const bar = page.getByRole("region", { name: "Search videos and match days" });
  const calendar = page.getByRole("region", { name: "Video calendar overview" });
  const results = page.getByRole("region", { name: "Search results" });
  const query = bar.getByRole("searchbox");
  const date = calendar.getByRole("button", { name: "Go to date", exact: true });
  const type = bar.getByRole("combobox", { name: "Filter by type" });
  const refresh = bar.getByRole("button", { name: "Refresh" });
  const header = calendar.locator(".video-analysis-calendar-overview__header");
  await expect(calendar).toContainText("MD+2 Training");
  await expect(results).toBeHidden();
  await expect(type).toBeHidden();
  await expect(refresh).toBeHidden();
  await expect(query).not.toBeFocused();
  await query.click();
  await expect(results.getByRole("button", { name: /Angel City.*clips/ })).toBeVisible();
  await query.fill("31 May");
  await expect(results.getByRole("button", { name: /Angel City.*clips/ })).toBeVisible();
  await expect(results.getByRole("status")).toHaveText("1 result");
  expect(await results.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  await expect(calendar).toContainText("MD+2 Training");
  await query.press("ArrowDown");
  await expect(results.getByRole("button", { name: /Angel City.*clips/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(results).toBeHidden();
  await expect(query).toBeFocused();
  await query.fill("zz-no-such-video-zz");
  await expect(results).toContainText("No matches or training sessions found.");
  await expect(results.getByRole("status")).toHaveText("0 results");
  const layout = () => header.evaluate(el => {
    const rect = selector => el.querySelector(selector).getBoundingClientRect();
    const bounds = el.getBoundingClientRect();
    const title = rect("h2");
    const search = rect('input[type="search"]');
    const date = rect('.video-analysis-calendar-date');
    const results = rect("#video-library-search-results");
    const navigation = rect(".video-analysis-calendar-actions");
    return {
      compact: search.width >= 135 && search.width <= 230,
      afterTitle: search.left > title.right,
      beforeDate: search.right < date.left,
      centerOffset: (date.top + date.bottom - search.top - search.bottom) / 2,
      stacked: date.top >= search.bottom,
      overlayAligned: Math.abs(results.right - bounds.right) <= 1 && results.left >= bounds.left - 1,
      overlayBelow: results.top >= bounds.bottom && results.bottom <= document.documentElement.clientHeight,
      fits: navigation.right <= bounds.right && el.scrollWidth <= el.clientWidth,
    };
  });
  const desktop = await layout();
  expect(desktop.compact && desktop.afterTitle && desktop.beforeDate).toBe(true);
  expect(desktop.overlayAligned && desktop.overlayBelow && desktop.fits).toBe(true);
  expect(desktop.centerOffset).toBeCloseTo(0, 0);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const control of [query, date, type, refresh]) await expect(control).toBeVisible();
  const mobile = await layout();
  expect(mobile.stacked && mobile.overlayAligned && mobile.overlayBelow && mobile.fits).toBe(true);
  await query.fill("");
  await type.selectOption("training");
  await chooseVideoLibraryDate(page, "2026-06-02");
  await expect(results).toBeHidden();
  await query.click();
  await expect(results.getByRole("button", { name: /MD\+2 Training.*Needs video/ })).toBeVisible();
  await expect(results.getByRole("status")).toHaveText("1 result");
  await page.screenshot({ path: testInfo.outputPath("overview-search-mobile.png") });
  await page.setViewportSize({ width: 320, height: 640 });
  await query.scrollIntoViewIfNeeded();
  const small = await layout();
  expect(small.stacked && small.overlayAligned && small.overlayBelow && small.fits).toBe(true);
  expect(await results.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1418, height: 766 });
  await query.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("overview-search-desktop.png") });
  await calendar.getByRole("button", { name: "Today" }).click();
  await expect(results).toBeHidden();
  await query.click();
  await query.press("Enter");
  await expect(page.getByRole("button", { name: "FS Player", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".video-analysis-player")).toBeVisible();
});

test("Overview uses spare height for calendar weeks without squeezing them on short screens", async ({ page }, testInfo) => {
  await installFixedDate(page, "2026-12-02T12:00:00.000Z");
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({ url: "/styles.css" });
  await page.addStyleTag({ url: "/platform-navigation.css" });
  await page.locator(".platform-analysis-room-view").evaluate(workspace => {
    const content = document.createElement("div");
    content.className = "platform-content";
    workspace.replaceWith(content);
    content.append(workspace);
  });
  const calendar = page.getByRole("region", { name: "Video calendar overview" });
  await expect(calendar.getByRole("heading")).toHaveText("Dec 2026");
  const measure = () => calendar.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const weekdays = el.querySelector(".video-analysis-calendar-weekdays");
    const header = el.querySelector(".video-analysis-calendar-overview__header");
    const cells = [...el.querySelectorAll(".video-analysis-calendar-day")];
    const weekHeights = cells.filter((_, i) => i % 7 === 0).map(day => day.getBoundingClientRect().height);
    return {
      bottomGap: innerHeight - rect.bottom,
      viewportFits: rect.right <= innerWidth && rect.left >= 0,
      weekdayHeight: weekdays.getBoundingClientRect().height,
      headerHeight: header.getBoundingClientRect().height,
      weekHeights,
      scrolls: document.scrollingElement.scrollHeight > innerHeight,
    };
  });
  await page.setViewportSize({ width: 1418, height: 763 });
  const desktop = await measure();
  expect(desktop.bottomGap).toBeGreaterThan(12);
  expect(desktop.bottomGap).toBeLessThan(36);
  expect(desktop.viewportFits && !desktop.scrolls).toBe(true);
  await page.setViewportSize({ width: 1418, height: 1013 });
  const tall = await measure();
  expect(tall.bottomGap).toBeCloseTo(desktop.bottomGap, 0);
  expect(tall.headerHeight).toBe(desktop.headerHeight);
  expect(tall.weekdayHeight).toBe(desktop.weekdayHeight);
  expect(tall.weekHeights[0] - desktop.weekHeights[0]).toBeCloseTo(50, 0);
  await page.screenshot({ path: testInfo.outputPath("calendar-room-height-desktop.png") });

  await page.setViewportSize({ width: 390, height: 900 });
  const mobile = await measure();
  expect(mobile.bottomGap).toBeGreaterThan(78);
  expect(mobile.bottomGap).toBeLessThan(115);
  expect(mobile.viewportFits).toBe(true);
  expect(Math.min(...mobile.weekHeights)).toBeGreaterThanOrEqual(74);
  await page.screenshot({ path: testInfo.outputPath("calendar-room-height-mobile.png") });

  await page.setViewportSize({ width: 390, height: 520 });
  const short = await measure();
  expect(Math.min(...short.weekHeights)).toBeGreaterThanOrEqual(74);
  expect(short.scrolls).toBe(true);
  await page.evaluate(() => { document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight; });
  await expect.poll(async () => (await measure()).bottomGap).toBeGreaterThan(78);
});

test("Overview date picker browses independently and jumps only on day selection", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1418, height: 763 });
  await installFixedDate(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1", { waitUntil: "domcontentloaded" });
  const calendar = page.getByRole("region", { name: "Video calendar overview" });
  const date = calendar.getByRole("button", { name: "Go to date", exact: true });
  const controls = calendar.getByRole("group", { name: "Calendar navigation" });
  const previous = controls.getByRole("button", { name: "Previous month" }).and(controls.locator(":scope > button"));
  const picker = calendar.getByRole("dialog", { name: "Choose a date" });
  const pickerMonth = picker.getByRole("combobox", { name: "Month" });
  const results = page.getByRole("region", { name: "Search results" });
  const month = calendar.getByRole("heading");
  await expect(month).toHaveText("Jun 2026");
  await expect(date).toHaveText("");
  await expect(date).toHaveAttribute("title", "Go to date");
  await expect(date.locator('svg[aria-hidden="true"]')).toBeVisible();
  await date.click();
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("button", { name: "15 June 2026", exact: true })).toBeFocused();
  await picker.getByRole("button", { name: "Previous month" }).click();
  await expect(pickerMonth).toHaveValue("05");
  await expect(month).toHaveText("Jun 2026");
  const year = picker.getByRole("spinbutton", { name: "Year" });
  await year.fill("2025");
  await year.press("Tab");
  await expect(picker.getByRole("button", { name: "31 May 2025", exact: true })).toBeVisible();
  await expect(month).toHaveText("Jun 2026");
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(date).toBeFocused();
  await expect(date).toHaveText("");
  await date.click();
  await expect(pickerMonth).toHaveValue("06");
  await picker.getByRole("button", { name: "1 June 2026", exact: true }).press("ArrowLeft");
  const may31 = picker.getByRole("button", { name: "31 May 2026", exact: true });
  await expect(may31).toBeFocused();
  await expect(month).toHaveText("Jun 2026");
  await may31.press("Enter");
  await expect(picker).toBeHidden();
  await expect(date).toBeFocused();
  await expect(date).toHaveText("");
  await expect(date).toHaveAttribute("aria-description", "Selected date: 31/05/2026");
  await expect(month).toHaveText("May 2026");
  const selected = calendar.locator(".video-analysis-calendar-day.is-selected");
  await expect(selected).toHaveAttribute("aria-label", "Selected date, 31/05/2026");
  await expect(selected.getByRole("button", { name: /Angel City/ })).toBeVisible();
  await expect(results).toBeHidden();
  for (const width of [1418, 1180, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    expect(await controls.evaluate(group => {
      const [date, previous, today, next] = [...group.querySelectorAll(":scope > button")].map(el => el.getBoundingClientRect());
      const calendar = group.closest("section");
      return date.width === previous.width && date.height === previous.height && date.width === date.height
        && date.right < previous.left && previous.right < today.left
        && today.right < next.left && next.right <= calendar.getBoundingClientRect().right
        && group.scrollWidth <= group.clientWidth && calendar.scrollWidth <= calendar.clientWidth;
    })).toBe(true);
    await date.click();
    await expect.poll(() => picker.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`calendar-picker-${width}.png`) });
    await page.keyboard.press("Escape");
    await calendar.screenshot({ path: testInfo.outputPath(`calendar-date-${width}.png`) });
  }
  await previous.click();
  await expect(month).toHaveText("Apr 2026");
  await expect(date).not.toHaveAttribute("aria-description");
  await expect(selected).toHaveCount(0);
  await chooseVideoLibraryDate(page, "2026-05-31");
  await calendar.getByRole("button", { name: "Today" }).click();
  await expect(month).toHaveText("Jun 2026");
  await expect(date).not.toHaveAttribute("aria-description");
  await expect(calendar.locator(".is-today")).toHaveAttribute("aria-label", "Today, 15/06/2026");
});

test("Video Analysis shows a schedule-aware library and autosaves day links", async ({ page }) => {
  await installFixedDate(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });

  await expect(page.locator("[data-video-analysis-library]")).toBeVisible();
  await expect(page.locator(".video-analysis-calendar-overview").getByRole("searchbox")).toBeVisible();
  await expect(page.locator(".video-analysis-calendar-overview")).toContainText("Jun 2026");
  await expect(page.locator(".video-analysis-calendar-day.is-today")).toHaveAttribute("aria-label", "Today, 15/06/2026");
  await expect(page.locator(".video-analysis-calendar-overview")).toContainText("MD+2 Training");
  await expect(page.getByRole("region", { name: "Search results" })).toBeHidden();

  await page.locator('[data-video-analysis-library-filter="search"]').fill("Angel");
  await expect(page.locator(".video-analysis-library__list")).toBeVisible();
  await expect(page.locator(".video-analysis-library-row")).toHaveCount(1);
  await expect(page.locator(".video-analysis-library-row")).toContainText("Match #11 @ Angel City");
  await page.locator("summary[title='Edit day link']").click();
  await page.locator('[data-video-analysis-link-schedule]').first().selectOption("schedule-training-1");
  await expect.poll(() => page.evaluate(() => (
    window.__videoAnalysisRequests || []
  ).some((request) => request.action === "update-match-link" && request.body.scheduleEventId === "schedule-training-1"))).toBe(true);

  await page.locator('[data-video-analysis-library-filter="search"]').fill("");
  await chooseVideoLibraryDate(page, "2026-06-02");
  const selectedDay = page.getByLabel("Selected date, 02/06/2026");
  await expect(selectedDay.getByRole("button", { name: /Angel City.*1 clips/ })).toBeVisible();
  await page.getByRole("searchbox").click();
  const matches = page.getByRole("region", { name: "Search results" });
  await expect(matches.getByRole("status")).toHaveText("1 result");
  await expect(matches.getByRole("button", { name: /Angel City.*Training.*1 clips/ })).toBeVisible();
});

test("Video Analysis renders the FS Player Timeline module with lanes and clip blocks", async ({ page }) => {
  await page.addInitScript(() => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        // Use a measured short recording. A match without media has a 105-minute planning range.
        duration_ms: 20000,
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?timeline=1", { waitUntil: "domcontentloaded" });

  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toBeVisible();
  await expect(page.locator(".video-analysis-fs-player-timeline [data-video-analysis-timeline-module]")).toBeVisible();
  await expect(page.locator(".video-analysis-code-window-dock [data-video-analysis-code-window]")).toBeVisible();
  const activeRoomTab = page.locator(".analysis-room-tab.is-active");
  // Metadata loading can replace the tab between resolving it and reading CSS.
  await expect(activeRoomTab).toHaveCSS("color", "rgb(248, 255, 249)");
  await expect(activeRoomTab.locator(".analysis-room-tab-icon")).toHaveCSS("color", "rgb(248, 255, 249)");
  await expect(activeRoomTab.locator("span")).toHaveCSS("color", "rgb(248, 255, 249)");
  await expect.poll(() => page.evaluate(() => {
    const workspace = document.querySelector("[data-video-analysis-fs-player-workstation]")?.getBoundingClientRect();
    const code = document.querySelector(".video-analysis-code-window-dock")?.getBoundingClientRect();
    const deck = document.querySelector(".video-analysis-fs-player-deck")?.getBoundingClientRect();
    const timeline = document.querySelector(".video-analysis-fs-player-timeline")?.getBoundingClientRect();
    const ruler = document.querySelector(".video-analysis-timeline-ruler")?.getBoundingClientRect();
    const track = document.querySelector(".video-analysis-lane__track")?.getBoundingClientRect();
    return Boolean(
      workspace
        && code
        && deck
        && timeline
        && ruler
        && track
        && code.left < deck.left
        && Math.abs(timeline.left - code.left) < 8
        && Math.abs(timeline.right - deck.right) < 8
        && timeline.top >= deck.bottom
        && timeline.top - deck.bottom <= 16
        && ruler.left < deck.left
        && Math.abs(ruler.left - track.left) <= 1
        && Math.abs(ruler.right - deck.right) < 8
    );
  })).toBe(true);
  await expect(page.locator(".video-analysis-workspace-nav")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-timeline-module]")).toBeVisible();
  await expect(page.locator(".video-analysis-timeline-status")).toHaveCount(0);
  await expect(page.locator(".video-analysis-coding-panel")).toHaveCount(0);
  await expect(page.locator(".video-analysis-presentation")).toHaveCount(0);
  await expect(page.locator(".video-analysis-timeline-header")).toHaveCount(0);
  await expect(page.locator(".video-analysis-timeline-ruler")).toBeVisible();
  await expect(page.locator(".video-analysis-timeline-window-controls")).toHaveCount(0);
  await expect(page.locator(".video-analysis-timeline-tabs")).toHaveCount(0);
  const laneSelector = page.getByRole("combobox", { name: "Timeline view", exact: true });
  await expect(laneSelector).toBeVisible();
  await expect(laneSelector).toHaveValue("all");
  await expect(page.locator("[data-video-analysis-timeline-lane-select] option")).toHaveCount(5);
  await expect(laneSelector.locator("option").first()).toHaveText("All types");
  await expect(page.locator(".fs-review-stats")).toContainText("1 tag");
  await expect.poll(() => page.locator("[data-video-analysis-timeline-lane-select] option").evaluateAll((options) => (
    options.map((option) => option.value)
  ))).toEqual(["all", "phase", "subPhase", "player", "unit"]);
  await expect(page.locator(".video-analysis-lane__label").first()).toHaveText("Build Up (1)");
  await expect(page.locator(".video-analysis-timeline-controls")).toHaveCount(0);
  await expect(page.locator(".video-analysis-filters")).toHaveCount(0);
  await expect(page.locator(".video-analysis-intelligence")).toHaveCount(0);
  await expect(page.locator(".video-analysis-clip-list")).toHaveCount(0);
  const timelineTickLabels = await page.locator(".video-analysis-timeline-tick b").allTextContents();
  expect(new Set(timelineTickLabels).size).toBe(timelineTickLabels.length);
  expect(timelineTickLabels).toContain("0:00:02");
  await expect(page.locator(".video-analysis-template-builder")).toBeVisible();
  await expect(page.locator(".video-analysis-code-window-stats")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const scroll = document.querySelector(".video-analysis-code-window-dock .video-analysis-template-scroll");
    const styles = scroll ? window.getComputedStyle(scroll) : null;
    return {
      maxHeight: styles?.maxHeight || "",
      overflowY: styles?.overflowY || "",
    };
  })).toEqual({ maxHeight: "none", overflowY: "auto" });
  await expect(page.locator(".video-analysis-clip-block").first()).toBeVisible();
  await expect(page.locator(".video-analysis-playhead")).toHaveCount(1);
  await expect(page.locator(".video-analysis-playhead").first()).toBeVisible();
  await expect(page.locator(".video-analysis-playhead").first()).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".video-analysis-playhead-time")).toHaveCount(1);
  await expect(page.locator(".video-analysis-playhead-time")).toHaveCSS("opacity", "0");
  const firstClipStyle = await page.locator(".video-analysis-clip-block").first().getAttribute("style");
  expect(firstClipStyle).not.toContain("left:99.5%");

  const railBox = await page.locator(".video-analysis-playhead-rail").boundingBox();
  const stackBox = await page.locator(".video-analysis-lane-stack").boundingBox();
  expect(railBox).toBeTruthy();
  expect(stackBox).toBeTruthy();
  expect(railBox.height).toBeGreaterThan(stackBox.height);
  const playheadMarker = await page.evaluate(() => {
    const playhead = document.querySelector(".video-analysis-playhead");
    const firstTimeLabel = document.querySelector(".video-analysis-timeline-tick b");
    const before = window.getComputedStyle(playhead, "::before");
    const playheadRect = playhead.getBoundingClientRect();
    return {
      borderLeftWidth: before.borderLeftWidth,
      borderRightWidth: before.borderRightWidth,
      borderTopColor: before.borderTopColor,
      borderTopWidth: before.borderTopWidth,
      markerBottom: playheadRect.top + parseFloat(before.top || "0") + parseFloat(before.borderTopWidth || "0"),
      timeLabelTop: firstTimeLabel.getBoundingClientRect().top,
      width: before.width,
    };
  });
  expect(playheadMarker.width).toBe("0px");
  expect(playheadMarker.borderLeftWidth).toBe("6px");
  expect(playheadMarker.borderRightWidth).toBe("6px");
  expect(playheadMarker.borderTopWidth).toBe("9px");
  expect(playheadMarker.borderTopColor).toBe("rgb(225, 53, 45)");
  expect(playheadMarker.markerBottom).toBeLessThan(playheadMarker.timeLabelTop);
  expect(await page.locator(".video-analysis-playhead").first().getAttribute("role")).toBeNull();

  await page.locator("[data-video-analysis-timeline-category]").first().click();
  await expect(page.locator(".video-analysis-timeline-category-tray")).toHaveCount(0);
  await page.locator("[data-video-analysis-timeline-category]").first().click({ button: "right" });
  await expect(page.locator(".video-analysis-timeline-category-tray")).toContainText("1 clip selected");
  await expect(page.locator(".video-analysis-timeline-category-tray")).toContainText("Open clips");
  const playhead = page.locator(".video-analysis-playhead");
  const beforeMenuClick = await playhead.evaluate(element => element.style.left);
  await page.locator("[data-video-analysis-timeline-category-open]").click();
  await expect(page.locator(".video-analysis-timeline-category-view")).toBeVisible();
  expect(await playhead.evaluate(element => element.style.left)).toBe(beforeMenuClick);
  await expect(page.locator(".video-analysis-timeline-category-view button")).toHaveCount(1);
  await expect(page.locator("[data-video-analysis-timeline-trim-edge]")).toHaveCount(0);
  await page.locator('[data-video-analysis-seek="clip-1"]').first().click();
  await page.keyboard.press("ControlOrMeta+O");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "trim-clip")?.body?.clip || null
  ))).toMatchObject({
    id: "clip-1",
    startMs: 12000,
    endMs: 19000,
  });
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "trim-clip")?.body?.clip || null
  ))).toMatchObject({
    id: "clip-1",
    startMs: 12000,
    endMs: 18000,
  });
  await page.keyboard.press("ControlOrMeta+Shift+I");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "trim-clip")?.body?.clip || null
  ))).toMatchObject({
    id: "clip-1",
    startMs: 13000,
    endMs: 18000,
  });
  await page.keyboard.press("ControlOrMeta+I");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "trim-clip")?.body?.clip || null
  ))).toMatchObject({
    id: "clip-1",
    startMs: 12000,
    endMs: 18000,
  });
  await expect(page.locator(".video-analysis-clip-block").first()).toHaveAttribute("title", /0:00:12 - 0:00:18/);

  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(page.locator("[data-video-analysis-presentation-module]")).toBeVisible();
  await expect(page.locator(".video-analysis-playlist-library")).toBeVisible();
  await expect(page.locator(".video-analysis-playlist-library")).toContainText("Playlists");
  await expect(page.locator(".video-analysis-playlist-library__row")).toContainText("Football Science Review");
  await expect(page.locator("[data-video-analysis-presentation-library-search]")).toBeVisible();
  await page.locator('[data-video-analysis-presentation-open="presentation-1"]').click();
  await expect(page.locator(".video-analysis-presentation-builder-v2")).toBeVisible();
  await expect(page.locator(".video-analysis-presentation")).toContainText("Football Science Review");
  await expect(page.locator(".video-analysis-presentation")).toContainText("Playlist");
  await expect(page.locator(".video-analysis-presentation")).toContainText("Data Explorer");
  await expect(page.locator(".video-analysis-presentation")).toContainText("Meeting order");
  await expect(page.locator(".video-analysis-presentation")).toContainText("Clip prep");
  await expect(page.locator(".video-analysis-presentation-access")).toContainText("Share");
  await expect(page.locator(".video-analysis-smart-save-strip")).toBeVisible();
  await expect(page.locator(".video-analysis-presentation-source-clip")).toHaveCount(1);
  await expect(page.locator(".video-analysis-presentation-source-clip")).toContainText("Alex Morgan");
  await expect(page.locator(".video-analysis-smart-collections")).toContainText("Build Up Positive");
  await expect(page.locator(".video-analysis-presentation-outline-section")).toHaveCount(3);
  await expect(page.locator(".video-analysis-presentation .video-analysis-filters")).toHaveCount(0);
  await expect(page.locator(".video-analysis-presentation .video-analysis-intelligence")).toHaveCount(0);
  await expect(page.locator(".video-analysis-presentation .video-analysis-clip-list")).toHaveCount(0);
  await expect(page.locator(".video-analysis-presentation-source-clip__thumb")).toBeVisible();

  await page.locator(".video-analysis-smart-save-strip summary").click();
  await page.locator('[data-video-analysis-smart-draft="title"]').fill("High press wins");
  await page.locator("[data-video-analysis-smart-save]").click();
  await expect(page.locator(".video-analysis-smart-collections")).toContainText("High press wins");
  await page.locator(".video-analysis-smart-collection", { hasText: "High press wins" }).locator("[data-video-analysis-smart-share]").click();
  await page.locator(".video-analysis-smart-share-panel").locator('[data-video-analysis-smart-draft="targetType"]').selectOption("player");
  await page.locator(".video-analysis-smart-share-panel").locator('[data-video-analysis-smart-draft="targetId"]').selectOption("p2");
  await page.locator(".video-analysis-smart-share-panel").locator("[data-video-analysis-smart-share-add]").click();
  await expect(page.locator(".video-analysis-smart-share-panel .video-analysis-smart-share-targets")).toContainText("player:p2");
  await page.locator(".video-analysis-smart-share-panel").locator("[data-video-analysis-smart-share-save]").click();
  const smartShareRequest = await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-smart-collection-share-targets")?.body || null
  ))).toBeTruthy();
  const smartShareBody = await page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-smart-collection-share-targets")?.body || null
  ));
  expect(smartShareBody?.targets?.some((target) => target.targetType === "player" && target.targetId === "p2")).toBe(true);

  await page.locator(".video-analysis-presentation-access summary").click();
  await page.locator('[data-video-analysis-presentation-share-draft="targetType"]').selectOption("player");
  await page.locator('[data-video-analysis-presentation-share-draft="targetId"]').selectOption("p1");
  await page.locator("[data-video-analysis-presentation-share-add]").click();
  await expect(page.locator(".video-analysis-presentation-access")).toContainText("player:p1");
  await page.locator("[data-video-analysis-presentation-share-save]").click();
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-share-targets" || item.action === "save-presentation")?.body || null
  ))).toBeTruthy();
  const presentationShareRequest = await page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-share-targets" || item.action === "save-presentation") || null
  ));
  const presentationTargets = presentationShareRequest?.body?.targets || presentationShareRequest?.body?.presentation?.shareTargets || [];
  expect(presentationTargets.some((target) => target.targetType === "player" && target.targetId === "p1")).toBe(true);

  await page.locator("[data-video-analysis-presentation-add]").first().click();
  await expect(page.locator(".video-analysis-presentation-outline-item")).toHaveCount(1);
  await expect(page.locator(".video-analysis-presentation-outline-item")).toContainText("In Possession / Positive");
  await expect(page.locator(".video-analysis-presentation-outline-item__thumb")).toBeVisible();

  await page.getByRole("tab", { name: "Telestrate" }).click();
  await expect(page.locator(".video-analysis-drawing-builder")).toBeVisible();
  const drawingSurface = page.locator("[data-video-analysis-drawing-surface]");
  await expect(drawingSurface).toBeVisible();
  await expect(page.locator(".video-analysis-drawing-canvas")).toContainText(/Direct telestration layer|Local video source needed/);
  await drawingSurface.scrollIntoViewIfNeeded();
  const drawingSurfaceBox = await drawingSurface.boundingBox();
  expect(drawingSurfaceBox).toBeTruthy();
  await page.mouse.move(drawingSurfaceBox.x + 80, drawingSurfaceBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(drawingSurfaceBox.x + 220, drawingSurfaceBox.y + 150);
  await page.mouse.up();
  await expect(page.locator(".video-analysis-drawing-layer-list li")).toHaveCount(1);
  await expect(page.locator(".video-analysis-drawing-layer-list")).toContainText("arrow");
  await page.locator('[data-video-analysis-draw-tool="text"]').click();
  await drawingSurface.scrollIntoViewIfNeeded();
  const textDrawingSurfaceBox = await drawingSurface.boundingBox();
  expect(textDrawingSurfaceBox).toBeTruthy();
  await page.mouse.move(textDrawingSurfaceBox.x + 520, textDrawingSurfaceBox.y + 105);
  await page.mouse.down();
  await page.mouse.move(textDrawingSurfaceBox.x + 560, textDrawingSurfaceBox.y + 135);
  await page.mouse.up();
  await expect(page.locator(".video-analysis-drawing-layer-list li")).toHaveCount(2);
  await page.locator(".video-analysis-drawing-overlay-input").fill("Trigger run");
  await expect(page.locator(".video-analysis-drawing-overlay-input")).toHaveValue("Trigger run");

  await page.getByRole("tab", { name: "Present" }).click();
  await expect(page.locator(".video-analysis-presenter-mode")).toBeVisible();
  await expect(page.locator(".video-analysis-presenter-queue-item")).toHaveCount(1);
  await expect(page.locator(".video-analysis-presenter-frame")).toContainText("arrow");
  await expect(page.locator(".video-analysis-presenter-frame")).toContainText("Clip 1 of 1");
  await page.locator("[data-video-analysis-presenter-freeze]").click();
  await expect(page.locator(".video-analysis-presenter-mode")).toHaveClass(/is-frozen/);
  await expect(page.locator(".video-analysis-player")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-timeline-module]")).toHaveCount(0);

  await page.getByRole("button", { name: "FS Player" }).click();
  await expect(page.locator("[data-video-analysis-timeline-module]")).toBeVisible();
  await expect(page.locator(".video-analysis-presentation")).toHaveCount(0);
  await expect(page.locator(".video-analysis-filters")).toHaveCount(0);
});

test("Video Analysis Clip Library filters clips by football metadata in one list", async ({ page }, testInfo) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoPlayCalls = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        window.__videoPlayCalls += 1;
        return Promise.resolve();
      },
    });
    const libraryClips = [
      {
        id: "clip-build-third",
        matchId: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        videoId: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        matchTitle: "Match #11 @ Angel City - May 31st",
        matchDate: "2026-05-31",
        eventType: "match",
        startMs: 12000,
        endMs: 27000,
        phase: "In Possession",
        subPhase: "Build Up",
        outcome: "Positive",
        players: [{ player_id: "player-8", player_label: "Player Eight" }],
        labels: [{ label_type: "mini_game_principle", label_value: "third-player", label_text: "Third Player" }],
        descriptors: [{ descriptor_label: "Player Eight" }, { descriptor_label: "Third Player" }],
        notes: [{ note: "Finds the third player under pressure." }],
      },
      {
        id: "clip-press-counter",
        matchId: "7a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        videoId: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        matchTitle: "Training/IDP + Lift",
        matchDate: "2026-06-18",
        eventType: "training",
        startMs: 42000,
        endMs: 57000,
        phase: "Out of Possession",
        subPhase: "High Press",
        outcome: "Development",
        players: [{ player_id: "player-6", player_label: "Player Six" }],
        labels: [{ label_type: "mini_game_principle", label_value: "counterpress-five-seconds", label_text: "Counterpress 5s" }],
      },
    ];
    window.__videoAnalysisSmokeClips = libraryClips;
    window.__videoAnalysisSmokePlayers = [
      { id: "player-8", name: "Player Eight" },
      { id: "player-6", name: "Player Six" },
    ];
    window.__videoAnalysisInitialState = {
      status: "ready",
      view: "workspace",
      activeAnalysisRoomTab: "match-report",
      savedSearches: [{ id: "positive-review", title: "Positive review", search_json: { outcome: "Positive" } }],
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 90000,
        displayName: "Match #11 @ Angel City - May 31st.mp4",
      },
      localFileStatus: "native-ready",
      nativePlaybackReady: true,
      players: window.__videoAnalysisSmokePlayers,
      clips: libraryClips,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await expect(page.locator("[data-video-analysis-clip-library]")).toBeVisible();
  await expect(page.locator(".analysis-room-tab.is-active")).toContainText("Clip Library");
  const library = page.getByRole("region", { name: "Clip library", exact: true });
  await expect(library.locator(":scope > :first-child")).toHaveAttribute("aria-label", "Clip library filters");
  await expect(library.locator(".video-analysis-clip-library-hero")).toHaveCount(0);
  const filters = library.getByRole("region", { name: "Clip library filters", exact: true });
  const search = filters.getByRole("searchbox", { name: "Search clips" });
  const clearFilters = filters.getByRole("button", { name: "Clear filters", exact: true });
  const toggle = filters.getByRole("button", { name: /^Filters/ });
  const grouping = library.getByRole("combobox", { name: "Group clips by" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(filters.locator("[data-clip-facet] summary")).toHaveCount(0);
  await expect(grouping).toHaveCount(0);
  await expect(library.locator(".video-analysis-clip-library-group h3")).toHaveCount(0);
  await library.screenshot({ path: testInfo.outputPath("clip-library-default.png") });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(filters.locator('.video-analysis-clip-library__search > svg[aria-hidden="true"]')).toBeVisible();
  await expect(search).toHaveCSS("padding-inline-start", "34px");
  await expect(clearFilters).toHaveCSS("width", "36px");
  await expect(clearFilters.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(filters.locator("[data-clip-facet] summary")).toHaveCount(5);
  await expect(filters.getByLabel("Filter by staff", { exact: true })).toBeVisible();
  await expect(filters.getByRole("combobox", { name: "Search source" })).toHaveValue("all");
  await expect(page.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await expect(page.locator(".video-analysis-clip-library-card__time")).toHaveCount(0);
  const firstClip = library.locator('[data-video-analysis-clip="clip-build-third"]');
  await expect(firstClip.getByRole("checkbox", { name: "Select Build Up / In Possession at 0:00:12" })).toBeVisible();
  await expect(firstClip.locator(".video-analysis-clip-library-card__start")).toHaveText("0:00:12");
  await expect(firstClip.locator(".video-analysis-clip-library-card__outcome")).toHaveText("Positive");
  await expect(firstClip.locator("strong")).toHaveText("Match #11 @ Angel City - May 31st");
  await expect(firstClip.locator(".video-analysis-clip-library-card__phase b")).toHaveText("Build Up");
  await expect(firstClip.getByText("Player Eight", { exact: true })).toHaveCount(1);
  await expect(firstClip.getByText("Third Player", { exact: true })).toHaveCount(1);
  await expect(firstClip.getByRole("button", { name: "Add to playlist" })).toBeVisible();
  await expect(library.getByRole("region", { name: "Clip organizer" })).toContainText("2 situations");
  await expect(library.getByRole("region", { name: "Clip organizer" })).toContainText("2 tags · 0:00:30 video");
  await expect(page.locator("[data-video-analysis-clip-library-play-selected]")).toHaveCount(0);
  await expect(firstClip.locator(".video-analysis-clip-library-card__source")).toHaveText("(31 May 2026)");
  const training = library.locator('[data-video-analysis-clip="clip-press-counter"]');
  await expect(training.locator("strong")).toHaveText("Training");
  await expect(training.locator(".video-analysis-clip-library-card__source")).toHaveText("(18 June 2026)");
  await expect(page.locator(".video-analysis-clip-library-group").first()).toContainText("Build Up");

  await page.evaluate(() => {
    const fetchFixture = window.fetch;
    window.__clipLibraryTestQueries = [];
    window.fetch = (url, options) => {
      const { searchParams } = new URL(url, window.location.origin);
      const query = searchParams.get("search");
      if (searchParams.get("action") === "clips" && query) window.__clipLibraryTestQueries.push(query);
      return fetchFixture(url, options);
    };
  });
  const suggestions = library.getByRole("region", { name: "Clip search results" });
  await search.focus();
  await page.keyboard.type("angel under build", { delay: 20 });
  await expect(search).toHaveValue("angel under build");
  await expect(suggestions.getByRole("status")).toHaveText("1 clip");
  await expect(suggestions.getByRole("button", { name: /Build Up.*Angel City.*0:00:12/ })).toBeVisible();
  expect(await page.evaluate(() => window.__clipLibraryTestQueries)).toEqual(["angel under build"]);
  await expect(grouping).toHaveCount(0);
  await search.press("ArrowDown");
  await expect(suggestions.getByRole("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(suggestions).toBeHidden();
  await expect(firstClip).toBeFocused();

  const playerFilter = filters.getByLabel("Filter by player", { exact: true });
  await playerFilter.click();
  await filters.getByRole("checkbox", { name: "Player Eight" }).click();
  await search.fill("No such match");
  await expect(suggestions.getByRole("status")).toHaveText("No matching clips");
  await search.press("Escape");
  await expect(suggestions).toBeHidden();
  await expect(search).toHaveValue("No such match");
  await filters.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(playerFilter).toHaveText("Player Eight");
  await expect(firstClip).toBeVisible();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const clearPlayer = filters.getByRole("button", { name: "Clear player filter: Player Eight" });
  await expect(clearPlayer).toBeVisible();
  await library.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(library.getByRole("searchbox")).toHaveCount(1);
  await library.getByRole("button", { name: "Back to clips" }).click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await expect(firstClip).toBeVisible();
  await clearPlayer.click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await toggle.click();

  await search.fill("under pressure");
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await expect(library.locator(".video-analysis-clip-library-card")).toContainText("Build Up");
  await clearFilters.click();
  await expect(search).toHaveValue("");
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);

  const subPhaseFacet = filters.getByLabel("Filter by sub-phase", { exact: true });
  await subPhaseFacet.click();
  await filters.getByRole("checkbox", { name: "High Press", exact: true }).click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await filters.getByRole("checkbox", { name: "Build Up", exact: true }).click();
  await expect(subPhaseFacet).toHaveText("2 sub-phases");
  await expect(filters.getByRole("checkbox", { name: "Build Up", exact: true })).toBeChecked();
  await expect(filters.getByRole("checkbox", { name: "High Press", exact: true })).toBeChecked();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(subPhaseFacet).toBeFocused();
  await playerFilter.click();
  await filters.getByRole("checkbox", { name: "Player Eight" }).click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await expect(firstClip).toBeVisible();
  const saveFilter = library.getByRole("button", { name: "Save filter", exact: true });
  const savedFilters = library.getByRole("combobox", { name: "Saved filters", exact: true });
  const saveDialog = page.getByRole("dialog", { name: "Save filter", exact: true });
  await saveFilter.click();
  await expect(saveDialog.getByRole("textbox", { name: "Filter name" })).toHaveValue(/Build Up, High Press.*Player Eight/);
  await saveDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(saveDialog).toBeHidden();
  await expect(saveFilter).toBeFocused();
  await expect(savedFilters.getByRole("option")).toHaveCount(2);
  await saveFilter.click();
  await saveDialog.getByRole("textbox", { name: "Filter name" }).fill("Press and buildup review");
  await saveDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saveDialog).toBeHidden();
  await expect(savedFilters).toHaveValue("search-1");
  await clearFilters.click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await expect(savedFilters).toHaveValue("");
  await savedFilters.selectOption({ label: "Press and buildup review" });
  await expect(subPhaseFacet).toHaveText("2 sub-phases");
  await expect(playerFilter).toHaveText("Player Eight");
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await clearFilters.click();
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);

  await page.locator('[data-video-analysis-clip-library-select="clip-build-third"]').check({ force: true });
  await expect(firstClip).toHaveClass(/is-selected/);
  await page.locator('[data-video-analysis-clip-library-select="clip-press-counter"]').check({ force: true });
  await expect(page.locator(".video-analysis-clip-library-organizer")).toContainText("2 selected");
  await expect(page.locator("dialog.video-analysis-clip-editor[open]")).toHaveCount(0);
  await firstClip.locator(".video-analysis-clip-library-card__meta").click();
  const sharedReview = page.locator('dialog.video-analysis-clip-editor[data-video-analysis-clip-editor="clip-build-third"]');
  await expect(sharedReview).toBeVisible();
  await expect(sharedReview.getByRole("heading", { name: "Build Up / In Possession", exact: true })).toBeVisible();
  await expect(sharedReview.getByRole("button", { name: "Add to playlist" })).toHaveCount(0);
  await expect(sharedReview.locator("[data-clip-review-range]")).toHaveText("0:00:12 – 0:00:27");
  await sharedReview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sharedReview).toHaveCount(0);
  await expect(firstClip.getByRole("button", { name: "Open Build Up / In Possession at 0:00:12" })).toBeFocused();
  await expect(page.locator(".video-analysis-clip-library-organizer")).toContainText("2 selected");
  await library.screenshot({ path: testInfo.outputPath("clip-library-desktop.png") });
  await page.locator("[data-video-analysis-clip-library-compare]").click();
  await expect(page.locator(".video-analysis-clip-comparison")).toBeVisible();
  await expect(page.locator(".video-analysis-clip-comparison article")).toHaveCount(2);
  await expect(page.locator(".video-analysis-clip-comparison")).toContainText("Build Up");
  await expect(page.locator(".video-analysis-clip-comparison")).toContainText("High Press");
  await page.locator("[data-video-analysis-clip-library-close-output]").click();
  await expect(page.locator(".video-analysis-clip-comparison")).toHaveCount(0);
  await page.locator("[data-video-analysis-clip-library-play-selected]").click();
  await expect(sharedReview).toBeVisible();
  await expect(sharedReview.locator("[data-clip-review-select]")).toHaveCount(2);
  await expect(sharedReview.locator('[data-clip-review-select][aria-pressed="true"]')).toHaveAccessibleName(/0:00:12 to 0:00:27/);
  await sharedReview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sharedReview).toHaveCount(0);

  await firstClip.getByRole("button", { name: "Open Build Up / In Possession at 0:00:12" }).click();
  await expect(sharedReview).toBeVisible();
  await expect(sharedReview.getByRole("button", { name: /MG principles/i })).toBeVisible();
  await sharedReview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sharedReview).toHaveCount(0);

  await filters.getByLabel("Filter by MG principle", { exact: true }).click();
  await filters.getByRole("checkbox", { name: "Third Player", exact: true }).click();
  await expect(page.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await expect(page.locator(".video-analysis-clip-library-card")).toContainText("Third Player");
  await clearFilters.click();
  await expect(page.locator(".video-analysis-clip-library-card")).toHaveCount(2);

  await savedFilters.selectOption({ label: "Positive review" });
  const outcomeFilter = filters.getByLabel("Filter by outcome", { exact: true });
  await expect(outcomeFilter).toHaveText("Positive");
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(1);
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveAttribute("data-video-analysis-clip", "clip-build-third");
  await clearFilters.click();
  await expect(outcomeFilter).toHaveText("All outcomes");
  await expect(library.locator(".video-analysis-clip-library-card")).toHaveCount(2);
  await expect(library.locator(".video-analysis-clip-library-group")).toHaveCount(1);
  await library.getByRole("checkbox", { name: "Select all visible clips" }).check();
  await expect(library.getByRole("region", { name: "Clip organizer" })).toContainText("2 selected");

  await page.locator("[data-video-analysis-clip-library-create-playlist]").click();
  await expect(page.locator("[data-video-analysis-presentation-module]")).toBeVisible();
  await expect(page.locator("[data-video-analysis-presentation-title]")).toHaveValue("FS Player Playlist");
  await expect(page.locator('[data-video-analysis-presentation-drop-section="opening"]')).toContainText("2");

  await page.getByRole("button", { name: "Clip Library", exact: true }).click();
  await expect(page.locator("[data-video-analysis-clip-library]")).toBeVisible();
  await page.locator("[data-video-analysis-clip-library-build-report]").click();
  await expect(page.locator("[data-video-analysis-presentation-module]")).toBeVisible();
  await expect(page.locator("[data-video-analysis-presentation-title]")).toHaveValue("FS Player Analysis Report");
  await expect(page.locator('[data-video-analysis-presentation-drop-section="player-focus"]')).toContainText("2");

  await page.setViewportSize({ width: 360, height: 780 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect.poll(() => firstClip.evaluate((clipRow) => {
    const row = clipRow.getBoundingClientRect();
    const title = clipRow.querySelector("strong").getBoundingClientRect();
    const actions = clipRow.querySelector(".video-analysis-clip-library-card__actions").getBoundingClientRect();
    return {
      rowFits: row.width > 0 && row.left >= 0 && row.right <= window.innerWidth,
      actionsFit: title.right <= actions.left && actions.right <= row.right,
    };
  })).toEqual({ rowFits: true, actionsFit: true });
  await library.screenshot({ path: testInfo.outputPath("clip-library-mobile.png") });
  await toggle.click();
  await saveFilter.click();
  const saveBounds = await saveDialog.boundingBox();
  expect(saveBounds.x).toBeGreaterThanOrEqual(0);
  expect(saveBounds.x + saveBounds.width).toBeLessThanOrEqual(360);
  await saveDialog.screenshot({ path: testInfo.outputPath("clip-library-save-filter-mobile.png") });
  await saveDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await playerFilter.click();
  const playerOptions = filters.getByRole("group", { name: "player options" });
  const facetPopup = await playerOptions.boundingBox();
  expect(facetPopup.x).toBeGreaterThanOrEqual(0);
  expect(facetPopup.x + facetPopup.width).toBeLessThanOrEqual(360);
  await playerOptions.screenshot({ path: testInfo.outputPath("clip-library-facet-mobile.png") });
  await page.keyboard.press("Escape");
  await search.fill("Angel City");
  await expect(suggestions.getByRole("status")).toHaveText("1 clip");
  const popup = await suggestions.boundingBox();
  expect(popup.x).toBeGreaterThanOrEqual(0);
  expect(popup.x + popup.width).toBeLessThanOrEqual(360);
  await suggestions.screenshot({ path: testInfo.outputPath("clip-library-search-mobile.png") });
});

test("Clip Library searches across sources without replacing the active FS Player tags", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    const denver = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const seattle = "b34e615e-f3e7-4fc7-bb70-a02db63c9152";
    const denverVideo = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const seattleVideo = "36c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const match = (id, title, video) => ({ id, title, match_date: "2026-07-04", latest_video: { id: video, match_id: id } });
    const matches = [match(denver, "NCC - Denver", denverVideo), match(seattle, "NCC - Seattle", seattleVideo)];
    const clips = [
      { id: "home-clip", match_id: denver, video_id: denverVideo, match_title: "NCC - Denver", phase: "In Possession", sub_phase: "Build Up", outcome: "Neutral", start_ms: 12000, end_ms: 27000 },
      { id: "away-clip", match_id: seattle, video_id: seattleVideo, match_title: "NCC - Seattle", video_title: "Seattle original.mp4",
        video_source_identifier: "local-video-0123456789012345678901234567890123456789", phase: "Out of Possession", sub_phase: "High Press", outcome: "Positive", start_ms: 42000, end_ms: 57000 },
    ];
    window.__videoAnalysisSmokeMatches = matches;
    window.__videoAnalysisSmokeClips = clips;
    window.__videoAnalysisInitialState = {
      status: "ready", view: "workspace", activeAnalysisRoomTab: "fs-player",
      match: matches[0], video: matches[0].latest_video, clips: [{ ...clips[0], created_by: "smoke-analyst" }],
      library: { status: "ready", matches },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });
  const homeTag = page.locator('[data-video-analysis-seek="home-clip"]').first();
  await expect(homeTag).toBeVisible();
  await page.getByRole("button", { name: "Clip Library", exact: true }).click();
  const library = page.getByRole("region", { name: "Clip library", exact: true });
  const search = library.getByRole("searchbox", { name: "Search clips" });
  const source = library.getByRole("combobox", { name: "Search source" });
  const away = library.locator('[data-video-analysis-clip="away-clip"]');
  await expect(source).toHaveValue("all");
  await search.fill("Seattle high press");
  await expect(away).toBeVisible();
  await library.getByRole("button", { name: "Filters", exact: true }).click();
  await library.getByLabel("Filter by outcome", { exact: true }).click();
  await library.getByRole("checkbox", { name: "Development", exact: true }).click();
  await expect(library.getByRole("heading", { name: "No clips found", exact: true })).toBeVisible();
  await library.getByRole("checkbox", { name: "Positive", exact: true }).click();
  await expect(away).toBeVisible();
  await source.selectOption("current");
  await expect(library.getByRole("heading", { name: "No clips found", exact: true })).toBeVisible();
  await source.selectOption({ label: "NCC - Seattle (4 July 2026)" });
  await expect(away).toBeVisible();
  await away.locator(".video-analysis-clip-library-card__source").click();
  const review = page.locator('dialog.video-analysis-clip-editor[data-video-analysis-clip-editor="away-clip"]');
  await expect(review).toBeVisible();
  await expect(review.getByText("Video not connected", { exact: true })).toBeVisible();
  await expect(review.getByText("Seattle original.mp4", { exact: true })).toBeVisible();
  await expect(review.getByRole("button", { name: "Reconnect local file" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  const openAway = away.getByRole("button", { name: "Open High Press / Out of Possession at 0:00:42" });
  await expect(openAway).toBeFocused();
  await openAway.press("Enter");
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Close", exact: true }).click();
  await expect(search).toHaveValue("Seattle high press");
  await page.getByRole("button", { name: "FS Player", exact: true }).click();
  await expect(homeTag).toBeVisible();
  await expect(page.locator('[data-video-analysis-seek="away-clip"]')).toHaveCount(0);
});

test("Video Analysis Timeline handles a dense 500 tag match", async ({ page }, testInfo) => {
  await installPreloadedVideoFixture(page, () => {
    const phases = ["In Possession", "Out of Possession", "Offensive Transition", "Defensive Transition", "Set Pieces"];
    const outcomes = ["Positive", "Development", "Neutral"];
    window.__videoAnalysisSmokeClips = Array.from({ length: 500 }, (_, index) => ({
      id: `clip-${index + 1}`,
      metadata: index % 2 ? { source: "sportscode-xml", clipKind: "subPhase" } : {},
      match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
      start_ms: index * 14000,
      end_ms: index * 14000 + 15000,
      period: "1",
      phase: phases[index % phases.length],
      sub_phase: index % 2 ? "Build Up" : "Finishing Phase",
      team_principle_id: index % 2 ? "create-free-player" : "secure-first-pass",
      mini_game_principle_id: index % 2 ? "third-player" : "counterpress-5s",
      outcome: outcomes[index % outcomes.length],
      players: [],
      tags: [],
      descriptors: [],
      notes: [],
    }));
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "500 tag match",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "500 tag match",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  const timeline = page.locator("[data-video-analysis-timeline-module]");
  const view = timeline.getByRole("combobox", { name: "Timeline view" });
  const viewControl = timeline.locator(".video-analysis-timeline-view-control");
  await expect(timeline).toHaveAttribute("data-video-analysis-timeline-density", "dense");
  await expect(timeline).toHaveAttribute("data-video-analysis-timeline-clip-count", "500");
  await expect(timeline.locator(".video-analysis-lane__label").filter({ hasText: /\d+:\d\d:\d\d/ })).toHaveCount(0);
  await expect(page.locator(".video-analysis-timeline-status")).toHaveCount(0);
  await expect(view.locator("option").first()).toHaveText("All types");
  await expect(timeline.locator(".fs-review-stats")).toContainText("500 tags");
  await expect(viewControl).not.toHaveClass(/is-filtered/);
  await expect(page.locator(".video-analysis-code-window-dock [data-video-analysis-code-window]")).toBeVisible();
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(500);
  await expect(page.locator(".video-analysis-clip-block__copy small")).toHaveCount(0);
  await view.focus();
  await view.selectOption("subPhase");
  await expect(view).toHaveValue("subPhase");
  await expect(view).toBeFocused();
  await expect(viewControl).toHaveClass(/is-filtered/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(view).toHaveValue("subPhase");
  await viewControl.screenshot({ path: testInfo.outputPath("mobile-timeline-filter.png") });
  await page.setViewportSize({ width: 1418, height: 763 });
  const subPhaseLane = page.locator('[data-video-analysis-timeline-category-label="Build Up"]');
  await expect(subPhaseLane).toHaveText("Build Up (250)");
  await expect(page.locator('[data-video-analysis-timeline-category-label="Finishing Phase"]')).toHaveText("Finishing Phase (250)");
  await subPhaseLane.click();
  await expect(page.locator(".video-analysis-timeline-category-tray")).toHaveCount(0);
  await subPhaseLane.click({ button: "right" });
  await expect(page.locator(".video-analysis-timeline-category-tray")).toContainText("250 clips selected");
  await page.locator("[data-video-analysis-timeline-category-open]").click();
  await expect(page.locator(".video-analysis-timeline-category-view button")).toHaveCount(250);
  await expect.poll(() => page.evaluate(() => (
    (window.__videoAnalysisRequests || []).filter((request) => request.action === "clips").length
  ))).toBe(3);
});

test("Video Analysis Timeline keeps true scale, overlays clips, and undoes merges", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisSmokeClips = [
      {
        id: "overlap-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 10000,
        end_ms: 25000,
        phase: "Out of Possession",
        sub_phase: "High Press",
        outcome: "Positive",
        players: [],
        tags: ["press"],
        descriptors: [],
        notes: [],
      },
      {
        id: "overlap-2",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 12000,
        end_ms: 27000,
        phase: "Out of Possession",
        sub_phase: "High Press",
        outcome: "Development",
        players: [],
        tags: ["trigger"],
        descriptors: [],
        notes: [],
      },
      {
        id: "later-clip",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 60000,
        end_ms: 75000,
        phase: "In Possession",
        sub_phase: "Finishing Phase",
        outcome: "Neutral",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace",
      activeAnalysisRoomTab: "fs-player",
      match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", title: "Overlap match" },
      video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152" },
      source: { id: "source-1", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 120000, displayName: "Overlap match" },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator("[data-video-analysis-timeline-lane-select]").selectOption("subPhase");
  const highPressLane = page.locator('[data-video-analysis-timeline-category-label="High Press"]').locator("..");
  const highPressClips = highPressLane.locator(".video-analysis-clip-block");
  await expect(highPressClips).toHaveCount(2);
  const overlapBounds = await highPressClips.evaluateAll((clips) => clips.map((clip) => {
    const rect = clip.getBoundingClientRect();
    return { top: rect.top, height: rect.height };
  }));
  expect(overlapBounds[0]).toEqual(overlapBounds[1]);
  const overviewStyles = await highPressClips.evaluateAll((clips) => clips.map((clip) => clip.getAttribute("style")));
  expect(overviewStyles).toEqual(expect.arrayContaining([
    expect.stringContaining("width:12.5%"),
  ]));

  await highPressClips.first().click({ position: { x: 3, y: 8 } });
  await expect(page.locator("[data-video-analysis-timeline-module]")).toHaveAttribute(
    "data-video-analysis-timeline-window-duration-ms",
    "120000"
  );
  await expect(page.locator("[data-video-analysis-timeline-module]")).toHaveAttribute(
    "data-video-analysis-timeline-window-start-ms",
    "0"
  );
  await expect(highPressClips.first()).toHaveAttribute("style", /width:12.5%/);

  const secondBounds = await highPressClips.nth(1).boundingBox();
  await highPressClips.nth(1).click({ modifiers: ["Shift"], position: { x: secondBounds.width - 3, y: 8 } });
  await expect(highPressLane.locator('.video-analysis-clip-block[aria-pressed="true"]')).toHaveCount(2);
  await page.locator("[data-video-analysis-player-settings]").click();
  await page.locator("[data-video-analysis-timeline-merge]").click();
  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "archive-clips");
    return request?.body?.ids || [];
  })).toEqual(["overlap-1", "overlap-2"]);
  await expect(page.locator('[data-video-analysis-timeline-category-label="High Press"]')).toContainText("High Press (1)");
  await expect(page.locator("[data-video-analysis-timeline-undo]")).toBeEnabled();

  await undoTimelineChange(page);
  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "restore-clips");
    return request?.body?.ids || [];
  })).toEqual(["overlap-1", "overlap-2"]);
  await expect(page.locator('[data-video-analysis-timeline-category-label="High Press"]')).toContainText("High Press (2)");
  await expect(page.locator(".video-analysis-toast")).toContainText("Timeline change undone.");

  const restoredHighPressClips = page
    .locator('[data-video-analysis-timeline-category-label="High Press"]')
    .locator("..")
    .locator(".video-analysis-clip-block");
  await restoredHighPressClips.first().dblclick({ position: { x: 3, y: 8 } });
  await expect(page.locator("[data-video-analysis-clip-editor]")).toBeVisible();
  await page.getByRole("button", { name: "Edit clip", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Edit clip", exact: true })).toBeVisible();
  await page.locator('[data-video-analysis-timeline-edit-field="outcome"]').selectOption("Neutral");
  await page.locator('[data-video-analysis-timeline-edit-field="tags"]').fill("press, regain");
  await page.locator('[data-video-analysis-timeline-edit-field="note"]').fill("Corrected after review.");
  await page.locator("[data-video-analysis-timeline-edit-save]").click();
  await page.locator("[data-playlist-save]").click();
  await confirmNewPlaylist(page);
  await expect(page.locator("[data-playlist-status]")).toHaveText("Saved");
  await expect(page.locator('[data-video-analysis-timeline-edit-field="note"]')).toHaveValue("Corrected after review.");
  expect(await page.evaluate(() => (window.__videoAnalysisRequests || []).filter(item =>
    item.action === "save-clip" && item.body?.clip?.id === "overlap-1"))).toEqual([]);
  await page.locator("[data-video-analysis-timeline-edit-cancel]").click();
  await expect(page.locator("[data-video-analysis-clip-editor]")).toHaveCount(0);
});

test("Video Analysis deletes a selected timeline tag with the Delete key", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisSmokeClips = [
      {
        id: "clip-delete-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 12000,
        end_ms: 27000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Neutral",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "clip-delete-2",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 42000,
        end_ms: 57000,
        phase: "Out of Possession",
        sub_phase: "High Press",
        outcome: "Positive",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace",
      activeAnalysisRoomTab: "fs-player",
      match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", title: "Delete shortcut match" },
      video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152" },
      source: { id: "source-1", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 120000, displayName: "Delete shortcut match" },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(2);
  await page.locator(".video-analysis-clip-block").first().click();
  await page.keyboard.press("Delete");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((request) => request.action === "archive-clip")?.body?.id || ""
  ))).toBe("clip-delete-1");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  await expect(page.locator(".video-analysis-toast")).toContainText("Timeline tag deleted.");
  await expect(page.locator("[data-video-analysis-timeline-undo]")).toBeEnabled();
  await undoTimelineChange(page);
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((request) => request.action === "restore-clips")?.body?.ids || []
  ))).toEqual(["clip-delete-1"]);
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(2);
});

test("Video Analysis confirms before deleting an entire timeline row", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisSmokeClips = [
      {
        id: "row-delete-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 10000,
        end_ms: 25000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Neutral",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "row-delete-2",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 40000,
        end_ms: 55000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Positive",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "row-keep-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 70000,
        end_ms: 85000,
        phase: "In Possession",
        sub_phase: "Finishing Phase",
        outcome: "Development",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace",
      activeAnalysisRoomTab: "fs-player",
      match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", title: "Row delete match" },
      video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152" },
      source: { id: "source-1", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 120000, displayName: "Row delete match" },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(3);
  await page.locator("[data-video-analysis-timeline-lane-select]").selectOption("subPhase");
  await page.locator('[data-video-analysis-timeline-category-label="Build Up"]').click();
  await page.keyboard.press("Delete");

  await expect(page.locator(".platform-confirm-message")).toContainText("Delete the \"Build Up\" timeline row?");
  await confirmPlatformDialog(page, "Delete timeline row?");
  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "archive-clips");
    return request?.body?.ids || [];
  })).toEqual(["row-delete-1", "row-delete-2"]);
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  await expect(page.locator('[data-video-analysis-timeline-category-label="Build Up"]')).toHaveCount(0);
  await expect(page.locator('[data-video-analysis-timeline-category-label="Finishing Phase"]')).toBeVisible();
  await expect(page.locator(".video-analysis-toast")).toContainText("2 timeline tags deleted.");
});

test("Video Analysis Tab jumps to the next timeline tag in row order", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisSmokeClips = [
      {
        id: "tab-build-up-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 10000,
        end_ms: 25000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Neutral",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "tab-build-up-2",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 40000,
        end_ms: 55000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Positive",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "tab-creating-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 70000,
        end_ms: 85000,
        phase: "In Possession",
        sub_phase: "Creating Phase",
        outcome: "Development",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace",
      activeAnalysisRoomTab: "fs-player",
      match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", title: "Tab timeline match" },
      video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152" },
      source: { id: "source-1", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 120000, displayName: "Tab timeline match" },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator('[data-video-analysis-seek="tab-build-up-1"]').click();
  await page.keyboard.press("Tab");
  await expect(page.locator(".video-analysis-clip-block.is-selected")).toHaveAttribute("data-video-analysis-seek", "tab-build-up-2");
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("0:00:40");

  await page.keyboard.press("Tab");
  await expect(page.locator(".video-analysis-clip-block.is-selected")).toHaveAttribute("data-video-analysis-seek", "tab-creating-1");
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("0:01:10");
});

test("Video Analysis Tab skips a timeline tag while deletion is still saving", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisArchiveDelayMs = 750;
    window.__videoAnalysisSmokeClips = [
      {
        id: "tab-delete-race-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 10000,
        end_ms: 25000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Neutral",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "tab-delete-race-2",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 40000,
        end_ms: 55000,
        phase: "In Possession",
        sub_phase: "Build Up",
        outcome: "Positive",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
      {
        id: "tab-delete-race-3",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        start_ms: 70000,
        end_ms: 85000,
        phase: "In Possession",
        sub_phase: "Creating Phase",
        outcome: "Development",
        players: [],
        tags: [],
        descriptors: [],
        notes: [],
      },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace",
      activeAnalysisRoomTab: "fs-player",
      match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", title: "Tab delete race match" },
      video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152" },
      source: { id: "source-1", match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
      videoRef: { objectUrl: "data:video/mp4;base64,AAAA", durationMs: 120000, displayName: "Tab delete race match" },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator('[data-video-analysis-seek="tab-delete-race-1"]').click();
  await page.keyboard.press("Delete");
  await expect(page.locator('[data-video-analysis-seek="tab-delete-race-1"]')).toHaveCount(0);
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(2);

  await page.keyboard.press("Tab");
  await expect(page.locator(".video-analysis-clip-block.is-selected")).toHaveAttribute("data-video-analysis-seek", "tab-delete-race-2");
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("0:00:40");
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((request) => request.action === "archive-clip")?.body?.id || ""
  ))).toBe("tab-delete-race-1");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(2);
});

test("Code window fills tag buttons from top to bottom before the next column", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1418, height: 763 });
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&view=workspace&workspace=1");
  const group = page.getByRole("region", { name: "Sub-phase", exact: true });
  await expect(group.locator(".video-analysis-code-group__header")).toHaveCount(0);
  const grid = group.locator(".video-analysis-code-grid");
  await expect(grid.getByRole("button", { name: /^Build With GK/ })).toBeVisible();
  const readOrder = () => grid.evaluate(el => {
    const buttons = [...el.querySelectorAll("[data-video-analysis-code-button]")].map(button => {
      const { x, y, width } = button.getBoundingClientRect();
      return { id: button.dataset.videoAnalysisCodeButton, x, y, width };
    });
    const launchers = el.parentElement.querySelectorAll(".video-analysis-moment-tag-row > button");
    const outcomeGroup = el.parentElement.querySelector(".video-analysis-outcome-buttons");
    const outcomes = outcomeGroup.querySelectorAll(".video-analysis-outcome-tag-button");
    const columns = [...new Set(buttons.map(button => button.x))];
    const outcomeRect = outcomeGroup.getBoundingClientRect();
    const unitRect = launchers[1].getBoundingClientRect();
    const outcomeGap = parseFloat(getComputedStyle(outcomeGroup).columnGap);
    return {
      ids: buttons.map(button => button.id),
      visualIds: [...buttons].sort((a, b) => a.x - b.x || a.y - b.y).map(button => button.id),
      columns: columns.length,
      firstTwoVertical: buttons[0].x === buttons[1].x && buttons[0].y < buttons[1].y,
      overflow: el.scrollWidth > el.clientWidth,
      launchersAligned: launchers.length === 2 && [...launchers].every(launcher => {
        const { x, width } = launcher.getBoundingClientRect();
        return buttons.some(button => Math.abs(button.x - x) < 0.5 && Math.abs(button.width - width) < 0.5);
      }),
      outcomesFitColumn: Math.abs(outcomeRect.width - unitRect.width) < 0.5
        && Math.abs(outcomeRect.x - (columns[2] ?? columns[0])) < 0.5
        && (columns.length >= 3 ? Math.abs(outcomeRect.y - unitRect.y) < 0.5 : outcomeRect.y >= unitRect.bottom)
        && outcomes.length === 2 && [...outcomes].every(outcome => (
          Math.abs(outcome.getBoundingClientRect().width * 2 + outcomeGap - outcomeRect.width) < 0.5
          && outcome.scrollWidth <= outcome.clientWidth + 1
        )),
    };
  });
  const desktop = await readOrder();
  expect(desktop.columns).toBe(3);
  expect(desktop.firstTwoVertical).toBe(true);
  expect(desktop.visualIds).toEqual(desktop.ids);
  expect(desktop.overflow).toBe(false);
  expect(desktop.launchersAligned).toBe(true);
  expect(desktop.outcomesFitColumn).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("tag-column-order-desktop.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    const mobile = await readOrder();
    expect(mobile.columns).toBeGreaterThanOrEqual(2);
    expect(mobile.firstTwoVertical).toBe(true);
    expect(mobile.visualIds).toEqual(desktop.ids);
    expect(mobile.overflow).toBe(false);
    expect(mobile.launchersAligned).toBe(true);
    expect(mobile.outcomesFitColumn).toBe(true);
  }
  await page.setViewportSize({ width: 1418, height: 763 });
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await expect.poll(readOrder).toMatchObject({
    firstTwoVertical: true,
    visualIds: desktop.ids,
    overflow: false,
    launchersAligned: true,
    outcomesFitColumn: true,
  });
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(item => item.action === "save-coding-template"))).toEqual([]);
});

test("Tag panel keeps player buttons reachable without a visible scrollbar", async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 763 });
  await page.addInitScript(() => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      players: Array.from({ length: 36 }, (_, index) => ({
        id: `p${index + 1}`,
        name: `Player ${index + 1}`,
      })),
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=1");

  const panel = page.locator(".video-analysis-code-window-dock .video-analysis-template-scroll");
  const lastPlayer = panel.locator('[data-video-analysis-player-tag="p36"]');
  await expect(lastPlayer).toHaveCount(1);
  await expect(panel).toHaveCSS("scrollbar-width", "none");
  const scrollTop = () => panel.evaluate(el => el.scrollTop);
  await expect(lastPlayer).not.toBeInViewport();
  await panel.hover();
  await page.mouse.wheel(0, 650);
  await expect.poll(scrollTop).toBeGreaterThan(0);
  await expect(lastPlayer).toBeInViewport();

  await page.mouse.wheel(0, -650);
  await expect.poll(scrollTop).toBe(0);
  await lastPlayer.focus();
  await expect(lastPlayer).toBeFocused();
  await expect(lastPlayer).toBeInViewport();
});

test("Video Analysis Tag Panel creates a 15 second timeline tag from a code button", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoPlayCalls = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        window.__videoPlayCalls += 1;
        return Promise.resolve();
      },
    });
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await expect(page.locator("[data-video-analysis-video]")).not.toHaveAttribute("controls", "");
  await expect(page.locator("[data-video-analysis-playback-rate]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-playback-rate-select]")).toHaveCount(1);
  await expect(page.locator("[data-video-analysis-playback-rate-select] option")).toHaveCount(5);
  await expect(page.locator("[data-video-analysis-playback-rate-select]")).toHaveValue("1");
  await page.locator("[data-video-analysis-playback-rate-select]").selectOption("1.5");
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.playbackRate)).toBe(1.5);
  await page.locator("[data-video-analysis-playback-rate-select]").selectOption("3");
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.playbackRate)).toBe(3);
  await page.locator("[data-video-analysis-playback-rate-select]").selectOption("0.5");
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.playbackRate)).toBe(0.5);
  await expect(page.locator(".video-analysis-player-tag-filter")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-video-fullscreen]")).toBeVisible();
  await expect(page.locator("[data-video-analysis-code-mode]")).toContainText("Code mode");
  await page.evaluate(() => {
    window.__videoAnalysisFullscreenRequests = [];
    Object.defineProperty(document.documentElement, "requestFullscreen", {
      configurable: true,
      value(options) {
        window.__videoAnalysisFullscreenRequests.push({
          tagName: this.tagName,
          navigationUI: options?.navigationUI || "",
        });
        return Promise.resolve();
      },
    });
  });
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await expect(page.locator(".video-analysis-player__actions > button")).toHaveAccessibleName("Settings");
  expect(await page.evaluate(() => window.__videoAnalysisFullscreenRequests)).toHaveLength(1);
  await expect.poll(() => page.evaluate(() => window.__videoAnalysisFullscreenRequests?.[0] || null)).toEqual({
    tagName: "HTML",
    navigationUI: "hide",
  });
  const codeModeLayout = await page.evaluate(() => {
    const workstationElement = document.querySelector("[data-video-analysis-fs-player-workstation]");
    const workstation = workstationElement?.getBoundingClientRect();
    const codeWindow = document.querySelector('[data-video-analysis-code-pip="code-window"]')?.getBoundingClientRect();
    const deck = document.querySelector('[data-video-analysis-code-pip="video"]')?.getBoundingClientRect();
    const videoFrame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame")?.getBoundingClientRect();
    const timeline = document.querySelector(".video-analysis-fs-player-timeline")?.getBoundingClientRect();
    const timelineScroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
    const transport = document.querySelector(".video-analysis-player-transport")?.getBoundingClientRect();
    const scrollStyle = timelineScroll ? getComputedStyle(timelineScroll) : null;
    return {
      codeWindowBottom: codeWindow?.bottom ?? 0,
      codeWindowX: codeWindow?.x ?? 0,
      codeWindowY: codeWindow?.y ?? 0,
      codeWindowWidth: codeWindow?.width ?? 0,
      deckBottom: deck?.bottom ?? 0,
      deckX: deck?.x ?? 0,
      deckY: deck?.y ?? 0,
      deckWidth: deck?.width ?? 0,
      isFixed: workstationElement ? getComputedStyle(workstationElement).position === "fixed" : false,
      workstationHeight: workstation?.height ?? 0,
      workstationWidth: workstation?.width ?? 0,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      timelineBottom: timeline?.bottom ?? 0,
      timelineHeight: timeline?.height ?? 0,
      timelineOverflowY: scrollStyle?.overflowY || "",
      timelineWidth: timeline?.width ?? 0,
      timelineX: timeline?.x ?? 0,
      timelineY: timeline?.y ?? 0,
      transportHeight: transport?.height ?? 0,
      videoHeight: videoFrame?.height ?? 0,
    };
  });
  expect(codeModeLayout.isFixed).toBe(true);
  expect(codeModeLayout.workstationWidth).toBeGreaterThanOrEqual(codeModeLayout.viewportWidth - 2);
  expect(codeModeLayout.workstationHeight).toBeGreaterThanOrEqual(codeModeLayout.viewportHeight - 2);
  expect(codeModeLayout.codeWindowX).toBeLessThanOrEqual(10);
  expect(codeModeLayout.codeWindowY).toBeLessThanOrEqual(10);
  expect(codeModeLayout.deckY).toBeLessThanOrEqual(10);
  expect(codeModeLayout.deckX).toBeGreaterThan(codeModeLayout.codeWindowWidth - 4);
  expect(codeModeLayout.deckWidth).toBeGreaterThan(codeModeLayout.codeWindowWidth * 1.6);
  expect(codeModeLayout.videoHeight).toBeGreaterThan(codeModeLayout.timelineHeight * 2.5);
  expect(codeModeLayout.timelineHeight).toBeLessThanOrEqual(174);
  expect(codeModeLayout.timelineWidth).toBeGreaterThanOrEqual(codeModeLayout.viewportWidth - 2);
  expect(codeModeLayout.timelineX).toBeLessThanOrEqual(2);
  expect(codeModeLayout.timelineBottom).toBeGreaterThanOrEqual(codeModeLayout.viewportHeight - 2);
  expect(codeModeLayout.codeWindowBottom).toBeLessThanOrEqual(codeModeLayout.timelineY + 2);
  expect(codeModeLayout.deckBottom).toBeLessThanOrEqual(codeModeLayout.timelineY + 2);
  expect(codeModeLayout.timelineOverflowY).toBe("auto");
  expect(codeModeLayout.transportHeight).toBeLessThanOrEqual(52);
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    if (!video) return;
    video.__videoAnalysisTestCurrentTime = 0;
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get() {
        return this.__videoAnalysisTestCurrentTime || 0;
      },
      set(value) {
        this.__videoAnalysisTestCurrentTime = Number(value) || 0;
      },
    });
  });
  const timelineBeforeScrub = await page.locator('[data-video-analysis-code-pip="timeline"]').boundingBox();
  const codeModeRuler = await page.locator(".video-analysis-fs-player-timeline [data-video-analysis-timeline-ruler]").boundingBox();
  expect(timelineBeforeScrub).toBeTruthy();
  expect(codeModeRuler).toBeTruthy();
  await page.mouse.move(codeModeRuler.x + 8, codeModeRuler.y + Math.min(10, codeModeRuler.height / 2));
  await page.mouse.down();
  await page.mouse.move(codeModeRuler.x + codeModeRuler.width / 2, codeModeRuler.y + Math.min(10, codeModeRuler.height / 2));
  await page.mouse.up();
  const timelineAfterScrub = await page.locator('[data-video-analysis-code-pip="timeline"]').boundingBox();
  expect(timelineAfterScrub).toBeTruthy();
  expect(Math.abs(timelineAfterScrub.x - timelineBeforeScrub.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(timelineAfterScrub.y - timelineBeforeScrub.y)).toBeLessThanOrEqual(2);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0)).toBeGreaterThan(3300);
  await expect(page.locator("[data-video-analysis-code-pip-drag]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-code-pip-resize]")).toHaveCount(24);
  const deckBeforeMove = await page.locator('[data-video-analysis-code-pip="video"]').boundingBox();
  expect(deckBeforeMove).toBeTruthy();
  const dragStart = {
    x: deckBeforeMove.x + Math.min(120, deckBeforeMove.width / 3),
    y: deckBeforeMove.y + Math.min(90, deckBeforeMove.height / 3),
  };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x - 64, dragStart.y + 32);
  const deckDuringMove = await page.locator('[data-video-analysis-code-pip="video"]').boundingBox();
  await page.mouse.up();
  const deckAfterMove = await page.locator('[data-video-analysis-code-pip="video"]').boundingBox();
  expect(deckAfterMove.x).toBeLessThan(deckBeforeMove.x - 36);
  expect(deckAfterMove.y).toBeGreaterThan(deckBeforeMove.y + 20);
  expect(Math.abs(deckAfterMove.x - deckDuringMove.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(deckAfterMove.y - deckDuringMove.y)).toBeLessThanOrEqual(2);
  const deckEastHandle = await page.locator('[data-video-analysis-code-pip="video"] .video-analysis-code-pip-resize--e').boundingBox();
  expect(deckEastHandle).toBeTruthy();
  await page.mouse.move(deckEastHandle.x + deckEastHandle.width / 2, deckEastHandle.y + deckEastHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(deckEastHandle.x + deckEastHandle.width / 2 + 48, deckEastHandle.y + deckEastHandle.height / 2);
  const deckDuringResize = await page.locator('[data-video-analysis-code-pip="video"]').boundingBox();
  await page.mouse.up();
  const deckAfterResize = await page.locator('[data-video-analysis-code-pip="video"]').boundingBox();
  expect(Math.abs(deckAfterResize.x - deckAfterMove.x)).toBeLessThanOrEqual(2);
  expect(deckAfterResize.width).toBeGreaterThan(deckAfterMove.width + 28);
  expect(Math.abs(deckAfterResize.x - deckDuringResize.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(deckAfterResize.width - deckDuringResize.width)).toBeLessThanOrEqual(2);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).not.toHaveClass(/is-code-mode/);
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name: "Standard view" }).click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).not.toHaveClass(/is-code-mode/);
  await expect(page.locator(".video-analysis-toast")).toContainText("Code Mode closed.");
  await expect(page.locator(".video-analysis-toast")).toHaveCount(0, { timeout: 2500 });
  const standardCodeWindowLayout = await page.evaluate(() => {
    const deck = document.querySelector(".video-analysis-fs-player-deck")?.getBoundingClientRect();
    const dock = document.querySelector(".video-analysis-code-window-dock")?.getBoundingClientRect();
    const builder = document.querySelector(".video-analysis-code-window-dock .video-analysis-template-builder")?.getBoundingClientRect();
    const scroller = document.querySelector(".video-analysis-code-window-dock .video-analysis-template-scroll");
    const scrollRect = scroller?.getBoundingClientRect();
    const scrollStyle = scroller ? getComputedStyle(scroller) : null;
    return {
      builderBottom: builder?.bottom ?? 0,
      deckBottom: deck?.bottom ?? 0,
      dockBottom: dock?.bottom ?? 0,
      dockHeight: dock?.height ?? 0,
      playerHeight: deck?.height ?? 0,
      scrollClientHeight: scroller?.clientHeight ?? 0,
      scrollHeight: scroller?.scrollHeight ?? 0,
      scrollOverflowY: scrollStyle?.overflowY || "",
      scrollTop: scrollRect?.top ?? 0,
    };
  });
  expect(standardCodeWindowLayout.playerHeight).toBeGreaterThan(300);
  expect(standardCodeWindowLayout.dockHeight).toBeLessThanOrEqual(standardCodeWindowLayout.playerHeight + 2);
  expect(standardCodeWindowLayout.dockBottom).toBeLessThanOrEqual(standardCodeWindowLayout.deckBottom + 2);
  expect(standardCodeWindowLayout.builderBottom).toBeLessThanOrEqual(standardCodeWindowLayout.deckBottom + 2);
  expect(standardCodeWindowLayout.scrollOverflowY).toBe("auto");
  expect(standardCodeWindowLayout.scrollHeight).toBeGreaterThanOrEqual(standardCodeWindowLayout.scrollClientHeight);
  const timelineLayout = await page.evaluate(() => {
    const code = document.querySelector(".video-analysis-code-window-dock")?.getBoundingClientRect();
    const videoFrame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame")?.getBoundingClientRect();
    const timeline = document.querySelector(".video-analysis-fs-player-timeline")?.getBoundingClientRect();
    const timelineScroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
    const scroll = timelineScroll?.getBoundingClientRect();
    const canvas = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-canvas")?.getBoundingClientRect();
    const ruler = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-ruler")?.getBoundingClientRect();
    const label = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-lane__label")?.getBoundingClientRect();
    const track = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-lane__track")?.getBoundingClientRect();
    return {
      canvasWidth: canvas?.width ?? 0,
      codeLeft: code?.left ?? 0,
      frameLeft: timeline?.left ?? 0,
      frameRight: timeline?.right ?? 0,
      frameWidth: timeline?.width ?? 0,
      labelRight: label?.right ?? 0,
      rulerLeft: ruler?.left ?? 0,
      rulerRight: ruler?.right ?? 0,
      rulerWidth: ruler?.width ?? 0,
      scrollClientWidth: timelineScroll?.clientWidth ?? 0,
      scrollLeft: scroll?.left ?? 0,
      scrollWidth: scroll?.width ?? 0,
      trackLeft: track?.left ?? 0,
      videoLeft: videoFrame?.left ?? 0,
      videoRight: videoFrame?.right ?? 0,
      videoWidth: videoFrame?.width ?? 0,
    };
  });
  expect(timelineLayout.videoWidth).toBeGreaterThan(300);
  expect(Math.abs(timelineLayout.frameLeft - timelineLayout.codeLeft)).toBeLessThanOrEqual(3);
  expect(Math.abs(timelineLayout.frameRight - timelineLayout.videoRight)).toBeLessThanOrEqual(3);
  expect(Math.abs(timelineLayout.scrollLeft - timelineLayout.frameLeft)).toBeLessThanOrEqual(3);
  expect(Math.abs(timelineLayout.scrollWidth - timelineLayout.frameWidth)).toBeLessThanOrEqual(3);
  expect(timelineLayout.rulerLeft).toBeLessThan(timelineLayout.videoLeft);
  expect(Math.abs(timelineLayout.rulerLeft - timelineLayout.trackLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(timelineLayout.rulerRight - timelineLayout.videoRight)).toBeLessThanOrEqual(3);
  expect(timelineLayout.labelRight).toBeLessThanOrEqual(timelineLayout.rulerLeft + 1);
  expect(timelineLayout.canvasWidth).toBeGreaterThanOrEqual(timelineLayout.scrollClientWidth - 2);
  const timelineZoom = await page.evaluate(() => {
    const scroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
    const canvas = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-canvas");
    const frame = document.querySelector(".video-analysis-fs-player-timeline")?.getBoundingClientRect();
    const rect = scroll?.getBoundingClientRect();
    scroll?.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: (rect?.left || 0) + ((rect?.width || 0) / 2),
      clientY: (rect?.top || 0) + ((rect?.height || 0) / 2),
      ctrlKey: true,
      deltaY: -240,
    }));
    return {
      beforeCanvasWidth: canvas?.getBoundingClientRect().width ?? 0,
      beforeFrameWidth: frame?.width ?? 0,
    };
  });
  await expect.poll(() => page.evaluate(() => {
    const canvas = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-canvas");
    return canvas?.getBoundingClientRect().width ?? 0;
  })).toBeGreaterThan(timelineZoom.beforeCanvasWidth * 1.15);
  const zoomedTimeline = await page.evaluate(() => {
    const scroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
    const canvas = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-canvas");
    const frame = document.querySelector(".video-analysis-fs-player-timeline")?.getBoundingClientRect();
    return {
      canvasWidth: canvas?.getBoundingClientRect().width ?? 0,
      frameWidth: frame?.width ?? 0,
      scrollClientWidth: scroll?.clientWidth ?? 0,
      scrollWidth: scroll?.scrollWidth ?? 0,
    };
  });
  expect(Math.abs(zoomedTimeline.frameWidth - timelineZoom.beforeFrameWidth)).toBeLessThan(2);
  expect(zoomedTimeline.scrollWidth).toBeGreaterThan(zoomedTimeline.scrollClientWidth + 20);
  for (let zoomStep = 0; zoomStep < 4; zoomStep += 1) {
    await page.evaluate(() => {
      const scroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
      const rect = scroll?.getBoundingClientRect();
      scroll?.dispatchEvent(new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: (rect?.left || 0) + ((rect?.width || 0) / 2),
        clientY: (rect?.top || 0) + ((rect?.height || 0) / 2),
        ctrlKey: true,
        deltaY: -240,
      }));
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  await expect.poll(() => page.locator(".video-analysis-fs-player-timeline .video-analysis-timeline-tick b").allTextContents())
    .toContain("0:05:00");
  for (let zoomStep = 0; zoomStep < 6; zoomStep += 1) {
    await page.evaluate(() => {
      const scroll = document.querySelector(".video-analysis-fs-player-timeline .video-analysis-timeline-scroll");
      const rect = scroll?.getBoundingClientRect();
      scroll?.dispatchEvent(new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: (rect?.left || 0) + ((rect?.width || 0) / 2),
        clientY: (rect?.top || 0) + ((rect?.height || 0) / 2),
        ctrlKey: true,
        deltaY: -240,
      }));
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  await expect.poll(() => page.locator(".video-analysis-fs-player-timeline .video-analysis-timeline-tick b").allTextContents())
    .toContain("0:01:00");
  const timelineClipBlock = page.locator(".video-analysis-fs-player-timeline .video-analysis-clip-block").first();
  await expect(timelineClipBlock).toHaveText("");
  await expect(timelineClipBlock.locator("strong, em, small")).toHaveCount(0);
  await expect(timelineClipBlock).toHaveAttribute("title", /.+ · 0:00:12 - 0:00:18 · Duration: 6 s/);
  await expect(timelineClipBlock).toHaveAccessibleName(await timelineClipBlock.getAttribute("title"));
  await expect(page.locator(".video-analysis-template-builder")).toContainText("Code Window");
  await expect(page.locator(".video-analysis-template-builder")).toContainText("Football Science Tag Panel");
  await expect(page.locator('[data-video-analysis-code-button="subPhase-build-up"]')).not.toContainText("15s");
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  const codeModeBeforeTag = await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "error", { configurable: true, value: null });
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame")?.getBoundingClientRect();
    window.__videoAnalysisStableVideoElement = video;
    return {
      bodyOverflow: getComputedStyle(document.body).overflow,
      height: frame?.height ?? 0,
      width: frame?.width ?? 0,
    };
  });
  expect(codeModeBeforeTag.bodyOverflow).toBe("hidden");
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 83 });
  });

  await page.locator('[data-video-analysis-code-button="subPhase-build-up"]').focus();
  await page.keyboard.press("Space");
  await expect.poll(() => page.evaluate(() => window.__videoPlayCalls || 0)).toBe(1);
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-tag").length;
  })).toBe(0);

  await page.locator('[data-video-analysis-code-button="subPhase-build-up"]').click();
  await expect.poll(() => {
    return page.evaluate(() => {
      const request = (window.__videoAnalysisRequests || []).find((item) => item.action === "save-tag");
      return request?.body?.clip || null;
    });
  }).toMatchObject({
    startMs: 83000,
    endMs: 98000,
    subPhase: "Build Up",
    miniGamePrincipleId: "",
    codingMode: "instant",
    visibility: "team",
  });
  await expect.poll(() => page.evaluate(async () => {
    const { clips } = await (await fetch("/api/video-analysis?action=clips")).json();
    return clips
      .filter(clip => clip.start_ms === 83000)
      .map(clip => `${clip.metadata?.clipKind || ""}:${clip.phase}/${clip.sub_phase}:${clip.start_ms}-${clip.end_ms}`)
      .sort();
  })).toEqual([
    "phase:In Possession/In Possession:83000-98000",
    "subPhase:In Possession/Build Up:83000-98000",
  ]);
  const codeModeAfterTag = await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame")?.getBoundingClientRect();
    return {
      height: frame?.height ?? 0,
      isCodeMode: document.querySelector("[data-video-analysis-fs-player-workstation]")?.classList.contains("is-code-mode") || false,
      sameVideoNode: window.__videoAnalysisStableVideoElement === video,
      width: frame?.width ?? 0,
    };
  });
  expect(codeModeAfterTag.isCodeMode).toBe(true);
  expect(codeModeAfterTag.sameVideoNode).toBe(true);
  await expect(page.locator(".video-analysis-drawer")).toHaveCount(0);
  expect(Math.abs(codeModeAfterTag.height - codeModeBeforeTag.height)).toBeLessThanOrEqual(4);
  expect(Math.abs(codeModeAfterTag.width - codeModeBeforeTag.width)).toBeLessThanOrEqual(4);
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("0:01:23");
  const createdTimelineClip = page.locator('.video-analysis-clip-block[title*="0:01:23"]').first();
  await expect(createdTimelineClip).toHaveText("");
  await expect(createdTimelineClip.locator("strong, em, small")).toHaveCount(0);
  await expect(createdTimelineClip).toHaveAttribute("title", /.+ · 0:01:23 - 0:01:38 · Duration: 15 s/);
  await expect(createdTimelineClip).toHaveAccessibleName(await createdTimelineClip.getAttribute("title"));
  const alignment = await page.evaluate(() => {
    const block = [...document.querySelectorAll(".video-analysis-clip-block")]
      .find((item) => String(item.getAttribute("title") || "").includes("0:01:23"));
    const playhead = document.querySelector(".video-analysis-playhead");
    return Math.abs(Number.parseFloat(block?.style.left || "0") - Number.parseFloat(playhead?.style.left || "0"));
  });
  expect(alignment).toBeLessThan(0.02);

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 96 });
  });
  await page.locator('[data-video-analysis-code-button="subPhase-build-up"]').click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-tag").length;
  })).toBe(2);
  const codeModeAfterSecondTag = await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame")?.getBoundingClientRect();
    return {
      height: frame?.height ?? 0,
      parkedVideoLeftBehind: Boolean(document.querySelector("[data-video-analysis-video-parking] [data-video-analysis-video]")),
      sameVideoNode: window.__videoAnalysisStableVideoElement === video,
      width: frame?.width ?? 0,
    };
  });
  expect(codeModeAfterSecondTag.sameVideoNode).toBe(true);
  expect(codeModeAfterSecondTag.parkedVideoLeftBehind).toBe(false);
  expect(Math.abs(codeModeAfterSecondTag.height - codeModeBeforeTag.height)).toBeLessThanOrEqual(4);
  expect(Math.abs(codeModeAfterSecondTag.width - codeModeBeforeTag.width)).toBeLessThanOrEqual(4);

  await expect(page.locator("[data-video-analysis-mg-principles-open]")).not.toContainText("choose");
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 100 });
    Object.defineProperty(video, "paused", { configurable: true, value: false });
  });
  const saveCountBeforeExistingClipMg = await page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-clip").length;
  });
  await page.locator("[data-video-analysis-mg-principles-open]").click();
  await expect(page.locator(".video-analysis-mg-picker-overlay")).toBeVisible();
  await page.locator('[data-video-analysis-mg-principle-toggle="drive-past-press"]').click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-clip").length;
  })).toBe(saveCountBeforeExistingClipMg + 1);
  await expect.poll(() => page.evaluate(() => {
    const request = (window.__videoAnalysisRequests || [])
      .filter((item) => item.action === "save-clip")
      .at(-1);
    const clip = request?.body?.clip || {};
    return {
      hasId: Boolean(clip.id),
      startMs: clip.startMs,
      endMs: clip.endMs,
      labels: (clip.labels || []).map((label) => label.value || label.label_value),
      metadata: {
        clipKind: clip.metadata?.clipKind,
        labelOnly: clip.metadata?.labelOnly,
        source: clip.metadata?.source,
      },
      miniGamePrincipleId: clip.miniGamePrincipleId,
    };
  })).toEqual({
    hasId: false,
    startMs: 100000,
    endMs: 115000,
    labels: ["drive-past-press"],
    metadata: {
      clipKind: "miniGamePrinciple",
      labelOnly: true,
      source: "mg-principle-capture",
    },
    miniGamePrincipleId: "drive-past-press",
  });
  await page.locator("[data-video-analysis-mg-principles-apply]").click();
  await expect(page.locator(".video-analysis-mg-picker-overlay")).toHaveCount(0);

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 123.456 });
    Object.defineProperty(video, "paused", { configurable: true, value: false });
  });
  const saveCountBeforeMgCapture = await page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-clip").length;
  });
  await page.locator("[data-video-analysis-mg-principles-open]").click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-clip").length;
  })).toBe(saveCountBeforeMgCapture);
  await expect(page.locator(".video-analysis-mg-picker-overlay")).toBeVisible();
  await expect(page.locator("#video-analysis-mg-picker-title")).toHaveText("MG Principles");
  await expect(page.locator(".video-analysis-mg-picker-overlay")).not.toContainText("Clip principles");
  await expect(page.locator(".video-analysis-mg-picker-overlay")).not.toContainText("Stored as suggestions");
  await expect(page.locator(".video-analysis-mg-picker-overlay")).not.toContainText("Football Science Core");
  await expect(page.locator(".video-analysis-mg-picker-search")).toBeVisible();
  await expect(page.locator(".video-analysis-mg-picker-footer")).toContainText("0 principles selected at 123456ms");
  await expect(page.locator(".video-analysis-mg-picker-group").first()).toContainText("Suggested for Build Up");
  await expect(page.locator(".video-analysis-mg-picker-group").first()).toContainText("Drive past press");
  await expect(page.locator(".video-analysis-mg-picker-group").first()).toContainText("FT3");
  await page.locator('[data-video-analysis-mg-principle-toggle="drive-past-press"]').click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-clip").length;
  })).toBe(saveCountBeforeMgCapture + 1);
  await expect(page.locator(".video-analysis-mg-picker-footer")).toContainText("1 principle selected at 123456ms");
  await page.locator(".video-analysis-mg-picker-search").fill("FT3");
  await expect(page.locator(".video-analysis-mg-picker-overlay")).toContainText("FT3 (Find the Third)");
  await expect(page.locator(".video-analysis-mg-picker-overlay")).not.toContainText("Drive past press");
  await page.locator('[data-video-analysis-mg-principle-toggle="ft3-find-the-third"]').click();
  await expect(page.locator('[data-video-analysis-mg-principle-toggle="ft3-find-the-third"]')).toHaveClass(/is-active/);
  await expect.poll(() => page.evaluate(() => {
    const requests = (window.__videoAnalysisRequests || [])
      .filter((item) => item.action === "save-clip" && [123456, 123457].includes(item.body?.clip?.startMs));
    return requests.map((item) => ({
      hasId: Boolean(item.body?.clip?.id),
      startMs: item.body?.clip?.startMs,
      endMs: item.body?.clip?.endMs,
      labels: (item.body?.clip?.labels || []).map((label) => label.value || label.label_value),
      metadata: {
        clipKind: item.body?.clip?.metadata?.clipKind,
        labelOnly: item.body?.clip?.metadata?.labelOnly,
        source: item.body?.clip?.metadata?.source,
      },
      miniGamePrincipleId: item.body?.clip?.miniGamePrincipleId,
    }));
  })).toEqual([
    {
      hasId: false,
      startMs: 123456,
      endMs: 138456,
      labels: ["drive-past-press"],
      metadata: {
        clipKind: "miniGamePrinciple",
        labelOnly: true,
        source: "mg-principle-capture",
      },
      miniGamePrincipleId: "drive-past-press",
    },
    {
      hasId: true,
      startMs: 123456,
      endMs: 138456,
      labels: ["drive-past-press", "ft3-find-the-third"],
      metadata: {
        clipKind: "miniGamePrinciple",
        labelOnly: true,
        source: "mg-principle-capture",
      },
      miniGamePrincipleId: "drive-past-press",
    },
  ]);
  await expect(page.locator(".video-analysis-mg-picker-footer")).toContainText("2 principles selected at 123456ms");
  await page.locator("[data-video-analysis-mg-principles-apply]").click();
  await expect(page.locator(".video-analysis-mg-picker-overlay")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).not.toHaveClass(/is-code-mode/);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await expect(page.locator("[data-video-analysis-template-overlay]")).toBeVisible();
  await expect(page.locator('[data-video-analysis-code-window] [data-video-analysis-button-ms-field="subPhase-build-up:defaultDurationMs"]')).toHaveCount(0);
  await page.locator('[data-video-analysis-template-select-group="Sub-phase"]').click();
  await page.locator('[data-video-analysis-template-select-button="subPhase-build-up"]').click();
  await expect(page.locator("[data-video-analysis-template-overlay] .video-analysis-builder-preview")).toContainText("Build Up");
  await expect(page.locator('[data-video-analysis-template-overlay] [data-video-analysis-button-ms-field="subPhase-build-up:defaultDurationMs"]')).toHaveValue("15");
  await expect(page.locator('[data-video-analysis-template-overlay] [data-video-analysis-button-field="subPhase-build-up:buttonBehavior"]')).toHaveValue("create_tag");
});

test("Video Analysis Tag Panel uses the red timeline playhead when video metadata is not ready", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
      timeline: {
        zoom: 1,
        laneMode: "phase",
        playheadMs: 42000,
        selectedCategory: { laneMode: "", label: "", viewOpen: false },
      },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator('[data-video-analysis-code-button="subPhase-high-press"]').click();
  await expect.poll(() => {
    return page.evaluate(() => {
      const request = (window.__videoAnalysisRequests || []).find((item) => item.action === "save-tag");
      return request?.body?.clip || null;
    });
  }).toMatchObject({
    startMs: 42000,
    endMs: 57000,
    phase: "Out of Possession",
    subPhase: "High Press",
    metadata: { clipKind: "subPhase" },
    codingMode: "instant",
    visibility: "team",
  });
  await expect.poll(() => page.evaluate(async () => {
    const { clips } = await (await fetch("/api/video-analysis?action=clips")).json();
    return clips
      .filter(clip => clip.start_ms === 42000)
      .map(clip => `${clip.metadata?.clipKind || ""}:${clip.phase}/${clip.sub_phase}`)
      .sort();
  })).toEqual([
    "phase:Out of Possession/Out of Possession",
    "subPhase:Out of Possession/High Press",
  ]);
  await expect(page.locator('[data-video-analysis-timeline-category-label="Out of Possession"]')).toContainText("Out of Possession (1)");
  await page.locator("[data-video-analysis-timeline-lane-select]").selectOption("subPhase");
  await expect(page.locator('[data-video-analysis-timeline-category-label="High Press"]')).toContainText("High Press (1)");
  await expect(page.locator('[data-video-analysis-timeline-category-label="Out of Possession"]')).toHaveCount(0);
  const saveCountAfterHighPress = await page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-tag").length;
  });
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 42.4 });
  });
  await page.locator('[data-video-analysis-code-button="subPhase-high-press"]').click();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).filter((item) => item.action === "save-tag").length;
  })).toBe(saveCountAfterHighPress);
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("0:00:42");
});

test("Video Analysis player buttons create IDP player clips from the playhead", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".video-analysis-player-tag-panel")).toContainText("Players");
  await expect(page.locator('[data-video-analysis-player-tag="p1"]')).toContainText("AM");
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 121 });
  });

  await page.locator('[data-video-analysis-player-tag="p1"]').click();

  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-clip");
    return request?.body?.clip || null;
  })).toMatchObject({
    startMs: 121000,
    endMs: 136000,
    visibility: "idp",
    metadata: { clipKind: "player", labelOnly: true },
    players: [
      { playerId: "p1", playerLabel: "Alex Morgan", role: "primary" },
    ],
  });
  await page.locator('[data-video-analysis-player-tag="p1"]').click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || [])
      .filter((item) => item.action === "save-clip"
        && item.body?.clip?.metadata?.clipKind === "player"
        && item.body?.clip?.startMs === 121000
        && item.body?.clip?.players?.[0]?.playerId === "p1")
      .length;
  })).toBe(2);
  await expect(page.locator(".video-analysis-notifications")).toContainText("Alex Morgan player tag created.");
});

test("Unit creates a moment tag while Development only updates the existing clip", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await expect(page.locator("[data-video-analysis-unit-open]")).toBeVisible();
  await expect(page.locator('[data-video-analysis-outcome-tag="Development"]')).toBeVisible();
  await expect(page.locator('[data-video-analysis-code-group="Outcome"]')).toHaveCount(0);

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 33 });
  });
  await expect(page.locator("[data-video-analysis-unit-open] kbd")).toHaveText("U");
  await page.keyboard.press("u");
  await expect(page.locator(".video-analysis-unit-picker-panel")).toContainText("Unit");
  await page.locator('[data-video-analysis-unit-tag="Midfield"]').click();
  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-clip");
    return request?.body?.clip || null;
  })).toMatchObject({
    startMs: 33000,
    endMs: 48000,
    phase: "Unit",
    subPhase: "Unit",
    metadata: { clipKind: "unit", labelOnly: true },
    descriptors: [{ type: "unit", value: "Midfield" }],
  });

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 44 });
  });
  await page.locator('[data-video-analysis-outcome-tag="Development"]').click();
  await expect(page.locator(".video-analysis-notifications")).toContainText("Clip marked Development.");
  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-clip");
    return request?.body?.clip || null;
  })).toMatchObject({
    id: expect.any(String),
    expectedRevision: 1,
    startMs: 33000,
    endMs: 48000,
    phase: "Unit",
    subPhase: "Unit",
    outcome: "Development",
    metadata: { clipKind: "unit", labelOnly: true },
    labels: [{ type: "unit", value: "Midfield" }],
  });
});

test("Tag panel editor keeps selection and controls reachable on desktop and mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1418, height: 763 });
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&view=workspace&workspace=1");
  const codeWindow = page.locator("[data-video-analysis-code-window]");
  const edit = codeWindow.getByRole("button", { name: "Edit", exact: true });
  await expect(edit.locator("svg")).toBeVisible();
  await expect(codeWindow.getByRole("button", { name: "Code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Code mode", exact: true })).toBeVisible();
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Tag panel editor" });
  await expect(dialog.getByRole("heading", { name: "Groups", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Tag buttons", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Button settings", exact: true })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Appearance" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Tag behavior" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Clip timing" })).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("Saved");
  await expect(dialog.getByRole("button", { name: "Add group", exact: true })).toBeDisabled();
  const panelName = dialog.getByRole("textbox", { name: "Panel name" });
  await panelName.press("Shift+Tab");
  await expect(dialog.getByLabel("After click (s)", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panelName).toBeFocused();
  const selectButton = (id) => dialog.locator(`[data-video-analysis-template-select-button="${id}"]`);
  const clipList = dialog.locator("[data-video-analysis-template-button-list]");
  await expect(clipList.locator("[data-video-analysis-remove-code-button]")).toHaveCount(0);
  await expect(dialog.locator("[data-video-analysis-remove-code-button]")).toHaveCount(1);
  const layout = () => dialog.evaluate(el => {
    const body = el.querySelector(".video-analysis-template-overlay__body");
    const [groups, buttons, inspector] = body.children;
    const rect = el.getBoundingClientRect();
    const close = el.querySelector(".video-analysis-template-close").getBoundingClientRect();
    return {
      overflow: el.scrollWidth > el.clientWidth || body.scrollWidth > body.clientWidth,
      stacked: groups.getBoundingClientRect().bottom <= buttons.getBoundingClientRect().top
        && buttons.getBoundingClientRect().bottom <= inspector.getBoundingClientRect().top,
      closeFits: close.right <= rect.right && close.bottom <= rect.bottom,
    };
  });
  expect(await layout()).toEqual({ overflow: false, stacked: false, closeFits: true });
  await page.screenshot({ path: testInfo.outputPath("tag-panel-editor-desktop.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    expect(await layout()).toEqual({ overflow: false, stacked: true, closeFits: true });
  }
  const buildUp = selectButton("subPhase-build-up");
  await buildUp.click();
  await expect(buildUp).toHaveAttribute("aria-pressed", "true");
  const buttonName = dialog.getByRole("textbox", { name: "Button name", exact: true });
  await expect(buttonName).toHaveValue("Build Up");
  await expect(buttonName).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("tag-panel-editor-mobile.png") });
  await buttonName.fill("Build Up Draft");
  await expect(dialog.getByRole("status")).toHaveText("Unsaved changes");
  await buttonName.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(buttonName).toHaveValue("Build Up Draft");
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(item => item.action === "save-coding-template"))).toEqual([]);
});

test("Video Analysis Panel Builder creates a custom tag button", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await expect(page.locator("[data-video-analysis-template-overlay]")).toBeVisible();
  const groupName = page.locator('[data-video-analysis-template-builder-field="newGroupName"]');
  await groupName.fill("Pressing Triggers");
  await groupName.press("Enter");

  const overlay = page.locator("[data-video-analysis-template-overlay]");
  const inspector = overlay.locator(".video-analysis-panel-builder-inspector");
  const buttonsList = overlay.locator('[data-video-analysis-template-button-list="Pressing Triggers"]');
  await expect(overlay.locator('[data-video-analysis-template-select-group="Pressing Triggers"]')).toBeVisible();
  await expect(buttonsList).toBeVisible();
  const preview = buttonsList.locator('[data-video-analysis-template-select-button][aria-pressed="true"]');
  await expect(preview).toBeVisible();
  await expect(inspector.getByRole("textbox", { name: "Button name", exact: true })).toBeFocused();
  await inspector.locator('input[data-video-analysis-button-field$=":label"]').fill("Jump press");
  await inspector.locator('input[data-video-analysis-button-field$=":hotkey"]').fill("enter");
  await expect(overlay.locator(".video-analysis-hotkey-warning")).toContainText("reserved");
  await inspector.locator('input[data-video-analysis-button-field$=":hotkey"]').fill("j");
  await expect(preview.locator("strong")).toHaveText("Jump press");
  await expect(preview.locator("kbd")).toHaveText("J");
  await expect(overlay.locator(".video-analysis-hotkey-warning")).toHaveCount(0);
  await inspector.locator('select[data-video-analysis-button-field$=":targetField"]').selectOption("tags");
  await inspector.locator('input[data-video-analysis-button-ms-field$=":defaultDurationMs"]').fill("8");
  await inspector.locator('input[data-video-analysis-button-ms-field$=":startOffsetMs:lead"]').fill("2");
  await inspector.locator('input[data-video-analysis-button-ms-field$=":endOffsetMs"]').fill("10");
  await inspector.locator("[data-video-analysis-button-color-preset]").nth(4).click();
  await expect(overlay.locator("[data-video-analysis-template-dirty]")).toBeVisible();
  await inspector.getByRole("button", { name: "Duplicate Jump press", exact: true }).click();
  await expect(buttonsList.locator(".video-analysis-code-button-editor")).toHaveCount(2);
  await expect(inspector.getByRole("textbox", { name: "Button name", exact: true })).toHaveValue("Jump press copy");
  await inspector.getByRole("button", { name: "Archive Jump press copy", exact: true }).click();
  await expect(buttonsList.locator(".video-analysis-code-button-editor")).toHaveCount(1);
  await overlay.locator('[data-video-analysis-template-move-group="Pressing Triggers:-1"]').click();
  await page.locator("[data-video-analysis-save-template]").click();
  await expect.poll(() => page.evaluate(() => {
    return (window.__videoAnalysisRequests || []).find((item) => item.action === "save-coding-template")?.body?.template || null;
  })).toMatchObject({
    title: "Football Science Tag Panel",
  });
  const savedPressingButton = await page.evaluate(() => {
    const template = (window.__videoAnalysisRequests || []).find((item) => item.action === "save-coding-template")?.body?.template;
    return (template?.buttons || []).find((item) => item.group === "Pressing Triggers") || null;
  });
  expect(savedPressingButton).toMatchObject({
    label: "Jump press",
    groupSortOrder: 1,
    sortOrder: 0,
    defaultDurationMs: 8000,
    startOffsetMs: -2000,
    endOffsetMs: 10000,
  });

  await page.locator('[data-video-analysis-template-overlay] .video-analysis-template-close[data-video-analysis-panel-mode="use"]').click();
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "currentTime", { configurable: true, value: 12 });
  });
  await page.locator('[data-video-analysis-code-button]').filter({ hasText: "Jump press" }).click();
  await expect.poll(() => {
    return page.evaluate(() => {
      const request = (window.__videoAnalysisRequests || []).findLast?.((item) => item.action === "save-clip")
        || [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-clip");
      return request?.body?.clip || null;
    });
  }).toMatchObject({
    startMs: 10000,
    endMs: 22000,
    tags: ["Jump press"],
    codingMode: "instant",
    preRollMs: 2000,
    postRollMs: 10000,
  });
  await page.locator("[data-video-analysis-timeline-lane-select]").selectOption("all");
  await expect(page.locator(".video-analysis-lane__label").filter({ hasText: "Tag / Jump press" })).toBeVisible();
  const jumpPressBlock = page.locator('.video-analysis-clip-block[title*="Jump press"]').first();
  await expect(jumpPressBlock).toHaveText("");
  await expect(jumpPressBlock.locator("strong, em, small")).toHaveCount(0);
  await expect(jumpPressBlock).toHaveAttribute("title", "Tag / Jump press · 0:00:10 - 0:00:22 · Duration: 12 s");
  await expect(jumpPressBlock).toHaveAccessibleName("Tag / Jump press · 0:00:10 - 0:00:22 · Duration: 12 s");
  await expect(jumpPressBlock).toHaveAttribute("style", /--video-analysis-clip-color:#dc2626;/);
});

test("Video Analysis Label selected buttons update the selected timeline clip", async ({ page }) => {
  await installPreloadedVideoFixture(page, () => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: {
        id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        title: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      video: {
        id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      },
      source: {
        id: "source-1",
        match_id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        video_id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        local_video_identifier: "existing-video",
      },
      videoRef: {
        objectUrl: "data:video/mp4;base64,AAAA",
        durationMs: 7267240,
        displayName: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
      },
      localFileStatus: "native-ready",
      localFileMessage: "Native playback ready",
      nativePlaybackReady: true,
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html", { waitUntil: "domcontentloaded" });

  await page.locator('[data-video-analysis-seek="clip-1"]').first().click();
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await expect(page.locator("[data-video-analysis-template-overlay]")).toBeVisible();
  await page.locator('[data-video-analysis-template-builder-field="newGroupName"]').fill("Clip Labels");
  await page.locator("[data-video-analysis-add-button-group]").click();
  const inspector = page.locator("[data-video-analysis-template-overlay] .video-analysis-panel-builder-inspector");
  await expect(page.locator('[data-video-analysis-template-button-list="Clip Labels"]')).toBeVisible();
  const labelField = inspector.locator('input[data-video-analysis-button-field$=":label"]');
  await expect(labelField).toHaveValue("New tag");
  await labelField.selectText();
  await markVideoMetadataReady(page, 7267.25);
  await page.keyboard.insertText("Press trigger");
  await expect(labelField).toHaveValue("Press trigger");
  await inspector.locator('select[data-video-analysis-button-field$=":buttonBehavior"]').selectOption("label_current");
  await inspector.locator('select[data-video-analysis-button-field$=":targetField"]').selectOption("tags");
  await page.locator("[data-video-analysis-save-template]").click();
  await page.locator('[data-video-analysis-template-overlay] .video-analysis-template-close[data-video-analysis-panel-mode="use"]').click();
  await page.getByRole("button", { name: "Press trigger label_current", exact: true }).click();

  await expect.poll(() => page.evaluate(() => {
    const request = [...(window.__videoAnalysisRequests || [])].reverse().find((item) => item.action === "save-clip");
    return request?.body?.clip || null;
  })).toMatchObject({
    id: "clip-1",
    startMs: 12000,
    endMs: 18000,
    tags: ["wide", "third-player", "Press trigger"],
  });
  await expect(page.locator('[data-video-analysis-seek="clip-1"]').first()).toBeVisible();
  await expect(page.locator(".video-analysis-template-builder")).toContainText("Press trigger");
});

test("Video Analysis timeline uses h:mm:ss and scrubs video by dragging the red playhead", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await markVideoMetadataReady(page, 7267.24);

  await expect(page.locator(".video-analysis-timeline-ruler")).toContainText("0:00:00");
  await expect(page.locator(".video-analysis-timeline-ruler")).toContainText("2:01:07");
  await expect(page.locator(".video-analysis-player-time")).toContainText("0:00:00");
  await expect(page.locator(".video-analysis-player-time")).toContainText("/ 2:01:07");
  await expect(page.locator(".video-analysis-player__meta")).toContainText("2:01:07");
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 83;
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get() {
        return this.__videoAnalysisTestCurrentTime || 0;
      },
      set(value) {
        this.__videoAnalysisTestCurrentTime = Number(value) || 0;
      },
    });
    video.dispatchEvent(new Event("timeupdate"));
  });
  await expect(page.locator(".video-analysis-player-time")).toContainText("0:01:23");
  await expect(page.locator(".video-analysis-player-time")).toContainText("/ 2:01:07");
  await expect.poll(() => page.evaluate(() => {
    const scroller = document.querySelector(".video-analysis-timeline-scroll");
    const canvas = document.querySelector(".video-analysis-timeline-canvas");
    if (!scroller || !canvas) return 0;
    canvas.style.width = "180%";
    scroller.scrollLeft = 0;
    scroller.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 280,
      deltaMode: 0,
    }));
    return scroller.scrollLeft;
  })).toBeGreaterThan(0);
  await page.evaluate(() => {
    const scroller = document.querySelector(".video-analysis-timeline-scroll");
    const canvas = document.querySelector(".video-analysis-timeline-canvas");
    if (canvas) canvas.style.width = "";
    if (scroller) scroller.scrollLeft = 0;
  });

  const rail = page.locator("[data-video-analysis-timeline-scrub-surface]");
  const ruler = page.locator("[data-video-analysis-timeline-ruler]");
  const playhead = page.locator(".video-analysis-playhead").first();
  await expect(rail).toBeVisible();
  await expect(ruler).toBeVisible();
  await expect(playhead).toBeVisible();
  await playhead.scrollIntoViewIfNeeded();
  const railBox = await rail.boundingBox();
  const rulerBox = await ruler.boundingBox();
  const playheadBox = await playhead.boundingBox();
  expect(railBox).toBeTruthy();
  expect(rulerBox).toBeTruthy();
  expect(playheadBox).toBeTruthy();
  await page.evaluate(() => {
    const scroller = document.querySelector(".video-analysis-timeline-scroll");
    scroller.scrollLeft = 0;
  });

  const hoverResult = await page.evaluate(() => ({
    currentTime: document.querySelector("[data-video-analysis-video]")?.currentTime || 0,
    left: document.querySelector(".video-analysis-playhead")?.style.left || "",
    badgeOpacity: window.getComputedStyle(document.querySelector(".video-analysis-playhead-time")).opacity,
    scrollLeft: document.querySelector(".video-analysis-timeline-scroll")?.scrollLeft || 0,
  }));
  const y = rulerBox.y + Math.min(10, rulerBox.height / 2);
  const startX = railBox.x + 4;
  await page.mouse.move(startX, y);
  const afterHoverResult = await page.evaluate(() => ({
    currentTime: document.querySelector("[data-video-analysis-video]")?.currentTime || 0,
    left: document.querySelector(".video-analysis-playhead")?.style.left || "",
    badgeOpacity: window.getComputedStyle(document.querySelector(".video-analysis-playhead-time")).opacity,
    scrollLeft: document.querySelector(".video-analysis-timeline-scroll")?.scrollLeft || 0,
  }));
  expect(afterHoverResult).toEqual(hoverResult);

  await page.mouse.down();
  await expect(page.locator(".video-analysis-playhead-time")).toHaveCSS("opacity", "1");
  await page.mouse.move(railBox.x + railBox.width / 2, y);
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("1:00:");
  await page.mouse.up();

  const currentTime = await page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0);
  const timelineScrollLeft = await page.evaluate(() => document.querySelector(".video-analysis-timeline-scroll")?.scrollLeft || 0);
  expect(currentTime).toBeGreaterThan(3600);
  expect(currentTime).toBeLessThan(3700);
  expect(timelineScrollLeft).toBe(0);
  await expect(page.locator(".video-analysis-playhead-time")).toHaveCSS("opacity", "0");
  await expect(page.locator(".video-analysis-playhead-time")).toContainText("1:00:");
});

test("Video Analysis video frame shuttles playback with horizontal two finger wheel", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.addInitScript(() => {
    window.__videoShuttlePlayCalls = 0;
    window.__videoAnalysisFullscreenElement = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get() {
        return window.__videoAnalysisFullscreenElement;
      },
    });
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      configurable: true,
      value() {
        window.__videoAnalysisFullscreenElement = this;
        document.dispatchEvent(new Event("fullscreenchange"));
        return Promise.resolve();
      },
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value() {
        window.__videoAnalysisFullscreenElement = null;
        document.dispatchEvent(new Event("fullscreenchange"));
        return Promise.resolve();
      },
    });
    new MutationObserver(() => {
      const element = window.__videoAnalysisFullscreenElement;
      if (element && !document.contains(element)) {
        window.__videoAnalysisFullscreenElement = null;
        document.dispatchEvent(new Event("fullscreenchange"));
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() {
        window.__videoShuttlePlayCalls += 1;
        return Promise.resolve();
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value() {
        this.__videoAnalysisPaused = true;
      },
    });
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await markVideoMetadataReady(page, 7267.24);

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 60;
    video.__videoAnalysisPaused = true;
    Object.defineProperty(video, "paused", {
      configurable: true,
      get() {
        return this.__videoAnalysisPaused !== false;
      },
    });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get() {
        return this.__videoAnalysisTestCurrentTime || 0;
      },
      set(value) {
        this.__videoAnalysisTestCurrentTime = Number(value) || 0;
      },
    });
    video.play = function play() {
      window.__videoShuttlePlayCalls += 1;
      this.__videoAnalysisPaused = false;
      return Promise.resolve();
    };
    video.dispatchEvent(new Event("timeupdate"));
  });
  await expect(page.locator(".video-analysis-player-time")).toContainText("0:01:00");

  const forward = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisPaused = true;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 180,
      deltaY: 6,
      deltaMode: 0,
    });
    frame.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
      cue: frame.classList.contains("is-shuttle-scrubbing"),
      muted: video.muted,
      playbackRate: video.playbackRate,
    };
  });
  expect(forward.defaultPrevented).toBe(true);
  expect(forward.cue).toBe(true);
  expect(forward.playbackRate).toBeGreaterThanOrEqual(6.5);
  expect(forward.playbackRate).toBeLessThanOrEqual(7);
  expect(forward.muted).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__videoShuttlePlayCalls)).toBeGreaterThan(0);
  const reverseInertiaContainment = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const video = document.querySelector("[data-video-analysis-video]");
    const before = video.currentTime;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -4,
      deltaY: 2,
      deltaMode: 0,
    });
    frame.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
      before,
    };
  });
  expect(reverseInertiaContainment.defaultPrevented).toBe(true);
  expect(reverseInertiaContainment.currentTime).toBe(reverseInertiaContainment.before);
  await page.waitForTimeout(280);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.playbackRate)).toBe(1);

  const backward = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 82;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -90,
      deltaY: 0,
      deltaMode: 0,
    });
    frame.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
    };
  });
  expect(backward.defaultPrevented).toBe(true);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0)).toBeLessThan(82);

  const transportSwipe = await page.evaluate(() => {
    const transport = document.querySelector(".video-analysis-player-transport");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 90;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 140,
      deltaY: 0,
      deltaMode: 0,
    });
    transport.dispatchEvent(event);
    return {
      defaultPrevented: event.defaultPrevented,
      playbackRate: video.playbackRate,
    };
  });
  expect(transportSwipe.defaultPrevented).toBe(true);
  expect(transportSwipe.playbackRate).toBeGreaterThanOrEqual(6.5);
  expect(transportSwipe.playbackRate).toBeLessThanOrEqual(7);

  const normalWindowSwipeAfterPlayerHover = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 150;
    video.__videoAnalysisPaused = true;
    frame.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -160,
      deltaY: 0,
      deltaMode: 0,
    });
    window.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
    };
  });
  expect(normalWindowSwipeAfterPlayerHover.defaultPrevented).toBe(true);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0)).toBeLessThan(150);

  const normalWindowSwipeAwayFromPlayer = await page.evaluate(() => {
    const root = document.querySelector("#analysisRoomWorkspace");
    root.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -160,
      deltaY: 0,
      deltaMode: 0,
    });
    window.dispatchEvent(event);
    return { defaultPrevented: event.defaultPrevented };
  });
  expect(normalWindowSwipeAwayFromPlayer.defaultPrevented).toBe(false);

  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await expect(page.getByRole("button", { name: "Exit full screen code mode" })).toBeVisible();
  const codeModeSwipe = await page.evaluate(() => {
    const deck = document.querySelector(".video-analysis-fs-player-deck");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 120;
    video.__videoAnalysisPaused = true;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 170,
      deltaY: 4,
      deltaMode: 0,
    });
    deck.dispatchEvent(event);
    return {
      defaultPrevented: event.defaultPrevented,
      fullscreenClassName: window.__videoAnalysisFullscreenElement?.className || "",
      fullscreenTagName: window.__videoAnalysisFullscreenElement?.tagName || "",
      playbackRate: video.playbackRate,
      workstationCodeMode: document.querySelector("[data-video-analysis-fs-player-workstation]")?.classList.contains("is-code-mode") || false,
    };
  });
  expect(codeModeSwipe.defaultPrevented).toBe(true);
  expect(codeModeSwipe.fullscreenTagName).toBe("HTML");
  expect(codeModeSwipe.fullscreenClassName).toContain("is-video-analysis-fs-player-code-mode");
  expect(codeModeSwipe.playbackRate).toBeGreaterThanOrEqual(6.5);
  expect(codeModeSwipe.playbackRate).toBeLessThanOrEqual(7);
  expect(codeModeSwipe.workstationCodeMode).toBe(true);
  const codeModeWindowSwipe = await page.evaluate(() => {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -80,
      deltaY: 2,
      deltaMode: 0,
    });
    window.dispatchEvent(event);
    return { defaultPrevented: event.defaultPrevented };
  });
  expect(codeModeWindowSwipe.defaultPrevented).toBe(true);
  const codeModeWindowVertical = await page.evaluate(() => {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 0,
      deltaY: 80,
      deltaMode: 0,
    });
    window.dispatchEvent(event);
    return { defaultPrevented: event.defaultPrevented };
  });
  expect(codeModeWindowVertical.defaultPrevented).toBe(false);
  await page.evaluate(() => {
    window.__videoAnalysisFullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  // Native Escape can arrive as fullscreenchange alone.
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).not.toHaveClass(/is-code-mode/);

  await page.locator("[data-video-analysis-video-fullscreen]").click();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-fullscreen/);
  await expect(page.locator("[data-video-analysis-video-fullscreen]")).toHaveAttribute("aria-pressed", "true");
  const fullscreenSwipe = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 180;
    video.__videoAnalysisPaused = true;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -170,
      deltaY: -3,
      deltaMode: 0,
    });
    frame.dispatchEvent(event);
    return {
      defaultPrevented: event.defaultPrevented,
      fullscreenClassName: window.__videoAnalysisFullscreenElement?.className || "",
      fullscreenTagName: window.__videoAnalysisFullscreenElement?.tagName || "",
      currentTime: video.currentTime,
      workstationFullscreen: document.querySelector("[data-video-analysis-fs-player-workstation]")?.classList.contains("is-fullscreen") || false,
    };
  });
  expect(fullscreenSwipe.defaultPrevented).toBe(true);
  expect(fullscreenSwipe.fullscreenTagName).toBe("HTML");
  expect(fullscreenSwipe.fullscreenClassName).toContain("is-video-analysis-fs-player-fullscreen");
  expect(fullscreenSwipe.workstationFullscreen).toBe(true);
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0)).toBeLessThan(180);
  await page.waitForTimeout(650);
  const fullscreenAfterRepaint = await page.evaluate(() => ({
    fullscreenTagName: window.__videoAnalysisFullscreenElement?.tagName || "",
    parkedVideoLeftBehind: Boolean(document.querySelector("[data-video-analysis-video-parking] [data-video-analysis-video]")),
    workstationFullscreen: document.querySelector("[data-video-analysis-fs-player-workstation]")?.classList.contains("is-fullscreen") || false,
  }));
  expect(fullscreenAfterRepaint.fullscreenTagName).toBe("HTML");
  expect(fullscreenAfterRepaint.workstationFullscreen).toBe(true);
  expect(fullscreenAfterRepaint.parkedVideoLeftBehind).toBe(false);
  const fullscreenWindowSwipe = await page.evaluate(() => {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -120,
      deltaY: 0,
      deltaMode: 0,
    });
    window.dispatchEvent(event);
    return {
      defaultPrevented: event.defaultPrevented,
      fullscreenClassName: window.__videoAnalysisFullscreenElement?.className || "",
      fullscreenTagName: window.__videoAnalysisFullscreenElement?.tagName || "",
    };
  });
  expect(fullscreenWindowSwipe.defaultPrevented).toBe(true);
  expect(fullscreenWindowSwipe.fullscreenTagName).toBe("HTML");
  expect(fullscreenWindowSwipe.fullscreenClassName).toContain("is-video-analysis-fs-player-fullscreen");
  const fullscreenDocumentSwipe = await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisTestCurrentTime = 220;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: -180,
      deltaY: 0,
      deltaMode: 0,
    });
    document.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
      fullscreenClassName: window.__videoAnalysisFullscreenElement?.className || "",
      fullscreenTagName: window.__videoAnalysisFullscreenElement?.tagName || "",
    };
  });
  expect(fullscreenDocumentSwipe.defaultPrevented).toBe(true);
  expect(fullscreenDocumentSwipe.fullscreenTagName).toBe("HTML");
  expect(fullscreenDocumentSwipe.fullscreenClassName).toContain("is-video-analysis-fs-player-fullscreen");
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-video-analysis-video]")?.currentTime || 0)).toBeLessThan(220);

  const vertical = await page.evaluate(() => {
    const frame = document.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame");
    const deck = document.querySelector(".video-analysis-fs-player-deck");
    const video = document.querySelector("[data-video-analysis-video]");
    const before = video.currentTime;
    const overscrollX = getComputedStyle(frame).overscrollBehaviorX;
    const overscrollY = getComputedStyle(frame).overscrollBehaviorY;
    const deckOverscrollX = getComputedStyle(deck).overscrollBehaviorX;
    const deckOverscrollY = getComputedStyle(deck).overscrollBehaviorY;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 1,
      deltaY: 120,
      deltaMode: 0,
    });
    frame.dispatchEvent(event);
    return {
      currentTime: video.currentTime,
      defaultPrevented: event.defaultPrevented,
      before,
      overscrollX,
      overscrollY,
      deckOverscrollX,
      deckOverscrollY,
    };
  });
  expect(vertical.defaultPrevented).toBe(false);
  expect(vertical.currentTime).toBe(vertical.before);
  expect(vertical.overscrollX).toBe("none");
  expect(vertical.overscrollY).toBe("auto");
  expect(vertical.deckOverscrollX).toBe("none");
  expect(vertical.deckOverscrollY).toBe("auto");
});

test("Video Analysis clears a codec warning when native playback succeeds", async ({ page }) => {
  await installDeterministicMedia(page);
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "Match #11 @ Angel City - May 31st - Angle 1.mp4",
    mimeType: "video/mp4",
    buffer: h264Mp4Fixture,
  });

  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    video.__videoAnalysisForcedError = { code: 4 };
    video.dispatchEvent(new Event("error"));
  });
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("Prepare a local H.264 playback copy");

  await page.evaluate(() => {
    const video = document.querySelector("[data-video-analysis-video]");
    Object.defineProperty(video, "duration", { configurable: true, value: 7267.24 });
    video.dispatchEvent(new Event("canplay"));
    video.dispatchEvent(new Event("playing"));
  });

  await expect(page.locator(".video-analysis-error[role='alert']")).toHaveCount(0);
  await expect(page.locator(".video-analysis-player__meta")).toContainText("Native playback ready");
  await expect(page.locator(".video-analysis-player__actions [data-video-analysis-prepare-playback]")).toHaveCount(0);
});

test("Video Analysis lets coaches load and reload a local match from the empty player", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });

  await openScheduleDayForLocalVideo(page);
  await expect(page.locator(".video-analysis-empty-video [data-video-analysis-load]")).toBeVisible();
  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "first-half.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("football-science-first-half"),
  });
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  const firstSource = await page.locator("[data-video-analysis-video]").getAttribute("src");
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Training (2 June 2026)");

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "second-half.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("football-science-second-half"),
  });
  await expect(page.locator("[data-video-analysis-video]")).not.toHaveAttribute("src", firstSource);
  await expect(page.locator(".video-analysis-player h2")).toHaveText("Training (2 June 2026)");
  await expect(page.locator("[data-video-analysis-file]")).toHaveValue("");
});

test("Video Analysis warns when a local file appears to use HEVC", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "match-hevc.mov",
    mimeType: "video/quicktime",
    buffer: Buffer.from("ftypqt  moovtrakmdiahdlrstsdhvc1"),
  });

  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  await expect(page.locator(".video-analysis-player__meta")).toContainText("HEVC/H.265 / MOV");
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("HEVC/H.265");
  await expect(page.locator(".video-analysis-error[role='alert'] [data-video-analysis-prepare-playback]")).toBeVisible();
  await expect(page.locator(".video-analysis-notifications")).toHaveCSS("position", "fixed");
  expect(pageErrors).toEqual([]);
});

test("Video Analysis samples large MP4 files for codec markers away from the file edges", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const middlePadding = Buffer.alloc(5 * 1024 * 1024, 0);
  const sample = Buffer.concat([
    Buffer.from("ftypisom"),
    middlePadding,
    Buffer.from("moovtrakmdiahdlrstsdhvcC"),
    middlePadding,
  ]);

  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "angle-1.mp4",
    mimeType: "video/mp4",
    buffer: sample,
  });

  await expect(page.locator(".video-analysis-player__meta")).toContainText("HEVC/H.265 / MP4");
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("HEVC/H.265");
  await expect(page.locator(".video-analysis-error[role='alert'] [data-video-analysis-prepare-playback]")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("Video Analysis explains when the local transcode bridge is not running", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await openScheduleDayForLocalVideo(page);

  await page.locator("[data-video-analysis-file]").setInputFiles({
    name: "match-hevc.mov",
    mimeType: "video/quicktime",
    buffer: Buffer.from("ftypqt  moovtrakmdiahdlrstsdhvc1"),
  });

  await page.locator(".video-analysis-error[role='alert'] [data-video-analysis-prepare-playback]").click();
  await expect(page.locator(".video-analysis-error[role='alert']")).toContainText("Local video bridge is not");
});
