import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const date = "2027-01-03";
const tomorrow = "2027-01-04";
const mediaOrigin = "https://testproject.supabase.co";
const shell = page => page.locator("[data-presentation-mode-shell]");
const slide = page => page.locator(".presentation-stage > .presentation-slide");
const image = page => slide(page).locator("img.presentation-local-media-object");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const deck = (page, day = date) => page.evaluate(day => window.controller.getDeckForDate(day, "technical"), day);
const mediaId = () => "shared-v1-" + randomUUID();

function server() {
  return {
    deck: { overviewHidden: true, infoSlides: [{ id: "kickoff", title: "Blank", layout: "blank", canvasOnly: true }] },
    files: new Map(), requests: [], downloads: [], revoked: false, failVerification: false,
  };
}

function grant(state, userId) {
  const version = state.revoked ? "revision-2" : "revision-1";
  if (state.revoked) return { mode: "blocked", version };
  return { mode: userId, version, userId };
}

// The mock storage service requires the bytes uploaded via PUT. No file can be
// read by the second browser unless the editor uploaded and verified it first.
async function storage(route, state) {
  const request = route.request();
  const { pathname, searchParams } = new URL(request.url());
  const [day, id] = pathname.split("/").slice(-2);
  const record = state.files.get(id);
  const headers = {
    "access-control-allow-origin": "*", "access-control-allow-methods": "GET, PUT, OPTIONS",
    "access-control-allow-headers": "content-type, x-upsert, cache-control",
  };
  if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
  if (!record || record.day !== day || searchParams.get("token") !== record.token || request.headers().authorization)
    return route.fulfill({ status: 403, headers });
  if (request.method() === "PUT" && pathname.includes("/upload/sign/")) {
    const bytes = request.postDataBuffer();
    if (request.headers()["x-upsert"] !== "false" || request.headers()["content-type"] !== record.mime ||
      bytes?.length !== record.size || record.bytes) return route.fulfill({ status: 400, headers });
    record.bytes = bytes;
    return route.fulfill({ json: {}, headers });
  }
  if (request.method() !== "GET" || !record.verified) return route.fulfill({ status: 403, headers });
  state.downloads.push(id);
  return route.fulfill({ headers, contentType: record.mime, body: record.bytes });
}

async function appState(route, state, userId) {
  const request = route.request();
  const params = new URL(request.url()).searchParams;
  const action = params.get("presentationMedia");
  const day = params.get("date");
  const reply = (patch, status = 200) => route.fulfill({ status, json: { ok: status === 200, ...patch } });
  const fail = () => reply({}, 403);
  if (request.headers().authorization !== "Bearer test-" + userId ||
      params.get("meetingType") !== "technical" || ![date, tomorrow].includes(day)) return fail();
  const access = day === date ? grant(state, userId) : { mode: "open", version: "" };
  if (params.has("presentationGate")) {
    const deck = access.mode === "viewer" ? { ...state.deck, access } : undefined;
    return reply({ ...access, deck, revision: 1, userId });
  }
  state.requests.push({ action, userId, day });
  if (access.mode === "blocked" || (access.mode === "viewer" && action !== "read")) return fail();
  const signed = (action, id, token) => mediaOrigin + "/storage/v1/object/" + action +
    "/footballscience-presentation-media/org/team/technical/" + day + "/" + id + "?token=" + token;
  if (action === "read" && request.method() === "GET") {
    const id = params.get("mediaId");
    const file = state.files.get(id);
    if (!file?.verified || file.day !== day) return fail();
    return reply({ url: signed("sign", id, file.token), kind: file.kind, expiresIn: 120 });
  }
  if (request.method() !== "POST") return fail();
  const body = request.postDataJSON();
  if (action === "upload") {
    const id = mediaId();
    const token = randomUUID();
    state.files.set(id, { ...body, day, token });
    return reply({ mediaId: id, url: signed("upload/sign", id, token) });
  }
  const file = state.files.get(body.mediaId);
  if (!file || file.day !== day) return fail();
  if (action === "verify" && file.bytes && body.kind === file.kind && body.mime === file.mime && body.size === file.size) {
    if (state.holdVerification) await state.holdVerification;
    if (state.failVerification) return reply({ reason: "Not verified" }, 503);
    file.verified = true;
    return reply({});
  }
  if (action === "copy" && file.verified && body.targetDate === tomorrow) {
    const id = mediaId();
    state.files.set(id, { ...file, day: tomorrow, token: randomUUID() });
    return reply({ mediaId: id });
  }
  return fail();
}

