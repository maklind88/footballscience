import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test("Home search clears on workspace change and leaves the local controls accessible", async ({ page }, info) => {
  await enableSelectablePlatformTheme(page);
  await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?workspace=home");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "home");
  const field = page.getByRole("combobox", { name: "Search Football Science" });
  const list = page.locator("#coachSearchResults");
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  await field.fill("Schedule");
  await expect(list.getByRole("option", { selected: true })).toContainText("Schedule");
  await expect(list).toBeInViewport({ ratio: .99 });
  await page.screenshot({ path: info.outputPath("mobile-search-dark.png") });
  await nav.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(field).toBeHidden();
  await expect(list).toBeEmpty();
  await expect(page.locator("#scheduleTodayButton")).toBeVisible();
  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("aria-expanded", "false");
});

test("Staff tools share the active heading while scrolling, toggling shortcuts and switching workspaces", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.activeWorkspace === "schedule");
  const header = page.locator(".workspace-view.is-active .workspace-top-card");
  const search = header.getByRole("combobox", { name: "Search Football Science" });
  const results = page.locator("#coachSearchResults");
  const bell = header.locator("#homeNotifications");
  const chat = header.locator("#platformChatDock");
  const home = page.locator("#workspaceList").getByRole("button", { name: "Home", exact: true });
  await expect(home.locator("svg")).toBeVisible();
  await expect(page.locator("#hubShell .platform-wordmark")).toHaveCount(0);
  const tools = await header.locator(".platform-masthead").elementHandle();

  async function checkHeader(isHome) {
    await expect(header).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#hubShell .platform-masthead")).toHaveCount(1);
    expect(await header.evaluate((el, tools) => tools.parentElement === el, tools)).toBe(true);
    await expect(bell).toBeInViewport({ ratio: 1 });
    await expect(chat).toBeInViewport({ ratio: 1 });
    await expect(header.locator(".platform-masthead #coachSearch")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
    const card = await header.boundingBox();
    const notifications = await bell.boundingBox();
    expect(card.y).toBeLessThan(40);
    expect((await chat.boundingBox()).x).toBeGreaterThanOrEqual(notifications.x + notifications.width);
    if (!isHome) {
      await expect(page.locator("#coachSearch")).toBeHidden();
      await expect(results).toBeHidden();
      return;
    }
    await expect(search).toBeInViewport({ ratio: 1 });
    const box = await search.evaluate(input => input.parentElement.getBoundingClientRect().toJSON());
    if (page.viewportSize().width >= 1024) {
      expect(notifications.x).toBeGreaterThanOrEqual(box.x + box.width);
      expect(box.width).toBeGreaterThan(150);
      expect(Math.abs(box.x + box.width / 2 - card.x - card.width / 2)).toBeLessThan(1);
      expect(Math.abs(box.y + box.height / 2 - card.y - card.height / 2)).toBeLessThan(1);
    }
  }

  await checkHeader(false);
  await page.keyboard.press("Control+k");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(page.locator(".coach-tools-dialog")).toBeHidden();
  await expect(results).toBeHidden();
  await page.locator("#sidebarToggle").click();
  await checkHeader(false);
  const content = page.locator(".platform-content");
  await expect.poll(() => content.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  })).toBeGreaterThan(0);
  await checkHeader(false);
  await bell.click();
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
  await home.click();
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect.poll(() => content.evaluate(el => el.scrollTop)).toBe(0);
  for (const width of [1418, 390, 320]) {
    await page.setViewportSize({ width, height: 768 });
    await checkHeader(true);
    await page.screenshot({ path: info.outputPath("home-" + width + ".png") });
    await search.click();
    await expect(search).toBeFocused();
    await expect(search).toHaveAttribute("aria-expanded", "true");
    await expect(results.getByRole("option").first()).toBeVisible();
    const categories = header.getByRole("group", { name: "Search in" });
    await expect(categories).toBeInViewport({ ratio: .99 });
    expect(await categories.getByRole("button").evaluateAll(buttons => buttons.every(button =>
      button.scrollWidth <= button.clientWidth + 1 && button.getBoundingClientRect().right <= innerWidth
    ))).toBe(true);
    await expect(results).toBeInViewport({ ratio: .99 });
    await expect(page.locator(".coach-tools-dialog")).toBeHidden();
    const field = await search.boundingBox();
    const list = await results.boundingBox();
    expect(list.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
    expect(list.x).toBeLessThanOrEqual(field.x + 1);
    expect(list.x + list.width).toBeGreaterThanOrEqual(field.x + field.width - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath("home-search-" + width + ".png") });
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await expect(results).toBeHidden();
    await expect(search).toHaveAttribute("aria-expanded", "false");
    if (width >= 1024) continue;
    const more = page.locator("#workspaceList .platform-nav-more-trigger");
    await more.click();
    await expect(page.getByRole("menu", { name: "More platform sections" })).toBeInViewport({ ratio: .99 });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  }
});
