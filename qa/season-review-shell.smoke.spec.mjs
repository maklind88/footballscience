import { expect, test } from "@playwright/test";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const playerId = "qa-review-player";
const focusId = "498c9110-6b3f-4d11-8f84-273c02f77319";
const teamId = "e1a8143f-f35d-4691-9521-f835223af35a";
const privateText = "A private note for the fixture.";
const link = { playerId, focusId };
const focusSelector = '[data-idp-select-focus="' + focusId + '"]';

async function fixture(page, { owner = true, workspace = "schedule", original = false, reminder = false } = {}) {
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
  const item = { id: "qa-private-follow", seasonId: "qa-next", sourceSeasonId: "qa-season",
    status: "open", history: [], blockIds: [], reflectionId: "qa-note", agreement: "Private January conversation",
    cadence: "weekly", dueDate: "2027-01-04" };
  if (reminder === "match") {
    Object.assign(item, { cadence: "matches-5", dueDate: "", nextMatch: 5 });
    const key = "football-schedule-v1";
    const schedule = JSON.stringify({
      importVersion: "ncc-2026-numbers-v1", selectedDate: "2027-03-01", selectedYear: 2027, selectedMonthIndex: 2,
      events: Array.from({ length: 5 }, (_, i) => ({
        id: "match-" + i, date: "2027-02-0" + (i+1), type: "match", title: "QA Match " + (i+1),
      })),
    });
    await page.addInitScript(({ key, schedule }) => localStorage.setItem(key, schedule), { key, schedule });
    await page.route("**/api/app-state**", route => route.request().method() === "GET" ? route.fulfill({ json: {
      ok: true, entries: { [key]: schedule },
      metadata: { [key]: { revision: 2, organizationId: "set-pieces-org", moduleId: "schedule" } },
    } }) : route.fallback());
  }
  if (reminder === true) {
    // Make the destination require scrolling past other conversations.
    for (let i = 0; i < 12; i++) review.followUps.push({
      ...item, id: "other-" + i, dueDate: "2027-01-03", agreement: "Earlier " + i,
    });
  }
  if (reminder) review.followUps.push(item);
  if (reminder === "group") {
    for (const day of ["01", "02", "03", "09"]) {
      review.followUps.push({ ...item, id: "other-" + day, dueDate: "2027-01-" + day, agreement: "Topic " + day });
    }
  }
  const calls = { days: [], receipts: [], resolve: [], idpWrites: [], opens: 0, allow: true, available: true };
  let homeSeasonId = "qa-season";
  await page.route("**/api/team-seasons", route => {
    const request = route.request();
    if (request.method() === "PATCH") {
      expect(owner).toBe(true);
      const choice = request.postDataJSON();
      expect(choice).toEqual({ teamId, homeSeasonId: "qa-next" });
      homeSeasonId = choice.homeSeasonId;
      return route.fulfill({ json: { ok: true, teamId, homeSeasonId } });
    }
    return route.fulfill({ json: {
      ok: true, team: { id: teamId, name: review.teamName }, seasons: review.seasons,
      homeSeasonId, canSetHomeSeason: owner,
    } });
  });
  await page.route("**/api/home-notices**", route => route.fulfill({ json: {
    ok: true, userId: actorId, teamId, role: server.actor.app_metadata.role, notices: [], canReflect: false,
  } }));
  await page.route("**/api/notification-receipts**", route => {
    if (route.request().method() === "POST") calls.receipts.push(...route.request().postDataJSON().receipts);
    return route.fulfill({ json: { ok: true, userId: actorId, teamId, receipts: calls.receipts } });
  });
  await page.route("**/api/season-review**", route => {
    const request = route.request();
    expect(request.headers().authorization).toMatch(/^Bearer .+/);
    if (request.method() === "GET") {
      const params = new URL(request.url()).searchParams;
      if (params.has("reminders")) {
        const today = params.get("today");
        calls.days.push(today);
        const { startsOn, endsOn } = review.seasons[1];
        const { id, dueDate, seasonId } = item;
        const reminders = reminder === "group"
          ? review.followUps.filter(f => f.status === "open" && f.dueDate <= today).map(f => ({
            id: f.id, dueDate: f.dueDate, seasonId, startsOn, endsOn, title: f.agreement,
            receipt: String(review.followUps.indexOf(f)).repeat(64),
          }))
          : reminder && today >= dueDate
          ? [{ id, dueDate, seasonId, startsOn, endsOn, title: item.agreement, nextMatch: item.nextMatch ?? null, receipt: "d".repeat(64) }] : [];
        return route.fulfill({ json: { ok: true, actorId, teamId, clubId: review.clubId, reminders } });
      }
      calls.opens++;
      return route.fulfill({ json: review });
    }
    if (reminder === "group") {
      const body = request.postDataJSON();
      expect(body.version).toBe(review.version);
      Object.assign(review, applyReviewCommand(review, body.command));
      review.version++;
      calls.resolve.push(body.command);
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

async function expandLinkedNote(root) {
  await expect(root.locator('[aria-current="page"]')).toHaveText("Reflections");
  const note = root.locator("article.sr-row > details").filter({ hasText: privateText });
  await expect(note.getByRole("button", { name: "Open IDP focus" })).toBeHidden();
  await note.locator(":scope > summary").click();
  await expect(note.getByRole("button", { name: "Open IDP focus" })).toBeVisible();
}

test("Season Review follows the club admin selection without duplicate controls", async ({ page }) => {
  const { root, calls } = await fixture(page, { workspace: "admin", original: true });
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  await page.locator('#adminWorkspace [data-admin-section="clubs"]').click();
  const picker = page.locator('#adminWorkspace [data-admin-panel="clubs"] #homeSeasonPicker');
  await expect(picker.locator("[data-home-season-current]")).toHaveText("QA season");
  await picker.locator("summary").click();
  await picker.getByRole("button", { name: /Next season/ }).click();
  await expect(picker.locator("[data-home-season-current]")).toHaveText("Next season");
  await page.locator(".platform-nav-more-trigger").click();
  await page.locator('.platform-nav-more [data-open-workspace="season-review"]').click();
  await expect(root.locator(".sr-heading")).toContainText("QA Team · 1 Jan 2027 – 31 Dec 2027");
  await expect(root.locator(".sr-heading")).toContainText("Only you");
  await expect(root.locator(".sr-heading :is(select, button)")).toHaveCount(0);
  await expect(root.locator('[aria-current="page"]')).toHaveText("Reflections");
  await expect(root.getByRole("button", { name: "Add Reflection", exact: true })).toBeVisible();
  await expect(root.locator(".sr-digest, .sr-original, .sr-reader-tools")).toHaveCount(0);
  await expect(root).not.toContainText(/Part B|Del B|Set pieces|Defending corners/);
  await expect(root).not.toContainText(privateText);
  await expect(root.locator(".season-review [type=file]")).toHaveCount(0);
  await root.getByRole("button", { name: "Summary", exact: true }).click();
  await expect(root).not.toContainText(privateText);
  await expect(root.getByRole("button", { name: "Open document" })).toHaveCount(0);
  await root.getByRole("button", { name: "Open QA season" }).click();
  await expect(root.locator(".sr-heading")).toContainText("1 Jan 2026 – 31 Dec 2026");
  await expect(root.locator(".sr-original")).toHaveCount(0);
  await root.getByRole("button", { name: "Open document" }).click();
  await expect(root.locator(".sr-original")).toContainText("Defending corners");
  expect(calls.resolve).toEqual([]);
});

async function coachArchive(page) {
  const { root, calls, actorId } = await fixture(page, { workspace: "season-review" });
  const days = [
    { date: "2026-12-09", names: ["Coach A", "Coach B"] },
    { date: "2026-01-01", names: ["Coach B"] },
  ];
  const access = { userId: actorId, teamId, denied: false };
  const reads = [];
  await page.route("**/api/session-reflections**", route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    const requested = query.get("date");
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization).toMatch(/^Bearer .+/);
    if (query.get("from") === "2027-01-01") {
      expect(Object.fromEntries(query)).toEqual({ view: "coaches", teamId, from: "2027-01-01", to: "2027-12-31" });
      return route.fulfill({ json: { ok: true, userId: actorId, teamId, view: "coaches", days: [], coaches: [] } });
    }
    expect(Object.fromEntries(query)).toEqual({
      view: "coaches", teamId, from: "2026-01-01", to: "2026-12-31", ...(requested && { date: requested }),
    });
    reads.push(requested);
    if (access.denied) return route.fulfill({ status: 403, json: { ok: false } });
    const day = requested ? days.find(d => d.date === requested) : days[0];
    const coaches = day.names.map(name => ({ name, entries: [{
      at: Date.parse(day.date + "T16:00:00Z"), ...(name === "Coach A" && { observed: "The team pressed higher." }),
      performance: name === "Coach A" ? "I spoke too soon." : day === days[0] ? "I gave clearer cues." : "I listened first.",
      next: "Give the group time to respond.",
    }] }));
    return route.fulfill({ json: {
      ok: true, userId: access.userId, teamId: access.teamId, view: "coaches",
      date: day.date, days: requested ? [day] : days, coaches,
    } });
  });
  const tab = label => root.getByRole("button", { name: label, exact: true });
  await expect(root).toContainText(privateText);
  return { root, calls, access, reads, tab };
}

test("Season Review keeps Coaches read-only, season-scoped and separate from the journal", async ({ page }, info) => {
  const { root, calls, access, reads, tab } = await coachArchive(page);
  const day = date => root.locator('[data-sr-coach-day="' + date + '"]');
  const filter = label => root.getByRole("combobox", { name: label, exact: true });
  await tab("Coaches").click();
  await expect(root.getByText("I spoke too soon.", { exact: true })).toBeVisible();
  await expect(root.getByText("The team pressed higher.")).toBeVisible();
  await expect(root.locator(".sr-coach-answer").nth(1).locator("dt")).toHaveText([
    "How did you perform as a coach?", "What will you do differently next time?",
  ]);
  await expect(root.locator(".sr-heading")).toContainText("Read only");
  await expect(root).not.toContainText(privateText);
  await expect(tab("Add Reflection")).toHaveCount(0);
  await expect(root.locator(".sr-content :is(textarea, [type=submit], [contenteditable=true])")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("coaches-archive.png"), animations: "disabled" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(filter("Month")).toBeVisible();
    expect(await root.evaluate(el => Math.max(...[document.documentElement, el, el.querySelector(".sr-navigation"),
      el.querySelector(".sr-content")].map(node => node.scrollWidth - node.clientWidth)))).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await filter("Season").selectOption("qa-next");
  await expect(root).toContainText("No coach reflections saved for this season.");
  await expect(root).not.toContainText(/I spoke too soon|Coach A|Coach B/);
  await tab("Back to QA season").click();
  await expect(day("2026-12-09")).toBeVisible();
  await tab("Reflections").click();
  await expect(root).toContainText(privateText);
  await expect(root).not.toContainText("I spoke too soon.");
  await tab("Coaches").click();
  await filter("Coach").selectOption("Coach B");
  await expect(root.getByText("I gave clearer cues.", { exact: true })).toBeVisible();
  await expect(root).not.toContainText("I spoke too soon.");
  await filter("Month").selectOption("2026-01");
  await expect(day("2026-12-09")).toBeHidden();
  await expect(root.getByText("I listened first.", { exact: true })).toBeVisible();
  expect(reads.at(-1)).toBe("2026-01-01");
  await filter("Month").selectOption({ index: 0 });
  await expect(day("2026-12-09")).toBeVisible();
  access.denied = true;
  await day("2026-12-09").click();
  await expect(root).toContainText("Access to coach reflections is no longer available.");
  await expect(root).not.toContainText(/I spoke too soon|I gave clearer cues|I listened first|Coach A|Coach B/);
  expect(calls.resolve).toEqual([]);
});

async function responseOverview(page) {
  const { root, calls, actorId } = await fixture(page, { workspace: "season-review" });
  const staff = ["Erin Brooks", "Jules Hart", "Lucas Almeida", "Maya Park", "Sam Rivera"];
  const days = [
    { date: "2026-12-28", names: staff.slice(0, 3) },
    { date: "2026-12-26", names: [] },
    { date: "2026-12-23", names: staff.slice() },
    { date: "2026-12-21", names: staff.slice(2) },
  ].map(day => ({ ...day, tracked: true, pending: staff.filter(name => !day.names.includes(name)) }));
  const reminders = [];
  await page.route("**/api/session-reflections**", route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    const date = query.get("date") || days[0].date;
    expect(request.headers().authorization).toMatch(/^Bearer .+/);
    expect(query.get("view")).toBe("coaches");
    expect(query.get("teamId")).toBe(teamId);
    const identity = { ok: true, userId: actorId, teamId, date };
    const day = days.find(d => d.date === date);
    if (request.method() === "POST") {
      expect(query.get("date")).toBe(days[0].date);
      // The server resolves recipients at send time. No identities or answer text can be submitted.
      expect(request.postDataJSON()).toEqual({ action: "remind-pending", teamId, date });
      reminders.push(date);
      return route.fulfill({ json: { ...identity, reminded: day.pending.length, remindedAt: Date.now() } });
    }
    expect(request.method()).toBe("GET");
    const coaches = day.names.map((name, i) => ({ name, entries: [{
      at: Date.parse(date + "T16:12:00Z") + i * 180000,
      performance: "I gave players more time to solve the press.",
      next: "Ask the midfielders to describe the passing options.",
    }] }));
    return route.fulfill({ json: { ...identity, view: "coaches", overview: true, days, coaches } });
  });
  await root.getByRole("button", { name: "Coaches", exact: true }).click();
  const panel = root.locator("[data-sr-day-answers]");
  await expect(panel.locator(".sr-coach-answer")).toHaveCount(3);
  return { root, calls, days, staff, reminders, panel };
}

test("Coaches overview includes unanswered days, season rates and an explicit reminder confirmation", async ({ page }, info) => {
  const { root, calls, days, staff, reminders, panel } = await responseOverview(page);
  const day = index => root.locator('[data-sr-coach-day="' + days[index].date + '"]');
  const remind = page.getByRole("button", { name: /Remind pending/ });
  await expect(root.locator("[data-sr-coach-day]")).toHaveCount(4);
  await expect(panel).toContainText("Completed");
  await expect(panel).toContainText("Pending");
  for (const name of staff) await expect(panel).toContainText(name);
  await expect(panel).toContainText("50%");
  await expect(panel).toContainText("75%");
  await expect(root).not.toContainText(privateText);
  await expect(remind).toBeVisible();
  for (const width of [1470, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1470 ? 763 : 844 });
    await expect(remind).toBeVisible();
    expect(await root.evaluate(el => Math.max(...[document.documentElement, el, el.querySelector(".sr-content")]
      .map(node => node.scrollWidth - node.clientWidth)))).toBeLessThanOrEqual(1);
    if (width !== 320) await page.screenshot({ path: info.outputPath("coaches-overview-" + width + ".png"), animations: "disabled" });
    if (width === 390) {
      await panel.screenshot({ path: info.outputPath("coaches-rows-mobile.png"), animations: "disabled" });
      const compact = root.locator('[name="training-day"]');
      await compact.selectOption(days[1].date);
      await expect(panel.locator(".sr-response-state.is-pending")).toHaveCount(5);
      await compact.selectOption(days[0].date);
      await expect(panel.locator(".sr-response-state.is-pending")).toHaveCount(2);
    }
  }
  await page.setViewportSize({ width: 1470, height: 763 });
  await day(1).click();
  await expect(panel.locator(".sr-coach-answer")).toHaveCount(0);
  for (const name of staff) await expect(panel).toContainText(name);
  await day(2).click();
  await expect(panel.locator(".sr-coach-answer")).toHaveCount(5);
  await expect(remind).toBeHidden();
  await day(0).click();
  await expect(panel.locator(".sr-coach-answer")).toHaveCount(3);
  await remind.click();
  const send = page.getByRole("button", { name: /Send reminder/ });
  await expect(send).toBeVisible();
  expect(reminders).toEqual([]);
  await send.click();
  await expect.poll(() => reminders).toEqual([days[0].date]);
  await expect(root).toContainText(/Reminder sent[^\d]*2/);
  expect(calls.resolve).toEqual([]);
});

test("Coaches overview refreshes a new response without changing the selected training day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-28T18:00:00Z") });
  const { root, days, reminders, panel } = await responseOverview(page);
  const selected = days[1];
  await root.locator('[data-sr-coach-day="' + selected.date + '"]').click();
  await expect(panel).toContainText(selected.pending[0]);
  await expect(panel.locator(".sr-coach-answer")).toHaveCount(0);
  const name = selected.pending.shift();
  selected.names.push(name);
  await page.clock.fastForward(65000);
  const answer = panel.locator(".sr-coach-answer").filter({ hasText: name });
  await expect(answer).toHaveCount(1);
  await expect(root.locator("[data-sr-coach-day][aria-current=date]")).toHaveAttribute("data-sr-coach-day", selected.date);
  if (!await answer.evaluate(el => el.open)) await answer.locator("summary").click();
  await expect(answer.locator("dd")).toHaveText(["I gave players more time to solve the press.",
    "Ask the midfielders to describe the passing options."]);
  expect(reminders).toEqual([]);
});

