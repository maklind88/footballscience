import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });
const home = process.env.FS_CHAT_LIVE === "1" ? "https://footballscience.xyz" : "";

test("an authenticated staff member can preview a Sessions board in compact Chat without sending it", async ({ page }, testInfo) => {
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true } });
    if (request.method() !== "GET" || !(home ? url.origin === home : ["127.0.0.1", "localhost"].includes(url.hostname))) return route.abort();
    return route.continue();
  });
  await page.addLocatorHandler(page.locator('#platformInstallPromptHost [data-install-app-action="dismiss"]'), button => button.click());
  const server = await installSetPiecesCentralFixture(page, { viewport: { width: 1280, height: 760 } });
  // Sessions opens on the browser's calendar day, which can differ from the UTC date.
  const date = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  });
  const block = {
    id: "qa-block", title: "Pressing and transition", label: "Block 1", minutes: 15,
    diagram: "empty", tacticalPitchMode: "full-wide",
    tacticalElements: [{ id: "blue", type: "blue-player", x: 32, y: 40, playerNumber: "9" }],
  };
  const sessions = { selectedDate: date, sessions: { [date]: {
    id: "qa-session", date, title: "QA Training", selectedBlockId: block.id, blocks: [block],
  } } };
  const key = "football-session-planner-v3";
  const writes = [];
  await page.route("**/api/app-state**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: { ok: true, entries: { [key]: JSON.stringify(sessions) },
      metadata: { [key]: { revision: 10, organizationId: server.actor.app_metadata.organizationId, moduleId: "session-planner" } } } });
  });
  const team = { id: "team", threadId: "team", type: "team", title: "Team Chat", messageCount: 1,
    lastMessage: { id: "qa-msg", threadId: "team", userId: server.actor.id, text: "Training",
      readBy: [server.actor.id], createdAt: new Date().toISOString(), reactions: [], mentionedUserIds: [] } };
  await page.route("**/api/chat**", (route) => {
    if (route.request().method() === "POST") {
      const action = route.request().headers()["content-type"]?.startsWith("multipart/")
        ? "uploadAttachmentObject" : route.request().postDataJSON().action;
      if (["createAttachmentIntent", "uploadAttachmentObject", "sendMessage"].includes(action)) writes.push(action);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, threads: [team], thread: team, messages: [team.lastMessage], nextCursor: null } });
  });
  await page.goto(home + "/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-tacticalboard]").click({ timeout: 9000 });
  const board = page.locator(".session-tacticalboard-modal");
  await expect(board).toBeVisible();
  await expect(page.locator(".dashboard-chat-launcher")).toBeHidden();
  await page.locator("[data-session-open-board-chat]").click({ timeout: 6000 });
  await expect(page.locator("[data-session-share-in-chat]")).toBeHidden();
  await page.locator('[data-dashboard-chat-thread="team"]').first().click({ timeout: 6000 });
  await page.locator("[data-session-share-in-chat]").click({ timeout: 6000 });
  const preview = page.locator(".chat-board-preview");
  await expect(preview).toBeVisible();
  await expect(preview.locator("img")).toHaveJSProperty("complete", true);
  await expect(preview).toContainText(block.title);
  const chatBox = await page.locator(".dashboard-chat-widget.is-open").boundingBox();
  const editor = await board.boundingBox();
  expect(editor.x + editor.width).toBeLessThanOrEqual(chatBox.x);
  await page.screenshot({ path: testInfo.outputPath("sessions-board-chat.png") });
  await preview.locator("[data-dashboard-chat-attachment-clear]").click();
  await expect(preview).toHaveCount(0);
  expect(writes).toEqual([]);
});
