import { expect, test } from "@playwright/test";

function expectCardBelow(card, anchor) {
  const gap = card.top - anchor.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);
  expect(Math.abs(card.left - anchor.left)).toBeLessThan(1);
  expect(Math.abs(card.width - anchor.width)).toBeLessThan(1);
}

function expectSameRow(first, second) {
  expect(Math.abs(first.top - second.top)).toBeLessThan(1);
  expect(Math.abs(first.height - second.height)).toBeLessThan(1);
}

for (const width of [390, 800, 1180, 1440]) {
  test(`Home cards align and stay stable through date selection at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route("**/__home_layout__", (route) => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>',
    }));
    await page.goto("/__home_layout__");
    await page.evaluate(async () => {
      await Promise.all([
        "/styles.css", "/dashboard-chat.css", "/dashboard-meetings.css",
        "/src/modules/home/home-schedule-preview.css",
        "/src/modules/home/home-upcoming-lineup.css",
        "/src/modules/home/home-leaderboard.css",
        "/src/modules/home/home-birthday.css",
        "/src/modules/home/home-dashboard.css",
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
      const roster = [{ playerId: "ada", displayName: "Ada" }, { playerId: "bea", displayName: "Bea" }, { playerId: "cleo", displayName: "Cleo" }];
      const standings = roster.map((player, index) => ({ playerId: player.playerId, points: 12 - index, rank: index + 1 }));
      const runtime = createDashboardRuntimeController({
        getUi: () => ({ dashboardGrid }),
        getCurrentUser: () => ({ id: "coach" }),
        canViewLeaderboard: () => true,
        canAccessSchedule: () => true,
        setActiveWorkspace: (id) => { dashboardGrid.dataset.destination = id; },
        openScheduleDate: (date) => { dashboardGrid.dataset.openedDate = date; },
        homeContextSelectors: {
          getTodayValue: () => "2026-05-09",
          getHomeContext: () => ({
            myOpenTasks: [], personalOpenTasks: [], delegatedOpenTasks: [], users: [], alerts: [],
            upcomingLineup: { hasMatch: true, title: "NC Courage vs Boston", meta: "Sat 16 May · 19:00" },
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
      runtime.renderCards();
    });

    const measure = () => page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { top: box.top + scrollY, bottom: box.bottom + scrollY, left: box.left, width: box.width, height: box.height };
      };
      const action = (cardSelector, buttonSelector) => {
        const card = document.querySelector(cardSelector).getBoundingClientRect();
        const button = document.querySelector(buttonSelector).getBoundingClientRect();
        return { rightInset: card.right - button.right, topInset: button.top - card.top, width: button.width, height: button.height };
      };
      return {
        birthday: rect(".dashboard-birthday-card"),
        leaderboard: rect(".leaderboard-home-summary"),
        teamMeeting: rect('[data-dashboard-presentation-type="team"]'),
        technicalMeeting: rect('[data-dashboard-presentation-type="technical"]'),
        nextMatch: rect(".dashboard-upcoming-lineup-card"),
        calendar: rect(".dashboard-schedule-month-card"),
        teamOpen: action('[data-dashboard-presentation-type="team"]', '[data-dashboard-presentation-type="team"] [data-dashboard-open-presentation]'),
        leaderboardOpen: action(".leaderboard-home-summary", "[data-leaderboard-home-open]"),
      };
    });
    await expect(page.locator(".leaderboard-home-summary .leaderboard-podium-card")).toHaveCount(3);
    const before = await measure();
    expectCardBelow(before.birthday, before.calendar);
    expectCardBelow(before.leaderboard, before.teamMeeting);
    expectCardBelow(before.nextMatch, before.technicalMeeting);
    for (const metric of ["rightInset", "width", "height"]) {
      expect(Math.abs(before.teamOpen[metric] - before.leaderboardOpen[metric])).toBeLessThan(1);
    }
    if (width <= 560 || width >= 1280) {
      expect(Math.abs(before.teamOpen.topInset - before.leaderboardOpen.topInset)).toBeLessThan(1);
    }
    if (width >= 720) {
      expectSameRow(before.leaderboard, before.nextMatch);
    } else {
      expectCardBelow(before.technicalMeeting, before.leaderboard);
    }

    const calendar = page.locator("#dashboardSchedulePreview");
    const meetingDates = page.locator(".dashboard-presentation-date");
    await expect(meetingDates).toHaveText(["Sat 9 May 2026", "Sat 9 May 2026"]);
    await expect(calendar.getByRole("heading")).toHaveText("May 2026");
    const day = calendar.getByRole("button", { name: "Sunday, 10 May 2026", exact: true });
    const inlineDay = calendar.locator(".dashboard-schedule-day-panel");
    await expect(day).toHaveAttribute("aria-pressed", "false");
    await day.press("Enter");
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(day).toBeFocused();
    await expect(meetingDates).toHaveText(["Sun 10 May 2026", "Sun 10 May 2026"]);
    await calendar.getByRole("button", { name: "Open Schedule · Sun 10 May 2026" }).click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-destination", "schedule");
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-opened-date", "2026-05-10");
    await expect(inlineDay).toHaveCount(0);
    expect(await measure()).toEqual(before);
    await page.locator('[data-dashboard-presentation-type="team"] [data-dashboard-open-presentation]').click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-presented-date", "2026-05-10");

    await calendar.getByRole("button", { name: "Next month" }).click();
    await expect(calendar.getByRole("heading")).toHaveText("June 2026");
    await expect(meetingDates).toHaveText(["Mon 1 Jun 2026", "Mon 1 Jun 2026"]);
    await page.locator('[data-dashboard-presentation-type="technical"] [data-dashboard-open-presentation]').click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-presented-date", "2026-06-01");
    await calendar.getByRole("button", { name: "Previous month" }).click();
    await expect(day).toHaveAttribute("aria-pressed", "false");
    await expect(inlineDay).toHaveCount(0);
    expect(await measure()).toEqual(before);

    const today = calendar.getByRole("button", { name: "Go to today" });
    await today.click();
    await expect(today).toBeFocused();
    await expect(calendar.getByRole("button", { name: "Saturday, 9 May 2026", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(inlineDay).toHaveCount(0);
    expect(await measure()).toEqual(before);

    await page.locator(".dashboard-match-selection-actions").evaluate((actions) => { actions.style.minHeight = "24rem"; });
    const taller = await measure();
    expect(taller.nextMatch.height).toBeGreaterThan(before.nextMatch.height);
    if (width >= 720) {
      expectSameRow(taller.leaderboard, taller.nextMatch);
    } else {
      expect(taller.leaderboard).toEqual(before.leaderboard);
    }
    expectCardBelow(taller.birthday, taller.calendar);
    if (width >= 1100) {
      expect(taller.calendar).toEqual(before.calendar);
      expect(taller.birthday).toEqual(before.birthday);
    }
  });
}