test("Season Review rejects Coaches data for another team or account", async ({ page }) => {
  const { root, access, tab } = await coachArchive(page);
  for (const key of ["teamId", "userId"]) {
    const expected = access[key];
    access[key] = focusId;
    await tab("Coaches").click();
    await expect(root.getByRole("alert")).toBeVisible();
    await expect(root).not.toContainText(/I spoke too soon|I gave clearer cues|Coach A|Coach B/);
    await tab("Reflections").click();
    await expect(root).toContainText(privateText);
    access[key] = expected;
  }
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
  expect(calls.days).toEqual([]);
});

test("Verified owner sees Season Review only in More and sign-out clears the private surface", async ({ page }) => {
  const { root, calls } = await fixture(page);
  await page.locator(".platform-nav-more-trigger").click();
  await expect(page.locator('[data-sidebar-pin="season-review"]')).toHaveCount(0);
  expect(calls.opens).toBe(0);
  await page.locator('.platform-nav-more [data-open-workspace="season-review"]').click();
  await expect(root.getByRole("heading", { name: "Season Review" })).toBeVisible();
  await expect(root.locator('[aria-current="page"]')).toHaveText("Reflections");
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
  const composer = page.getByRole("dialog");
  await expect(composer).toContainText("Linked to IDP focus");
  await expect(composer.getByLabel("Reflection", { exact: true })).toBeVisible();
  await expect(composer.locator('[name="decision"]')).toBeHidden();
  await composer.getByText("More options", { exact: true }).click();
  await expect(composer.locator('[name="decision"]')).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(page.url()).not.toContain(playerId);
  expect(page.url()).not.toContain(focusId);
  await expandLinkedNote(root);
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
  await expandLinkedNote(root);
  calls.available = false;
  await source.click();
  await expect(page.locator("#idpWorkspace")).toContainText("This linked focus is unavailable.");
  await expect(page.locator("[data-idp-select-focus]")).toHaveCount(0);
  expect(calls.idpWrites).toEqual([]);
});

