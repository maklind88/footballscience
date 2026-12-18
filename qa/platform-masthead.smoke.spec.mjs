import { expect, test } from "@playwright/test";

test("Staff masthead stays centered and visible while scrolling, toggling the rail and switching workspace", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "schedule");
  const header = page.locator(".platform-masthead");
  const search = header.getByRole("button", { name: "Search", exact: true });
  const bell = header.locator("#homeNotifications");
  const home = page.locator("#workspaceList").getByRole("button", { name: "Home", exact: true });
  await expect(home.locator("svg")).toBeVisible();
  await expect(header.locator(".platform-wordmark strong")).toHaveText("Football Science");

  async function checkHeader() {
    await expect(header).toBeInViewport({ ratio: 1 });
    const logo = await header.locator(".platform-wordmark img").boundingBox();
    const name = await header.locator(".platform-wordmark strong").boundingBox();
    const box = await search.boundingBox();
    expect(name.x).toBeGreaterThan(logo.x + logo.width);
    expect(name.x + name.width).toBeLessThan(box.x);
    expect(Math.abs(box.x + box.width / 2 - page.viewportSize().width / 2)).toBeLessThan(1);
    expect((await bell.boundingBox()).x).toBeGreaterThan(box.x + box.width);
    expect(await header.evaluate(el => el.getBoundingClientRect().top)).toBe(0);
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
    const more = page.locator("#workspaceList .platform-nav-more-trigger");
    await more.click();
    await expect(page.getByRole("menu", { name: "More platform sections" })).toBeInViewport({ ratio: .99 });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  }
});