async function open(page, state, userId = "editor", legacy = false) {
  // These isolated pages run the actual static modules. Never contact a real
  // auth, app-state or storage service, including from the second context.
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.origin === new URL(page.url()).origin &&
        /\.(?:mjs|js|css|png|svg|woff2?)$/.test(url.pathname)) return route.continue();
    return route.abort();
  });
  await page.route("**/shared-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.route("**/api/app-state**", route => appState(route, state, userId));
  await page.route(mediaOrigin + "/**", route => storage(route, state));
  await page.goto("/shared-harness");
  const access = grant(state, userId);
  const projection = legacy ? state.deck : userId === "editor" ? { ...state.deck, access } : { access };
  await page.evaluate(async ({ date, mediaOrigin, userId, projection, legacy }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const user = { id: userId, role: "coach", teamId: "team" };
    localStorage.setItem(key, JSON.stringify({ meetingDecks: { technical: { [date]: projection } } }));
    window.showOpenFilePicker = undefined;
    const bridge = { getReadScope: () => user.id, getStatus: () => ({ metadata: { [key]: { revision: 1 } } }) };
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => user.id,
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      accessServices: legacy ? null : {
        mediaOrigin, getUser: () => user,
        canManage: () => false, getTeamId: () => user.teamId, getToken: async () => "test-" + userId,
        bridge: () => bridge, pending: () => Boolean(window.pendingSync), flush: async () => {},
      },
    });
    window.controller.bindInteractions();
    window.controller.open(date, "technical");
  }, { date, mediaOrigin, userId, projection, legacy });
  if (userId === "editor") await button(page, "Go to Blank").click();
}

async function paste(page) {
  await slide(page).click();
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 180;
    canvas.getContext("2d").fillRect(0, 0, 360, 180);
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([png], "kickoff.png", { type: "image/png" }));
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
}

async function insertVideo(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    for (let i = 0; i < 6; i++) {
      canvas.getContext("2d").fillRect(i * 30, 10, 20, 20);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach(track => track.stop());
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  });
  await page.locator("[data-presentation-insert-menu] > summary").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator('[data-presentation-add-media="video"]').click();
  await (await chooser).setFiles({ name: "kickoff.webm", mimeType: "video/webm", buffer: Buffer.from(bytes) });
}

test("A separate viewer computer sees the pasted image and plays the inserted clip until access is withdrawn", async ({ page, browser, baseURL }) => {
  const state = server();
  await open(page, state);
  await paste(page);
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  await button(page, "Undo").click();
  await expect(image(page)).toHaveCount(0);
  await button(page, "Redo").click();
  await expect(image(page)).toHaveJSProperty("naturalHeight", 180);
  await insertVideo(page);
  await expect(slide(page).locator("video")).toHaveJSProperty("videoWidth", 320);
  state.deck = await deck(page);
  const ids = state.deck.textBoxes.kickoff.map(box => box.mediaId);
  expect(ids).toHaveLength(2);
  expect(ids.every(id => id?.startsWith("shared-v1-") && state.files.get(id)?.verified)).toBe(true);
  expect(JSON.stringify(state.deck)).not.toMatch(/blob:|data:image|data:video|supabase\.co|\?token=|Bearer test-/);
  expect(state.requests.filter(r => r.action === "upload")).toHaveLength(2);

  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    await open(viewer, state, "viewer");
    await expect(shell(viewer)).toHaveClass(/is-presenting/);
    await viewer.keyboard.press("ArrowRight");
    await expect(image(viewer)).toHaveJSProperty("naturalWidth", 360);
    await expect(image(viewer)).toHaveAttribute("src", /^blob:/);
    const video = slide(viewer).locator("video");
    await expect(video).toHaveJSProperty("videoWidth", 320);
    await expect(video).toHaveAttribute("src", /^blob:/);
    const localLinks = await slide(viewer).locator(".presentation-local-media-object").evaluateAll(nodes => nodes.map(node => node.src));
    const readable = () => viewer.evaluate(links => Promise.all(links.map(link =>
      fetch(link).then(response => response.ok, () => false))), localLinks);
    expect(await readable()).toEqual([true, true]);
    await video.evaluate(node => node.play());
    await expect.poll(() => video.evaluate(node => node.currentTime)).toBeGreaterThan(0);
    expect(state.downloads).toEqual(expect.arrayContaining(ids));
    expect(state.requests.filter(r => r.userId === "viewer").map(r => r.action)).toEqual(["read", "read"]);
    expect(await viewer.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain("shared-v1-");
    await expect(viewer.locator("[data-presentation-add-text-box]")).toHaveCount(0);
    state.revoked = true;
    await viewer.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(shell(viewer)).not.toBeVisible();
    expect(await readable()).toEqual([false, false]);
    const before = state.requests.length;
    await viewer.evaluate(day => window.controller.open(day, "technical"), date);
    await expect(viewer.locator(".dashboard-meeting-loading [role=alert]").last()).toContainText("private");
    await expect(shell(viewer)).not.toBeVisible();
    expect(state.requests).toHaveLength(before);
  } finally { await context.close(); }
});

