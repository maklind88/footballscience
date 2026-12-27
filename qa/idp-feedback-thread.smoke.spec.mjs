import { expect, test } from "@playwright/test";

const entry = {
  id: "00000000-0000-4000-8000-000000000001",
  message: "Could I have switched play?",
  createdAt: "2026-12-01T14:30:00Z",
  context: {
    kind: "video", available: true, title: "Denver <img>",
    clipId: "00000000-0000-4000-8000-000000000002",
    offsetMs: 14250, sharedAt: "2026-12-01T14:00:00.000Z",
  },
};

async function mount(page, entries, { width = 390, detail = {} } = {}) {
  await page.setViewportSize({ width, height: 763 });
  await page.route("**/__feedback-test", route => route.fulfill({
    contentType: "text/html", body: `<link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/platform-theme-foundation.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css">
      <link rel="stylesheet" href="/src/modules/idp/idp-profile-focus.css"><main></main>`,
  }));
  await page.route("**/api/idp?action=player-feedback&playerId=p1", route => route.fulfill({ json: { feedback: entries } }));
  await page.goto("/__feedback-test");
  await page.evaluate(async ({ entries, detail }) => {
    const { renderPlayerReflections } = await import("/src/modules/idp/idp-profile-history.mjs");
    const { handleIdpStaffPlayerFeedbackClick } = await import("/src/modules/idp/idp-staff-player-feedback.mjs");
    const { createIdpApiService } = await import("/src/modules/idp/services/idp-api-service.mjs");
    const main = document.querySelector("main");
    const runtime = {
      api: createIdpApiService(),
      context: { ui: { idpWorkspace: main }, teamName: "North Carolina Courage", currentUser: { role: "coach" } },
      store: {
        getState: () => ({ ui: { selectedPlayerId: "p1", focusModeId: "unrelated" },
          playerDetail: { profile: { playerId: "p1", playerName: "Test Spelare" }, ...detail } }),
        subscribe: () => () => {},
      },
    };
    main.innerHTML = renderPlayerReflections({ status: "ready", entries });
    main.addEventListener("click", event => handleIdpStaffPlayerFeedbackClick(event, runtime));
    // Deterministic media clock. No actual player asset or external request.
    Object.defineProperties(HTMLMediaElement.prototype, {
      src: { set() { queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata"))); } },
      duration: { get() { return 25; } },
      currentTime: {
        set(value) { this.position = value; queueMicrotask(() => this.dispatchEvent(new Event("seeked"))); },
        get() { return this.position || 0; },
      },
      play: { value() { this.dataset.playedAt = String(this.currentTime); return Promise.resolve(); } },
    });
    Object.defineProperties(HTMLVideoElement.prototype, {
      videoWidth: { get: () => 640 }, videoHeight: { get: () => 360 },
    });
    CanvasRenderingContext2D.prototype.drawImage = function(video) { this.canvas.dataset.frame = video.currentTime; };
  }, { entries, detail });
}

test("Staff opens the exact moment from a reflection and retries the same reply without losing the draft", async ({ page }) => {
  const attempts = [], plays = [];
  await mount(page, [entry, { ...entry, id: "other", context: { kind: "week", weekStart: "2026-11-30" } }]);
  await page.route("**/api/idp?action=player-feedback-video&playerId=p1", route => {
    plays.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, url: "/test.mp4", offsetMs: entry.context.offsetMs } });
  });
  await page.route("**/api/idp?action=player-feedback-reply&playerId=p1", route => {
    const request = route.request().postDataJSON();
    attempts.push(request);
    if (attempts.length === 1) return route.fulfill({ status: 503, json: {} });
    const reply = { id: request.id, message: request.message, author: "coach", createdAt: entry.createdAt };
    return route.fulfill({ json: { ok: true, entry: { ...entry, replies: [reply] } } });
  });
  await expect(page.getByText(/Week of 2026-11-30/)).toBeVisible();
  await page.getByRole("button", { name: /Denver .*00:14/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("video")).toHaveAttribute("data-played-at", "14.25");
  expect(plays).toEqual([{ id: entry.id }]);
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  const input = dialog.getByRole("textbox");
  await input.fill("Yes, watch the <em>far side</em>.");
  await dialog.getByText("Send reply").click();
  await expect(dialog.getByText(/Could not confirm/)).toBeVisible();
  await expect(input).toHaveValue("Yes, watch the <em>far side</em>.");
  await dialog.getByText("Send reply").click();
  await expect(dialog.getByText("Reply sent")).toBeVisible();
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  expect(attempts[0]).toMatchObject({ parentId: entry.id, message: "Yes, watch the <em>far side</em>." });
  await expect(dialog.locator(".idp-thread-reply p")).toHaveText(attempts[0].message);
  await expect(page.locator("em,img")).toHaveCount(0);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("video")).toHaveCount(0);
});

