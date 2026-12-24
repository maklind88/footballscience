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

async function mount(page, entries) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/__feedback-test", route => route.fulfill({
    contentType: "text/html", body: '<link rel="stylesheet" href="/src/modules/idp/idp-player-sharing.css"><main></main>',
  }));
  await page.route("**/api/idp?action=player-feedback&playerId=p1", route => route.fulfill({ json: { feedback: entries } }));
  await page.goto("/__feedback-test");
  await page.evaluate(async entries => {
    const { renderPlayerReflections } = await import("/src/modules/idp/idp-profile-history.mjs");
    const { handleIdpStaffPlayerFeedbackClick } = await import("/src/modules/idp/idp-staff-player-feedback.mjs");
    const { createIdpApiService } = await import("/src/modules/idp/services/idp-api-service.mjs");
    const main = document.querySelector("main");
    const runtime = {
      api: createIdpApiService(),
      context: { ui: { idpWorkspace: main }, teamName: "North Carolina Courage", currentUser: { role: "coach" } },
      store: {
        getState: () => ({ ui: { selectedPlayerId: "p1" }, playerDetail: { profile: { playerId: "p1" } } }),
        subscribe: () => () => {},
      },
    };
    main.innerHTML = renderPlayerReflections({ status: "ready", entries });
    main.addEventListener("click", event => handleIdpStaffPlayerFeedbackClick(event, runtime));
    // Deterministic media clock. No actual player asset or external request.
    Object.defineProperties(HTMLMediaElement.prototype, {
      src: { set() { queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata"))); } },
      duration: { get() { return 25; } },
      play: { value() { this.dataset.playedAt = String(this.currentTime); return Promise.resolve(); } },
    });
  }, entries);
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