test("An unverified upload cannot masquerade as a shared image, and retry inserts once", async ({ page }) => {
  const state = server();
  state.failVerification = true;
  await open(page, state);
  await paste(page);
  const dialog = page.getByRole("dialog", { name: "Insert image" });
  await expect(dialog.getByRole("alert")).not.toBeEmpty();
  await expect(image(page)).toHaveCount(0);
  expect((await deck(page)).textBoxes).toEqual({});
  state.failVerification = false;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  const { textBoxes } = await deck(page);
  expect(textBoxes.kickoff).toHaveLength(1);
  expect(state.files.get(textBoxes.kickoff[0].mediaId)?.verified).toBe(true);
});

test("Retry after a pending central save neither uploads the file twice nor duplicates its reference", async ({ page }) => {
  const state = server();
  await open(page, state);
  await page.evaluate(() => { window.pendingSync = true; });
  await paste(page);
  const dialog = page.getByRole("dialog", { name: "Insert image" });
  await expect(dialog.getByRole("alert")).toContainText(/sync/i);
  await expect(dialog.getByRole("status")).toContainText(/not been confirmed/i);
  const before = (await deck(page)).textBoxes.kickoff;
  expect(before).toHaveLength(1);
  await page.evaluate(() => { window.pendingSync = false; });
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog).not.toBeVisible();
  expect((await deck(page)).textBoxes.kickoff).toEqual(before);
  expect(state.requests.filter(r => r.action === "upload")).toHaveLength(1);
});

test("Replacing an Image layout keeps the saved file if verification fails", async ({ page }) => {
  const state = server();
  state.deck.infoSlides.push({ id: "photo", title: "Photo", layout: "media", mediaKind: "image" });
  await open(page, state);
  await page.locator('[data-presentation-slide-tab][data-slide-key="photo"]').click();
  const source = slide(page).locator(".presentation-info-media-object");
  const pick = async width => {
    const bytes = await page.evaluate(async width => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      const png = await new Promise(resolve => canvas.toBlob(resolve));
      return [...new Uint8Array(await png.arrayBuffer())];
    }, width);
    await slide(page).locator(".presentation-info-media-panel").hover();
    const chooser = page.waitForEvent("filechooser");
    await slide(page).locator('[data-presentation-info-media-pick="image"]').click();
    await (await chooser).setFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(bytes) });
  };
  await pick(320);
  await expect(source).toHaveJSProperty("naturalWidth", 320);
  const saved = (await deck(page)).infoSlides.find(slide => slide.id === "photo");
  expect(state.files.get(saved.mediaId)?.verified).toBe(true);
  expect(saved.mediaLocal).toBe(false);
  state.failVerification = true;
  await pick(640);
  const dialog = page.getByRole("dialog", { name: "Insert image" });
  await expect(dialog.getByRole("alert")).not.toBeEmpty();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect((await deck(page)).infoSlides.find(slide => slide.id === "photo")).toEqual(saved);
  await expect(source).toHaveJSProperty("naturalWidth", 320);
});