test("Revoked clips retain replies and never request a playback URL", async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (request.method() !== "GET") requests.push(request.method()); });
  await mount(page, [{ ...entry, context: { ...entry.context, available: false, title: undefined },
    replies: [{ id: "2", author: "player", message: "Thank you!", createdAt: entry.createdAt }] }]);
  await page.getByRole("button", { name: /Unavailable/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Thank you!")).toBeVisible();
  await expect(dialog.locator("video, .idp-thread-video")).toHaveCount(0);
  expect(requests).toEqual([]);
});

for (const width of [1470, 390]) {
  test(`Player feedback groups messages by date and keeps the right clip and draft when searching at ${width}px`, async ({ page }, info) => {
    const first = { ...entry, context: { ...entry.context, clipInstanceId: "instance" } };
    const entries = [
      first,
      { ...entry, id: "2", message: "I had more space out wide.", context: { kind: "goal", available: true, title: "Beat my defender" },
        replies: [{ id: "answer", message: "Yes, especially on the left.", author: "coach", createdAt: entry.createdAt }] },
      { ...entry, id: "3", message: "Can we look at this again?", createdAt: "2026-11-28T22:00:00Z",
        context: { ...entry.context, available: false, title: undefined } },
      { ...entry, id: "4", message: "I want to take on my opponent earlier.", createdAt: "2026-11-28T16:40:00Z",
        context: { kind: "week", weekStart: "2026-11-23" } },
    ];
    const videos = [];
    await page.route("**/api/idp?action=player-feedback-video&*", route => {
      videos.push(route.request().postDataJSON().id);
      return route.fulfill({ json: { url: "/test.webm", offsetMs: first.context.offsetMs } });
    });
    await mount(page, entries, { width, detail: {
      focuses: [{ id: "f", title: "Dribble 1v1", status: "Active" },
        { id: "unrelated", title: "Receiving", status: "Active", focusLevel: "secondary" }],
      clipBank: [{ id: "clip", clipInstanceId: "instance", linkedFocusId: "f", matchTitle: "NCC - Denver",
        eventType: "match", startMs: 366000 }],
    } });
    const trigger = page.getByRole("button", { name: "Player feedback" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Player feedback" });
    const search = dialog.getByRole("searchbox");
    const rows = dialog.getByRole("listitem");
    await expect(rows).toHaveCount(4);
    const firstDay = dialog.getByText("1 Dec 2026", { exact: true }).filter({ visible: true });
    await expect(firstDay).toHaveCount(1);
    await expect(dialog.getByText("Dribble 1v1")).toHaveCount(1);
    await expect(dialog).not.toContainText("Receiving");
    await expect(dialog.getByText(first.message)).toHaveCSS("text-transform", "none");
    const play = dialog.getByRole("button", { name: "NCC - Denver · 6:06 · 00:14", exact: true });
    await expect(play.locator("canvas")).toHaveAttribute("data-frame", "14.25");
    await expect(dialog.locator("video")).toHaveCount(0);
    expect(videos).toEqual([first.id]);
    await dialog.screenshot({ path: info.outputPath("feedback.png") });
    await play.click();
    await expect(dialog.locator("video")).toHaveAttribute("data-played-at", "14.25");
    await rows.first().getByText("Reply", { exact: true }).click();
    const draft = dialog.getByRole("textbox");
    await draft.fill("Try switching earlier.");
    await search.fill("especially");
    await expect(rows).toHaveCount(1);
    await expect(firstDay).toHaveCount(1);
    await expect(dialog.locator("video")).toHaveCount(0);
    await search.fill("No such clip");
    await expect(dialog.getByRole("status")).toHaveText("No matching feedback.");
    await search.fill("denver");
    await expect(rows).toHaveCount(1);
    await expect(draft).toHaveValue("Try switching earlier.");
    await page.evaluate(() => document.body.classList.add("is-dark-mode"));
    await dialog.screenshot({ path: info.outputPath("feedback-reply-dark.png") });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await search.clear();
    await expect(rows).toHaveCount(4);
    expect(videos).toEqual([first.id, first.id]);
    expect(await dialog.locator("ul").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}
