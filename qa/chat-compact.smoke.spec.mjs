import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block", launchOptions: { args: ["--use-fake-device-for-media-stream"] } });
const directId = "dm:peer-qa:set-pieces-coach";
const input = "[data-dashboard-chat-input]";
const preview = ".chat-board-preview";
const resize = "[data-dashboard-chat-resize]";
const home = process.env.FS_CHAT_LIVE === "1" ? "https://footballscience.xyz" : "";

async function openChat(page, media = false) {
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
    user_metadata: media ? { firstName: "Alex", lastName: "Berg" } : { firstName: "Peer", lastName: "Synthetic" },
    app_metadata: { role: "coach", status: "active", organizationId: "set-pieces-org" },
  };
  const directText = media ? "Can you show me the setup for training?" : "Direct test";
  const threads = ["team", directId].map((threadId, index) => ({
    id: threadId, threadId, type: index ? "dm" : "team", title: index ? "Direct message" : "Team Chat",
    messageCount: 1, unreadCount: 0, lastMessage: {
      id: "msg-" + index, threadId, userId: peer.id, text: index ? directText : "Team test",
      readBy: [peer.id, actor.id], createdAt: new Date().toISOString(), reactions: [], mentionedUserIds: [],
    },
  }));
  if (media) {
    Object.assign(threads[0], { id: "74444444-4444-4444-8444-444444444444", legacyThreadId: "team" });
    Object.assign(threads[1], { id: "73333333-3333-4333-8333-333333333333", legacyThreadId: directId });
  }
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
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText(directText);
  return { actor, writes, threads };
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

// The same synthetic training board supplies camera frames, file uploads and a received photo.
async function installBlinkCamera(page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 520;
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    ctx.fillStyle = "#13694c";
    ctx.fillRect(0, 0, 450, 260);
    ctx.fillStyle = "#207954";
    for (let x = 18; x < 430; x += 69) ctx.fillRect(x, 18, 34.5, 224);
    ctx.strokeStyle = "#ffffffcf";
    ctx.lineWidth = 1.5;
    for (const [x, sign] of [[18, 1], [432, -1]]) {
      ctx.strokeRect(x, 69, 54 * sign, 122);
      ctx.strokeRect(x, 100, 20 * sign, 60);
    }
    ctx.strokeRect(18, 18, 414, 224);
    ctx.strokeRect(225, 18, 0, 224);
    ctx.beginPath();
    ctx.arc(225, 130, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.strokeStyle = "#ffeb9b";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke(new Path2D("M189 174 Q230 77 314 75"));
    ctx.setLineDash([]);
    ctx.stroke(new Path2D("M303 69 L315 75 L305 83"));
    ctx.restore();
    ctx.textAlign = "center";
    ctx.font = "bold 10px sans-serif";
    const players = [[111, 64, 3], [93, 150, 4], [189, 174, 8], [170, 74, 7], [279, 123, 9], [309, 197, 11],
      [248, 51, 3, true], [252, 164, 5, true], [336, 113, 4, true], [337, 186, 2, true], [395, 141, 1, true]];
    for (const [x, y, number, away] of players) {
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fillStyle = away ? "#f65d46" : "#102f55";
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.fillText(number, x, y + 3.5);
    }
    // Both devices are synthetic. Exercise native recording without accessing hardware.
    const state = window.qaBlink = { requests: [], tracks: [] };
    navigator.mediaDevices.getUserMedia = async options => {
      state.requests.push([!!options.video, !!options.audio]);
      const stream = options.video ? canvas.captureStream(12) : new MediaStream();
      if (options.audio) {
        const audio = new AudioContext();
        await audio.resume();
        const destination = audio.createMediaStreamDestination();
        const silence = audio.createBufferSource();
        silence.buffer = audio.createBuffer(1, 16000, 16000);
        silence.loop = true;
        silence.connect(destination);
        silence.start();
        stream.addTrack(destination.stream.getAudioTracks()[0]);
        state.audio = audio;
        if (state.delay) await new Promise(resolve => { state.release = resolve; });
      }
      state.tracks.push(...stream.getTracks());
      const [video] = stream.getVideoTracks();
      const draw = () => {
        if (video?.readyState !== "live") return;
        ctx.fillStyle = "#13694c";
        ctx.fillRect(0, 0, 2, 2);
        requestAnimationFrame(draw);
      };
      draw();
      return stream;
    };
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
}

async function dragPhotoText(page, canvas, from, to) {
  const frame = await canvas.evaluate(layer => {
    const rect = layer.getBoundingClientRect();
    const scale = Math.min(rect.width / layer.width, rect.height / layer.height);
    const width = layer.width * scale, height = layer.height * scale;
    return { x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2, width, height };
  });
  const move = ([x, y], steps = 1) => page.mouse.move(frame.x + x * frame.width, frame.y + y * frame.height, { steps });
  await move(from);
  await expect(canvas).toHaveCSS("cursor", "grab");
  await page.mouse.down();
  try {
    await expect(canvas).toHaveCSS("cursor", "grabbing");
    await move(to, 6);
  } finally {
    await page.mouse.up();
  }
}

// Locate the changed pixels against the original frame, independently of the drag hit area.
async function photoTextBounds(canvas) {
  return canvas.evaluate(layer => {
    const { width, height } = layer;
    const original = document.createElement("canvas");
    original.width = width;
    original.height = height;
    const ctx = original.getContext("2d");
    ctx.drawImage(layer.parentElement.querySelector("img"), 0, 0);
    const base = ctx.getImageData(0, 0, width, height).data;
    const result = layer.getContext("2d").getImageData(0, 0, width, height).data;
    let left = width, right = 0, top = height, bottom = 0;
    for (let i = 0; i < width * height; i++) {
      if (Math.abs(result[i * 4 + 1] - base[i * 4 + 1]) < 20) continue;
      const x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return { x: (left + right) / (2 * width), y: (top + bottom) / (2 * height),
      left, right: width - right, top, bottom: height - bottom };
  });
}

async function colorPixels(canvas, rgb) {
  return canvas.evaluate((layer, [r, g, b]) => {
    const { data } = layer.getContext("2d").getImageData(0, 0, layer.width, layer.height);
    let matches = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b) matches++;
    }
    return matches;
  }, rgb);
}

