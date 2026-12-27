import { expect, test } from "@playwright/test";
import { midnattColor } from "./helpers/midnatt-colors.mjs";

const squad = [
  "Riley Morgan", "Maya Shaw", "Eden Brooks", "Harper Chen", "Avery Knight", "Jordan Park",
  "Sidney James", "Casey Bennett", "Emery Gray", "Taylor Reed", "Noa Walsh", "Iris Lewis",
  "Quinn Davis", "Sasha Wright", "Lena Patel", "Mia Hill", "Ari King", "Nora Scott",
  "Rowan West", "Sam Cole", "Jess Young", "Morgan Trent", "Alex Hart", "Reese Vale",
  "Robin Lane", "Jamie Mason", "Drew Price", "Finley Bell",
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(names => {
    const players = names.map((name, i) => ({
      id: `qa-player-${i + 1}`, name, number: i + 1, rosterType: "squad", countsInSquad: true, status: "available",
    }));
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "fs-player-qa", players, removedPlayerIds: [],
    }));
  }, squad);
  await page.goto("/?workspace=analysis-room");
  await page.getByRole("button", { name: "FS Player", exact: true }).click();
});

test("laptop review keeps Timeline in view with an independently scrollable squad", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 766 });
  const workspace = page.locator("[data-video-analysis-fs-player-workstation]");
  const player = workspace.locator("[data-video-analysis-player]");
  const panel = workspace.locator(".video-analysis-template-scroll");
  const deck = workspace.locator(".video-analysis-fs-player-deck");
  const ruler = workspace.locator("[data-video-analysis-timeline-ruler]");
  await expect(player.getByRole("heading", { name: "No video linked" })).toBeVisible();
  await expect(player.getByRole("button", { name: "Load local match video" })).toBeVisible();
  const captionColor = await player.locator("[data-video-analysis-player-duration-time]").evaluate(el => getComputedStyle(el).color);
  await expect(player.getByRole("button", { name: "Play", exact: true })).toHaveCSS("color", captionColor);
  await expect(panel.locator('[data-video-analysis-player-tag^="qa-player-"]')).toHaveCount(squad.length);
  await expect(deck).toHaveCSS("box-shadow", "none");

  const measure = () => workspace.evaluate(el => {
    const rect = selector => el.querySelector(selector).getBoundingClientRect();
    const deck = rect(".video-analysis-fs-player-deck");
    const dock = rect(".video-analysis-code-window-dock");
    const ruler = rect("[data-video-analysis-timeline-ruler]");
    const stage = rect(".video-analysis-video-frame");
    return { dockGap: Math.abs(deck.bottom - dock.bottom), rulerBottom: ruler.bottom, stageHeight: stage.height };
  });
  const normal = await measure();
  expect(normal.dockGap).toBeLessThan(2);
  expect(normal.rulerBottom).toBeLessThanOrEqual(766 - 32);
  expect(normal.stageHeight).toBeGreaterThanOrEqual(280);
  await ruler.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("workstation-desktop.png") });

  await page.setViewportSize({ width: 1280, height: 650 });
  const short = await measure();
  expect(short.rulerBottom).toBeLessThanOrEqual(650 - 24);
  const lastPlayer = panel.locator("[data-video-analysis-player-tag]").last();
  await lastPlayer.focus();
  await expect(lastPlayer).toBeFocused();
  expect(await panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

test("narrow review keeps the source action and all playback controls inside the video deck", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const player = page.locator("[data-video-analysis-player]");
  await expect(player.getByRole("button", { name: "Load local match video" })).toBeVisible();
  await expect(player.getByRole("button", { name: "Cameras and media" })).toBeVisible();
  await expect(player.getByRole("button", { name: "Settings" })).toBeVisible();
  for (const name of ["Back five seconds", "Play", "Forward five seconds", "Full screen video", "Code mode"]) {
    await expect(player.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(player.getByLabel("Playback speed")).toBeVisible();
  expect(await player.locator(".video-analysis-player-transport").evaluate(el => {
    const outer = el.getBoundingClientRect();
    const boxes = Array.from(el.querySelectorAll("button, select, .video-analysis-player-time"), child => child.getBoundingClientRect());
    return boxes.every(box => box.left >= outer.left && box.right <= outer.right);
  })).toBe(true);
  await page.screenshot({ path: info.outputPath("workstation-mobile.png") });
});

for (const width of [1418, 720, 390]) {
  test(`Code mode has a readable timeline, non-overlapping panels and an exit through Settings at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 766 });
    await page.evaluate(() => {
      Object.defineProperty(document.documentElement, "requestFullscreen", {
        configurable: true, value: () => Promise.resolve(),
      });
    });
    await page.getByRole("button", { name: "Code mode", exact: true }).click();
    const workspace = page.locator("[data-video-analysis-fs-player-workstation]");
    const bar = workspace.locator(".video-analysis-player__bar");
    const settings = bar.getByRole("button", { name: "Settings", exact: true });
    const menu = workspace.getByRole("menu", { name: "Player settings" });
    await expect(workspace).toHaveClass(/is-code-mode/);
    await expect(workspace.locator("[data-video-analysis-code-mode]")).toHaveCount(1);
    await expect(settings).toBeVisible();
    await expect(workspace.locator("[data-fs-video-focus]")).toBeVisible({ visible: width >= 720 });
    await expect(workspace.locator("[data-video-analysis-player-current-time]")).toHaveCSS("color", "rgb(243, 245, 247)");
    await expect(workspace.locator("[data-video-analysis-player-duration-time]")).toHaveCSS("color", "rgb(173, 184, 194)");
    await expect(workspace.locator(".video-analysis-timeline-scroll")).toHaveCSS("background-color", "rgb(25, 29, 32)");
    await expect(workspace.locator(".video-analysis-timeline-scroll")).toHaveCSS("background-image", "none");
    await expect(workspace.getByRole("combobox", { name: "Timeline view" })).toHaveCSS("background-color", "rgb(37, 43, 48)");

    const geometry = await workspace.evaluate((el, width) => {
      const panel = key => el.querySelector(`[data-video-analysis-code-pip="${key}"]`);
      const [deck, timeline, dock] = ["video", "timeline", "code-window"].map(key => panel(key).getBoundingClientRect());
      const transport = el.querySelector(".video-analysis-player-transport");
      const frame = el.querySelector(".video-analysis-video-frame").getBoundingClientRect();
      const toolbar = transport.getBoundingClientRect();
      const controlsFit = frame.bottom <= toolbar.top + 1 && toolbar.bottom <= deck.bottom + 1
        && [...transport.querySelectorAll("button, select, .video-analysis-player-time")].every(control => {
          // Settings now shares the transport row. Its popover is not an inline control.
          if (control.closest("[popover]") || (width < 720 && control.matches("[data-fs-video-focus]"))) return true;
          const box = control.getBoundingClientRect();
          return box.left >= toolbar.left && box.right <= toolbar.right && box.top >= toolbar.top && box.bottom <= toolbar.bottom;
        });
      const fits = width < 720
        ? controlsFit && deck.bottom <= timeline.top && timeline.bottom <= dock.top
          && [deck, timeline, dock].every(panel => panel.left >= 0 && panel.right <= width)
        : controlsFit && dock.right <= deck.left && deck.bottom <= timeline.top + 2
          && getComputedStyle(panel("video")).position === "absolute";
      return { fits, deck: deck.toJSON(), frame: frame.toJSON(), toolbar: toolbar.toJSON(), timeline: timeline.toJSON() };
    }, width);
    expect(geometry.fits, JSON.stringify(geometry)).toBe(true);
    await page.screenshot({ path: info.outputPath(`code-mode-${width}.png`) });
    // The account menu is hidden in Code mode. Exercise its real theme change handler.
    const timelineView = workspace.getByRole("combobox", { name: "Timeline view" });
    const lightBackground = await timelineView.evaluate(el => getComputedStyle(el).backgroundColor);
    const theme = page.locator("#platformThemeModeSelect");
    await theme.selectOption("dark", { force: true });
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
    await expect(timelineView).toHaveCSS("background-color", midnattColor("panel"));
    await expect(timelineView).toHaveCSS("color", midnattColor("text"));
    await theme.selectOption("light", { force: true });
    await expect(timelineView).toHaveCSS("background-color", lightBackground);
    await settings.click();
    const exit = menu.getByRole("menuitem", { name: "Standard view", exact: true });
    await expect(exit).toBeVisible();
    await exit.click();
    await expect(workspace).not.toHaveClass(/is-code-mode/);
    await expect(workspace.getByRole("button", { name: "Code mode", exact: true })).toBeVisible();
  });
}
