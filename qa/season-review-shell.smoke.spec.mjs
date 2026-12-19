import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const playerId = "qa-review-player";
const focusId = "498c9110-6b3f-4d11-8f84-273c02f77319";
const teamId = "e1a8143f-f35d-4691-9521-f835223af35a";
const privateText = "A private note for the fixture.";
const link = { playerId, focusId };
const focusSelector = '[data-idp-select-focus="' + focusId + '"]';

async function fixture(page, { owner = true, workspace = "schedule", original = false } = {}) {
  const { server } = await installSdpAppFixture(page, { canPreviewWorkspaces: owner });
  const actorId = server.actor.id;
  const review = {
    ok: true, actorId, teamId, clubId: "qa-club", actorName: "QA Coach", teamName: "QA Team",
    clubName: "QA Club", version: 1, document: null, followUps: [], idpEnabled: true,
    seasons: [
      { id: "qa-season", label: "QA season", startsOn: "2026-01-01", endsOn: "2026-12-31" },
      { id: "qa-next", label: "Next season", startsOn: "2027-01-01", endsOn: "2027-12-31" },
    ],
    reflections: [{ id: "qa-note", seasonId: "qa-season", text: privateText, date: "2026-01-02", idp: link }],
  };
  if (original) {
    review.importSeasonId = "qa-season";
    review.document = { seasonId: "qa-season", createdAt: "2026-12-31", text: [
      "# Del B – A year of coaching 2026", "## 1. Set pieces", "### 1.1 Defending corners",
      ...Array.from({ length: 70 }, (_, i) => "Exercise " + i + ": defend a corner and recover into shape.\n"),
      "## 2. Checklist", ...Array.from({ length: 22 }, (_, i) => "- [ ] Review routine " + (i + 1) + ". Se 1.1."),
    ].join("\n") };
  }
  await page.addInitScript(({ actorId, teamId }) => {
    localStorage.setItem("football-home-season-v1:" + JSON.stringify([actorId, teamId]), "qa-season");
  }, { actorId, teamId });
  const calls = { resolve: [], idpWrites: [], opens: 0, allow: true, available: true };
  await page.route("**/api/team-seasons", route => route.fulfill({
    json: { ok: true, team: { id: teamId, name: review.teamName }, seasons: review.seasons },
  }));
  await page.route("**/api/season-review**", route => {
    const request = route.request();
    expect(request.headers().authorization).toMatch(/^Bearer .+/);
    if (request.method() === "GET") {
      calls.opens++;
      return route.fulfill({ json: review });
    }
    calls.resolve.push(request.postDataJSON());
    return route.fulfill({ status: calls.allow ? 200 : 403, json: { ok: calls.allow } });
  });
  const profile = { playerId, playerName: "QA Forward", status: "active", position: "CF" };
  const main = { id: "main", playerId, status: "Active", title: "QA main" };
  const extra = { id: focusId, playerId, status: "Active", title: "QA second", focusLevel: "secondary" };
  await page.route("**/api/idp**", route => {
    if (route.request().method() !== "GET") calls.idpWrites.push(route.request().method());
    const action = new URL(route.request().url()).searchParams.get("action");
    if (action === "dashboard") return route.fulfill({ json: { players: [{ profile, focus: main }] } });
    return route.fulfill({ json: { profile, focuses: calls.available ? [main, extra] : [main] } });
  });
  await page.goto("/?workspace=" + workspace);
  await waitForStorageHealthApp(page);
  return { root: page.locator("#seasonReviewWorkspace"), calls, actorId };
}

