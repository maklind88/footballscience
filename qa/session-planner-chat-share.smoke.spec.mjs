import { expect, test } from "@playwright/test";
import { createSessionPlannerVisualRenderer } from "../src/modules/session-planner/session-planner-visual-renderer.mjs";
import { tacticalBoardPitchModeOptions } from "../src/modules/tactical-board/index.mjs";

const share = "[data-session-share-in-chat]";
if (process.env.FS_CHAT_WEBKIT === "1") test.use({ browserName: "webkit" });
test.beforeEach(async ({ page }) => {
  const renderer = createSessionPlannerVisualRenderer({
    allowChatShare: true,
    plannerToolbox: true,
    compactHeader: true,
    getPitchModeOptions: () => tacticalBoardPitchModeOptions,
    getState: () => ({ tacticalboardOpen: true, tool: "blue-player", lineStyle: "solid", color: "#111827" }),
    ensureTacticalFrames: () => [{ id: "step", label: "Frame 1" }],
  });
  const editor = renderer.renderTacticalboardOverlay({
    id: "board", title: "Pressing & transition", tacticalPitchMode: "full-wide",
    tacticalElements: [
      { id: "player", type: "blue-player", x: 18, y: 33, color: "#005fee", playerNumber: "9" },
      { id: "pass", type: "arrow", x: 22, y: 33, x2: 64, y2: 33, color: "#ffe400", lineWidth: 0.5 },
      { id: "return", type: "arrow", x: 22, y: 66, x2: 64, y2: 66, color: "#ff00dc", lineWidth: 0.5 },
    ],
  });
  await page.route("**/__qa-session-share", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!DOCTYPE html><meta charset="utf-8">
      <link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/session-planner-overrides.css">
      <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
      <div id="sessionPlannerWorkspace">${editor}</div>
      <div id="dashboardChatWidgetRoot">
        <aside class="dashboard-chat-widget is-open is-chat-compact is-mobile-conversation">
          <div data-dashboard-chat-list data-dashboard-chat-active-thread="qa-team"></div>
        </aside>
      </div>`,
  }));
  await page.goto("/__qa-session-share");
  await page.evaluate(async () => {
    const { bindSessionPlannerRuntimeBindings } = await import("/src/modules/session-planner/session-planner-runtime-bindings.mjs");
    window.actorId = "qa-staff";
    window.shares = [];
    bindSessionPlannerRuntimeBindings({
      workspaceElement: document.querySelector("#sessionPlannerWorkspace"),
      win: window,
      getDraftScope: () => window.actorId,
    });
    document.addEventListener("footballscience:share-in-chat", (event) => {
      event.preventDefault();
      window.shares.push(event.detail);
    });
  });
});

test("only offers sharing in a compact desktop conversation and reserves its width", async ({ page }) => {
  for (const width of [821, 1180, 1440]) {
    await page.setViewportSize({ width, height: 756 });
    await expect(page.locator(share)).toBeVisible();
    const modal = page.locator(".session-tacticalboard-modal");
    const box = await modal.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(width - Math.max(350, Math.min(440, width * .32)) - 23);
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 820, height: 756 });
  await expect(page.locator(share)).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 756 });
  await page.locator(".dashboard-chat-widget").evaluate((el) => el.classList.replace("is-mobile-conversation", "is-mobile-inbox"));
  await expect(page.locator(share)).toBeHidden();
});

test("prepares one PNG with actual board pixels, without uploading or changing the board", async ({ page }) => {
  const board = page.locator("[data-session-tactical-canvas]");
  const before = await board.innerHTML();
  const writes = [];
  page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.method()); });
  await page.locator(share).click();
  await expect(page.locator(share)).toBeEnabled();
  const result = await page.evaluate(async () => {
    const [{ file, source, title, threadId, userId }] = window.shares;
    const picture = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext("2d");
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let blue = 0;
    const yellow = new Uint16Array(canvas.width), pink = new Uint16Array(canvas.width);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 55 && data[i + 2] > 180) ++blue;
      const x = (i / 4) % canvas.width;
      if (data[i] > 200 && data[i + 1] > 165 && data[i + 2] < 80) ++yellow[x];
      if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] > 160) ++pink[x];
    }
    // A coloured tip must be wider than the shaft of its own horizontal arrow.
    const colouredTip = columns => {
      const shaft = Math.max(...columns.slice(canvas.width * .35, canvas.width * .45));
      const tip = Math.max(...columns.slice(canvas.width * .55, canvas.width * .7));
      return shaft > 0 && tip > 2 * shaft;
    };
    return { count: window.shares.length, type: file.type, source, title, threadId, userId,
      player: blue > 0, yellowTip: colouredTip(yellow), pinkTip: colouredTip(pink) };
  });
  expect(result).toEqual({
    count: 1, type: "image/png", source: "session-tactical-board", title: "Pressing & transition",
    threadId: "qa-team", userId: "qa-staff", player: true, yellowTip: true, pinkTip: true,
  });
  expect(await board.innerHTML()).toBe(before);
  expect(writes).toEqual([]);
});

test("discards the captured frame if the conversation or account changed", async ({ page }) => {
  for (const change of ["thread", "account"]) {
    await page.locator(share).evaluate((button, change) => {
      button.click();
      if (change === "thread") document.querySelector("[data-dashboard-chat-list]").dataset.dashboardChatActiveThread = "qa-another";
      else window.actorId = "qa-different";
    }, change);
    await expect(page.locator(share)).toBeEnabled();
    expect(await page.evaluate(() => window.shares.length)).toBe(0);
  }
});
