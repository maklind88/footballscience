import { expect, test } from "@playwright/test";

async function openPlayer(page, status = "linked-unavailable") {
  await page.addInitScript(status => {
    window.__videoAnalysisInitialState = {
      view: "workspace", activeAnalysisRoomTab: "fs-player", status: "ready",
      match: { id: "header-match", title: "NCC v Seattle 4 July.mp4", event_type: "match" },
      video: { id: "header-video", match_id: "header-match" },
      source: { id: "header-source", match_id: "header-match", video_id: "header-video", local_video_identifier: "header-local-file" },
      localFileStatus: status,
      localFileMessage: status === "permission-needed" ? "Local file permission needed" : "Reconnect local file on this device",
    };
    window.__headerPickerClicks = 0;
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
    const click = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      if (this.matches("[data-video-analysis-file]")) window.__headerPickerClicks++;
      return click.call(this);
    };
  }, status);
  await page.goto("/qa/video-analysis-browser-smoke.html?header-settings=1");
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
}

for (const width of [1388, 390]) {
  test(`camera and settings stay compact, ordered and functional at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 762 });
    await openPlayer(page);
    const camera = page.getByRole("button", { name: "Cameras and media", exact: true });
    const settings = page.getByRole("button", { name: "Settings", exact: true });
    const panel = page.locator("[data-video-analysis-media-production]");
    const modal = panel.and(page.locator("dialog:modal"));
    const menu = page.getByRole("menu", { name: "Player settings" });
    await expect(panel).toBeHidden();
    const a = await camera.boundingBox(), b = await settings.boundingBox();
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    expect(Math.abs(a.y - b.y)).toBeLessThan(1);
    await expect(page.locator(".video-analysis-media-production__toggle")).toHaveCount(0);
    await expect(page.locator(".video-analysis-empty-video [data-video-analysis-load]")).toBeVisible();
    await settings.click();
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("menuitem", { name: "Reconnect local file" })).toBeFocused();
    const popup = await menu.boundingBox();
    expect(popup.x).toBeGreaterThanOrEqual(0);
    expect(popup.x + popup.width).toBeLessThanOrEqual(width);
    expect(popup.y + popup.height).toBeLessThanOrEqual(762);
    await page.screenshot({ path: testInfo.outputPath(`player-settings-${width}.png`), fullPage: false });
    await menu.press("Escape");
    await expect(menu).toBeHidden();
    await expect(settings).toBeFocused();
    await settings.click();
    await settings.click();
    await expect(menu).toBeHidden();
    const playerBox = await page.locator(".video-analysis-player").boundingBox();
    await camera.click();
    await expect(panel).toBeVisible();
    await expect(camera).toHaveAttribute("aria-expanded", "true");
    await expect(camera).toHaveAttribute("aria-haspopup", "dialog");
    await expect(modal).toBeVisible();
    expect(await page.locator(".video-analysis-player").boundingBox()).toEqual(playerBox);
    const cameraBox = await panel.boundingBox();
    expect(cameraBox.x).toBeGreaterThanOrEqual(0);
    expect(cameraBox.x + cameraBox.width).toBeLessThanOrEqual(width);
    expect(cameraBox.y + cameraBox.height).toBeLessThanOrEqual(762);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.getByRole("navigation", { name: "Media production" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`camera-popup-${width}.png`) });
    await page.getByRole("button", { name: "Close cameras and media" }).click();
    await expect(panel).toBeHidden();
    await expect(camera).toBeFocused();
    await camera.click();
    await expect(modal).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(camera).toBeFocused();
    await settings.click();
    await menu.getByRole("menuitem", { name: "Reconnect local file" }).click();
    await expect.poll(() => page.evaluate(() => window.__headerPickerClicks)).toBe(1);
    await expect(menu).toBeHidden();
  });
}

test("settings dismiss outside and preserve permission reconnect and keyboard navigation", async ({ page }) => {
  await openPlayer(page, "permission-needed");
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const menu = page.getByRole("menu", { name: "Player settings" });
  await settings.press("ArrowDown");
  await expect(menu.locator("[data-video-analysis-restore-local-file]")).toBeFocused();
  await expect(menu.locator("[data-video-analysis-load]")).toHaveCount(0);
  await menu.press("End");
  await menu.press("Tab");
  await expect(menu).toBeHidden();
  await settings.click();
  await page.locator(".video-analysis-player h2").click();
  await expect(menu).toBeHidden();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
});

test("Code mode retains keyboard and pointer control even if the host stalls on fullscreen", async ({ page }) => {
  await page.addInitScript(() => {
    window.fullscreenRequests = 0;
    Element.prototype.requestFullscreen = () => { window.fullscreenRequests++; return new Promise(() => {}); };
  });
  await openPlayer(page);
  const enter = page.getByRole("button", { name: "Code mode", exact: true });
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const focus = page.getByRole("button", { name: "Video focus" });
  const workspace = page.locator("[data-video-analysis-fs-player-workstation]");
  await enter.click();
  await expect(workspace).toBeFocused();
  await focus.click();
  await expect(focus).toHaveAttribute("aria-pressed", "true");
  await settings.click();
  await expect(page.getByRole("menuitem", { name: "Reconnect local file" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(enter).toBeFocused();
  await enter.click();
  await expect(workspace).toBeFocused();
  expect(await page.evaluate(() => window.fullscreenRequests)).toBe(2);
  await expect(page.getByRole("button", { name: "Full screen code mode", exact: true })).toHaveAttribute("aria-pressed", "false");
  await settings.click();
  await page.getByRole("menuitem", { name: "Standard view" }).click();
  await expect(enter).toBeFocused();
});

test("one click opens native Code mode with camera and settings reachable", async ({ page }) => {
  await openPlayer(page);
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await expect(page.getByRole("button", { name: "Exit full screen code mode" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await expect(page.locator(".video-analysis-player__actions > button")).toHaveCount(1);
  await expect(page.getByText("Exit Code Mode", { exact: true })).toHaveCount(0);
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const menu = page.getByRole("menu", { name: "Player settings" });
  await settings.click();
  await expect(menu).toBeVisible();
  await expect(menu.locator("button:not(:disabled)").first()).toBeFocused();
  await expect(menu.getByRole("menuitem", { name: "Reconnect local file" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Match halves" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Observations" })).toBeDisabled();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Standard view" })).toBeFocused();
  // Keep focus on the real menu item; focusing the container can scroll and close the popover.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  for (const name of ["Save history", "Match halves"]) {
    await settings.click();
    await menu.getByRole("menuitem", { name }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name })).toBeHidden();
    await expect(settings).toBeFocused();
  }
  await settings.click();
  await menu.getByRole("menuitem", { name: "Cameras and media" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Cameras and media" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Cameras and media" })).toBeHidden();
  await expect(settings).toBeFocused();
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await page.getByRole("button", { name: "Exit full screen code mode" }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
  await page.getByRole("button", { name: "Full screen code mode", exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(page.getByRole("button", {name: "Code mode", exact: true})).toBeFocused();
});

test("Code mode fills a resizable window without covering controls or the timeline", async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, "fullscreenEnabled", { value: false });
    window.fullscreenRequests = 0;
    Element.prototype.requestFullscreen = () => { window.fullscreenRequests++; };
  });
  await openPlayer(page);
  await page.locator("[data-video-analysis-code-mode]").click();
  const station = page.locator("[data-video-analysis-fs-player-workstation]");
  const settings = page.getByRole("button", {name: "Settings", exact: true});
  for (const [width, height] of [[2560,1440],[1470,923],[1366,768],[1024,768],[844,390],[720,360],[390,844],[320,568]]) {
    await page.setViewportSize({width, height});
    await expect(station).toHaveClass(/is-code-mode/);
    expect(await station.boundingBox()).toEqual({x:0, y:0, width, height});
    const [video, dock, timeline] = await Promise.all(["video","code-window","timeline"].map(
      target => station.locator(`[data-video-analysis-code-pip="${target}"]`).boundingBox()));
    expect(video.y + video.height, String(width)).toBeLessThanOrEqual(timeline.y + 1);
    expect(video.x + video.width).toBeLessThanOrEqual(width + 1);
    if (width >= 720) {
      expect(dock.x + dock.width).toBeLessThanOrEqual(video.x);
      expect(dock.y + dock.height).toBeLessThanOrEqual(timeline.y + 1);
      if (height >= 380) expect(timeline.y + timeline.height).toBeCloseTo(height, 0);
    } else {
      expect(timeline.y + timeline.height).toBeLessThanOrEqual(dock.y + 1);
    }
    await expect(settings).toBeInViewport({ratio: 0.99});
    await expect(station.locator(".video-analysis-video-frame")).toBeVisible();
    expect(await station.evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBeLessThanOrEqual(1);
    await page.screenshot({path: info.outputPath(`code-${width}.png`)});
    await settings.click();
    const menu = page.getByRole("menu", { name: "Player settings" });
    await expect(menu).toBeInViewport({ratio: 0.99});
    const popup = await menu.boundingBox(), gear = await settings.boundingBox();
    expect(popup.y + popup.height <= gear.y || popup.y >= gear.y + gear.height).toBe(true);
    await page.screenshot({path: info.outputPath(`gear-${width}.png`)});
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();
  }
  expect(await page.evaluate(() => window.fullscreenRequests)).toBe(0);
  await settings.click();
  await page.getByRole("menuitem", { name: "Standard view" }).click();
  await expect(station).not.toHaveClass(/is-code-mode/);
});

test("a queued scroll cannot dismiss newly opened settings, but scrolling the page does", async ({ page }) => {
  await openPlayer(page);
  await page.evaluate(() => { document.body.style.minHeight = "200vh"; });
  const menu = page.getByRole("menu", { name: "Player settings" });
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  const firstItem = menu.getByRole("menuitem", { name: "Reconnect local file" });
  await expect(firstItem).toBeFocused();

  // A previous dialog can leave a scroll notification queued after the viewport has settled.
  await page.evaluate(() => window.dispatchEvent(new Event("scroll")));
  await expect(firstItem).toBeFocused();
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await page.evaluate(() => window.scrollBy(0, 32));
  await expect(menu).toBeHidden();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
});
