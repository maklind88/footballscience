import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/__qa-chat-viewport", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html>
      <link rel="stylesheet" href="/dashboard-chat.css">
      <link rel="stylesheet" href="/dashboard-chat-message.css">
      <link rel="stylesheet" href="/dashboard-chat-experience.css">
      <div id="dashboardChatWidgetRoot"></div>`,
  }));
  await page.goto("/__qa-chat-viewport");
  await page.evaluate(async () => {
    const { createDashboardChatWidgetRenderer } = await import("/src/modules/chat/chat-widget-renderer.mjs");
    const { createDashboardChatWidgetRuntime } = await import("/src/modules/chat/dashboard-chat-widget-runtime.mjs");
    const root = document.querySelector("#dashboardChatWidgetRoot");
    const current = { id: "coach", status: "active", firstName: "Coach" };
    const sender = { id: "peer", status: "active", firstName: "Peer" };
    const controls = { active: true, search: false, hydrated: true, compact: false, conversation: true, reads: [] };
    const messages = [];
    function add(count, read = false) {
      for (let i = 0; i < count; ++i) {
        const index = messages.length;
        messages.push({
          id: "m" + index, userId: sender.id, threadId: "team", status: "sent", mentionedUserIds: [], reactions: {}, attachments: [],
          createdAt: new Date(Date.UTC(2026, 1, 9, 10, index)).toISOString(),
          readBy: read ? [sender.id, current.id] : [sender.id], text: "Update " + index,
        });
      }
    }
    add(20, true);
    const thread = () => ({
      threadId: "team", label: "Team Chat", isTeamThread: true, type: "team",
      messageCount: messages.length, lastMessage: messages.at(-1),
      unreadCount: messages.some((message) => !message.readBy.includes(current.id)) ? 1 : 0,
      apiThread: { lastMessageId: controls.summaryId || messages.at(-1).id },
    });
    const instance = createDashboardChatWidgetRuntime({
      dashboardChatWidgetRenderer: createDashboardChatWidgetRenderer(),
      ui: { dashboardChatWidgetRoot: root },
      readDashboardMessages: () => messages,
      getCurrentPlatformUser: () => current,
      getPlatformUsers: () => [current, sender],
      getDashboardChatThreadList: () => [thread()],
      getDashboardApiThreads: () => [thread()],
      getDashboardHydratedThreadIds: () => new Set(controls.hydrated ? ["team"] : []),
      getDashboardChatThreadSummaryLastRequestedAt: () => Date.now(),
      readDashboardChatWidgetState: () => ({ isOpen: true, selectedThreadId: "team", compact: controls.compact }),
      getDashboardChatMobileConversationOpen: () => controls.conversation,
      getDashboardChatMessageSearchScope: () => controls.search ? { threadId: "team", userId: current.id } : null,
      getDashboardChatMessageSearchQuery: () => controls.search ? "not a match" : "",
      isDashboardChatThreadActivelyViewed: () => controls.active,
      markDashboardMessagesReadForCurrentUser: (currentMessages) => {
        controls.reads.push(currentMessages.at(-1).id);
        currentMessages.forEach((message) => { if (!message.readBy.includes(current.id)) message.readBy.push(current.id); });
        return [...currentMessages];
      },
    });
    root.addEventListener("click", (event) => {
      if (event.target.closest("[data-dashboard-chat-jump-unread]")) instance.scrollDashboardChatFirstUnread();
    });
    const render = instance.renderDashboardChatWidget;
    window.viewportQa = { controls, add, render, messages };
    render();
  });
});

const reads = (page) => page.evaluate(() => window.viewportQa.controls.reads);
const settle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test("incoming chat preserves the visible row and counts loaded messages until the user jumps down", async ({ page }) => {
  const list = page.locator("[data-dashboard-chat-list]");
  const jump = page.locator("[data-dashboard-chat-jump-unread]");
  await settle(page);
  await list.evaluate((element) => { element.scrollTop = 200; });
  const row = page.locator('[data-dashboard-chat-message-id="m4"]');
  const originalTop = await row.evaluate((node) => node.getBoundingClientRect().top);
  await page.evaluate(() => {
    const { add, render } = window.viewportQa;
    add(1);
    render();
  });
  await expect(jump).toHaveText("1 new message");
  await page.evaluate(() => {
    const { add, render, messages } = window.viewportQa;
    add(2);
    messages.shift();
    render();
  });
  await expect(jump).toHaveText("3 new messages");
  await expect(page.locator(".dashboard-chat-thread-unread")).toHaveText("3");
  expect(Math.abs(await row.evaluate((node) => node.getBoundingClientRect().top) - originalTop)).toBeLessThan(1);
  expect(await reads(page)).toEqual([]);
  await jump.click();
  await expect.poll(() => reads(page)).toEqual(["m22"]);
  await expect(jump).toBeHidden();
  await expect(page.locator(".dashboard-chat-thread-unread")).toHaveCount(0);
  expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(2);
});

test("a short scroll up stops read receipts and a manual return to the bottom acknowledges once", async ({ page }) => {
  const list = page.locator("[data-dashboard-chat-list]");
  await settle(page);
  await list.evaluate((element) => { element.scrollTop -= 32; });
  await page.evaluate(() => {
    window.viewportQa.add(1);
    window.viewportQa.render();
  });
  await expect(page.locator("[data-dashboard-chat-jump-unread]")).toBeVisible();
  expect(await reads(page)).toEqual([]);
  await list.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => reads(page)).toEqual(["m20"]);
  await page.evaluate(() => {
    window.viewportQa.add(1);
    window.viewportQa.render();
  });
  await expect.poll(() => reads(page)).toEqual(["m20", "m21"]);
});

test("search, compact inbox, inactive windows and incomplete history cannot trigger read receipts", async ({ page }) => {
  await settle(page);
  await page.evaluate(() => {
    const { controls, add, render } = window.viewportQa;
    controls.search = true;
    add(1);
    render();
  });
  await settle(page);
  expect(await reads(page)).toEqual([]);
  await expect(page.locator("[data-dashboard-chat-jump-unread]")).toBeHidden();
  for (const changes of [
    { search: false, compact: true, conversation: false },
    { conversation: true, hydrated: false },
    { hydrated: true, summaryId: "m21" },
    { summaryId: "", active: false },
  ]) {
    await page.evaluate((next) => {
      Object.assign(window.viewportQa.controls, next);
      window.viewportQa.render();
    }, changes);
    await settle(page);
    expect(await reads(page)).toEqual([]);
  }
  await page.locator("[data-dashboard-chat-list]").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await settle(page);
  expect(await reads(page)).toEqual([]);
  await page.evaluate(() => {
    window.viewportQa.controls.active = true;
    window.dispatchEvent(new Event("focus"));
  });
  await expect.poll(() => reads(page)).toEqual(["m20"]);
});

test("a notification targeting earlier history does not acknowledge newer messages during the jump", async ({ page }) => {
  await settle(page);
  await page.evaluate(() => {
    const { add, render } = window.viewportQa;
    add(1);
    render();
    const target = document.querySelector('[data-dashboard-chat-message-id="m2"]');
    target.classList.add("is-deep-link-target");
    target.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  });
  const jump = page.locator("[data-dashboard-chat-jump-unread]");
  await expect(jump).toBeVisible();
  await expect(page.locator(".is-deep-link-target")).toBeInViewport();
  expect(await reads(page)).toEqual([]);
  await jump.click();
  await expect.poll(() => reads(page)).toEqual(["m20"]);
});

test("a new message arriving between render and receipt cannot be marked before it is displayed", async ({ page }) => {
  await settle(page);
  await page.evaluate(() => {
    const { add, render } = window.viewportQa;
    add(1);
    render();
    add(1);
  });
  await settle(page);
  expect(await reads(page)).toEqual([]);
  await page.evaluate(() => window.viewportQa.render());
  await expect.poll(() => reads(page)).toEqual(["m21"]);
});