test("desktop Take photo keeps the full frame, timer, preview and retakes local", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { writes } = await openChat(page, true);
  await installBlinkCamera(page);
  const dialog = page.getByRole("dialog", { name: "Take photo" });
  const capture = dialog.getByRole("button", { name: "Capture photo" });
  const timer = dialog.getByRole("button", { name: "3-second timer" });
  const ended = () => page.evaluate(() => window.qaBlink.tracks.every(track => track.readyState === "ended"));
  await page.locator(input).fill("Training setup");
  await page.locator(".dashboard-chat-attachment-menu summary").click();
  await page.locator("[data-dashboard-chat-take-photo]").click();
  await expect(capture).toBeVisible();
  await expect(dialog).toContainText("To Alex Berg");
  const frame = await dialog.boundingBox();
  const shutter = await capture.boundingBox();
  expect(Math.abs(frame.width / frame.height - 900 / 520)).toBeLessThan(.01);
  expect(Math.abs(shutter.x + shutter.width / 2 - frame.x - frame.width / 2)).toBeLessThan(1);
  await dialog.screenshot({ path: testInfo.outputPath("camera.png") });
  await capture.click();
  await expect(dialog.locator("img")).toBeVisible();
  await expect.poll(ended).toBe(true);
  await expect(dialog.getByRole("button", { name: "Attach photo" })).toBeEnabled();
  await dialog.screenshot({ path: testInfo.outputPath("review.png") });
  const edit = dialog.getByRole("button", { name: "Add text" });
  const caption = dialog.getByRole("textbox", { name: "Text on photo" });
  await edit.click();
  await caption.fill("High press");
  const overlay = dialog.locator("canvas");
  await expect(overlay).toBeVisible();
  const size = dialog.getByRole("slider", { name: "Text size" });
  const yellow = dialog.getByRole("button", { name: "Yellow" });
  await expect(size).toHaveValue("100");
  await yellow.click();
  for (let i = 0; i < 5; i++) await size.press("ArrowRight");
  await expect(size).toHaveAttribute("aria-valuetext", "125%");
  await caption.focus();
  await dragPhotoText(page, overlay, [.55, .61], [.24, .86]);
  await expect(caption).toBeFocused();
  expect(await photoTextBounds(overlay)).toMatchObject({ x: expect.closeTo(.19, 2), y: expect.closeTo(.86, 2) });
  const background = dialog.getByRole("button", { name: "Text background" });
  await expect(background).toHaveAttribute("aria-pressed", "true");
  const backed = await photoTextBounds(overlay);
  await dialog.screenshot({ path: testInfo.outputPath("text-edit.png") });
  await background.click();
  await expect(background).toHaveAttribute("aria-pressed", "false");
  const unbacked = await photoTextBounds(overlay);
  expect(unbacked.top).toBeGreaterThan(backed.top);
  await dialog.screenshot({ path: testInfo.outputPath("text-only.png") });
  await background.press("Space");
  await expect(background).toHaveAttribute("aria-pressed", "true");
  expect(await photoTextBounds(overlay)).toEqual(backed);
  const fill = dialog.getByRole("button", { name: "Background color", exact: true });
  const palette = dialog.getByRole("group", { name: "Background colors" });
  const auto = palette.getByRole("button", { name: "Auto" });
  const opacity = palette.getByRole("slider", { name: "Background opacity" });
  const blue = [24, 90, 204];
  await fill.click();
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  await expect(opacity).toHaveValue("72");
  await palette.getByRole("button", { name: "Blue" }).click();
  await expect(opacity).toHaveValue("100");
  await fill.click();
  await expect(palette).toBeHidden();
  expect(await colorPixels(overlay, blue)).toBeGreaterThan(500);
  await expect(yellow).toHaveAttribute("aria-pressed", "true");
  await dialog.screenshot({ path: testInfo.outputPath("blue-background.png") });
  await background.click();
  await expect(fill).toBeDisabled();
  expect(await colorPixels(overlay, blue)).toBe(0);
  await background.click();
  expect(await colorPixels(overlay, blue)).toBeGreaterThan(500);
  await fill.press("Space");
  await expect(palette.getByRole("button", { name: "Blue" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Attach photo" })).toBeInViewport({ ratio: 1 });
  expect((await palette.boundingBox()).y).toBeGreaterThan((await fill.boundingBox()).y);
  await dialog.screenshot({ path: testInfo.outputPath("palette.png") });
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(fill).toBeFocused();
  await fill.click();
  await auto.click();
  await expect(opacity).toHaveValue("72");
  expect(await colorPixels(overlay, blue)).toBe(0);
  expect(await photoTextBounds(overlay)).toEqual(backed);
  await opacity.press("Home");
  await expect(opacity).toHaveAttribute("aria-valuetext", "0%");
  expect(await photoTextBounds(overlay)).toEqual(unbacked);
  await palette.getByRole("button", { name: "Blue" }).click();
  await expect(opacity).toHaveValue("0");
  await opacity.press("End");
  expect(await colorPixels(overlay, blue)).toBeGreaterThan(500);
  const track = await opacity.boundingBox();
  const midY = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width - 8, midY);
  await page.mouse.down();
  try {
    await page.mouse.move(track.x + track.width / 2, midY, { steps: 5 });
    expect(Number(await opacity.inputValue())).toBeCloseTo(50, -1);
    expect(await colorPixels(overlay, blue)).toBe(0);
    expect(await colorPixels(overlay, [255, 223, 70])).toBeGreaterThan(100);
  } finally {
    await page.mouse.up();
  }
  await opacity.fill("50");
  await expect(opacity).toHaveAttribute("aria-valuetext", "50%");
  await dialog.screenshot({ path: testInfo.outputPath("half-opacity.png") });
  await background.click();
  expect(await photoTextBounds(overlay)).toEqual(unbacked);
  await background.click();
  await fill.click();
  await expect(opacity).toHaveValue("50");
  await auto.click();
  await expect(opacity).toHaveValue("50");
  await caption.press("Enter");
  await expect(caption).toBeHidden();
  await expect(size).toBeHidden();
  await expect(yellow).toBeHidden();
  await expect(page.locator(input)).toHaveValue("Training setup");
  await dialog.screenshot({ path: testInfo.outputPath("photo-text.png") });
  const originalSize = page.viewportSize();
  await page.setViewportSize({ width: 1024, height: 520 });
  await dragPhotoText(page, overlay, [.19, .86], [1.04, 1.06]);
  const corner = await photoTextBounds(overlay);
  expect(corner.right).toBeGreaterThan(0);
  expect(corner.right).toBeLessThan(22);
  expect(corner.bottom).toBeGreaterThan(0);
  expect(corner.bottom).toBeLessThan(22);
  await overlay.press("Shift+ArrowLeft");
  expect((await photoTextBounds(overlay)).right).toBeCloseTo(corner.right + 10, 0);
  await page.setViewportSize(originalSize);
  await edit.click();
  await expect(caption).toHaveValue("High press");
  await expect(yellow).toHaveAttribute("aria-pressed", "true");
  await expect(size).toHaveValue("125");
  await caption.fill("Press");
  expect((await photoTextBounds(overlay)).y).toBeCloseTo(corner.y, 2);
  await caption.clear();
  await expect(dialog.locator("canvas")).toHaveCount(0);
  await expect(dialog.locator("img")).toBeVisible();
  await fill.click();
  await palette.getByRole("button", { name: "Red" }).click();
  await expect(opacity).toHaveValue("50");
  await background.click();
  await expect(background).toHaveAttribute("aria-pressed", "false");
  await caption.fill("Discard this text");
  await dialog.getByRole("button", { name: "Retake" }).click();
  await expect(edit).toBeHidden();
  await expect(caption).toBeHidden();
  await timer.click();
  await expect(timer).toHaveAttribute("aria-pressed", "true");
  await capture.click();
  await dialog.getByRole("button", { name: "Cancel countdown" }).click();
  await expect(capture).toBeVisible();
  await capture.press("Space");
  await expect(dialog).toHaveAttribute("data-mode", "countdown");
  await dialog.screenshot({ path: testInfo.outputPath("countdown.png") });
  await expect(dialog.locator("img")).toBeVisible();
  await expect(dialog.locator("canvas")).toHaveCount(0);
  await edit.click();
  await expect(caption).toHaveValue("");
  await expect(background).toHaveAttribute("aria-pressed", "true");
  await fill.click();
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  await expect(opacity).toHaveValue("72");
  await caption.click();
  await expect(palette).toBeHidden();
  await expect(size).toHaveValue("100");
  await expect(dialog.getByRole("button", { name: "White" })).toHaveAttribute("aria-pressed", "true");
  await caption.fill("Reset");
  expect(await photoTextBounds(overlay)).toMatchObject({ x: expect.closeTo(.5, 2), y: expect.closeTo(.61, 2) });
  await expect.poll(ended).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(input)).toHaveValue("Training setup");
  expect(await page.evaluate(() => window.qaBlink.requests)).toEqual([[true, false], [true, false]]);
  expect(writes).toEqual([]);
});

