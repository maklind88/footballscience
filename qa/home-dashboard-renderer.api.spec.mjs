import { expect, test } from "@playwright/test";
import { createDashboardHomeCardsRenderer } from "../src/modules/home/dashboard-renderer.mjs";
import { birthdaysOn } from "../src/modules/home/home-birthdays.mjs";
import { renderHomeTimeline } from "../src/modules/home/home-day-renderer.mjs";
import { buildPlatformAppearanceConfigFromForm, normalizePlatformAppearanceConfig } from "../src/core/appearance-governance.mjs";

function normalizeUserId(userId) {
  return String(userId ?? "").trim();
}

function renderTestUserLabel(userId) {
  return `User-${normalizeUserId(userId)}`;
}

test("home dashboard renderer emits top-level cards and keeps task ranking semantics", () => {
  const renderer = createDashboardHomeCardsRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderTaskList: (tasks, _users, _currentUser, options = {}) => {
      const visibleTasks = Number.isFinite(Number(options.limit)) ? tasks.slice(0, Number(options.limit)) : tasks;
      return `<div data-task-list-length=\"${visibleTasks.length}\"></div>`;
    },
    resolveUserLabel: renderTestUserLabel,
  });

  const context = {
    currentUser: { id: "u1" },
    users: [{ id: "u1" }, { id: "u2" }, { id: "u3" }],
    myOpenTasks: [
      { id: "1", title: "Owner task", assignedTo: "u1", createdBy: "u1", scope: "team", status: "open", createdAt: "2026-01-01T10:00:00.000Z" },
      { id: "3", title: "Old team task", assignedTo: "u2", createdBy: "u1", scope: "team", status: "open", createdAt: "2026-01-01T09:00:00.000Z" },
    ],
    personalOpenTasks: [{ id: "2", title: "My note", assignedTo: "u1", createdBy: "u1", scope: "personal", status: "open", createdAt: "2026-01-01T11:00:00.000Z" }],
    delegatedOpenTasks: [{ id: "4", title: "Delegated", assignedTo: "u3", createdBy: "u1", scope: "team", status: "open", createdAt: "2026-01-01T12:00:00.000Z" }],
    alerts: [
      { title: "Medical", detail: "Vitals check", tone: "info", focus: "task" },
    ],
    birthdayCalendar: {
      items: [
        {
          id: "p8",
          name: "Ada Midfielder",
          number: "8",
          primaryRole: "8",
          dateLabel: "Jul 24",
          relativeLabel: "In 2 days",
          turningAge: 25,
          nextBirthday: "2026-07-24",
          photoUrl: "https://example.com/ada.jpg",
        },
        {
          id: "p9",
          name: "Bea Defender",
          dateLabel: "Jul 25",
          relativeLabel: "In 3 days",
          turningAge: 26,
          nextBirthday: "2026-07-25",
        },
        {
          id: "p10",
          name: "Clea Striker",
          dateLabel: "Jul 28",
          relativeLabel: "In 6 days",
          turningAge: 22,
          nextBirthday: "2026-07-28",
        },
        {
          id: "p11",
          name: "Daria Winger",
          dateLabel: "Aug 2",
          relativeLabel: "In 11 days",
          turningAge: 24,
          nextBirthday: "2026-08-02",
        },
      ],
      thisMonthCount: 3,
      trackedCount: 4,
      withBirthDateCount: 4,
      missingBirthDateCount: 1,
    },
    todayValue: "2026-01-01",
  };

  const rendered = renderer.render(context, `<option value=\"u1\">Me</option><option value=\"u2\">Coach</option>`);
  expect(rendered).toContain("Top 3");
  expect(rendered).toContain("Coach To-Do");
  expect(rendered).toContain("Player / Team Alerts");
  expect(rendered).not.toContain("dashboard-birthday-card");
  expect(rendered).not.toContain("Next · Jul 24");
  expect(rendered).not.toContain("home-club-tools");
  expect(rendered).not.toContain("Bea Defender");
  expect(rendered).not.toContain("dashboard-birthday-spotlight");
  expect(rendered).not.toContain("dashboard-birthday-countdown");
  expect(rendered).toMatch(/data-dashboard-presentation-type="technical"[\s\S]*dashboard-upcoming-lineup-card/);
  expect(rendered).toContain('aria-label="Upcoming match selection"');
  expect(rendered).not.toContain("dashboard-lineup-pitch");
  expect(rendered).toMatch(/class="dashboard-calendar-stack">\s*<aside\s+id="dashboardSchedulePreview"[^>]*><\/aside>\s*<section class="home-timeline"/);
  expect(rendered).not.toContain('id="leaderboardSummary"');

  const renderedWithLeaderboard = renderer.render({ ...context, canViewLeaderboard: true });
  expect(renderedWithLeaderboard).toContain('id="leaderboardSummary"');
  expect(renderedWithLeaderboard).toContain("dashboard-leaderboard-loading");

  const ranked = renderer.getDashboardTopPriorityTasks(context, 3);
  expect(ranked).toHaveLength(3);
  expect(ranked[0].id).toBe("1");
  expect(ranked.map((task) => task.id)).toContain("1");
  expect(ranked.map((task) => task.id)).toContain("4");
  expect(ranked.map((task) => task.id)).toContain("2");
});