test("A private bookmark can open the exact linked IDP card on a fresh mobile session", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { root, calls } = await fixture(page, { workspace: "season-review" });
  await expandLinkedNote(root);
  expect(await root.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  // Hold the focus layouts and the nested ratings import until the data has rendered.
  const styles = Promise.withResolvers();
  const pending = new Set(["idp-focus-overview.css", "idp-staff-profile.css", "idp-position-ratings.css"]);
  for (const file of pending) {
    await page.route("**/" + file, async route => {
      pending.delete(file);
      await styles.promise;
      await route.continue();
    });
  }
  const card = page.locator(focusSelector);
  try {
    await root.getByRole("button", { name: "Open IDP focus" }).click();
    await expect(card).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => [...pending]).toEqual([]);
  } finally { styles.resolve(); }
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: .95 });
  expect(calls.resolve).toHaveLength(1);
  expect(calls.idpWrites).toEqual([]);
  await expect(root).toBeEmpty();
});

test("Reflections opens without the imported document, which remains readable on demand on mobile and desktop", async ({ page }, info) => {
  const { root, calls } = await fixture(page, { workspace: "season-review", original: true });
  const button = name => root.getByRole("button", { name, exact: true });
  const first = root.locator(".srd-check").first();
  await expect(root.locator('[aria-current="page"]')).toHaveText("Reflections");
  for (const width of [1180, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await expect(root).toContainText(privateText);
    await expect(root.locator(".sr-original, .sr-reader-tools, .sr-digest")).toHaveCount(0);
    await expect(root).not.toContainText(/Set pieces|Defending corners|Review routine/);
    await page.screenshot({ path: info.outputPath("reflections-" + width + ".png") });
    await button("Summary").click();
    await expect(root.locator(".sr-digest")).toBeVisible();
    await expect(root.locator(".sr-original")).toHaveCount(0);
    await button("Open document").click();
    await expect(root.locator(".sr-original")).toBeVisible();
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
    await button("Reflections").click();
  }
  expect(calls.resolve).toEqual([]);
});

test("Only the owner's Home bell opens the exact due follow-up without marking it complete", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-04T15:00:00Z"));
  const { root, calls, actorId } = await fixture(page, { workspace: "home", reminder: true });
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  const title = "Private January conversation";
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  await expect.poll(() => calls.days).toContain("2027-01-04");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  expect(calls.opens).toBe(0);
  await expect(page.locator("body")).not.toContainText(title);
  await bell.click();
  const row = dialog.getByRole("button", { name: new RegExp(title) });
  await expect(row).toContainText("Season Review · Only you · Due today");
  await expect(dialog).not.toContainText(privateText);
  await row.click();
  const selected = root.locator('[data-sr-item="qa-private-follow"]');
  await expect(selected).toBeFocused();
  await expect(selected).toBeInViewport({ ratio: .8 });
  await expect(root.locator('[aria-current="page"]')).toHaveAccessibleName("Follow-up");
  await expect(root.locator(".sr-heading")).toContainText("1 Jan 2027");
  expect(calls.resolve).toEqual([]);
  expect(page.url()).not.toContain("qa-private-follow");
  const key = "football-home-season-v1:" + JSON.stringify([actorId, teamId]);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe("qa-season");
  await expect.poll(() => calls.receipts.length).toBeGreaterThan(0);
  expect(calls.receipts.every(hash => /^[0-9a-f]{64}$/.test(hash))).toBe(true);
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(stored).not.toContain(title);
  expect(stored).not.toContain("qa-private-follow");
  await page.goBack();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await bell.click();
  await expect(dialog).not.toContainText("Checking notifications");
  await expect(dialog).not.toContainText(title);
  await expect(dialog.locator("[data-review-group]")).toContainText("1 follow-up due");
  await expect(dialog.locator("[data-review-group]")).not.toHaveAttribute("data-unread", "");
  await expect(dialog.locator("[data-ack]")).toBeHidden();
  await expect(bell).toHaveAccessibleName("Notifications");
  await page.evaluate(() => window.__qaSetPiecesAuth("SIGNED_OUT", null));
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("[data-review-group]")).toHaveCount(0);
});

