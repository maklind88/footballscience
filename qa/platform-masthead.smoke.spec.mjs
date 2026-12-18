import { expect, test } from "@playwright/test";

test("Staff tools share the active heading while scrolling, toggling shortcuts and switching workspaces", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "schedule");
  const header = page.locator(".workspace-view.is-active .workspace-top-card");
  const search = header.getByRole("button", { name: "Search", exact: true });
  const bell = header.locator("#homeNotifications");
  const home = page.locator("#workspaceList").getByRole("button", { name: "Home", exact: true });
  await expect(home.locator("svg")).toBeVisible();
  await expect(page.locator("#hubShell .platform-wordmark")).toHaveCount(0);
  const tools = await header.locator(".platform-masthead").elementHandle();

  async function checkHeader() {
    await expect(header).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#hubShell .platform-masthead")).toHaveCount(1);
    expect(await header.evaluate((el, tools) => tools.parentElement === el, tools)).toBe(true);
    await expect(search).toBeInViewport({ ratio: 1 });
    await expect(bell).toBeInViewport({ ratio: 1 });
    const card = await header.boundingBox();
    const box = await search.boundingBox();
    const notifications = await bell.boundingBox();
    expect(card.y).toBeLessThan(40);
    expect(notifications.x).toBeGreaterThanOrEqual(box.x + box.width);
    if (page.viewportSize().width >= 1024) {
      expect(box.width).toBeGreaterThan(150);
      expect(Math.abs(box.x + box.width / 2 - card.x - card.width / 2)).toBeLessThan(1);
      expect(Math.abs(box.y + box.height / 2 - card.y - card.height / 2)).toBeLessThan(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
  }

  await checkHeader();
  await page.locator("#sidebarToggle").click();
  await checkHeader();
  const content = page.locator(".platform-content");
  await expect.poll(() => content.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  })).toBeGreaterThan(0);
  await checkHeader();
  await bell.click();
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
  await home.click();
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect.poll(() => content.evaluate(el => el.scrollTop)).toBe(0);
  await checkHeader();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 768 });
    await checkHeader();
    await page.screenshot({ path: info.outputPath("home-" + width + ".png") });
    await search.click();
    await expect(page.getByRole("searchbox", { name: "Search Football Science" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    const more = page.locator("#workspaceList .platform-nav-more-trigger");
    await more.click();
    await expect(page.getByRole("menu", { name: "More platform sections" })).toBeInViewport({ ratio: .99 });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  }
});