test("Home shows just the selected day's birthdays in the timeline and keeps the upcoming calendar", () => {
  const renderer = createDashboardHomeCardsRenderer();
  const date = "2026-09-12";
  const context = {
    users: [], myOpenTasks: [], personalOpenTasks: [], delegatedOpenTasks: [],
    birthdayCalendar: { items: [
      { name: "Evelyn Ijeh", dateLabel: "Sep 12", nextBirthday: date, relativeLabel: "Today", daysUntil: 0, turningAge: 25 },
      { name: "Bea Defender", dateLabel: "Sep 18", nextBirthday: "2026-09-18", relativeLabel: "In 6 days", turningAge: 26 },
    ] },
  };
  const birthdays = birthdaysOn(context.birthdayCalendar, date);
  const rendered = renderHomeTimeline({ date, rows: [] }, false, null, date, birthdays);
  expect(rendered).toContain('class="home-birthday-calendar"');
  const tomorrow = "2026-09-13";
  const otherDay = renderHomeTimeline({ date: tomorrow, rows: [] }, false, null, date, birthdaysOn(context.birthdayCalendar, tomorrow));
  expect(otherDay).not.toContain("home-birthday-calendar");
  expect(otherDay).not.toContain("home-birthday-row");
  expect(rendered).toContain("home-birthday-row");
  expect(rendered).toContain("Evelyn Ijeh");
  expect(rendered).toContain("Turns 25");
  expect(rendered).not.toContain("No scheduled activities");
  expect(renderHomeTimeline({ date, rows: [] }, false, null, "2026-09-13", birthdays)).toContain("Turned 25");
  expect(rendered).not.toContain("Bea Defender");
  const modal = renderer.renderBirthdayCalendarModal(context);
  expect(modal).toContain("Evelyn Ijeh");
  expect(modal).toContain("25 years");
  expect(modal).toContain("(Today)");
  expect(modal).toContain("Bea Defender");
  expect(modal).toContain("(In 6 days)");
});

test("Birthday rows handle shared dates, duplicate entries and escaped profile fields", () => {
  const date = "2027-01-10";
  const first = { id: "1", name: "Alex <B>", nextBirthday: date, photoUrl: '/image" onload="bad' };
  const second = { id: "2", name: "Alex B", nextBirthday: date, turningAge: 24 };
  const birthdays = birthdaysOn({ next: first, items: [first, second] }, date);
  const html = renderHomeTimeline({ date, rows: [], unavailable: true }, false, null, date, birthdays);
  expect(html.match(/class="home-birthday-row"/g)).toHaveLength(2);
  expect(html.match(/class="home-birthday-calendar"/g)).toHaveLength(1);
  expect(html).toContain("Alex &lt;B&gt;");
  expect(html).not.toContain(' onload="bad');
  expect(html).not.toContain("Turns 0");
  expect(html).toContain("Turns 24");
  expect(html).toContain("Team agenda unavailable");
  expect(html).not.toContain("data-home-activity");
});

