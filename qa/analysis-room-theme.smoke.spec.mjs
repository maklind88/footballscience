import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const rgb = (channels) => "rgb(" + channels.join(", ") + ")";

async function expectContrast(locator, pseudo = null) {
  const ratio = await locator.evaluate((element, pseudo) => {
    const channels = (value) => value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
    const blend = ([r, g, b, alpha = 1], base) => [r, g, b].map((channel, i) => alpha * channel + (1 - alpha) * base[i]);
    const luminance = (color) => color.map((channel) => {
      const linear = channel / 255;
      return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
    const surfaces = [];
    for (let current = element; current; current = current.parentElement) {
      const background = channels(getComputedStyle(current).backgroundColor);
      surfaces.unshift(background);
      if ((background[3] ?? 1) === 1) break;
    }
    const background = surfaces.reduce((base, color) => blend(color, base), [255, 255, 255]);
    const foreground = blend(channels(getComputedStyle(element, pseudo).color), background);
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  }, pseudo);
  expect(ratio, `${locator} needs readable contrast`).toBeGreaterThanOrEqual(4.5);
}

async function expectNoDarkShadows(room) {
  const shadows = await room.evaluate((root) => Array.from(
    root.querySelectorAll("button, [role=button], .video-analysis-playlist-library__row, h2, h3, h4, p, span, strong, small, label"),
  ).filter((element) => element.getClientRects().length).filter((element) => {
    const style = getComputedStyle(element);
    return style.textShadow !== "none" || (element.matches("button, [role=button], .video-analysis-playlist-library__row") && style.boxShadow !== "none");
  }).map((element) => element.className));
  expect(shadows).toEqual([]);
}

const views = [
  ["Overview", ".video-analysis-calendar-overview", ".video-analysis-calendar-overview__header h2"],
  ["FS Player", ".video-analysis-player__bar", ".video-analysis-player__bar h2"],
  ["Playlists", ".video-analysis-playlist-library", ".video-analysis-playlist-library h2"],
  ["Clip Library", ".video-analysis-clip-library-hero", ".video-analysis-clip-library-hero h2"],
];

for (const viewport of [{ width: 1440, height: 866 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
  test(`Analysis Room stays readable and usable in both themes at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/?workspace=analysis-room");
    const room = page.locator("#analysisRoomWorkspace");
    const tabs = room.locator(".analysis-room-tabs");
    const profile = page.locator("#profileMenuButton");
    const theme = page.getByLabel("Theme mode", { exact: true });
    await expect(tabs.getByRole("button")).toHaveCount(4);

    for (const mode of ["light", "dark"]) {
      const dark = mode === "dark";
      if (!(await theme.isVisible())) await profile.click();
      await theme.selectOption(mode);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      if (await theme.isVisible()) await profile.click();

      const club = room.locator(".analysis-room-header h2");
      await expect(club).toBeVisible();
      await expect(room.locator(".analysis-room-header")).toHaveCSS("background-color", rgb(dark ? [36, 39, 45] : [255, 255, 255]));
      await expectContrast(club);
      await tabs.getByRole("button", { name: "Overview", exact: true }).focus();
      await page.keyboard.press("Tab");
      const playerTab = tabs.getByRole("button", { name: "FS Player", exact: true });
      await expect(playerTab).toBeFocused();
      await expect(playerTab).toHaveCSS("outline-style", "solid");
      await expect(playerTab).toHaveCSS("outline-color", rgb(dark ? [120, 181, 255] : [0, 102, 204]));

      for (const [name, panelSelector, headingSelector] of views) {
        const tab = tabs.getByRole("button", { name, exact: true });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-current", "page");
        await expect(tab).toHaveCSS("background-color", rgb(dark ? [38, 62, 91] : [234, 244, 255]));
        await expectContrast(tab.locator("span").last());
        await expect(room.locator(panelSelector)).toBeVisible();
        await expectContrast(room.locator(headingSelector).first());
        const panel = room.locator(".analysis-room-tab-panel");
        await expect.poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth), {
          message: `${mode} ${name} should fit the viewport`,
        }).toBeLessThanOrEqual(1);

        if (name === "Overview") {
          await expectContrast(room.getByRole("searchbox"), "::placeholder");
          await expectContrast(room.getByRole("button", { name: "Today", exact: true }));
        }
        if (name === "Clip Library") {
          await expectContrast(room.getByRole("searchbox", { name: "Search clips", exact: false }), "::placeholder");
          await expectContrast(room.getByRole("searchbox", { name: "Natural language clip query" }), "::placeholder");
          await expectContrast(room.locator(".video-analysis-intelligence-header h3"));
        }
        if (name === "FS Player") {
          await expectContrast(room.locator(".video-analysis-timeline-view-select > span"));
          await expectContrast(room.getByRole("button", { name: "Load local match video", exact: true }));
          if (dark) {
            await expect(room.locator(".video-analysis-lane__label").first()).toHaveCSS("box-shadow", "none");
            const marker = room.locator(".video-analysis-playhead");
            expect(await marker.evaluate((element) => [
              getComputedStyle(element, "::before").filter,
              getComputedStyle(element, "::after").boxShadow,
            ])).toEqual(["none", "none"]);
            const launcher = page.locator(".dashboard-chat-launcher");
            if (await launcher.isVisible()) await expect(launcher).toHaveCSS("box-shadow", "none");
          }
        }
        if (dark) await expectNoDarkShadows(room);
        await page.screenshot({ path: testInfo.outputPath(`${mode}-${name.toLowerCase().replaceAll(" ", "-")}.png`), animations: "disabled" });
      }
    }
  });
}

test("Analysis Room keeps amber, blue and green video readiness statuses in both themes", async ({ page }) => {
  await page.goto("/?workspace=analysis-room");
  const room = page.locator("#analysisRoomWorkspace");
  const profile = page.locator("#profileMenuButton");
  const theme = page.getByLabel("Theme mode", { exact: true });
  await expect(room.locator("[data-video-analysis-library]")).toBeVisible();

  for (const mode of ["light", "dark"]) {
    if (!(await theme.isVisible())) await profile.click();
    await theme.selectOption(mode);
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
    if (await theme.isVisible()) await profile.click();

    // Use the real renderer under the platform theme, without depending on saved match data.
    await room.evaluate(async (root) => {
      const { renderVideoLibrary } = await import("/src/modules/video-analysis/components/VideoLibrary.js");
      root.querySelector("[data-video-analysis-library]").outerHTML = renderVideoLibrary({
        library: {
          filters: { calendarMonth: "2026-12" },
          scheduleCandidates: [{ id: "missing", date: "2026-12-02", title: "Video missing" }],
          matches: [
            { id: "ready", match_date: "2026-12-03", title: "Video linked", latest_video: { id: "ready-video" } },
            { id: "clips", match_date: "2026-12-04", title: "Video tagged", latest_video: { id: "tagged-video" }, clip_count: 2 },
          ],
        },
      });
    });
    for (const [status, label, light, dark] of [
      ["warning", "Needs video", [215, 167, 45], [242, 200, 107]],
      ["ready", "Ready to analyse", [47, 111, 237], [159, 199, 255]],
      ["success", "2 clips", [31, 138, 95], [142, 216, 173]],
    ]) {
      const event = room.locator(`.video-analysis-calendar-event.is-${status}`);
      await expect(event).toContainText(label);
      await expect(event).toHaveCSS("border-left-color", rgb(mode === "dark" ? dark : light));
      await expectContrast(event.locator("span"));
      await expectContrast(event.locator("small"));
    }
  }
});
