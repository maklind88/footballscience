import { expect, test } from "@playwright/test";

test.use({ timezoneId: "UTC" });

function expectNextRow(card, anchor) {
  const gap = card.top - anchor.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(16);
}

function expectCardBelow(card, anchor) {
  expectNextRow(card, anchor);
  expect(Math.abs(card.left - anchor.left)).toBeLessThan(1);
  expect(Math.abs(card.width - anchor.width)).toBeLessThan(1);
}

function expectSameRow(first, second) {
  expect(Math.abs(first.top - second.top)).toBeLessThan(1);
  expect(Math.abs(first.height - second.height)).toBeLessThan(1);
}

for (const width of [390, 800, 1099, 1100, 1180, 1440, 1470]) {
  test(`Home cards align and stay stable through date selection at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 1470 ? 763 : 1000 });
    await page.route("**/__home_layout__", (route) => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>',
    }));
    await page.clock.install({ time: new Date("2026-05-09T11:14:40Z") });
    await page.route("**/api/schedule-agenda?*", (route) => {
      const date = new URL(route.request().url()).searchParams.get("date");
      const entries = date === "2026-05-09" ? [
        { audience: "STAFF", title: "Technical Staff Meeting", start: "08:15", end: "08:45" },
        { audience: "TEAM", title: "Team Meeting", start: "09:30", end: "09:45" },
        { audience: "TEAM", title: "Training", start: "10:00", end: "11:15" },
        { audience: "TEAM", title: "Team lunch", start: "12:00", end: "12:45" },
        { audience: "TEAM", title: "Set pieces review", start: "13:30", end: "14:00" },
      ] : [];
      return route.fulfill({ json: { ok: true, enabled: true, timeZone: "UTC", entries, date } });
    });
    await page.goto("/__home_layout__");
    await page.evaluate(async () => {
      await Promise.all([
        "/styles.css", "/platform-theme-foundation.css", "/dashboard-chat.css", "/dashboard-meetings.css",
        "/src/modules/home/home-schedule-preview.css",
        "/src/modules/home/home-upcoming-lineup.css",
        "/src/modules/home/home-leaderboard.css",
        "/src/modules/home/home-birthday.css",
        "/src/modules/home/home-dashboard.css",
        "/src/modules/home/home-notifications.css",
        "/src/modules/leaderboard/leaderboard.css",
      ].map((href) => new Promise((resolve, reject) => {
        const link = document.createElement("link");
        Object.assign(link, { rel: "stylesheet", href, onload: resolve, onerror: reject });
        document.head.append(link);
      })));
      const [
        { createDashboardHomeCardsRenderer },
        { createDashboardRuntimeController },
        { createScheduleHomeMonthRenderer },
        { renderLeaderboardHomeSummary },
      ] = await Promise.all([
        import("/src/modules/home/dashboard-renderer.mjs"),
        import("/src/modules/home/dashboard-runtime-controller.mjs"),
        import("/src/modules/schedule/schedule-home-month-renderer.mjs"),
        import("/src/modules/leaderboard/leaderboard-summary-renderer.mjs"),
      ]);
      document.body.innerHTML = '<main class="platform-home-view is-active"><div id="dashboardGrid"></div></main>';
      const dashboardGrid = document.getElementById("dashboardGrid");
      // Reserve the desktop sidebar space missing from this isolated renderer.
      if (innerWidth >= 1100) dashboardGrid.style.marginLeft = "66px";
      const roster = [{ playerId: "ada", displayName: "Ada" }, { playerId: "bea", displayName: "Bea" }, { playerId: "cleo", displayName: "Cleo" }];
      const standings = roster.map((player, index) => ({ playerId: player.playerId, points: 12 - index, rank: index + 1 }));
      const runtime = createDashboardRuntimeController({
        getUi: () => ({ dashboardGrid }),
        getCurrentUser: () => ({ id: "coach" }),
        getActiveWorkspaceId: () => "home",
        getSeasonAuthToken: () => "fake-test-token",
        canAccessWorkspace: () => true,
        canViewLeaderboard: () => true,
        canAccessSchedule: () => !dashboardGrid.hasAttribute("data-no-schedule"),
        setActiveWorkspace: (id) => { dashboardGrid.dataset.destination = id; },
        openScheduleDate: (date) => { dashboardGrid.dataset.openedDate = date; },
        homeContextSelectors: {
          getTodayValue: () => "2026-05-09",
          getBirthdayCalendar: (date) => ({ items: date === "2026-05-09" ? [
            { name: "Avery Stone", turningAge: 25, nextBirthday: date, photoUrl: "/assets/pwa/icon-192.png" },
            { name: "Blake River", turningAge: 26, nextBirthday: date, photoUrl: "data:image/png,broken" },
          ] : [] }),
          getScheduleState: () => ({ events: [
            { date: "2026-05-09", type: "training", title: "Training", time: "10:00", note: "Pitch 1" },
            { date: "2026-05-14", type: "other", title: "December Protected Period" },
            { date: "2026-05-15", type: "travel", title: "Away travel" },
            { date: "2026-05-16", type: "match", title: "NC Courage vs Boston", time: "19:00" },
          ] }),
          getHomeContext: () => ({
            myOpenTasks: [], personalOpenTasks: [], delegatedOpenTasks: [], users: [], alerts: [],
            upcomingLineup: { hasMatch: true, title: "NC Courage vs Boston", dateValue: "2026-05-16", kickOff: "19:00" },
          }),
        },
        homeCardsRenderer: createDashboardHomeCardsRenderer(),
        scheduleMonthRenderer: createScheduleHomeMonthRenderer(),
        mountLeaderboardHome: ({ leaderboardSummary }) => {
          leaderboardSummary.innerHTML = renderLeaderboardHomeSummary({
            month: "2026-05", status: "ready", data: { roster, standings },
          }, { getNow: () => new Date("2026-05-09T12:00:00Z") });
        },
        openPresentationMode: (date) => { dashboardGrid.dataset.presentedDate = date; },
      });
      runtime.bindInteractions();
      window.refreshHomeCards = runtime.renderCards;
      runtime.renderCards();
    });

    const measure = () => page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { top: box.top + scrollY, bottom: box.bottom + scrollY, left: box.left, right: box.right, width: box.width, height: box.height };
      };
      return {
        hero: rect(".home-feature"), timeline: rect(".home-timeline"),
        team: rect(".dashboard-presentation-card.is-team"), staff: rect(".dashboard-presentation-card.is-technical"),
        nextMatch: rect(".dashboard-upcoming-lineup-card"), calendar: rect("#dashboardSchedulePreview"),
        notices: rect(".home-notifications"),
        leaderboard: rect("#leaderboardSummary .leaderboard-home-summary"),
        tools: rect(".home-club-tools"), overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const timeline = page.locator(".home-timeline");
    const birthdays = timeline.locator(".home-birthday-row");
    await expect(birthdays).toHaveCount(2);
    await expect(timeline.locator(".home-day-list > :first-child")).toContainText("Avery Stone");
    await expect(timeline.locator(".home-day-list > :nth-child(2)")).toContainText("Blake River");
    await expect.poll(() => birthdays.first().locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(birthdays.last().locator(".is-initials strong")).toBeVisible();
    await expect(birthdays.last().locator(".is-initials strong")).toHaveText("BR");
    await expect(birthdays.locator(".home-check")).toHaveCount(0);
    const training = timeline.getByRole("button", { name: /Training/ });
    await expect(timeline.locator(".home-row")).toHaveCount(5);
    await expect(timeline.locator(".home-check")).toHaveCount(2);
    await expect(training).toHaveClass(/is-next/);
    await expect(training.locator(".home-timing")).toHaveText("10:00 75 min");
    await expect(training.locator(".home-symbol.is-pitch svg")).toBeVisible();
    const banner = page.locator(".home-banner");
    const date = banner.locator("time.home-date");
    await expect(date).toHaveAttribute("datetime", "2026-05-09");
    await expect(date).toHaveAttribute("aria-label", "Sat 9 May 2026");
    await expect(date.locator("strong")).toHaveText("09");
    await expect(date.locator("small")).toHaveText("May 2026");
    await expect(banner).toContainText("10:00–11:15");
    await expect(banner.locator(".home-feature-place")).toHaveCount(0);
    expect(await banner.evaluate(node => {
      const strip = node.querySelector("time").getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const heading = node.querySelector("h2").getBoundingClientRect();
      return Math.abs(strip.left - box.left) < 1 && Math.abs(strip.height - box.height) <= 1
        && strip.right < heading.left && node.scrollWidth <= node.clientWidth;
    })).toBe(true);
    await expect(page.locator(".home-meetings .home-check")).toHaveCount(2);
    await expect(page.locator(".home-actions")).toContainText("Open session");
    expect(await timeline.locator(".home-row").evaluateAll(rows => rows.every(row => {
      const time = row.querySelector(".home-timing, .home-check").getBoundingClientRect();
      const title = row.querySelector(".home-copy").getBoundingClientRect();
      return time.left > title.right && row.getBoundingClientRect().right - time.right < 16;
    }))).toBe(true);
    const podium = page.getByRole("region", { name: "Top three players" });
    await expect(podium).toBeVisible();
    await expect(podium.getByRole("button")).toHaveCount(3);
    for (const name of ["rank 1, Ada, 12 points", "rank 2, Bea, 11 points", "rank 3, Cleo, 10 points"]) {
      await expect(podium.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const [gold, silver, bronze] = await podium.locator(".leaderboard-podium-avatar").evaluateAll((items) =>
      items.map(item => item.getBoundingClientRect().top));
    expect(gold).toBeLessThan(silver);
    expect(silver).toBeLessThan(bronze);
    const before = await measure();
    expect(before.overflow).toBeLessThanOrEqual(0);
    expectCardBelow(before.timeline, before.calendar);
    await expect(page.locator(".dashboard-birthday-card")).toHaveCount(0);
    expect(Math.abs(before.leaderboard.width - before.tools.width)).toBeLessThan(1);
    if (width >= 1100) {
      expectSameRow(before.hero, before.nextMatch);
      expect(Math.abs(before.hero.width - before.nextMatch.width)).toBeLessThan(1);
      expect(before.nextMatch.left).toBeGreaterThan(before.hero.right);
      expect(before.calendar.left).toBeGreaterThan(before.nextMatch.right);
      expect(before.calendar.width / before.calendar.height).toBeGreaterThan(.9);
      expect(before.calendar.width / before.calendar.height).toBeLessThan(1.15);
      if (width >= 1440) expect(before.calendar.width).toBeLessThan(before.nextMatch.width);
      expectCardBelow(before.leaderboard, before.hero);
      expectCardBelow(before.notices, before.nextMatch);
      expectSameRow(before.notices, before.leaderboard);
      expect(Math.abs(before.timeline.top - before.notices.top)).toBeLessThan(3);
      expect(before.tools.right).toBeLessThan(before.nextMatch.left);
    } else {
      expectCardBelow(before.notices, before.nextMatch);
      expectCardBelow(before.tools, before.notices);
    }
    if (width >= 900) {
      if (width < 1100) expectCardBelow(before.nextMatch, before.hero);
      expect(before.calendar.left).toBeGreaterThan(before.hero.right);
      expect(Math.abs(before.calendar.top - before.hero.top)).toBeLessThan(2);
    } else {
      expect(before.calendar.top).toBeGreaterThan(before.hero.bottom);
      expect(before.nextMatch.top).toBeGreaterThan(before.timeline.bottom);
    }
    if (width > 560) expectSameRow(before.team, before.staff);
    else expectCardBelow(before.staff, before.team);
    await page.screenshot({ path: info.outputPath("timeline.png"), fullPage: true });
    if (width === 1180) {
      await page.evaluate(() => document.body.classList.add("is-dark-mode"));
      const primary = banner.getByRole("button", { name: "Open session" });
      await expect.poll(() => primary.evaluate(button =>
        getComputedStyle(button).backgroundColor !== getComputedStyle(button.closest(".home-feature")).backgroundColor
      )).toBe(true);
      await page.locator(".home-feature").screenshot({ path: info.outputPath("home-midnatt.png") });
      await page.evaluate(() => document.body.classList.remove("is-dark-mode"));
    }
    await training.focus();
    await page.clock.fastForward(22000);
    await expect(training).toBeFocused();
    await expect(training.locator(".home-check")).toBeVisible();
    await expect(banner.locator(".home-check")).toBeVisible();
    await expect(training.locator(".home-timing")).toHaveCount(0);
    await expect(timeline.locator(".home-check")).toHaveCount(3);
    await training.click();
    const dialog = page.getByRole("dialog", { name: "Training" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close activity" })).toBeFocused();
    await expect(dialog.locator(".home-local-range")).toContainText("10:00–11:15");
    await expect(dialog.locator(".home-local-range .home-zone")).toHaveText("UTC");
    await expect(dialog.locator(".home-time-heading")).toContainText("Ended · 75 min");
    await expect(dialog).not.toContainText("Pitch 1");
    await expect(dialog.locator(".is-pitch svg").first()).toBeVisible();
    await dialog.getByRole("button", { name: /Next activity/ }).click();
    await expect(page.getByRole("dialog", { name: "Team lunch" })).toContainText("12:00–12:45");
    // The next clock tick rebuilds the timeline beneath the open dialog.
    await page.clock.fastForward(60000);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Team lunch" })).toBeHidden();
    await expect(training).toBeFocused();
    // A background refresh can finish after focus returns to the opener.
    await page.evaluate(() => window.refreshHomeCards());
    await expect(training).toBeFocused();
    await timeline.getByRole("button", { name: "Remaining" }).click();
    await expect(birthdays).toHaveCount(2);
    await expect(timeline.locator(".home-row")).toHaveCount(2);
    await timeline.getByRole("button", { name: "Show full day" }).click();
    await expect(timeline.locator(".home-row")).toHaveCount(5);
    const calendar = page.locator("#dashboardSchedulePreview");
    const meetingDates = page.locator(".dashboard-presentation-date");
    await expect(meetingDates).toHaveText(["Sat 9 May 2026", "Sat 9 May 2026"]);
    await expect(calendar.getByRole("heading")).toHaveText("May 2026");
    if (width >= 1100) {
      await calendar.locator('[data-dashboard-select-schedule-date="2026-05-14"]').click();
      await expect(page.locator(".home-banner h2")).toHaveText("December Protected Period");
      const longTitle = await measure();
      expectSameRow(longTitle.hero, longTitle.nextMatch);
      expect(longTitle.overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath("long-activity.png") });
    }
    const day = calendar.getByRole("button", { name: "Sunday, 10 May 2026", exact: true });
    const inlineDay = calendar.locator(".dashboard-schedule-day-panel");
    await expect(day).toHaveAttribute("aria-pressed", "false");
    await day.press("Enter");
    await expect(birthdays).toHaveCount(0);
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(day).toBeFocused();
    await expect(meetingDates).toHaveText(["Sun 10 May 2026", "Sun 10 May 2026"]);
    await calendar.getByRole("button", { name: "Open Schedule · Sun 10 May 2026" }).click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-destination", "schedule");
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-opened-date", "2026-05-10");
    await expect(inlineDay).toHaveCount(0);
    expect((await measure()).hero).toEqual(before.hero);
    await page.locator('[data-dashboard-presentation-type="team"] [data-dashboard-open-presentation]').click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-presented-date", "2026-05-10");

    await calendar.getByRole("button", { name: "Next month" }).click();
    await expect(calendar.getByRole("heading")).toHaveText("June 2026");
    await expect(meetingDates).toHaveText(["Mon 1 Jun 2026", "Mon 1 Jun 2026"]);
    await expect(date).toHaveAttribute("datetime", "2026-06-01");
    await expect(date.locator("strong")).toHaveText("01");
    await expect(date.locator("small")).toHaveText("Jun 2026");
    await page.locator('[data-dashboard-presentation-type="technical"] [data-dashboard-open-presentation]').click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-presented-date", "2026-06-01");
    await calendar.getByRole("button", { name: "Previous month" }).click();
    await expect(day).toHaveAttribute("aria-pressed", "false");
    await expect(inlineDay).toHaveCount(0);
    expect((await measure()).hero).toEqual(before.hero);

    const today = calendar.getByRole("button", { name: "Go to today" });
    await today.click();
    await expect(today).toBeFocused();
    await expect(birthdays).toHaveCount(2);
    await expect(calendar.getByRole("button", { name: "Saturday, 9 May 2026. Training", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(inlineDay).toHaveCount(0);
    expect((await measure()).hero).toEqual(before.hero);

    await calendar.locator('[data-dashboard-select-schedule-date="2026-05-31"]').click();
    await timeline.getByRole("button", { name: "Next day" }).click();
    await expect(calendar.getByRole("heading")).toHaveText("June 2026");
    await expect(timeline.getByRole("heading")).toHaveText("Monday 1 June");
    await timeline.getByRole("button", { name: "Previous day" }).click();
    await expect(timeline.getByRole("heading")).toHaveText("Sunday 31 May");
    await expect(timeline).toContainText("No scheduled activities");
    await today.click();
    await expect(timeline.locator(".home-row")).toHaveCount(5);
    await expect(timeline.locator(".home-check")).toHaveCount(3);
    await training.click();
    await expect(dialog).toBeVisible();
    await page.evaluate(() => {
      document.getElementById("dashboardGrid").setAttribute("data-no-schedule", "");
      window.dispatchEvent(new CustomEvent("platform:user-change"));
    });
    await expect(dialog).toHaveCount(0);
    await expect(timeline).toBeHidden();
    await expect(birthdays).toHaveCount(0);
    await expect(timeline.locator(".home-row")).toHaveCount(0);
    await expect(page.locator(".home-banner")).not.toContainText("Training");
    await expect(page.locator("[data-home-match-day]")).toHaveCount(0);

    // Before the first award, no placeholder winners or disabled player cards.
    await page.evaluate(async () => {
      const { renderLeaderboardHomeSummary } = await import("/src/modules/leaderboard/leaderboard-summary-renderer.mjs");
      const data = { roster: [{ playerId: "ada", displayName: "Ada" }], standings: [], access: { canView: true, canAward: true } };
      document.getElementById("leaderboardSummary").innerHTML = renderLeaderboardHomeSummary({
        month: "2026-05", status: "ready", data,
      }, { getNow: () => new Date("2026-05-09T12:00:00Z") });
    });
    await expect(podium).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Award first points" })).toBeVisible();
    await page.locator(".home-club-tools").screenshot({ path: info.outputPath("before-points.png") });
    const empty = await measure();
    expect(empty.overflow).toBeLessThanOrEqual(0);
    if (width >= 1100) expectCardBelow(empty.leaderboard, empty.hero);
  });
}