test("home dashboard renderer owns the birthday calendar modal", () => {
  const renderer = createDashboardHomeCardsRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderTaskList: () => "<div></div>",
    resolveUserLabel: renderTestUserLabel,
  });

  const rendered = renderer.renderBirthdayCalendarModal({
    birthdayCalendar: {
      items: [
        {
          id: "p8",
          name: "Ada Midfielder",
          number: "88",
          primaryRole: "Central midfield",
          dateLabel: "Jul 24",
          relativeLabel: "Tomorrow",
          turningAge: 25,
          nextBirthday: "2026-07-24",
          photoUrl: "https://example.com/ada.jpg",
        },
        {
          id: "p9",
          name: "Bea Defender",
          number: "4",
          primaryRole: "Centre back",
          dateLabel: "Jul 25",
          relativeLabel: "In 2 days",
          turningAge: 26,
          nextBirthday: "2026-07-25",
        },
        {
          id: "p10",
          name: "Clea Striker",
          number: "9",
          primaryRole: "Forward",
          dateLabel: "Jul 28",
          relativeLabel: "In 5 days",
          turningAge: 22,
          nextBirthday: "2026-07-28",
        },
        {
          id: "p11",
          name: "Daria Winger",
          number: "11",
          primaryRole: "Winger",
          dateLabel: "Aug 2",
          relativeLabel: "In 10 days",
          turningAge: 24,
          nextBirthday: "2026-08-02",
        },
      ],
    },
  });

  expect(rendered).toContain('data-dashboard-birthday-modal');
  expect(rendered).toContain('aria-labelledby="dashboardBirthdayCalendarTitle"');
  expect(rendered).toContain("4 upcoming birthdays");
  expect(rendered).toContain("Ada Midfielder");
  expect(rendered).toContain("Bea Defender");
  expect(rendered).toContain("Clea Striker");
  expect(rendered).toContain("Daria Winger");
  expect(rendered).toContain("#11 · Winger");
  expect(rendered).toContain("24 years");
  expect(rendered).toContain("(In 10 days)");
  expect(rendered).toContain("data-dashboard-modal-close");
});

test("home dashboard renderer applies safe same-type appearance rules", () => {
  const renderer = createDashboardHomeCardsRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderTaskList: () => "<div></div>",
    resolveUserLabel: renderTestUserLabel,
  });
  const context = {
    currentUser: { id: "u1" },
    users: [{ id: "u1" }],
    myOpenTasks: [],
    personalOpenTasks: [],
    delegatedOpenTasks: [],
    alerts: [],
    todayValue: "2026-01-01",
  };
  const appearance = normalizePlatformAppearanceConfig({
    modules: {
      home: {
        density: "compact",
        componentTypes: {
          "home.task-panel": { density: "airy", tone: "contrast" },
          "home.alert-panel": { density: "compact", tone: "pitch" },
        },
        sections: {
          topTasks: { enabled: false },
          todo: { order: 20, title: "Tasks", eyebrow: "Work" },
          alerts: { order: 10, title: "Signals", eyebrow: "Team" },
        },
      },
    },
  });

  const rendered = renderer.render(context, "", appearance);
  expect(rendered).not.toContain("Priority Tasks");
  expect(rendered.indexOf("Signals")).toBeLessThan(rendered.indexOf("Tasks"));
  expect(rendered).toContain("dashboard-appearance-density-airy");
  expect(rendered).toContain("dashboard-appearance-tone-contrast");
  expect(rendered).toContain('data-dashboard-appearance-type="home.task-panel"');
});

