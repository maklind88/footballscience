import { midnatt } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { platformDefaultClubId, platformDefaultTeamId } from "../src/core/app-runtime-constants.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const cssColor = (channels) => `${"rgb"}(${channels.join(", ")})`;

async function expectContrast(locator, pseudo = null) {
  const ratio = await locator.evaluate((element, pseudo) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const sample = canvas.getContext("2d", { willReadFrequently: true });
    const channels = (value) => {
      sample.clearRect(0, 0, 1, 1);
      sample.fillStyle = value;
      sample.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = sample.getImageData(0, 0, 1, 1).data;
      return [r, g, b, alpha / 255];
    };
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
    root.querySelectorAll("button, [role=button], .video-analysis-playlist-library__row, h1, h2, h3, h4, p, span, strong, small, label"),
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
  ["Clip Library", ".video-analysis-clip-library-toolbar", ".video-analysis-clip-library-organizer strong"],
];

for (const viewport of [{ width: 1418, height: 767 }, { width: 820, height: 820 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
  test(`Analysis Room stays readable and usable in both themes at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    const facts = ["Drive past press", "Follow pressure", "Drive past press", ""].map((label, i) => ({
      id: `test-${i}`, videoId: "qa-source", startMs: i * 20000, endMs: i * 20000 + 12000,
      phase: "In Possession", outcome: "Neutral",
      players: [{ player_id: String(i % 2), player_label: i % 2 ? "Alex Martin" : "Chris Taylor" }],
      mini_game_principles: label ? [{ id: label, label }] : [],
    }));
    await page.route("**/*action=analysis-facts*", route => route.fulfill({ json: { ok: true, facts, hasMore: false } }));
    await page.goto("/?workspace=analysis-room");
    const room = page.locator("#analysisRoomWorkspace");
    await expect(room.locator(".analysis-room-header")).toBeVisible({ timeout: 25_000 });
    const tabs = room.locator(".analysis-room-tabs");
    const profile = page.locator("#profileMenuButton");
    const theme = page.getByLabel("Theme mode", { exact: true });
    await expect(tabs.getByRole("button")).toHaveCount(4);

    for (const mode of ["light", "dark"]) {
      const dark = mode === "dark";
      const panelColor = cssColor(dark ? midnatt.panel : [255, 255, 255]);
      const actionColor = cssColor(dark ? midnatt.action : [0, 102, 204]);
      if (!(await theme.isVisible())) await profile.click();
      await theme.selectOption(mode);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      if (await theme.isVisible()) await profile.click();

      const title = room.getByRole("heading", { name: "Analysis Room", level: 1 });
      const club = room.locator(".workspace-top-card__club");
      await expect(title).toBeVisible();
      await expect(club).toBeVisible();
      await expect(room.locator(".analysis-room-header")).toHaveCSS("background-color", cssColor(dark ? midnatt.page : [245, 245, 247]));
      await expect(tabs).toHaveCSS("border-top-width", "0px");
      expect(await tabs.evaluate((bar) => Array.from(bar.querySelectorAll("button")).every((tab) => {
        const label = tab.querySelector("span:last-child");
        return label && tab.scrollWidth <= tab.clientWidth + 1 && label.scrollWidth <= label.clientWidth + 1;
      }))).toBe(true);
      await expectContrast(title);
      await expectContrast(club);
      await tabs.getByRole("button", { name: "Overview", exact: true }).focus();
      await page.keyboard.press("Tab");
      const playerTab = tabs.getByRole("button", { name: "FS Player", exact: true });
      await expect(playerTab).toBeFocused();
      await expect(playerTab).toHaveCSS("outline-style", "solid");
      await expect(playerTab).toHaveCSS("outline-color", actionColor);

      for (const [name, panelSelector, headingSelector] of views) {
        const tab = tabs.getByRole("button", { name, exact: true });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-current", "page");
        await expect(tab).toHaveCSS("border-bottom-color", actionColor);
        await expect(tab).toHaveCSS("border-bottom-width", "2px");
        await expectContrast(tab.locator("span").last());
        await expect(room.locator(panelSelector)).toBeVisible();
        if (name === "Playlists") {
          await room.locator(panelSelector).evaluate(async library => {
            const { renderPresentationOverview } = await import("/src/modules/video-analysis/components/PresentationOverview.js");
            library.outerHTML = renderPresentationOverview({
              canEdit: true, presentation: { presentations: [
                { id: "test", title: "Selected clips", purpose: "NCC - Denver", metadata: { clipCount: 10 }, updatedAt: "2026-12-24" },
              ] },
            });
          });
          await expectContrast(room.getByRole("button", { name: "Delete playlist: Selected clips" }));
        }
        await expectContrast(room.locator(headingSelector).first());
        const panel = room.locator(".analysis-room-tab-panel");
        await expect.poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth), {
          message: `${mode} ${name} should fit the viewport`,
        }).toBeLessThanOrEqual(1);

        if (name === "Overview") {
          const actualDay = room.locator(".video-analysis-calendar-day:not(.is-empty, .is-today, .has-items)").first();
          await expect(actualDay).toHaveCSS("background-color", panelColor);
          const search = room.getByRole("searchbox", { name: "Search day, video, match, team or date" });
          await expectContrast(search, "::placeholder");
          await search.fill("Training");
          const results = room.getByRole("region", { name: "Search results", exact: true });
          const refresh = results.getByRole("button", { name: "Refresh", exact: true });
          await expectContrast(refresh);
          await expect(refresh).toHaveCSS("box-shadow", "none");
          await search.clear();
          const today = room.getByRole("button", { name: "Today", exact: true });
          await expectContrast(today);
          const month = room.locator(headingSelector);
          const initialMonth = await month.innerText();
          await room.getByRole("button", { name: "Previous month", exact: true }).click();
          await expect(month).not.toHaveText(initialMonth);
          await today.click();
          await expect(month).toHaveText(initialMonth);
        }
        if (name === "Clip Library") {
          await expectContrast(room.getByRole("searchbox", { name: "Search clips", exact: false }), "::placeholder");
          await room.getByRole("button", { name: "Filters", exact: true }).click();
          await expectContrast(room.getByRole("button", { name: "Clear filters", exact: true }));
          await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          await room.getByRole("button", { name: "Filters", exact: true }).click();
          await room.getByRole("button", { name: "Analysis", exact: true }).click();
          // Wait for the render that replaces the loading header before sampling its colors.
          const views = room.getByRole("region", { name: "Analysis views", exact: true });
          await expect(views).toHaveAttribute("aria-busy", "false");
          await expectContrast(room.locator(".video-analysis-intelligence-header h2"));
          await expectContrast(views.getByRole("button", { name: "Overview", exact: true }));
          await expectContrast(views.getByRole("button", { name: "Custom table", exact: true }));
          await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          await views.getByRole("button", { name: "Custom table", exact: true }).click();
          await views.getByRole("button", { name: "Principle x Player" }).click();
          const cell = views.getByRole("button", { name: "Drive past press, Chris Taylor, 2" });
          await expectContrast(cell);
          const colors = await views.locator(".has-value").evaluateAll(cells => cells.map(c => getComputedStyle(c).backgroundColor));
          expect(new Set(colors).size).toBe(2);
          await expectContrast(views.getByRole("combobox", { name: "Metric" }));
          await expect(views.getByRole("status")).toContainText("3 of 4 situations");
          await expect.poll(() => views.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          if (dark) await expectNoDarkShadows(room);
          await views.screenshot({ path: testInfo.outputPath(`${mode}-matrix-${viewport.width}.png`) });
          await cell.click();
          await expect(cell).toHaveCSS("background-color", actionColor);
          await expectContrast(cell);
          await views.getByRole("button", { name: "Clear selection", exact: true }).click();
          await views.getByRole("button", { name: "Clips", exact: true }).click();
          await expect(room.getByRole("region", { name: "Clip results" })).toHaveAttribute("aria-busy", "false");
          const search = room.getByRole("searchbox", { name: "Search clips", exact: true });
          await expectContrast(search, "::placeholder");
          await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          await search.fill("High Press");
          await expectContrast(panel.getByRole("button", { name: "Search", exact: true }));
          await search.clear();
          await room.getByRole("button", { name: "Back to clips" }).click();
          await expect(room.getByRole("button", { name: "Analysis", exact: true })).toBeFocused();
        }
        if (name === "FS Player") {
          await expectContrast(room.getByRole("combobox", { name: "Timeline view", exact: true }));
          await expectContrast(room.getByRole("group", { name: "Timeline staff filter" }).getByRole("button", { name: "Timeline: My tags" }));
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

test("Analysis uses the Session Planner header proportions and the same full crest", async ({ page }, testInfo) => {
  const clubName = "North Carolina Courage";
  const logoUrl = "/assets/team-logos/north-carolina-courage.svg";
  await page.addInitScript(({ clubId, teamId, clubName, logoUrl }) => {
    localStorage.setItem("football-platform-structure-v1", JSON.stringify({
      version: 1, activeClubId: clubId, activeTeamId: teamId,
      clubs: [{ id: clubId, name: clubName, status: "active" }],
      teams: [{ id: teamId, clubId, name: clubName, logoUrl, status: "active" }],
      memberships: [],
    }));
  }, { clubId: platformDefaultClubId, teamId: platformDefaultTeamId, clubName, logoUrl });

  async function measure(header, subtitle, title, expectedLogo, screenshot) {
    await expect(header.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(header.locator(subtitle)).toHaveText(clubName);
    const crest = header.locator("[data-workspace-club-mark] img");
    await expect(crest).toHaveAttribute("src", expectedLogo);
    await expect.poll(() => crest.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await header.screenshot({ path: testInfo.outputPath(screenshot), animations: "disabled" });
    return header.evaluate((el, subtitle) => {
      const title = getComputedStyle(el.querySelector("h1"));
      const club = getComputedStyle(el.querySelector(subtitle));
      const mark = el.querySelector("[data-workspace-club-mark]");
      const image = getComputedStyle(mark.querySelector("img"));
      const panel = getComputedStyle(el);
      return {
        titleSize: title.fontSize, titleWeight: title.fontWeight, titleHeight: title.lineHeight,
        subtitleSize: club.fontSize, subtitleMargin: club.marginTop,
        crestWidth: image.width, crestHeight: image.height, fit: image.objectFit,
        crestGap: getComputedStyle(mark.parentElement).columnGap,
        pad: [panel.paddingTop, panel.paddingLeft],
      };
    }, subtitle);
  }

  const sizes = [1418, 390];
  const session = page.locator("#sessionPlannerWorkspace .session-planner-hero");
  await page.goto("/?workspace=session-planner");
  const baseline = new Map();
  for (const width of sizes) {
    await page.setViewportSize({ width, height: 844 });
    baseline.set(width, await measure(session, ".session-planner-club-name", "Session Planner", logoUrl, `sessions-header-${width}.png`));
  }
  await page.goto("/?workspace=analysis-room");
  const analysis = page.locator("#analysisRoomWorkspace .analysis-room-header");
  await expect(analysis).toBeVisible({ timeout: 25_000 });
  for (const width of sizes) {
    await page.setViewportSize({ width, height: 844 });
    expect(await measure(analysis, ".workspace-top-card__club", "Analysis Room", logoUrl, `analysis-header-${width}.png`)).toEqual(baseline.get(width));
    const tabs = analysis.getByRole("navigation", { name: "Analysis Room sections" });
    await expect(tabs.getByRole("button")).toHaveText(views.map(([name]) => name));
  }
});

test("Video calendar aligns dates and events across days and weeks", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-12-01T16:00:00Z"));
  await page.goto("/?workspace=analysis-room");
  const room = page.locator("#analysisRoomWorkspace");
  await expect(room.locator("[data-video-analysis-library]")).toBeVisible();
  await room.evaluate(async (root) => {
    const { renderVideoLibrary } = await import("/src/modules/video-analysis/components/VideoLibrary.js");
    root.querySelector("[data-video-analysis-library]").outerHTML = renderVideoLibrary({
      library: {
        filters: { calendarMonth: "2026-12" },
        scheduleCandidates: [
          { id: "today", date: "2026-12-01", title: "Training" },
          { id: "tomorrow", date: "2026-12-02", title: "Training" },
          { id: "training", date: "2026-12-02", title: "Training review" },
          { id: "next-week", date: "2026-12-09", title: "Training" },
        ],
      },
    });
  });

  const month = room.locator(".video-analysis-calendar-month");
  await expect(month.locator(".is-today .video-analysis-calendar-event")).toHaveCount(1);
  await expect(month.locator(".has-items").nth(1).locator(".video-analysis-calendar-event")).toHaveCount(2);
  const spread = (values) => Math.max(...values) - Math.min(...values);

  for (const width of [1418, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const days = await month.locator(".video-analysis-calendar-day").evaluateAll((cells) => cells.map((cell) => {
      const { width, height, top, bottom } = cell.getBoundingClientRect();
      const events = Array.from(cell.querySelectorAll(".video-analysis-calendar-event"), (event) => event.getBoundingClientRect());
      return {
        width,
        height,
        dateHeight: cell.querySelector(".video-analysis-calendar-day__number")?.getBoundingClientRect().height,
        eventOffset: events.length ? events[0].top - top : null,
        eventsFit: events.every((event) => event.bottom <= bottom),
      };
    }));
    expect(spread(days.map((day) => day.width)), `${width}px: equal columns`).toBeLessThan(1);
    expect(spread(days.map((day) => day.height)), `${width}px: equal week heights`).toBeLessThan(1);
    expect(spread(days.flatMap((day) => day.dateHeight ?? [])), `${width}px: equal date slots`).toBeLessThan(1);
    expect(spread(days.flatMap((day) => day.eventOffset ?? [])), `${width}px: aligned first events`).toBeLessThan(1);
    expect(days.every((day) => day.eventsFit), `${width}px: no clipped events`).toBe(true);
    await month.screenshot({ path: testInfo.outputPath(`calendar-${width}.png`) });
  }
});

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
      ["warning", "Needs video", [215, 167, 45], midnatt.warning],
      ["ready", "Ready to analyse", [47, 111, 237], midnatt.info],
      ["success", "2 clips", [31, 138, 95], midnatt.success],
    ]) {
      const event = room.locator(`.video-analysis-calendar-event.is-${status}`);
      await expect(event).toContainText(label);
      await expect(event).toHaveCSS("border-left-color", cssColor(mode === "dark" ? dark : light));
      await expectContrast(event.locator("span"));
      await expectContrast(event.locator("small"));
    }
  }
});
