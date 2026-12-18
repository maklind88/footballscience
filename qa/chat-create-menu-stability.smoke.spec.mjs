import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/__qa-chat-recipient-picker", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><div id="chat-root"></div><input aria-label="Other field">',
  }));
  await page.goto("/__qa-chat-recipient-picker");
  await page.evaluate(async () => {
    const { createDashboardChatWidgetRenderer } = await import("/src/modules/chat/chat-widget-renderer.mjs");
    const { createDashboardChatWidgetRuntime } = await import("/src/modules/chat/dashboard-chat-widget-runtime.mjs");
    const root = document.querySelector("#chat-root");
    const currentUser = { id: "qa-coach", firstName: "Head", lastName: "Coach", status: "active" };
    const teamThread = { threadId: "team", label: "Team Chat", type: "team", isTeamThread: true, messageCount: 0 };
    const state = { isOpen: true, selectedThreadId: "team" };
    const controls = { creatorOpen: true, writes: 0 };
    const runtime = createDashboardChatWidgetRuntime({
      ui: { dashboardChatWidgetRoot: root },
      documentRef: document,
      getCurrentPlatformUser: () => currentUser,
      getPlatformUsers: () => [
        currentUser,
        { id: "qa-ceri", firstName: "Ceri", lastName: "Bowley", status: "active" },
        { id: "qa-austin", firstName: "Austin", lastName: "Da Luz", status: "active" },
      ],
      getDashboardChatThreadList: () => [teamThread],
      getDashboardHydratedThreadIds: () => new Set([teamThread.threadId]),
      getDashboardChatThreadSummaryLastRequestedAt: () => Date.now(),
      readDashboardChatWidgetState: () => state,
      writeDashboardChatWidgetState: () => { controls.writes += 1; },
      getDashboardChatRecentEmojis: () => controls.recent ?? [],
      getDashboardChatGroupCreatorOpen: () => controls.creatorOpen,
      getDashboardChatCreatorMode: () => "dm",
      dashboardChatWidgetRenderer: createDashboardChatWidgetRenderer(),
    });
    window.chatPickerQa = {
      controls,
      refresh(label, changes = {}) {
        Object.assign(teamThread, changes, { label });
        state.selectedThreadId = teamThread.threadId;
        runtime.renderDashboardChatWidget();
      },
    };
    runtime.renderDashboardChatWidget();
  });
});

test("Chat New message keeps recipient search and keyboard focus through background renders", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "New message" });
  const search = picker.getByRole("searchbox", { name: "Search by name" });
  const ceri = picker.getByRole("button", { name: "Ceri Bowley", exact: true });
  const austin = picker.getByRole("button", { name: "Austin Da Luz", exact: true });
  await search.fill("Ceri");

  for (let update = 0; update < 3; update += 1) {
    await page.evaluate((label) => window.chatPickerQa.refresh(label), `Team Chat ${update}`);
    await expect(picker).toBeVisible();
    await expect(search).toHaveValue("Ceri");
    await expect(search).toBeFocused();
    await expect(ceri).toBeVisible();
    await expect(austin).toBeHidden();
  }
  await ceri.focus();
  await page.evaluate(() => window.chatPickerQa.refresh("Team Chat recipient focused"));
  await expect(ceri).toBeFocused();
  await expect(search).toHaveValue("Ceri");
  await expect.poll(() => page.evaluate(() => window.chatPickerQa.controls.writes)).toBe(0);
});

test("Chat New message stays closed after dismissal and leaves outside focus intact", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "New message" });
  const otherField = page.getByLabel("Other field");
  await otherField.focus();
  await page.evaluate(() => window.chatPickerQa.refresh("Team Chat updated"));
  await expect(otherField).toBeFocused();

  await page.evaluate(() => {
    window.chatPickerQa.controls.creatorOpen = false;
    window.chatPickerQa.refresh("Team Chat latest");
  });
  await expect(picker).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New message", exact: true })).toBeVisible();
  await expect(otherField).toBeFocused();
});

test("Conversation menu keeps focus on refresh but closes on permissions or thread change", async ({ page }) => {
  await page.evaluate(() => {
    window.chatPickerQa.controls.creatorOpen = false;
    window.chatPickerQa.refresh("Direct chat", {
      threadId: "dm:qa-coach:qa-ceri", type: "dm", isTeamThread: false, permissions: { canDeleteForMe: true },
    });
  });
  const header = page.locator(".dashboard-chat-widget-header");
  const menu = header.locator(".dashboard-chat-more-menu");
  const toggle = menu.locator("summary");
  const shared = menu.getByRole("button", { name: "Shared items", exact: true });
  const remove = menu.getByRole("button", { name: "Delete chat for me" });
  await toggle.click();
  await expect(remove).toHaveAccessibleDescription("Clear your copy only");
  await shared.focus();
  await page.evaluate(() => window.chatPickerQa.refresh("Updated chat"));
  await expect(header).toContainText("Updated chat");
  await expect(shared).toBeFocused();
  await expect(remove).toBeVisible();

  await page.evaluate(() => window.chatPickerQa.refresh("Updated chat", { permissions: {} }));
  await expect(menu).not.toHaveAttribute("open", "");
  await toggle.click();
  await expect(shared).toBeVisible();
  await expect(remove).toHaveCount(0);

  await page.evaluate(() => window.chatPickerQa.refresh("Other chat", { threadId: "dm:qa-coach:qa-austin" }));
  await expect(header).toContainText("Other chat");
  await expect(menu).not.toHaveAttribute("open", "");
});

test("An open emoji picker keeps its place when recent emojis update", async ({ page }) => {
  await page.evaluate(() => {
    window.chatPickerQa.controls.creatorOpen = false;
    window.chatPickerQa.refresh("Team Chat");
  });
  const menu = page.locator(".dashboard-chat-emoji-menu");
  const toggle = menu.locator("summary");
  const picker = menu.getByRole("menu", { name: "Insert emoji" });
  const stopwatch = picker.locator(".is-football").getByRole("button", { name: "Insert ⏱️" });
  const recent = picker.locator(".is-recent");
  await page.addStyleTag({ content: ".dashboard-chat-emoji-picker { height: 100px; width: 180px; overflow: auto; }" });
  await toggle.click();
  const offset = await picker.evaluate((panel) => {
    panel.scrollTop = panel.scrollHeight;
    return panel.scrollTop;
  });
  expect(offset).toBeGreaterThan(0);
  await stopwatch.focus();
  await page.evaluate(() => {
    window.chatPickerQa.controls.recent = ["⏱️"];
    window.chatPickerQa.refresh("Team Chat", { unreadCount: 1 });
  });
  await expect(stopwatch).toBeFocused();
  await expect(picker).toHaveJSProperty("scrollTop", offset);
  await expect(recent).toHaveCount(0);

  await toggle.click();
  await page.evaluate(() => window.chatPickerQa.refresh("Team Chat"));
  await toggle.click();
  await expect(recent.getByRole("button", { name: "Insert ⏱️" })).toBeVisible();
  await page.evaluate(() => window.chatPickerQa.refresh("Team Chat", { threadId: "other" }));
  await expect(menu).not.toHaveAttribute("open", "");
});