test("home dashboard renderer avoids an empty work queue wrapper for presentation-only home", () => {
  const renderer = createDashboardHomeCardsRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderTaskList: () => "<div></div>",
    resolveUserLabel: renderTestUserLabel,
  });
  const context = {
    currentUser: { id: "u1" },
    users: [{ id: "u1" }],
    myOpenTasks: [],
    personalOpenTasks: [],
    delegatedOpenTasks: [],
    alerts: [],
    todayValue: "2026-01-01",
  };
  const appearance = normalizePlatformAppearanceConfig({
    modules: {
      home: {
        sections: {
          topTasks: { enabled: false },
          todo: { enabled: false },
          alerts: { enabled: false },
        },
      },
    },
  });

  const rendered = renderer.render(context, "", appearance);

  expect(rendered).toContain('class="dashboard-presentation-band"');
  expect(rendered).toContain('data-dashboard-presentation-stack="team"');
  expect(rendered).toContain('data-dashboard-presentation-stack="technical"');
  expect(rendered).toContain('data-dashboard-presentation-type="team"');
  expect(rendered).toContain('data-dashboard-presentation-type="technical"');
  expect(rendered).toContain('id="dashboardSchedulePreview"');
  expect(rendered).toMatch(/dashboard-presentation-band[\s\S]*dashboardSchedulePreview/);
  expect(rendered).toContain("Team Meeting");
  expect(rendered).toContain("Technical Staff Meeting");
  expect(rendered).toContain("Team Selection");
  expect(rendered).toContain("No upcoming match");
  expect(rendered).not.toContain("Open schedule");
  expect(rendered).toContain('class="dashboard-panel dashboard-upcoming-lineup-card"');
  expect(rendered).not.toContain("data-dashboard-presentation-date");
  expect(rendered).not.toContain('aria-label="Work queue and alerts"');
});

test("appearance governance builds Home config from form data outside app-runtime", () => {
  const formData = new FormData();
  formData.set("home.density", "compact");
  formData.set("home.theme", "dark");
  formData.set("componentType.home.task-panel.density", "airy");
  formData.set("componentType.home.task-panel.tone", "contrast");
  formData.set("section.todo.enabled", "on");
  formData.set("section.todo.order", "7");
  formData.set("section.todo.eyebrow", "Work");
  formData.set("section.todo.title", "Tasks");
  formData.set("section.alerts.order", "3");
  formData.set("section.alerts.eyebrow", "Unsafe <script>");
  formData.set("section.alerts.title", "Signals");

  const config = buildPlatformAppearanceConfigFromForm(formData, normalizePlatformAppearanceConfig());

  expect(config.modules.home.density).toBe("compact");
  expect(config.modules.home.theme).toBe("dark");
  expect(config.modules.home.componentTypes["home.task-panel"]).toMatchObject({
    density: "airy",
    tone: "contrast",
  });
  expect(config.modules.home.sections.todo).toMatchObject({
    enabled: true,
    order: 7,
    eyebrow: "Work",
    title: "Tasks",
  });
  expect(config.modules.home.sections.alerts.eyebrow).toBe("Player / Team Alerts");
});

test("home dashboard renderer owns tutorial modal markup without popup storage rules", () => {
  const renderer = createDashboardHomeCardsRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderTaskList: () => "<div></div>",
    resolveUserLabel: renderTestUserLabel,
  });

  const rendered = renderer.renderTutorialModal({ shouldShowNext: true });

  expect(rendered).toContain('aria-labelledby="dashboardTutorialTitle"');
  expect(rendered).toContain("Football Science Coaching Platform");
  expect(rendered).toContain('id="dashboardTutorialShowNext" type="checkbox" checked');
  expect(rendered).toContain("data-dashboard-tutorial-never");
});