test("desktop media menu stages Blink, preserves a draft and opens incoming media only on request", async ({ page }, testInfo) => {
  test.setTimeout(160_000);
  const { actor, writes, threads } = await openChat(page, true);
  const dm = threads[1];
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  const data = await installBlinkCamera(page);
  const photo = Buffer.from(data, "base64");
  let sentPhoto;
  const attempts = [];
  let opened = 0;
  await page.route("**/api/chat**", async route => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    if (req.headers()["content-type"]?.startsWith("multipart/")) {
      const form = await new Response(req.postDataBuffer(), { headers: { "Content-Type": req.headers()["content-type"] } }).formData();
      if (form.get("action") !== "sendBlink") return route.fallback();
      sentPhoto = Buffer.from(await form.get("file").arrayBuffer());
      attempts.push({ thread: form.get("threadId"), clientId: form.get("clientMessageId"), type: form.get("file").type });
      if (attempts.length === 1) return route.fulfill({ status: 503, json: { ok: false } });
      dm.lastMessage = { ...dm.lastMessage, userId: actor.id, id: "sent-blink", text: "Blink",
        metadata: { blink: { kind: "photo", expiresAt, state: "sent" } }, createdAt: new Date().toISOString() };
      return route.fulfill({ json: { ok: true, message: dm.lastMessage } });
    }
    if (req.postDataJSON().action !== "openBlink") return route.fallback();
    opened++;
    dm.lastMessage.metadata.blink.state = "opened";
    return route.fulfill({ contentType: "image/jpeg", body: sentPhoto });
  });
  const add = page.locator(".dashboard-chat-attachment-menu summary");
  const menu = page.locator(".dashboard-chat-attachment-menu [role=group]");
  const clickBlink = async () => menu.locator("[data-dashboard-chat-blink]").click();
  await page.locator(input).fill("Unsent draft");
  await add.click();
  const checkMenu = async () => {
    const buttons = menu.getByRole("button");
    await expect(buttons).toHaveText(["Upload image", "Take photo", "Attach document", "Blink"]);
    await expect(menu.locator("svg")).toHaveCount(4);
    await expect(buttons.last()).toHaveAccessibleDescription("View once");
    const [image, camera, file, blink] = await buttons.evaluateAll(items => items.map(item => item.getBoundingClientRect()));
    expect(blink.x).toBe(camera.x);
    expect(blink.y).toBe(file.y);
    expect(blink.width).toBeCloseTo(image.width, 1);
    expect(blink.height).toBe(file.height);
  };
  await checkMenu();
  expect(await page.evaluate(() => window.qaBlink.requests)).toEqual([]);
  await menu.screenshot({ path: testInfo.outputPath("plus-menu.png") });
  await page.screenshot({ path: testInfo.outputPath("media.png") });
  await clickBlink();
  const compose = page.locator(".dashboard-chat-blink-composer");
  await expect(compose.locator("[data-dashboard-chat-blink-capture]")).toBeEnabled();
  await expect(compose.locator("[data-dashboard-chat-blink-camera]")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("blink.png") });
  await compose.locator("[data-dashboard-chat-blink-input]").setInputFiles({ name: "pitch.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(compose.locator("img")).toBeVisible();
  expect(attempts).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("preview.png") });
  await compose.getByRole("button", { name: "Add text" }).click();
  const caption = compose.getByRole("textbox", { name: "Text on photo" });
  await caption.fill("Run into space");
  const overlay = compose.locator("canvas");
  await expect(overlay).toBeVisible();
  await compose.getByRole("button", { name: "Blue" }).click();
  const size = compose.getByRole("slider", { name: "Text size" });
  await size.press("ArrowRight");
  await size.press("ArrowRight");
  await expect(size).toHaveValue("110");
  await caption.focus();
  await compose.screenshot({ path: testInfo.outputPath("blink-style.png") });
  await caption.press("Enter");
  await dragPhotoText(page, overlay, [.5, .61], [.78, .11]);
  expect(await photoTextBounds(overlay)).toMatchObject({ x: expect.closeTo(.78, 2), y: expect.closeTo(.11, 2) });
  const edit = compose.getByRole("button", { name: "Add text" });
  await edit.click();
  const background = compose.getByRole("button", { name: "Text background" });
  const backed = await photoTextBounds(overlay);
  await expect(background).toHaveAttribute("aria-pressed", "true");
  await background.click();
  const plain = await photoTextBounds(overlay);
  expect(plain.top).toBeGreaterThan(backed.top);
  expect(plain.left).toBeGreaterThan(backed.left);
  await caption.press("Enter");
  await edit.click();
  await expect(background).toHaveAttribute("aria-pressed", "false");
  await expect(size).toHaveValue("110");
  await expect(compose.getByRole("button", { name: "Blue" })).toHaveAttribute("aria-pressed", "true");
  await compose.screenshot({ path: testInfo.outputPath("blink-text-only.png") });
  await caption.press("Enter");
  expect(await photoTextBounds(overlay)).toEqual(plain);
  expect(await colorPixels(overlay, [101, 202, 255])).toBeGreaterThan(0);
  await edit.click();
  await background.click();
  await compose.getByRole("button", { name: "Background color", exact: true }).click();
  await compose.getByLabel("Custom background color", { exact: true }).fill("#33216a");
  const opacity = compose.getByRole("slider", { name: "Background opacity" });
  await expect(opacity).toHaveValue("100");
  expect(await colorPixels(overlay, [51, 33, 106])).toBeGreaterThan(500);
  await compose.screenshot({ path: testInfo.outputPath("blink-custom-background.png") });
  await opacity.fill("65");
  await expect(opacity).toHaveAttribute("aria-valuetext", "65%");
  await compose.screenshot({ path: testInfo.outputPath("blink-opacity.png") });
  await caption.press("Enter");
  expect(await colorPixels(overlay, [51, 33, 106])).toBe(0);
  expect(await colorPixels(overlay, [101, 202, 255])).toBeGreaterThan(0);
  expect(await photoTextBounds(overlay)).toMatchObject({ x: expect.closeTo(.78, 2), y: expect.closeTo(.11, 2) });
  const expectedPhoto = await overlay.evaluate(canvas => canvas.toDataURL("image/jpeg", .88).split(",")[1]);
  await compose.screenshot({ path: testInfo.outputPath("caption.png") });
  await compose.getByText("Send Blink", { exact: true }).click();
  await expect(compose.locator("[role=status]")).toContainText("Try again");
  await compose.getByText("Send Blink", { exact: true }).click();
  await expect(compose).toHaveCount(0);
  expect(attempts).toHaveLength(2);
  expect(sentPhoto.equals(Buffer.from(expectedPhoto, "base64"))).toBe(true);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0]).toMatchObject({ type: "image/jpeg", thread: dm.id, clientId: expect.stringMatching(/^[a-f0-9-]{36}$/) });
  await expect(page.locator(input)).toHaveValue("Unsent draft");
  const sent = page.locator('[data-dashboard-chat-open-blink="sent-blink"]');
  await expect(sent).toBeDisabled();
  await sent.locator("xpath=ancestor::div[contains(@class, 'dashboard-chat-bubble')][1]").screenshot({ path: testInfo.outputPath("sent.png") });
  dm.lastMessage = { ...dm.lastMessage, id: "incoming", userId: "peer-qa", createdAt: new Date().toISOString(),
    metadata: { blink: { kind: "photo", state: "ready", expiresAt } } };
  await page.locator('[data-dashboard-chat-thread="team"]').first().click();
  await page.locator(`[data-dashboard-chat-thread="${directId}"]`).first().click();
  const incoming = page.locator('[data-dashboard-chat-open-blink="incoming"]');
  await expect(incoming).toBeEnabled();
  const bubble = incoming.locator("xpath=ancestor::div[contains(@class, 'dashboard-chat-bubble')][1]");
  await bubble.screenshot({ path: testInfo.outputPath("received.png") });
  await page.screenshot({ path: testInfo.outputPath("recipient.png") });
  expect(opened).toBe(0);
  await incoming.click();
  const viewer = page.locator(".dashboard-chat-blink-viewer");
  await expect(viewer.locator("img")).toBeVisible();
  const timer = viewer.getByRole("timer");
  await expect(timer).toHaveText("5");
  await viewer.screenshot({ path: testInfo.outputPath("viewing.png") });
  const header = await viewer.locator("header").boundingBox();
  expect((await viewer.locator("img").boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height);
  await expect(timer).toHaveText(/[1-4]/);
  await expect(viewer).toHaveCount(0, { timeout: 7000 });
  await expect(incoming).toBeDisabled();
  await expect(incoming).toContainText("Blink opened");
  await bubble.screenshot({ path: testInfo.outputPath("opened.png") });
  await incoming.evaluate(button => button.click());
  await expect(viewer).toHaveCount(0);
  expect(opened).toBe(1);
  expect(writes).toEqual([]);
  await page.locator(resize).click();
  await add.click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  await checkMenu();
  await expect(incoming).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("compact-media.png") });
});

