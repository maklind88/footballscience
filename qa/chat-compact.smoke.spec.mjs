import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });
const directId = "dm:peer-qa:set-pieces-coach";
const input = "[data-dashboard-chat-input]";
const preview = ".chat-board-preview";
const resize = "[data-dashboard-chat-resize]";
const home = process.env.FS_CHAT_LIVE === "1" ? "https://footballscience.xyz" : "";

async function openChat(page) {
  // Only static assets may reach the server, including on the post-deploy run.
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true } });
    if (request.method() !== "GET" || !["127.0.0.1", "footballscience.xyz"].includes(url.hostname)) return route.abort();
    return route.continue();
  });
  await page.addLocatorHandler(page.locator('#platformInstallPromptHost [data-install-app-action="dismiss"]'), button => button.click());
  const { actor } = await installSetPiecesCentralFixture(page, { viewport: { width: 1180, height: 756 } });
  const peer = {
    id: "peer-qa", email: "peer@example.test",
    user_metadata: { firstName: "Peer", lastName: "Synthetic" },
    app_metadata: { role: "coach", status: "active", organizationId: "set-pieces-org" },
  };
  const threads = ["team", directId].map((threadId, index) => ({
    id: threadId, threadId, type: index ? "dm" : "team", title: index ? "Direct message" : "Team Chat",
    messageCount: 1, unreadCount: 0, lastMessage: {
      id: "msg-" + index, threadId, userId: peer.id, text: index ? "Direct test" : "Team test",
      readBy: [peer.id, actor.id], createdAt: new Date().toISOString(), reactions: [], mentionedUserIds: [],
    },
  }));
  const writes = [];
  await page.route("**/api/admin-users**", route => route.fulfill({ json:
    new URL(route.request().url()).searchParams.has("me")
      ? { ok: true, user: actor } : { ok: true, users: [actor, peer], roles: ["admin", "coach"] },
  }));
  await page.route("**/api/chat**", async route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    if (request.method() === "POST") {
      const data = request.headers()["content-type"]?.startsWith("multipart/")
        ? { action: "uploadAttachmentObject" } : request.postDataJSON();
      if (["createAttachmentIntent", "uploadAttachmentObject", "sendMessage", "setMessagePinned"].includes(data.action)) writes.push(data);
      if (data.action === "setMessagePinned") {
        const target = threads.find(t => t.lastMessage.id === data.messageId);
        target.lastMessage.pinnedAt = data.pinned ? new Date().toISOString() : "";
        target.lastMessage.pinned = data.pinned;
        return route.fulfill({ json: { ok: true, message: target.lastMessage } });
      }
      const attachment = { id: "mock-board", metadata: { fileName: "Tactical-board.png", mimeType: "image/png" } };
      return route.fulfill({ json: { ok: true, attachment } });
    }
    const thread = threads.find(t => t.threadId === query.get("threadId")) || threads[0];
    return route.fulfill({ json: query.get("view") === "threads" ? { ok: true, threads, messages: [] }
      : { ok: true, thread, messages: [thread.lastMessage], nextCursor: null } });
  });
  await page.goto(home + "/?workspace=home");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
  await page.locator(".dashboard-chat-launcher").click();
  await expect(page.locator(resize)).toHaveAccessibleName("Compact chat");
  await page.locator(`[data-dashboard-chat-thread="${directId}"]`).first().click();
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("Direct test");
  return { actor, writes };
}

function share(page, userId, threadId = directId) {
  return page.evaluate(async ({ userId, threadId }) => {
    const canvas = document.createElement("canvas");
    canvas.getContext("2d").fillRect(0, 0, 300, 150);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    const file = new File([blob], "Tactical-board.png", { type: "image/png" });
    return !document.dispatchEvent(new CustomEvent("footballscience:share-in-chat", {
      cancelable: true, detail: { source: "session-tactical-board", userId, threadId, title: "QA frame", file },
    }));
  }, { userId, threadId });
}