test("The mobile bell asks about match five and removes private rows on sign-out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2027-03-01T15:00:00Z"));
  const { calls } = await fixture(page, { workspace: "home", reminder: "match" });
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  const bell = page.locator("#homeNotifications");
  await expect(bell).toHaveAccessibleName("Notifications, unread");
  await bell.click();
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  await expect(dialog).toContainText("Season Review · Only you · Has match 5 been played?");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.__qaSetPiecesAuth("SIGNED_OUT", null));
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Private January conversation");
  expect(calls.opens).toBe(0);
  expect(calls.resolve).toEqual([]);
});

test("A private due count outlives read receipts and opens all due items until handled", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date("2027-01-04T15:00:00Z"));
  const { root, calls, actorId } = await fixture(page, { workspace: "home", reminder: "group" });
  const dismiss = page.locator("#dashboardModalRoot:not([hidden])").locator("[data-dashboard-tutorial-never], [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  const bell = page.locator("#homeNotifications");
  const dialog = page.getByRole("dialog", { name: "Notifications" });
  const group = dialog.locator("[data-review-group]");
  await bell.click();
  await expect(group).toContainText("4 follow-ups due");
  await expect(dialog.getByRole("button", { name: /Private January/ })).toBeVisible();
  await expect(page.locator("[data-home-notifications]")).not.toContainText(/follow-ups due|Season Review|Private January/);
  await dialog.getByRole("button", { name: "Mark reminders as read" }).click();
  await expect(dialog.locator("[data-unread]")).toHaveCount(0);
  await expect(group).toContainText("Only you");
  await expect(dialog).not.toContainText("No new notifications");
  await expect(bell).toHaveAccessibleName("Notifications");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("body")).not.toContainText("4 follow-ups due");
  await expect.poll(() => new Set(calls.receipts).size).toBe(4);
  await bell.click();
  await expect(group).toContainText("4 follow-ups due");
  await expect(dialog).not.toContainText("Private January");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("due-count.png") });
  await group.click();
  await expect(root.locator(".sr-agenda-due h3")).toBeFocused();
  await expect(root.locator(".sr-agenda-due h3")).toBeInViewport();
  await expect(root.locator('[aria-current="page"]')).toHaveAccessibleName("Follow-up");
  const rows = root.locator(".sr-agenda-due .sr-follow[data-sr-item]");
  await expect(rows).toHaveCount(4);
  await expect(rows.locator("details.sr-follow-detail[open]")).toHaveCount(0);
  await expect(root.locator(".sr-agenda-upcoming")).toContainText("Topic 09");
  const key = "football-home-season-v1:" + JSON.stringify([actorId, teamId]);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe("qa-season");
  expect(page.url()).not.toContain("qa-private-follow");
  expect(calls.resolve).toHaveLength(0);
  const button = (container, name) => container.getByRole("button", { name, exact: true });
  await expect(button(rows.first(), "View reflection")).toBeHidden();
  await rows.first().locator("details.sr-follow-detail > summary").click();
  await expect(button(rows.first(), "View reflection")).toBeVisible();
  await button(rows.first(), "Reschedule").click();
  await button(root, "Tomorrow").click();
  await button(root, "Confirm new date").click();
  await expect(rows).toHaveCount(3);
  await page.goBack();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await bell.click();
  await expect(group).toContainText("3 follow-ups due");
  await group.click();
  await expect(root.locator(".sr-agenda-due h3")).toBeFocused();
  for (const remaining of [2, 1, 0]) {
    await button(rows.first(), "Check in").click();
    await root.locator('[name=action]').fill("Reviewed");
    await root.getByRole("radio", { name: remaining ? "Close" : "Keep", exact: true }).check();
    await button(root, "Save check-in").click();
    await expect(rows).toHaveCount(remaining);
  }
  await page.goBack();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await bell.click();
  await expect(dialog.getByRole("status")).toHaveText("No new notifications");
  await expect(group).toHaveCount(0);
  expect(calls.resolve.map(c => c.type)).toEqual(["rebook", "checkin", "checkin", "checkin"]);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/qa-private-follow|Private January|follow-ups due/);
});
