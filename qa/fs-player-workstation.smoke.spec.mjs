import { expect, test } from "@playwright/test";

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