test("desktop panel preserves text and stages a board for one explicit recipient only", async ({ page }, testInfo) => {
  const { actor, writes } = await openChat(page);
  expect(await share(page, actor.id)).toBe(false);
  await page.locator(input).fill("QA caption");
  await page.locator(resize).click();
  await expect(page.locator(input)).toHaveValue("QA caption");
  await expect(page.locator(".dashboard-chat-thread-list")).toBeHidden();
  expect(await share(page, "different-user")).toBe(false);
  expect(await share(page, actor.id, "team")).toBe(false);
  expect(await share(page, actor.id)).toBe(true);
  await expect(page.locator(preview)).toContainText("To Peer Synthetic");
  const panel = page.locator(".dashboard-chat-widget.is-open");
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThan(750);
  expect(box.x + box.width).toBeLessThanOrEqual(1180);
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("preview.png") });
  await page.locator("[data-dashboard-chat-attachment-clear]").click();
  await expect(page.locator(preview)).toHaveCount(0);
  await expect(page.locator(input)).toHaveValue("QA caption");
  expect(await share(page, actor.id)).toBe(true);
  await page.locator("[data-dashboard-chat-compact-back]").click();
  await expect(page.locator(".dashboard-chat-thread-list")).toBeVisible();
  await expect(page.locator(input)).toBeHidden();
  await page.locator('[data-dashboard-chat-thread="team"]').first().click();
  await expect(page.locator(preview)).toHaveCount(0);
  await page.locator(resize).click();
  await page.locator(`[data-dashboard-chat-thread="${directId}"]`).first().click();
  await expect(page.locator(input)).toHaveValue("QA caption");
  await expect(page.locator(preview)).toBeVisible();
  expect(writes).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("expanded.png") });
  await page.locator('[data-dashboard-chat-form] button[type="submit"]').click();
  await expect.poll(() => writes.map(w => w.action)).toEqual(["createAttachmentIntent", "uploadAttachmentObject", "sendMessage"]);
  expect(writes[0].threadId).toBe(directId);
  expect(writes[2]).toMatchObject({ threadId: directId, attachmentIds: ["mock-board"], text: "QA caption" });
  await expect(page.locator(preview)).toHaveCount(0);
});

test("compact chat resets on close and stays out of mobile navigation", async ({ page }) => {
  await openChat(page);
  await page.locator(resize).click();
  await page.locator('[aria-label="Open chat menu"]').click();
  await page.locator("[data-dashboard-chat-open-settings]").click();
  await expect(page.locator(".dashboard-chat-details-panel")).toBeVisible();
  await expect(page.locator(input)).toBeHidden();
  await page.locator(".dashboard-chat-widget-close").click();
  await page.locator(".dashboard-chat-launcher").click();
  await expect(page.locator(resize)).toHaveAccessibleName("Compact chat");
  await expect(page.locator(".dashboard-chat-thread-list")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 820 });
  await expect(page.locator(resize)).toBeHidden();
  await expect(page.locator("[data-dashboard-chat-compact-back]")).toBeHidden();
});

test("switching threads while uploading a board cannot send it to the new thread", async ({ page }) => {
  const { actor, writes } = await openChat(page);
  let releaseUpload;
  const gate = new Promise(resolve => { releaseUpload = resolve; });
  await page.route("**/api/chat**", async route => {
    if (route.request().headers()["content-type"]?.startsWith("multipart/")) await gate;
    await route.fallback();
  });
  await page.locator(resize).click();
  expect(await share(page, actor.id)).toBe(true);
  try {
    await page.locator('[data-dashboard-chat-form] button[type="submit"]').click();
    await expect(page.locator(preview)).toContainText("Uploading");
    await page.locator("[data-dashboard-chat-compact-back]").click();
    await page.locator('[data-dashboard-chat-thread="team"]').first().click();
    await expect(page.locator("[data-dashboard-chat-list]")).toContainText("Team test");
    await page.locator(input).fill("Unrelated draft");
  } finally {
    releaseUpload();
  }
  await expect.poll(() => writes.map(w => w.action)).toEqual(["createAttachmentIntent", "uploadAttachmentObject"]);
  await expect(page.locator(input)).toHaveValue("Unrelated draft");
  await expect(page.locator(preview)).toHaveCount(0);
  await page.locator(resize).click();
  await page.locator(`[data-dashboard-chat-thread="${directId}"]`).first().click();
  await expect(page.locator(preview)).toContainText("To Peer Synthetic");
  expect(writes.some(write => write.action === "sendMessage")).toBe(false);
});

test("an authorized user can pin and unpin the same message from the chat menu", async ({ page }) => {
  const { writes } = await openChat(page);
  const menu = page.locator(".dashboard-chat-message-menu").filter({
    has: page.locator('[data-dashboard-toggle-pin-message="msg-1"]'),
  });
  for (const pinned of [true, false]) {
    const action = menu.locator("[data-dashboard-toggle-pin-message]");
    await expect(action).toContainText(pinned ? "Pin" : "Unpin");
    await menu.locator("summary").first().click();
    await action.click();
    await expect(action).toContainText(pinned ? "Unpin" : "Pin");
    await expect.poll(() => writes.at(-1)).toMatchObject({ action: "setMessagePinned", messageId: "msg-1", pinned });
  }
  expect(writes).toHaveLength(2);
});