async function legacyImage(page) {
  const state = server();
  await open(page, state, "editor", true);
  await paste(page);
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  state.deck = await deck(page);
  return state;
}

test("Opening an editable meeting shares original image and video once, including duplicate references and slide layouts", async ({ page }) => {
  const state = await legacyImage(page);
  await insertVideo(page);
  await expect(slide(page).locator("video")).toHaveJSProperty("videoWidth", 320);
  state.deck = await deck(page);
  const [photo, clip] = state.deck.textBoxes.kickoff;
  state.deck.infoSlides.push({ ...photo, id: "photo", title: "Photo", layout: "media", mediaKind: "image" });
  await open(page, state);
  await expect.poll(() => state.files.size).toBe(2);
  await expect.poll(async () => (await deck(page)).textBoxes.kickoff[1].mediaId).toMatch(/^shared-v1-/);
  state.deck = await deck(page);
  const [shared, video] = state.deck.textBoxes.kickoff;
  expect(shared.mediaId).toEqual(state.deck.infoSlides.find(item => item.id === "photo").mediaId);
  expect(state.files.get(shared.mediaId)?.verified).toBe(true);
  expect(state.files.get(video.mediaId)?.verified).toBe(true);
  expect(state.requests.filter(r => r.action === "upload").map(r => r.day)).toEqual([date, date]);
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(page.locator("[data-presentation-share-media]")).toHaveCount(0);
  expect(await page.evaluate(async ids => {
    const { createPresentationLocalMediaStore } = await import("/src/modules/presentation-mode/presentation-local-media-store.mjs");
    const store = createPresentationLocalMediaStore();
    return Promise.all(ids.map(async id => (await store.resolve(id)).status));
  }, [photo.mediaId, clip.mediaId])).toEqual(["ready", "ready"]);
  await open(page, state);
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  await expect(slide(page).locator("video")).toHaveJSProperty("videoWidth", 320);
  expect(state.files.size).toBe(2);
});

test("Viewers, missing or changed files and detached slide objects never start an automatic upload", async ({ page }) => {
  const state = await legacyImage(page);
  await open(page, state, "viewer");
  await expect(shell(page)).toHaveClass(/is-presenting/);
  await page.keyboard.press("ArrowRight");
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  expect(state.requests).toEqual([]);
  const [photo] = state.deck.textBoxes.kickoff;
  state.deck.textBoxes.kickoff = [{ ...photo, mediaSize: photo.mediaSize + 1 },
    { ...photo, id: "missing", mediaId: "image-media-" + randomUUID() }];
  await open(page, state);
  await expect(page.locator(".presentation-local-media-relink")).toBeVisible();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await page.locator("[data-presentation-share-media]").click();
  await expect(page.getByRole("dialog", { name: "Share local files" })).toContainText("0 of 2 available");
  expect(state.requests).toEqual([]);
  state.deck.textBoxes = { removed: [photo] };
  await open(page, state);
  await expect(image(page)).toHaveCount(0);
  expect(state.requests).toEqual([]);
});

for (const reason of ["close", "replace", "revocation", "date change"]) {
  test(`A slow automatic upload cannot overwrite a meeting after ${reason}`, async ({ page }) => {
    const state = await legacyImage(page);
    let finish;
    state.holdVerification = new Promise(resolve => { finish = resolve; });
    await open(page, state);
    await expect.poll(() => state.requests.some(r => r.action === "verify")).toBe(true);
    if (reason === "revocation") state.revoked = true;
    await page.evaluate(({ reason, date, tomorrow }) => {
      if (reason === "close") return window.controller.close();
      if (reason === "revocation") return window.dispatchEvent(new Event("focus"));
      if (reason === "date change") return window.controller.open(tomorrow, "technical");
      window.controller.writeDeckForDate(date, deck => ({
        ...deck, textBoxes: { kickoff: [{ ...deck.textBoxes.kickoff[0], mediaId: "replacement" }] },
      }));
    }, { reason, date, tomorrow });
    if (reason === "close" || reason === "revocation") await expect(shell(page)).not.toBeVisible();
    if (reason === "date change") await expect(page.locator("[data-presentation-date-input]")).toHaveValue(tomorrow);
    finish();
    await expect.poll(() => [...state.files.values()][0]?.verified).toBe(true);
    if (reason === "replace") await expect(page.locator("[data-presentation-media-status]")).toContainText("still local");
    const box = (await deck(page)).textBoxes.kickoff[0];
    expect(box.mediaId).toBe(reason === "replace" ? "replacement" : state.deck.textBoxes.kickoff[0].mediaId);
    expect((await deck(page, tomorrow)).textBoxes).toEqual({});
  });
}

