import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

async function railMetrics(sidebar) {
  return sidebar.evaluate((rail) => {
    const width = (element) => element.getBoundingClientRect().width;
    const items = Array.from(rail.querySelectorAll("#workspaceList > button, .platform-nav-more-trigger"));
    const labelSelector = ".platform-nav-text, .platform-sidebar-profile-label";
    const labels = Array.from(rail.querySelectorAll(labelSelector)).filter((label) => !label.closest(".platform-nav-more-menu"));
    const bounds = rail.getBoundingClientRect();
    const more = rail.querySelector(".platform-nav-more-trigger").getBoundingClientRect();
    const toggle = rail.querySelector("#sidebarToggle").getBoundingClientRect();
    const divider = rail.querySelector(".platform-sidebar-divider").getBoundingClientRect();
    const avatar = rail.querySelector("#coachAvatar").getBoundingClientRect();
    const home = rail.querySelector("#workspaceList > [data-open-workspace=home]").getBoundingClientRect();
    return {
      floating: bounds.left > 0 && bounds.top > 0 && bounds.bottom < window.innerHeight
        && parseFloat(getComputedStyle(rail).borderRadius) > 0,
      homeFirst: home.top >= bounds.top && home.top - bounds.top < home.height,
      railWidth: width(rail),
      iconWidth: Math.min(...items.map((item) => width(item.querySelector(".platform-nav-icon")))),
      labelsVisible: labels.every((label) => width(label) > 1),
      labelsClipped: labels.every((label) => width(label) <= 1),
      itemsFit: items.map((item) => item.getBoundingClientRect())
        .every((rect) => rect.left >= bounds.left && rect.right <= bounds.right),
      moreAboveToggle: more.bottom <= toggle.top && toggle.top - more.bottom < more.height,
      toggleAtDividerCenter: divider.height > 0 && toggle.bottom <= divider.top
        && divider.top - toggle.bottom < 8 && divider.bottom <= avatar.top
        && Math.abs(toggle.left + toggle.width / 2 - divider.left - divider.width / 2) <= 1,
    };
  });
}

test("More pins a favorite without losing the displaced destination", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.goto("/?workspace=schedule");
  const more = page.locator(".platform-nav-more-trigger");
  const pin = page.locator('[data-sidebar-pin="scouting"]');
  await more.click();
  await expect(pin).toBeVisible();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  const primary = page.locator("#workspaceList > button[data-open-workspace]");
  await expect(primary.nth(0)).toHaveAttribute("data-open-workspace", "home");
  await expect(primary.nth(1)).toHaveAttribute("data-open-workspace", "player-profiles");
  await expect(primary.nth(2)).toHaveAttribute("data-open-workspace", "scouting");
  await expect(page.locator('#workspaceList [data-open-workspace="home"]')).toHaveCount(1);
  await expect(page.locator('.platform-nav-more [data-open-workspace="analysis-room"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath("sidebar-menu.png") });
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await page.reload();
  await expect(page.locator('#workspaceList > [data-open-workspace="scouting"]')).toBeVisible();
  await more.click();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
});

test("Desktop sidebar switches both ways with keyboard, larger icons and the same navigation", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1180, height: 766 });
  await enableSelectablePlatformTheme(page);
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "schedule");
  const sidebar = page.locator("#hubSidebar");
  const toggle = sidebar.locator("#sidebarToggle");
  const schedule = sidebar.getByRole("button", { name: "Schedule", exact: true });
  const account = sidebar.getByRole("button", { name: "Open profile menu" });
  const more = sidebar.getByLabel("More sections", { exact: true });
  const brand = page.locator("#hubShell .platform-wordmark, #hubSidebar .platform-brand, #hubSidebar img[src*='football-science-rail-mark']");
  await expect(brand).toHaveCount(0);
  await expect(toggle).toHaveAccessibleName("Expand sidebar");
  await toggle.press("Enter");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName("Collapse sidebar");
  await expect(toggle).toHaveAttribute("aria-controls", "hubSidebar");
  await expect(schedule).toHaveAttribute("aria-current", "page");
  const expanded = await railMetrics(sidebar);
  expect(expanded.labelsVisible && expanded.itemsFit).toBe(true);
  expect(expanded.moreAboveToggle).toBe(true);
  expect(expanded).toMatchObject({ floating: true, homeFirst: true, toggleAtDividerCenter: true });
  await expect(brand).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("sidebar-expanded.png") });

  await toggle.press("Enter");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName("Expand sidebar");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const collapsed = await railMetrics(sidebar);
  expect(collapsed.labelsClipped && collapsed.itemsFit).toBe(true);
  expect(collapsed.moreAboveToggle).toBe(true);
  expect(collapsed).toMatchObject({ floating: true, homeFirst: true, toggleAtDividerCenter: true });
  expect(collapsed.railWidth).toBeLessThan(expanded.railWidth - 60);
  expect(collapsed.iconWidth).toBeGreaterThan(expanded.iconWidth + 3);
  await page.screenshot({ path: testInfo.outputPath("sidebar-collapsed.png") });
  await page.keyboard.press("Tab");
  await expect(account).toBeFocused();

  await more.click();
  const menu = sidebar.getByRole("menu", { name: "More platform sections" });
  await expect(menu).toBeVisible();
  const transfers = menu.getByRole("button", { name: "Transfers", exact: true });
  await expect(transfers).toBeVisible();
  expect((await transfers.locator(".platform-nav-text").boundingBox()).width).toBeGreaterThan(1);
  await more.click();
  await account.click();
  await expect(sidebar.locator("#profileMenu")).toBeVisible();
  await sidebar.getByLabel("Theme mode", { exact: true }).selectOption("dark");
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
  await expect(toggle).toHaveCSS("box-shadow", "none");
  await account.click();

  await sidebar.getByRole("button", { name: "Medical", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "medical-team");
  await page.reload();
  await expect(toggle).toHaveAccessibleName("Expand sidebar");
  await expect(sidebar.getByRole("button", { name: "Medical", exact: true })).toHaveAttribute("aria-current", "page");
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect((await railMetrics(sidebar)).labelsVisible).toBe(true);
});

test("Compact desktop rail switches to an inset horizontal bar on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 570 });
  await page.goto("/?workspace=schedule");
  const sidebar = page.locator("#hubSidebar");
  const toggle = sidebar.locator("#sidebarToggle");
  await expect(toggle).toHaveAccessibleName("Expand sidebar");
  await expect(sidebar.getByRole("button", { name: "Schedule", exact: true })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAccessibleName("Collapse sidebar");
  expect((await railMetrics(sidebar)).labelsVisible).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeHidden();
  await expect(sidebar.locator(".platform-sidebar-divider")).toBeHidden();
  await expect(sidebar).toHaveCSS("position", "fixed");
  await expect(sidebar.locator("nav")).toHaveCSS("flex-direction", "row");
  await expect(sidebar).toBeInViewport({ ratio: 1 });
  const { x, y, width, height } = await sidebar.boundingBox();
  expect(x).toBeGreaterThan(0);
  expect(390 - x - width).toBeCloseTo(x, 0);
  expect(844 - y - height).toBeCloseTo(x, 0);
  await sidebar.getByRole("button", { name: "Open profile menu" }).click();
  await expect(sidebar.locator("#profileMenu")).toBeVisible();
  await page.setViewportSize({ width: 980, height: 570 });
  await expect(toggle).toHaveAccessibleName("Collapse sidebar");
});
