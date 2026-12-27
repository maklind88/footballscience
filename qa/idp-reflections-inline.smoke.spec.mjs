import { expect, test } from "@playwright/test";

const reflection = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-24T16:00:00Z", message: "Could I have turned here?",
  context: {
    kind: "video", available: true, title: "Training", offsetMs: 4125,
    clipId: "00000000-0000-4000-8000-000000000002", sharedAt: "2026-12-24T12:00:00.000Z",
  },
};

async function mount(page) {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.route("**/__inline-reflections", route => route.fulfill({
    contentType: "text/html", body: `<link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css">
      <link rel="stylesheet" href="/src/modules/idp/idp-profile-focus.css">
      <main class="idp-player-profile"><section class="idp-workflow-board"></section></main>`,
  }));
  await page.goto("/__inline-reflections");
  await page.evaluate(async entry => {
    const { renderPlayerReflections } = await import("/src/modules/idp/idp-profile-history.mjs");
    const { syncStaffPlayerFeedbackStatus } = await import("/src/modules/idp/idp-staff-player-feedback.mjs");
    const { idpShareStatusScope } = await import("/src/modules/idp/idp-player-share-status.mjs");
    const { createIdpApiService } = await import("/src/modules/idp/services/idp-api-service.mjs");
    // Simulate a decoded frame, with no remote assets or timers from media playback.
    window.framesDrawn = [];
    Object.defineProperties(HTMLMediaElement.prototype, {
      src: { set() { queueMicrotask(() => this.onloadedmetadata()); } },
      duration: { get: () => 15 },
      currentTime: {
        set(time) { this.seek = time; queueMicrotask(() => this.onseeked()); },
        get() { return this.seek; },
      },
    });
    Object.defineProperties(HTMLVideoElement.prototype, {
      videoWidth: { get: () => 1920 }, videoHeight: { get: () => 1080 },
    });
    CanvasRenderingContext2D.prototype.drawImage = function(video) {
      window.framesDrawn.push([video.currentTime, video.paused]);
    };
    const root = document.querySelector("section");
    let playerId = "p1";
    const runtime = {
      api: createIdpApiService(),
      context: { ui: { idpWorkspace: root }, teamName: "North Carolina Courage", currentUser: { role: "coach" }, canEdit: () => true },
      store: { getState: () => ({ ui: { selectedPlayerId: playerId }, playerDetail: { profile: { playerId } } }) },
      paint() {
        root.innerHTML = renderPlayerReflections(runtime.playerFeedback, {
          focusLabel: () => "First touch", clipLabel: () => "Training · 06:00",
        });
        void syncStaffPlayerFeedbackStatus(runtime);
      },
    };
    window.paintPlayer = (id, authorise = true, filtered = false) => {
      playerId = id;
      const available = { ...entry, context: { ...entry.context, available: authorise } };
      runtime.playerFeedback = {
        scope: idpShareStatusScope(runtime), status: "ready",
        entries: [available, { ...entry, id: "other", context: { ...entry.context, available: false } }],
      };
      if (filtered) {
        root.innerHTML = renderPlayerReflections({ ...runtime.playerFeedback, entries: [] }, { scoped: true });
        void syncStaffPlayerFeedbackStatus(runtime);
      } else runtime.paint();
    };
    window.paintPlayer("p1");
  }, reflection);
}

test("Only authorized visible posters seek to the player’s moment, without playback or receipts", async ({ page }) => {
  const video = [], receipts = [];
  await page.route("**/api/idp?action=player-feedback-status&*", route => {
    if (route.request().method() !== "GET") receipts.push(route.request().postDataJSON());
    return route.fulfill({ json: { hasUnread: true } });
  });
  await page.route("**/api/idp?action=player-feedback-video&*", route => {
    video.push(route.request().postDataJSON());
    return route.fulfill({ json: { url: "/test.webm", offsetMs: 4125 } });
  });
  await mount(page);
  await expect(page.getByRole("button", { name: "Training · 06:00 · 00:04" }).locator("canvas")).toBeVisible();
  expect(await page.evaluate(() => window.framesDrawn)).toEqual([[4.125, true]]);
  await page.evaluate(() => window.paintPlayer("p1"));
  await expect(page.locator(".idp-reflection-poster canvas")).toHaveCount(1);
  await page.evaluate(() => window.paintPlayer("p1", false));
  await expect(page.locator(".idp-reflection-poster")).toHaveCount(0);
  expect(video).toEqual([{ id: reflection.id }]);
  expect(receipts).toEqual([]);
});

test("Inline reply keeps a draft and retry ID across repaint, sends to its parent and clears on player switch", async ({ page }) => {
  const attempts = [];
  await page.route("**/api/idp?action=player-feedback-status&*", route => route.fulfill({ json: { hasUnread: false } }));
  await page.route("**/api/idp?action=player-feedback-video&*", route => route.fulfill({ status: 403, json: {} }));
  await page.route("**/api/idp?action=player-feedback-reply&playerId=p1", route => {
    const request = route.request().postDataJSON();
    attempts.push(request);
    if (attempts.length === 1) return route.fulfill({ status: 503, json: {} });
    const reply = { id: request.id, message: request.message, author: "coach", createdAt: reflection.createdAt };
    return route.fulfill({ json: { entry: { ...reflection, replies: [reply] } } });
  });
  await mount(page);
  const card = page.locator(".idp-player-reflection").first();
  const input = card.getByRole("textbox");
  await card.getByText("Reply", { exact: true }).click();
  await expect(input).toBeFocused();
  await input.fill("Try looking up <earlier>.");
  await card.getByText("Send reply").click();
  await expect(card).toContainText("Could not confirm");
  await page.evaluate(() => window.paintPlayer("p1", true, true));
  await expect(page.getByText("No reflections linked to this focus.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.evaluate(() => window.paintPlayer("p1"));
  await expect(input).toHaveValue("Try looking up <earlier>.");
  expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await card.getByText("Send reply").click();
  await expect(card).toContainText("Reply sent");
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0]).toMatchObject({ parentId: reflection.id, message: "Try looking up <earlier>." });
  await card.getByText("Reply", { exact: true }).click();
  await expect(card.locator(".idp-thread-reply p")).toHaveText(attempts[0].message);
  await input.fill("Private draft");
  await page.evaluate(() => window.paintPlayer("p2"));
  await expect(input).toHaveCount(0);
  await card.getByText("Reply", { exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(card.locator(".idp-thread-reply")).toHaveCount(0);
});