test("desktop Blink positions text within a letterboxed portrait photo", async ({ page }, testInfo) => {
  const { writes } = await openChat(page, true);
  await installBlinkCamera(page);
  await page.locator(".dashboard-chat-attachment-menu summary").click();
  await page.locator("[data-dashboard-chat-blink]").click();
  const dialog = page.locator(".dashboard-chat-blink-composer");
  const portrait = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 960;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#237958";
    ctx.fillRect(0, 0, 540, 960);
    return canvas.toDataURL().split(",")[1];
  });
  await dialog.locator("[data-dashboard-chat-blink-input]").setInputFiles({
    name: "portrait.png", mimeType: "image/png", buffer: Buffer.from(portrait, "base64"),
  });
  await dialog.getByRole("button", { name: "Add text" }).click();
  const field = dialog.getByRole("textbox", { name: "Text on photo" });
  await field.fill("Go");
  const canvas = dialog.locator("canvas");
  await dragPhotoText(page, canvas, [.5, .61], [.18, .12]);
  expect(await photoTextBounds(canvas)).toMatchObject({ x: expect.closeTo(.18, 2), y: expect.closeTo(.12, 2) });
  await field.fill("Pass to the player in space while moving forward");
  await dragPhotoText(page, canvas, [.5, .12], [-.2, -.05]);
  const edges = await photoTextBounds(canvas);
  expect(edges.left).toBeGreaterThan(0);
  expect(edges.left).toBeLessThan(15);
  expect(edges.top).toBeGreaterThan(0);
  expect(edges.top).toBeLessThan(15);
  const custom = dialog.getByLabel("Custom color");
  await custom.fill("#321447");
  await expect(dialog.locator('.chat-photo-colors button[aria-pressed="true"]')).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Text background" })).toHaveAttribute("aria-pressed", "true");
  const size = dialog.getByRole("slider", { name: "Text size" });
  await size.press("End");
  await expect(size).toHaveValue("200");
  const large = await photoTextBounds(canvas);
  expect(Math.min(large.top, large.right, large.bottom, large.left)).toBeGreaterThan(0);
  expect(await canvas.evaluate(layer => {
    const pixels = layer.getContext("2d").getImageData(0, 0, layer.width, layer.height).data;
    return pixels.some((r, i) => i % 4 === 0 && r === 50 && pixels[i + 1] === 20 && pixels[i + 2] === 71);
  })).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath("custom-color.png") });
  await size.press("Home");
  await expect(size).toHaveValue("50");
  const small = await photoTextBounds(canvas);
  expect(small.bottom + small.top).toBeGreaterThan(large.bottom + large.top);
  await page.setViewportSize({ width: 1024, height: 540 });
  await dialog.getByRole("button", { name: "Background color", exact: true }).click();
  const palette = dialog.getByRole("group", { name: "Background colors" });
  await expect(palette).toBeInViewport({ ratio: 1 });
  const opacity = palette.getByRole("slider", { name: "Background opacity" });
  await expect(opacity).toHaveValue("90");
  await expect(opacity).toBeInViewport({ ratio: 1 });
  await dialog.screenshot({ path: testInfo.outputPath("portrait-palette.png") });
  await palette.getByRole("button", { name: "Amber" }).click();
  expect(await colorPixels(canvas, [255, 207, 88])).toBeGreaterThan(100);
  await opacity.press("ArrowLeft");
  await expect(opacity).toHaveValue("99");
  await page.keyboard.press("Escape");
  await expect(size).toBeInViewport({ ratio: 1 });
  await expect(custom).toBeInViewport({ ratio: 1 });
  const track = await size.boundingBox();
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + 8, y);
  await page.mouse.down();
  try {
    await page.mouse.move(track.x + track.width * .8, y, { steps: 5 });
    expect(Number(await size.inputValue())).toBeGreaterThan(150);
    const dragging = await photoTextBounds(canvas);
    expect(dragging.top + dragging.bottom).toBeLessThan(small.top + small.bottom);
  } finally {
    await page.mouse.up();
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("desktop saved microphone permission covers two recordings without keeping a track open", async ({ page, context }) => {
  const { writes } = await openChat(page, true);
  await context.grantPermissions(["microphone"], { origin: new URL(page.url()).origin });
  // Use Chromium's real permission state, without opening a physical input device.
  await page.evaluate(() => {
    const source = new AudioContext();
    window.qaTracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      if ((await navigator.permissions.query({ name: "microphone" })).state !== "granted") {
        throw new Error("Expected a retained microphone grant");
      }
      await source.resume();
      const stream = source.createMediaStreamDestination().stream;
      window.qaTracks.push(...stream.getAudioTracks());
      return stream;
    };
  });
  for (const count of [1, 2]) {
    await page.getByRole("button", { name: "Record voice message", exact: true }).click();
    const voice = page.locator(".dashboard-chat-voice-dialog");
    await expect(voice.getByRole("status")).toHaveText("Recording");
    await expect(page.locator("dialog[open].dashboard-chat-voice-dialog")).toHaveCount(0);
    await voice.getByRole("button", { name: "Cancel" }).click();
    expect(await page.evaluate(() => window.qaTracks.map(t => t.readyState))).toEqual(Array(count).fill("ended"));
  }
  expect(writes).toEqual([]);
});