test("Background sync preserves the selected word, keeps the upload through Undo and reports waiting for sync", async ({ page }) => {
  const state = await legacyImage(page);
  let finish;
  state.holdVerification = new Promise(resolve => { finish = resolve; });
  await open(page, state);
  await expect.poll(() => state.requests.some(r => r.action === "verify")).toBe(true);
  await button(page, "Add text box").click();
  const box = page.getByRole("textbox", { name: "Text box", exact: true });
  await box.fill("Keep my focus");
  await box.evaluate(el => {
    window.pendingSync = true;
    getSelection().setBaseAndExtent(el.firstChild, 5, el.firstChild, 7);
  });
  finish();
  await expect(page.locator("[data-presentation-media-status]")).toContainText("Waiting");
  await expect(box).toBeFocused();
  expect(await page.evaluate(() => getSelection().toString())).toBe("my");
  const id = (await deck(page)).textBoxes.kickoff[0].mediaId;
  expect(id).toMatch(/^shared-v1-/);
  await page.evaluate(() => { window.pendingSync = false; });
  await box.blur();
  await button(page, "Undo").click();
  expect((await deck(page)).textBoxes.kickoff[0].mediaId).toBe(id);
});

test("A failed automatic transfer leaves the original usable for manual retry and cross-date copy", async ({ page }) => {
  const state = await legacyImage(page);
  const before = state.deck.textBoxes.kickoff[0];
  expect(before.mediaLocal).toBe(true);
  state.failVerification = true;
  await open(page, state);
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  await expect(page.locator("[data-presentation-media-status]")).toContainText("still local");
  expect((await deck(page)).textBoxes.kickoff[0].mediaId).toBe(before.mediaId);
  state.failVerification = false;
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await page.locator("[data-presentation-send-date]").fill(tomorrow);
  await page.locator("[data-presentation-send-slide]").click();
  await expect(page.locator("[data-presentation-slide-action-error]")).toContainText("Share local files");
  await page.locator("[data-presentation-share-media]").click();
  const panel = page.getByRole("dialog", { name: "Share local files" });
  const select = panel.getByRole("checkbox", { name: /kickoff.png/ });
  await expect(select).not.toBeChecked();
  expect(state.requests.filter(request => request.action === "upload")).toHaveLength(1);
  await select.check();
  await panel.locator("[data-share-selected]").click();
  await expect(panel).toContainText("Added");
  await panel.getByRole("button", { name: "Done" }).click();
  const shared = (await deck(page)).textBoxes.kickoff[0];
  expect(shared.mediaId).toMatch(/^shared-v1-/);
  expect(shared.id).toBe(before.id);
  expect(shared.mediaLocal).toBeFalsy();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await page.locator("[data-presentation-send-date]").fill(tomorrow);
  await page.locator("[data-presentation-send-slide]").click();
  await expect(page.locator("[data-presentation-date-input]")).toHaveValue(tomorrow);
  await expect(image(page)).toHaveJSProperty("naturalWidth", 360);
  const [copy] = Object.values((await deck(page, tomorrow)).textBoxes).flat();
  expect(copy.mediaId).not.toBe(shared.mediaId);
  expect(state.files.get(copy.mediaId)?.day).toBe(tomorrow);
  expect((await deck(page)).textBoxes.kickoff[0].mediaId).toBe(shared.mediaId);
});
