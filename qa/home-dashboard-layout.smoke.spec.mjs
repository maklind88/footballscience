import { expect, test } from "@playwright/test";

function expectCardBelow(card, anchor) {
  const gap = card.top - anchor.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);
  expect(Math.abs(card.left - anchor.left)).toBeLessThan(1);
  expect(Math.abs(card.width - anchor.width)).toBeLessThan(1);
}

for (const width of [390, 800, 1440]) {
  test(`Home birthdays follow the Schedule card when it grows at ${width}px`, async ({ page }) => {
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
      const [{ createDashboardHomeCardsRenderer }, { createScheduleHomeMonthRenderer }] = await Promise.all([
        import("/src/modules/home/dashboard-renderer.mjs"),
        import("/src/modules/schedule/schedule-home-month-renderer.mjs"),
      ]);
      const home = createDashboardHomeCardsRenderer().render({
        myOpenTasks: [], personalOpenTasks: [], delegatedOpenTasks: [],
        users: [], alerts: [], canViewLeaderboard: true,
      }, "");
      document.body.innerHTML = `<main class="platform-home-view is-active"><div id="dashboardGrid">${home}</div></main>`;
      const calendar = document.querySelector("#dashboardSchedulePreview");
      const monthRenderer = createScheduleHomeMonthRenderer();
      const date = "2026-05-09";
      const renderCalendar = (selectedDate = "") => {
        calendar.innerHTML = monthRenderer.render({ todayValue: date, monthValue: date, selectedDate });
      };
      renderCalendar();
      calendar.addEventListener("click", (event) => {
        const selectedDay = event.target.closest("[data-dashboard-select-schedule-date]");
        if (selectedDay) renderCalendar(selectedDay.dataset.dashboardSelectScheduleDate);
      });
      calendar.addEventListener("keydown", (event) => {
        if (event.key === "Escape") renderCalendar();
      });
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

    const day = page.getByRole("button", { name: "Saturday, 9 May 2026", exact: true });
    await day.click();
    const expanded = await measure();
    expect(expanded.calendar.bottom - before.calendar.bottom).toBeGreaterThan(60);
    expectCardBelow(expanded.birthday, expanded.calendar);
    expect(expanded.leaderboard).toEqual(before.leaderboard);
    await page.screenshot({ path: test.info().outputPath(`home-calendar-expanded-${width}.png`), fullPage: true });

    await day.press("Escape");
    expect(await measure()).toEqual(before);
  });
}