test("desktop voice recorder follows live levels, plays and seeks locally, releases on exit", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { writes, threads } = await openChat(page, true);
  // The native MediaRecorder encodes silence. Only the analyser sees synthetic
  // levels. No device, existing messages or production audio are accessed.
  await page.evaluate(() => {
    const source = new AudioContext();
    const state = window.qaVoice = { tracks: [], samples: 0, chunks: [] };
    // Reuse only this test recording for the synthetic incoming clip. Production
    // CSP permits playing a blob URL but correctly disallows fetching it.
    window.MediaRecorder = class extends MediaRecorder {
      constructor(...args) {
        super(...args);
        this.addEventListener("dataavailable", event => state.chunks.push(event.data));
      }
    };
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => {
      await source.resume();
      const destination = source.createMediaStreamDestination();
      // A destination without an input records an empty container in Chromium.
      const silence = source.createBufferSource();
      silence.buffer = source.createBuffer(1, 16000, 16000);
      silence.loop = true;
      silence.connect(destination);
      silence.start();
      const stream = destination.stream;
      state.tracks.push(stream.getAudioTracks()[0]);
      if (state.wait) await new Promise(resolve => { state.release = resolve; });
      return stream;
    } });
    AnalyserNode.prototype.getFloatTimeDomainData = function(data) {
      state.samples++;
      data.fill([.01, .08, .33, .48, .19, .06, .12, .04, .09, .03, .02, .001][state.samples % 12]);
    };
    window.platformAuthStore.getSupabaseClient = () => ({
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "/qa/voice-test.webm" } }) }) },
    });
  });
  const mic = page.getByRole("button", { name: "Record voice message", exact: true });
  const voice = page.getByRole("dialog", { name: "Voice message", exact: true });
  const button = name => voice.getByRole("button", { name, exact: true });
  const stopped = () => page.evaluate(() => window.qaVoice.tracks.every(t => t.readyState === "ended"));
  await mic.click();
  await expect(voice).toBeInViewport({ ratio: 1 });
  await expect(page.locator(input)).toBeHidden();
  await expect(voice.getByRole("status")).toHaveText("Recording");
  await expect.poll(() => page.evaluate(() => window.qaVoice.samples), { timeout: 10_000 }).toBeGreaterThan(65);
  await expect(voice.getByRole("timer")).not.toHaveText("0:00");
  await page.screenshot({ path: testInfo.outputPath("recording.png") });
  await voice.screenshot({ path: testInfo.outputPath("recording-bar.png") });
  await button("Stop recording").click();
  await expect.poll(stopped).toBe(true);
  await expect(button("Play voice message")).toBeVisible();
  await button("Play voice message").click();
  const audio = voice.locator("audio");
  await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThan(.1);
  await button("Pause voice message").click();
  await expect(audio).toHaveJSProperty("paused", true);
  const slider = voice.getByRole("slider");
  await slider.press("Home");
  await slider.press("PageUp");
  await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThan(.2);
  await slider.click();
  await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThan(1);
  await page.mouse.click(390, 400);
  await voice.screenshot({ path: testInfo.outputPath("preview-bar.png") });
  const bytes = await page.evaluate(async () => [...new Uint8Array(await new Blob(window.qaVoice.chunks).arrayBuffer())]);
  await page.locator(resize).click();
  await expect(voice).toBeInViewport({ ratio: 1 });
  expect(await voice.evaluate(v => v.scrollWidth <= v.clientWidth)).toBe(true);
  await button("Record again").click();
  await expect(voice.getByRole("status")).toHaveText("Recording");
  await button("Stop recording").press("Escape");
  await expect(voice).toBeHidden();
  await expect.poll(stopped).toBe(true);
  await page.locator(resize).click();
  await mic.click();
  await expect(voice.getByRole("status")).toHaveText("Recording");
  await page.locator('[data-dashboard-chat-thread="team"]').first().click();
  await expect.poll(stopped).toBe(true);
  await expect(voice).toBeHidden();
  await page.evaluate(() => { window.qaVoice.wait = true; });
  await mic.click();
  await expect.poll(() => page.evaluate(() => !!window.qaVoice.release)).toBe(true);
  await button("Cancel").click();
  await page.evaluate(() => window.qaVoice.release());
  await expect.poll(stopped).toBe(true);
  await expect(voice).toBeHidden();
  expect(await page.evaluate(() => window.qaVoice.tracks.length)).toBe(4);
  expect(writes).toEqual([]);

  let loads = 0;
  await page.route("**/qa/voice-test.webm", route => {
    loads++;
    return route.fulfill({ contentType: "audio/webm", body: Buffer.from(bytes) });
  });
  threads[1].lastMessage = {
    ...threads[1].lastMessage, id: "incoming-voice", text: "Attachment: Voice message.webm",
    attachments: [{ id: "test-voice", status: "ready", bucket: "chat-attachments", path: "qa/voice-test.webm",
      metadata: { fileName: "Voice message.webm", mimeType: "audio/webm" } }],
  };
  await page.locator(`[data-dashboard-chat-thread="${directId}"]`).first().click();
  const clip = page.locator(".chat-voice-clip");
  await expect(clip.getByRole("button", { name: "Open audio preview" })).toBeEnabled();
  expect(loads).toBe(0);
  await clip.getByRole("button", { name: "Play voice message" }).click();
  await expect.poll(() => clip.locator("audio").evaluate(a => a.currentTime)).toBeGreaterThan(.2);
  await expect(clip.getByRole("slider")).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("playback.png") });
  await clip.getByRole("button", { name: "Pause voice message" }).click();
  await clip.getByRole("slider").click();
  await expect.poll(() => clip.locator("audio").evaluate(a => a.currentTime)).toBeGreaterThan(1);
  expect(loads).toBe(1);
  await page.evaluate(() => { window.qaVoice.wait = false; });
  await mic.click();
  await expect(voice.getByRole("timer")).not.toHaveText("0:00");
  await page.locator("[data-dashboard-chat-create-menu-trigger]").click();
  await expect(page.locator("#dashboardChatGroupCreateDialog")).toBeVisible();
  await expect.poll(stopped).toBe(true);
  await expect(button("Add recording")).toBeEnabled();
  await page.keyboard.press("Escape");
  await button("Cancel").click();
  expect(writes).toEqual([]);
});