test("Season Review follows the club admin selection without duplicate controls", async ({ page }) => {
  const { root } = await fixture(page, { workspace: "admin" });
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  const picker = page.locator('#adminWorkspace [data-admin-panel="clubs"] #homeSeasonPicker');
  await expect(picker.locator("[data-home-season-current]")).toHaveText("QA season");
  await picker.locator("summary").click();
  await picker.getByRole("button", { name: /Next season/ }).click();
  await page.locator(".platform-nav-more-trigger").click();
  await page.locator('.platform-nav-more [data-open-workspace="season-review"]').click();
  await expect(root.locator(".sr-heading")).toContainText("QA Team · 1 Jan 2027 – 31 Dec 2027");
  await expect(root.locator(".sr-heading")).toContainText("Only you");
  await expect(root.locator(".sr-heading :is(select, button)")).toHaveCount(0);
  await expect(root.locator('[aria-current="page"]')).toHaveText("Overview");
  await expect(root).not.toContainText("Season Summary");
  await expect(root).toContainText("From last season");
  await expect(root).not.toContainText("Part B");
  await expect(root).not.toContainText(privateText);
  await expect(root.getByRole("button", { name: "Open QA season" })).toBeVisible();
  await expect(root.locator(".season-review [type=file]")).toHaveCount(0);
});

