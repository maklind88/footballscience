import { expect, test } from "@playwright/test";

async function mountHistory(page, { currentUser, routeIdp, mockClock = false } = {}) {
  await page.route("**/__idp-history-test", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp?*", routeIdp);
  await page.goto("/__idp-history-test");
  if (mockClock) await page.clock.install();
  await page.evaluate(async (user) => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("change", module.handleChange);
    module.render({
      ui: { idpWorkspace: root }, win: window, canEdit: () => true,
      currentUser: user, teamName: "North Carolina Courage",
      users: [{ id: "coach-1", name: "Test Coach", role: "coach" }],
    });
  }, currentUser);
}

for (const width of [1470, 390]) {
  test(`IDP History filters the timeline immediately and restores all categories at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    const profile = { playerId: "p1", playerName: "History Test" };
    const day = "2026-12-12";
    const at = day + "T16:00:00Z";
    const events = ["goal", "exercise"].map(kind => ({ kind, event: "archived", at, title: "Test " + kind }));
    const milestones = ["Current Focus Created", "First Evidence Added", "First Review Completed"].map((milestoneType, i) => ({
      id: "m" + i, milestoneType, occurredOn: day, title: ["Current focus created", "Observation added", "Review completed"][i],
    }));
    const writes = [];
    await mountHistory(page, {
      currentUser: { id: "coach-1", role: "coach" },
      routeIdp: route => {
        const request = route.request();
        if (request.method() !== "GET") writes.push(request.method());
        const action = new URL(request.url()).searchParams.get("action");
        const json = action === "dashboard" ? { players: [{ profile }] }
          : action === "archive" ? { ok: true, playerId: profile.playerId, items: [], events }
          : action === "player-feedback" ? { feedback: [{ id: "r1", message: "Test feedback", createdAt: at }] }
          : { profile, milestones };
        return route.fulfill({ json });
      },
    });
    await page.locator('[data-idp-player="p1"]').click();
    await page.getByRole("button", { name: "History", exact: true }).click();
    const history = page.locator(".idp-river-panel");
    const filter = history.getByRole("combobox", { name: "Filter history" });
    const cases = {
      Focuses: "Current focus created", Goals: "Goal archived", Exercises: "Exercise archived",
      Observations: "Observation added", Reviews: "Review completed", Reflections: "Player feedback",
    };
    await expect(history.getByText("6 updates")).toBeVisible();
    await expect(filter).toHaveValue("all");
    await expect(filter.locator("option")).toHaveText(["All", ...Object.keys(cases)]);
    const initialY = (await filter.boundingBox()).y;
    await filter.press("f");
    await expect(filter).toHaveValue("focus");
    for (const [label, title] of Object.entries(cases)) {
      await filter.selectOption({ label });
      await expect(filter).toBeFocused();
      await expect(filter.locator("option:checked")).toHaveText(label);
      await expect(history.locator(".idp-history-entry-head h3")).toHaveText([title]);
      expect(await history.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
      expect((await filter.boundingBox()).y).toBe(initialY);
      if (label === "Observations") await history.screenshot({ path: testInfo.outputPath("history-filter.png") });
    }
    await filter.selectOption({ label: "All" });
    await expect(history.getByText("6 updates")).toBeVisible();
    await history.locator("[data-idp-timeline-more]").click();
    await expect(history.getByRole("listitem")).toHaveCount(6);
    await filter.selectOption({ label: "Reviews" });
    await history.getByRole("button", { name: /^Archived/ }).click();
    await expect(filter).toHaveValue("all");
    await expect(history.getByText("No archived items.")).toBeVisible();
    await history.getByRole("button", { name: "Timeline" }).click();
    await expect(filter).toHaveValue("all");
    await expect(history.getByText("6 updates")).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test("IDP History keeps update dates, details and older entries readable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const profile = { playerId: "history-test", playerName: "History Test" };
  const focuses = [{ id: "focus-1", title: "Back shoulder timing", description: "Attack the blindside run after the first pressing cue." }];
  const milestones = Array.from({ length: 7 }, (_, index) => ({
    id: `update-${index}`,
    title: index === 6 ? "Current focus created" : `Development update ${index + 1}`,
    ...(index === 6 ? { focusId: "focus-1" } : {}),
    createdBy: "coach-1",
    occurredOn: `2026-11-${20 + index}`,
  }));
  await mountHistory(page, {
    routeIdp: (route) => {
      const action = new URL(route.request().url()).searchParams.get("action");
      expect(action).not.toBe("player-feedback");
      return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses, milestones } });
    },
  });
  await page.locator('[data-idp-player="history-test"]').click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.locator(".idp-river-panel");
  const items = history.getByRole("listitem");
  const showEarlier = history.locator("[data-idp-timeline-more]");
  const first = items.first();
  const date = first.locator("time");
  const title = first.getByRole("heading", { name: "Current focus created" });
  await expect(history.getByRole("heading", { name: "History", exact: true })).toBeVisible();
  await expect(history.getByText("7 updates", { exact: true })).toBeVisible();
  await expect(items).toHaveCount(5);
  await expect(date).toHaveText("26 Nov 2026");
  await expect(date).toHaveAttribute("datetime", "2026-11-26");
  await expect(first.getByText("By Test Coach")).toBeVisible();
  await expect(first.getByText("Back shoulder timing")).toBeVisible();
  await expect(first.getByText(focuses[0].description)).toBeVisible();
  expect((await title.boundingBox()).x).toBeGreaterThan((await date.boundingBox()).x);
  await expect(showEarlier).toHaveText(/Show 2 earlier updates/);
  await showEarlier.press("Enter");
  await expect(items).toHaveCount(7);
  await expect(items.last().locator("time")).toHaveText("20 Nov 2026");

  await page.setViewportSize({ width: 390, height: 800 });
  expect((await title.boundingBox()).y).toBeGreaterThan((await date.boundingBox()).y);
  expect(await history.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await showEarlier.click();
  await expect(items).toHaveCount(5);
  await expect(showEarlier).toBeFocused();
});

test("IDP History mixes saved Player App feedback into the timeline and refreshes without receipts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const profile = { playerId: "history-test", playerName: "History Test" };
  const milestones = Array.from({ length: 6 }, (_, index) => ({
    id: `update-${index}`, title: `Coach update ${index + 1}`, occurredOn: `2026-11-${21 + index}`,
  }));
  const recent = {
    id: "d87323cd-73c8-4c25-aabd-064653f81231", createdAt: "2026-11-26T02:04:00Z",
    message: `I want more 1v1 reps.\n<em>Try this next session</em> ${"timing ".repeat(45).trim()}`,
  };
  const older = {
    id: "d87323cd-73c8-4c25-aabd-064653f81232", createdAt: "2026-11-20T14:00:00Z",
    message: "Can we practise receiving on the back foot?",
  };
  const next = {
    id: "d87323cd-73c8-4c25-aabd-064653f81233", createdAt: "2026-11-27T18:00:00Z",
    message: "The new receiving cue helped.",
  };
  const writes = [];
  const feedbackReads = [];
  let entries = [recent, recent, older];
  await mountHistory(page, {
    mockClock: true,
    currentUser: { id: "coach-1", role: "coach" },
    routeIdp: (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      const action = query.get("action");
      if (request.method() !== "GET") writes.push(request.method());
      if (action === "player-feedback") {
        feedbackReads.push(query.get("playerId"));
        return route.fulfill({ json: { feedback: entries } });
      }
      if (action === "player-feedback-status") return route.fulfill({ json: { hasUnread: true } });
      const json = action === "dashboard" ? { players: [{ profile }] }
        : action === "player" ? { profile, milestones } : {};
      return route.fulfill({ json: { ...json, sync: { revision: "r1" } } });
    },
  });
  await page.locator('[data-idp-player="history-test"]').click();
  await expect(page.locator(".idp-notice.is-loading")).toHaveCount(0);
  const reflections = page.getByRole("article", { name: "Player reflections" });
  await expect(reflections.locator(".idp-player-reflection")).toHaveCount(2);
  expect(feedbackReads).toEqual([profile.playerId]);
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.locator(".idp-river-panel");
  const items = history.getByRole("listitem");
  const earlier = history.locator("[data-idp-timeline-more]");
  await expect(history.getByText("8 updates", { exact: true })).toBeVisible();
  expect(feedbackReads).toEqual([profile.playerId]);
  await expect(items.first()).toContainText("Coach update 6");
  const feedback = items.nth(1);
  await expect(feedback.getByRole("heading", { name: "Player feedback" })).toBeVisible();
  await expect(feedback).toContainText("By History Test · Player App");
  await expect(feedback.locator("time")).toHaveText("25 Nov 2026");
  await expect(feedback.locator("time")).toHaveAttribute("datetime", recent.createdAt);
  const message = feedback.locator(".idp-history-feedback-message");
  expect(await message.textContent()).toBe(recent.message);
  await expect(message.locator("em")).toHaveCount(0);
  await expect(message).toHaveCSS("white-space", "pre-wrap");
  await expect(earlier).toHaveText(/Show 3 earlier updates/);
  await earlier.press("Enter");
  await expect(items.last()).toContainText(older.message);
  expect(await history.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);

  entries = [next, recent, older];
  await page.clock.fastForward(31_000);
  await expect(history.getByText("9 updates", { exact: true })).toBeVisible();
  await expect(items.first()).toContainText(next.message);
  await expect(earlier).toBeFocused();
  await expect(items.last()).toContainText(older.message);
  expect(feedbackReads.length).toBeGreaterThanOrEqual(2);
  expect([...new Set(feedbackReads)]).toEqual([profile.playerId]);
  const filter = history.getByRole("combobox", { name: "Filter history" });
  await filter.focus();
  await filter.selectOption({ label: "Reflections" });
  await expect(items).toHaveCount(3);
  entries = [recent, older];
  await page.clock.fastForward(31_000);
  await expect(items).toHaveCount(2);
  await expect(filter).toHaveValue("reflection");
  await expect(filter).toBeFocused();
  expect(writes).toEqual([]);
});

test("IDP History keeps coaching updates and discards feedback when the selected player changes", async ({ page }) => {
  const profiles = [{ playerId: "p1", playerName: "First Player" }, { playerId: "p2", playerName: "Second Player" }];
  const firstFeedback = "This belongs only to First Player.";
  let releaseResponse;
  const delayed = new Promise((resolve) => { releaseResponse = resolve; });
  const reads = [];
  await mountHistory(page, {
    currentUser: { id: "coach-1", role: "coach" },
    routeIdp: async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const action = query.get("action");
      const playerId = query.get("playerId");
      if (action === "dashboard") return route.fulfill({ json: { players: profiles.map((profile) => ({ profile })) } });
      if (action === "player-feedback") {
        reads.push(playerId);
        if (playerId === "p2") return route.fulfill({ status: 403, json: {} });
        await delayed;
        return route.fulfill({ json: { feedback: [
          { id: "d87323cd-73c8-4c25-aabd-064653f81234", message: firstFeedback, createdAt: "2026-11-27T18:00:00Z" },
        ] } });
      }
      const profile = profiles.find((item) => item.playerId === playerId);
      return route.fulfill({ json: { profile, milestones: [{ id: "review", title: "Review completed", occurredOn: "2026-11-25" }] } });
    },
  });
  const history = page.locator(".idp-river-panel");
  const openHistory = async (playerId) => {
    await page.locator(`[data-idp-player="${playerId}"]`).click();
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(history.getByText("Review completed", { exact: true })).toBeVisible();
  };
  try {
    await openHistory("p1");
    await expect.poll(() => reads.includes("p1")).toBe(true);
    await page.getByRole("button", { name: "Squad", exact: true }).click();
    await openHistory("p2");
    await expect(history.getByRole("status")).toHaveText("Could not load player feedback.");
    releaseResponse();
    await expect(history.getByRole("listitem")).toHaveCount(1);
    await expect(history.getByText(firstFeedback)).toHaveCount(0);
  } finally {
    releaseResponse();
  }
});