test("desktop media Blink opens the camera for a photo and records video only while held", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { writes, threads } = await openChat(page, true);
  await installBlinkCamera(page);
  const dialog = page.locator(".dashboard-chat-blink-composer");
  const shutter = dialog.locator("[data-dashboard-chat-blink-capture]");
  const tracks = () => page.evaluate(() => window.qaBlink.tracks.filter(t => t.readyState === "live").map(t => t.kind).sort());
  await page.locator(".dashboard-chat-attachment-menu summary").click();
  await page.locator("[data-dashboard-chat-blink]").click();
  await expect(shutter).toBeVisible();
  await expect(shutter).toBeEnabled();
  expect(await page.evaluate(() => window.qaBlink.requests)).toEqual([[true, false]]);
  await dialog.screenshot({ path: testInfo.outputPath("camera.png") });
  await shutter.click();
  await expect(dialog.locator("[data-dashboard-chat-blink-preview] img")).toBeVisible();
  await expect.poll(tracks).toEqual([]);
  await dialog.screenshot({ path: testInfo.outputPath("photo.png") });
  await dialog.locator("[data-dashboard-chat-blink-reset]").click();
  await expect(shutter).toBeEnabled();
  await shutter.hover();
  await page.mouse.down();
  try {
    await expect(dialog).toHaveAttribute("data-mode", "recording");
    await expect.poll(tracks).toEqual(["audio", "video"]);
    await expect(dialog.getByRole("status")).toHaveText(/0:0[1-9] \/ 0:12/);
    await dialog.screenshot({ path: testInfo.outputPath("video-recording.png") });
  } finally {
    await page.mouse.up();
  }
  const video = dialog.locator("[data-dashboard-chat-blink-preview] video");
  await expect(video).toBeVisible();
  await expect.poll(tracks).toEqual([]);
  await video.evaluate(async media => { media.muted = true; await media.play(); });
  await expect.poll(() => video.evaluate(media => media.currentTime)).toBeGreaterThan(.1);
  await video.evaluate(media => media.pause());
  await dialog.screenshot({ path: testInfo.outputPath("video-preview.png") });
  expect(writes).toEqual([]);
  let clip;
  let opens = 0;
  let delayedHistory;
  await page.route("**/api/chat**", async route => {
    const req = route.request();
    // The post-send refresh can arrive after the one-time view is consumed.
    if (clip && !delayedHistory && req.method() === "GET" && new URL(req.url()).searchParams.get("threadId") === directId) {
      const thread = structuredClone(threads[1]);
      const earlier = { ...thread.lastMessage, id: "earlier-history", metadata: {}, text: "Earlier message in delayed history",
        createdAt: new Date(Date.parse(thread.lastMessage.createdAt) - 1000).toISOString() };
      thread.messageCount = 2;
      delayedHistory = () => route.fulfill({ json: { ok: true, thread, messages: [earlier, thread.lastMessage], nextCursor: null } });
      return;
    }
    if (req.method() !== "POST") return route.fallback();
    if (req.headers()["content-type"]?.startsWith("multipart/")) {
      const form = await new Response(req.postDataBuffer(), { headers: { "Content-Type": req.headers()["content-type"] } }).formData();
      if (form.get("action") !== "sendBlink") return route.fallback();
      clip = form.get("file");
      const message = { ...threads[1].lastMessage, id: "video-incoming", text: "Blink",
        metadata: { blink: { kind: "video", state: "ready", expiresAt: new Date(Date.now() + 86400000).toISOString() } } };
      threads[1].lastMessage = message;
      return route.fulfill({ json: { ok: true, message } });
    }
    if (req.postDataJSON().action !== "openBlink") return route.fallback();
    opens++;
    threads[1].lastMessage.metadata.blink.state = "opened";
    return route.fulfill({ contentType: clip.type, body: Buffer.from(await clip.arrayBuffer()) });
  });
  await dialog.getByText("Send Blink", { exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(clip.type).toMatch(/^video\/(mp4|webm)$/);
  const received = page.locator('[data-dashboard-chat-open-blink="video-incoming"]');
  await expect(received).toBeEnabled();
  await expect.poll(() => Boolean(delayedHistory)).toBe(true);
  expect(opens).toBe(0);
  await received.click();
  const viewer = page.locator(".dashboard-chat-blink-viewer");
  await expect(viewer.locator("video")).toBeVisible();
  await delayedHistory();
  await expect(viewer.getByRole("timer")).toHaveCount(0);
  await expect(viewer).toHaveCount(0, { timeout: 6000 });
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("Earlier message in delayed history");
  await expect(received).toBeDisabled();
  expect(opens).toBe(1);
  expect(writes).toEqual([]);
});

test("desktop media Blink discards late microphone permission and offers a file if the camera is blocked", async ({ page }) => {
  const { writes } = await openChat(page, true);
  await installBlinkCamera(page);
  await page.evaluate(() => { window.qaBlink.delay = true; });
  const dialog = page.locator(".dashboard-chat-blink-composer");
  const launch = async () => {
    await page.locator(".dashboard-chat-attachment-menu summary").click();
    await page.locator("[data-dashboard-chat-blink]").click();
  };
  await launch();
  await dialog.locator("[data-dashboard-chat-blink-capture]").hover();
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => !!window.qaBlink.release)).toBe(true);
  await page.mouse.up();
  await page.evaluate(() => window.qaBlink.release());
  await expect(dialog).toHaveAttribute("data-mode", "camera");
  await expect.poll(() => page.evaluate(() => window.qaBlink.tracks.find(t => t.kind === "audio")?.readyState)).toBe("ended");
  await dialog.locator("[data-dashboard-chat-blink-capture]").press("Space");
  await expect(dialog.locator("img")).toBeVisible();
  await dialog.locator("[data-dashboard-chat-blink-cancel]").click();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await launch();
  await expect(dialog).toHaveAttribute("data-mode", "fallback");
  await expect(dialog.getByRole("button", { name: "Choose file" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("desktop media devices start on demand and release on preview, retry and cancel", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { writes } = await openChat(page, true);
  await page.locator('[data-dashboard-chat-thread="team"]').first().click();
  await expect(page.locator("[data-dashboard-chat-list]")).toContainText("Team test");
  await installBlinkCamera(page);
  await page.evaluate(() => {
    const state = window.qaChatDevices = { requests: [], tracks: [] };
    const NativeRecorder = window.MediaRecorder;
    const fakeDevice = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async options => {
      state.requests.push([!!options.video, !!options.audio]);
      if (state.deny) throw new DOMException("Test permission denied", "NotAllowedError");
      if (!options.video) {
        const track = { readyState: "live", stop() { this.readyState = "ended"; } };
        state.tracks.push(track);
        return { getTracks: () => [track] };
      }
      const stream = await fakeDevice(options);
      state.tracks.push(...stream.getTracks());
      return stream;
    } });
    window.MediaRecorder = class extends EventTarget {
      static isTypeSupported(t) { return t === "audio/webm" || NativeRecorder.isTypeSupported(t); }
      constructor(stream, options) {
        super();
        if (stream instanceof MediaStream) return new NativeRecorder(stream, options);
        this.mimeType = "audio/webm";
      }
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.dispatchEvent(new BlobEvent("dataavailable", { data: new Blob(["test"], { type: this.mimeType }) }));
        this.dispatchEvent(new Event("stop"));
      }
    };
  });
  const add = page.locator(".dashboard-chat-attachment-menu summary");
  const dialog = page.locator(".dashboard-chat-blink-composer");
  await add.click();
  await page.screenshot({ path: testInfo.outputPath("team-menu.png") });
  await add.click();
  await page.locator(input).fill("Still drafting");
  expect(await page.evaluate(() => window.qaChatDevices.requests)).toEqual([]);
  for (const exit of ["Cancel", "Escape"]) {
    await add.click();
    await page.locator("[data-dashboard-chat-blink]").click();
    await expect(dialog.locator("[data-dashboard-chat-blink-capture]")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.qaChatDevices.tracks.filter(t => t.readyState === "live").length)).toBe(1);
    if (exit === "Escape") await page.keyboard.press("Escape");
    else await dialog.locator("[data-dashboard-chat-blink-cancel]").click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.qaChatDevices.tracks.every(t => t.readyState === "ended"))).toBe(true);
  }
  await expect(page.locator(input)).toHaveValue("Still drafting");
  await page.locator(input).clear();
  await page.getByRole("button", { name: "Record voice message", exact: true }).click();
  const voice = page.locator(".dashboard-chat-voice-dialog");
  await voice.getByRole("button", { name: "Stop recording" }).click();
  await expect(voice.getByRole("button", { name: "Record again" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("voice.png") });
  await page.evaluate(() => { window.qaChatDevices.deny = true; });
  await voice.getByRole("button", { name: "Record again" }).click();
  await expect(voice.getByRole("button", { name: "Add recording" })).toBeEnabled();
  await expect(voice.locator("audio")).toHaveAttribute("src", /^blob:/);
  await expect(voice.getByRole("alert")).toContainText("previous recording");
  await voice.getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => window.qaChatDevices.requests)).toEqual([[true, false], [true, false], [false, true], [false, true]]);
  expect(await page.evaluate(() => window.qaChatDevices.tracks.every(track => track.readyState === "ended"))).toBe(true);
  await expect(page.locator(input)).toHaveValue("");
  expect(writes).toEqual([]);
});