test("Season Review shares the club header and keeps notifications and chat on the right", async ({ page }, info) => {
  const { root, calls } = await fixture(page, { workspace: "season-review" });
  const card = root.locator(".workspace-top-card");
  const bell = card.locator("#homeNotifications");
  const chat = card.locator("#platformChatDock");
  await expect(root.locator("h1")).toHaveText("Season Review");
  await expect(card.locator(".workspace-top-card__club")).not.toBeEmpty();
  await expect.poll(() => card.locator("[data-workspace-club-mark] img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  const tools = await card.locator(".platform-masthead").elementHandle();
  for (const width of [1180, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await root.getByRole("button", { name: "Follow-up", exact: true }).click();
    await expect(page.locator("#hubShell .platform-masthead")).toHaveCount(1);
    expect(await card.evaluate((el, tools) => tools.parentElement === el, tools)).toBe(true);
    await expect(bell).toBeInViewport({ ratio: 1 });
    await expect(chat).toBeInViewport({ ratio: 1 });
    await expect(root.locator(".season-review .platform-masthead")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("header-" + width + ".png") });
    const box = await card.boundingBox();
    const alerts = await bell.boundingBox();
    const messages = await chat.boundingBox();
    expect(messages.x).toBeGreaterThanOrEqual(alerts.x + alerts.width);
    expect(Math.abs(box.x + box.width - messages.x - messages.width)).toBeLessThan(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await bell.click();
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
  await chat.locator(".dashboard-chat-launcher").click();
  await expect(page.locator(".dashboard-chat-widget-close")).toBeVisible();
  await page.locator(".dashboard-chat-widget-close").click();
  await expect(chat.locator(".dashboard-chat-launcher")).toBeVisible();
  expect(calls.resolve).toEqual([]);
});

test("Other administrators see no review, including on a direct link and inside IDP", async ({ page }) => {
  const { root, calls } = await fixture(page, { workspace: "season-review", owner: false });
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(page.locator('[data-open-workspace="season-review"]')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("platform:open-workspace", {
    detail: { workspaceId: "season-review" },
  })));
  await expect(root).toBeEmpty();
  await page.locator('#workspaceList [data-open-workspace="idp"]').click();
  await page.locator('[data-idp-player="' + playerId + '"]').click();
  await page.locator(focusSelector).click();
  await expect(page.locator("[data-idp-review-season]")).toHaveCount(0);
  expect(calls.opens).toBe(0);
});

test("Verified owner sees Season Review only in More and sign-out clears the private surface", async ({ page }) => {
  const { root, calls } = await fixture(page);
  await page.locator(".platform-nav-more-trigger").click();
  await expect(page.locator('[data-sidebar-pin="season-review"]')).toHaveCount(0);
  expect(calls.opens).toBe(0);
  await page.locator('.platform-nav-more [data-open-workspace="season-review"]').click();
  await expect(root.getByRole("heading", { name: "Season Review" })).toBeVisible();
  await root.getByRole("button", { name: "Reflections", exact: true }).click();
  await expect(root).toContainText(privateText);
  const away = page.waitForRequest(req => new URL(req.url()).pathname === "/api/presence" &&
    req.method() === "POST" && req.postDataJSON().status === "away");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect((await away).postDataJSON().workspaceId).toBe("");
  expect(await page.evaluate(text => [localStorage, sessionStorage].some(storage =>
    Object.values(storage).some(value => value.includes(text))), privateText)).toBe(false);
  await page.evaluate(() => window.__qaSetPiecesAuth("SIGNED_OUT", null));
  await expect(root).toBeEmpty();
  await expect(page.locator('[data-open-workspace="season-review"]')).toHaveCount(0);
});

test("Linking a focus passes only source IDs, checks access on return and never opens a substitute focus", async ({ page }) => {
  const { root, calls, actorId } = await fixture(page, { workspace: "idp" });
  await page.locator('[data-idp-player="' + playerId + '"]').click();
  await page.locator(focusSelector).click();
  await page.getByRole("button", { name: "Add to Season Review" }).click();
  await expect(page.getByRole("dialog")).toContainText("Linked to IDP focus");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(page.url()).not.toContain(playerId);
  expect(page.url()).not.toContain(focusId);
  await root.getByRole("button", { name: "Reflections", exact: true }).click();
  const source = root.getByRole("button", { name: "Open IDP focus" });
  calls.allow = false;
  await source.click();
  await expect.poll(() => calls.resolve).toEqual([{ actorId, teamId, clubId: "qa-club", version: 1, command: { type: "resolve", idp: link } }]);
  await expect(source).toBeVisible();
  calls.allow = true;
  await source.click();
  await expect(page.locator(focusSelector)).toHaveAttribute("aria-expanded", "true");
  await expect(root).toBeEmpty();
  await expect(page.locator("body")).not.toContainText(privateText);
  await page.goBack();
  await root.getByRole("button", { name: "Reflections", exact: true }).click();
  calls.available = false;
  await source.click();
  await expect(page.locator("#idpWorkspace")).toContainText("This linked focus is unavailable.");
  await expect(page.locator("[data-idp-select-focus]")).toHaveCount(0);
  expect(calls.idpWrites).toEqual([]);
});

test("A private bookmark can open the exact linked IDP card on a fresh mobile session", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { root, calls } = await fixture(page, { workspace: "season-review" });
  await root.getByRole("button", { name: "Reflections", exact: true }).click();
  await expect(root).toContainText(privateText);
  expect(await root.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await root.getByRole("button", { name: "Open IDP focus" }).click();
  await expect(page.locator(focusSelector)).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(focusSelector)).toBeInViewport();
  expect(calls.resolve).toHaveLength(1);
  await expect(root).toBeEmpty();
});

test("The original stays readable below the shared header on mobile and desktop", async ({ page }, info) => {
  const { root, calls } = await fixture(page, { workspace: "season-review", original: true });
  const button = name => root.getByRole("button", { name, exact: true });
  const first = root.locator(".srd-check").first();
  for (const width of [1180, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await button("Overview").click();
    await expect(root.locator(".sr-digest")).toBeVisible();
    await page.screenshot({ path: info.outputPath("overview-" + width + ".png") });
    await button("Go to checklist").click();
    await expect(first).toBeFocused();
    const tools = root.locator(".sr-reader-tools");
    await expect(tools).toBeInViewport({ ratio: .98 });
    await expect(first).toBeInViewport({ ratio: .98 });
    const positions = await Promise.all([tools.boundingBox(), first.boundingBox()]);
    expect(positions[1].y).toBeGreaterThanOrEqual(positions[0].y + positions[0].height);
    await page.screenshot({ path: info.outputPath("checklist-" + width + ".png") });
    await button("Select for follow-up").click();
    await expect(first.locator("input")).toBeInViewport();
    await first.locator("input").check();
    await expect(root.locator("[data-sr-selection]")).toBeInViewport();
    await page.screenshot({ path: info.outputPath("choose-" + width + ".png") });
    await button("Clear").click();
    await button("Read").click();
    await expect(root.locator(".srd-body input")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  expect(calls.resolve).toEqual([]);
});
