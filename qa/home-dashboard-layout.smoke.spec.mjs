import { expect, test } from "@playwright/test";

function expectCardBelow(card, anchor) {
  const gap = card.top - anchor.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);
  expect(Math.abs(card.left - anchor.left)).toBeLessThan(1);
  expect(Math.abs(card.width - anchor.width)).toBeLessThan(1);
}

for (const width of [390, 800, 1440]) {
  test(`Home date selection preserves the Schedule and birthdays layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route("**/__home_layout__", (route) => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>',
    }));
    await page.goto("/__home_layout__");
    await page.evaluate(async () => {
      await Promise.all([
        "/styles.css", "/dashboard-chat.css", "/presentation-mode.css",
        "/src/modules/home/home-schedule-preview.css",
        "/src/modules/home/home-upcoming-lineup.css",
        "/src/modules/home/home-leaderboard.css",
        "/src/modules/home/home-birthday.css",
        "/src/modules/home/home-dashboard.css",
      ].map((href) => new Promise((resolve, reject) => {
        const link = document.createElement("link");
        Object.assign(link, { rel: "stylesheet", href, onload: resolve, onerror: reject });
        document.head.append(link);
      })));
      const [{ createDashboardHomeCardsRenderer }, { createDashboardRuntimeController }, { createScheduleHomeMonthRenderer }] = await Promise.all([
        import("/src/modules/home/dashboard-renderer.mjs"),
        import("/src/modules/home/dashboard-runtime-controller.mjs"),
        import("/src/modules/schedule/schedule-home-month-renderer.mjs"),
      ]);
      document.body.innerHTML = '<main class="platform-home-view is-active"><div id="dashboardGrid"></div></main>';
      const dashboardGrid = document.getElementById("dashboardGrid");
      const runtime = createDashboardRuntimeController({
        getUi: () => ({ dashboardGrid }),
        getCurrentUser: () => ({ id: "coach" }),
        canViewLeaderboard: () => true,
        homeContextSelectors: {
          getTodayValue: () => "2026-05-09",
          getHomeContext: () => ({
            myOpenTasks: [], personalOpenTasks: [], delegatedOpenTasks: [], users: [], alerts: [],
          }),
        },
        homeCardsRenderer: createDashboardHomeCardsRenderer(),
        scheduleMonthRenderer: createScheduleHomeMonthRenderer(),
        openPresentationMode: (date) => { dashboardGrid.dataset.presentedDate = date; },
      });
      runtime.bindInteractions();
      runtime.renderCards();
    });

    const measure = () => page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { top: box.top + scrollY, bottom: box.bottom + scrollY, left: box.left, width: box.width };
      };
      return {
        birthday: rect(".dashboard-birthday-card"),
        leaderboard: rect(".dashboard-leaderboard-slot"),
        teamMeeting: rect('[data-dashboard-presentation-type="team"]'),
        calendar: rect(".dashboard-schedule-month-card"),
      };
    });
    const before = await measure();
    expectCardBelow(before.birthday, before.calendar);
    expectCardBelow(before.leaderboard, before.teamMeeting);

    const calendar = page.locator("#dashboardSchedulePreview");
    const day = calendar.getByRole("button", { name: "Sunday, 10 May 2026", exact: true });
    const inlineDay = calendar.locator(".dashboard-schedule-day-panel");
    await expect(day).toHaveAttribute("aria-pressed", "false");
    await day.press("Enter");
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(day).toBeFocused();
    await expect(inlineDay).toHaveCount(0);
    expect(await measure()).toEqual(before);
    await page.locator('[data-dashboard-presentation-type="team"] [data-dashboard-open-presentation]').click();
    await expect(page.locator("#dashboardGrid")).toHaveAttribute("data-presented-date", "2026-05-10");

    await calendar.getByRole("button", { name: "Next month" }).click();
    await expect(calendar.getByRole("heading")).toHaveText("June");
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
  });
}
