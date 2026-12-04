import { expect, test } from "@playwright/test";
import { createSessionPlannerWorkspaceRenderer } from "../src/modules/session-planner/index.mjs";
import { formatSessionPlannerMatchDayLabel } from "../src/modules/session-planner/session-planner-matchday-label.mjs";

test("Session Planner workspace renderer keeps shell, builder, tools, and history contracts", () => {
  const block = { id: "b1", label: "Block 1", title: "Pressing Wave", focus: "Counter-press" };
  const renderer = createSessionPlannerWorkspaceRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getTeamIdentity: () => ({ name: "Riverside <FC>", initials: "RFC", logoUrl: "" }),
    periodizationOptionLibrary: { matchPhases: ["Attack"], subPhases: ["Build up"] },
    renderSessionPlannerActionIcon: (name) => `<span data-icon="${name}"></span>`,
    renderSessionPlannerBlockList: () => '<article data-session-block="b1">Block</article>',
    renderSessionPlannerDateStrip: () => '<button data-session-date="2026-05-31">31</button>',
    renderSessionPlannerEditableField: (_block, key) => `<label data-session-editable="${key}"></label>`,
    renderSessionPlannerExerciseVisual: () => '<div data-session-visual></div>',
    renderSessionPlannerHeaderField: (_block, key) => `<textarea data-session-field="${key}"></textarea>`,
    renderSessionPlannerLibraryOverlay: () => '<section data-library-overlay></section>',
    renderSessionPlannerLibrarySaveConflictOverlay: () => '<section data-library-conflict></section>',
    renderSessionPlannerMedicalAvailability: () => '<section class="session-medical-availability"></section>',
    renderSessionPlannerPeriodizationOverlay: () => '<section data-periodization-overlay></section>',
    renderSessionPlannerPeriodizationSummary: () => '<section data-periodization-summary></section>',
    renderSessionPlannerPlayerBoard: (_block, { awardAction } = {}) => `<section data-player-board>${awardAction || ""}</section>`,
    renderSessionPlannerPlayerBoardOverlay: () => '<section data-player-board-overlay></section>',
    renderSessionPlannerPostSessionNotesCard: () => '<article data-post-notes></article>',
    renderSessionPlannerPrintOverlay: () => '<section data-print-overlay></section>',
    renderSessionPlannerTacticalboardOverlay: () => '<section data-tactical-overlay></section>',
    renderSessionPlannerVisualPreviewOverlay: () => '<section data-visual-preview></section>',
  });

  const historyContext = {
    entries: [
      {
        id: "h1",
        action: "session.updated",
        beforeBlockCount: 1,
        afterBlockCount: 2,
        beforeSession: {},
        createdAt: "2026-05-31T12:00:00.000Z",
        date: "2026-05-31",
        actor: { name: "Mak" },
      },
    ],
    isAdmin: true,
    loadedDate: "2026-05-31",
    open: true,
    selectedDate: "2026-05-31",
    formatHistoryTime: () => "31 May",
    getHistoryActionLabel: () => "Updated",
    getHistoryActorLabel: () => "Mak",
  };

  const html = renderer.renderWorkspace({
    addMenuOpen: true,
    block,
    historyContext,
    isAdmin: true,
    leaderboardAwardAction: {
      visible: true,
      enabled: true,
      command: { occurredOn: "2026-05-31", title: "Training" },
      reason: "",
      statusLabel: "",
    },
    selectedDate: "2026-05-31",
    selectedDateLabel: "Sunday, 31 May",
    session: { blocks: [block] },
    sessionMatchDayLabel: "MD -1",
    sessionTitle: "Training",
    sessionTotalMinutes: 75,
  });

  expect(html).toContain("session-planner-hero");
  expect(html).toContain('<p class="session-planner-club-name workspace-top-card__club">Riverside &lt;FC&gt;</p>');
  expect(html).toMatch(/session-planner-club-mark workspace-top-card__mark" data-workspace-club-mark aria-hidden="true">\s*<strong>RFC<\/strong>/);
  expect(renderer.renderOfflineWorkspace({ status: "", content: "" })).not.toContain("session-planner-club-name");
  expect(html).toContain("data-session-add-new");
  expect(html).toContain("data-session-save-exercise");
  expect(html).toContain('data-session-delete-block="b1"');
  expect(html).toContain("session-tools-card");
  expect(html).toContain("data-session-preview-visual");
  expect(html).not.toContain("data-session-restore-history");
  expect(html).toContain("data-print-overlay");
  expect(html).toContain('class="session-overview-title">Training</h2>');
  expect(html).toContain('<strong class="session-matchday-chip">MD-1</strong>');
  expect(html).toContain("data-session-open-print");
  expect(html).toContain("data-session-open-leaderboard-award");
  expect(html).toContain('data-session-leaderboard-award-enabled="true"');
  expect(html).toContain('data-session-leaderboard-award-date="2026-05-31"');
  expect(html).toContain('data-session-leaderboard-award-title="Training"');
  expect(html.indexOf("data-player-board")).toBeLessThan(html.indexOf("data-session-open-leaderboard-award"));

  const closedMonthHtml = renderer.renderWorkspace({
    block,
    leaderboardAwardAction: {
      visible: true,
      enabled: false,
      command: null,
      reason: "This Leaderboard month is closed. Points can only be awarded in the active month.",
      statusLabel: "Month closed",
    },
  });
  expect(closedMonthHtml).toContain("Award points · Month closed");
  expect(closedMonthHtml).toContain('data-session-leaderboard-award-enabled="false"');
  expect(closedMonthHtml).toContain("disabled");
  expect(closedMonthHtml).not.toContain("data-session-leaderboard-award-date");

  const futureSessionHtml = renderer.renderWorkspace({
    leaderboardAwardAction: { visible: false, enabled: false, command: null, reason: "" },
  });
  expect(futureSessionHtml).not.toContain("data-session-open-leaderboard-award");

  const longTitleHtml = renderer.renderWorkspace({
    sessionTitle: "Training/IDP + Lift",
  });
  expect(longTitleHtml).toContain('class="session-overview-title is-long">Training/IDP + Lift</h2>');

  const veryLongTitleHtml = renderer.renderWorkspace({
    sessionTitle: "Technical Development and Position Training",
  });
  expect(veryLongTitleHtml).toContain('class="session-overview-title is-very-long"');

  const emptyTools = renderer.renderToolsPanel(null);
  expect(emptyTools).toContain('<p class="session-empty-state">Add a block to draw this session.</p>');
  expect(emptyTools).not.toContain("session-history-panel");

  const dateStrip = renderer.renderDateStrip({
    selectedDate: "2026-05-31",
    sessions: { "2026-05-30": { blocks: [{ id: "b1" }] } },
    hasScheduledSession: (dateValue) => dateValue === "2026-05-29",
  });
  expect(dateStrip).toContain('data-session-date="2026-05-31"');
  expect(dateStrip).toContain("session-date-pill is-active");
  expect(dateStrip.match(/has-session/g)).toHaveLength(2);

  const medicalAvailability = renderer.renderMedicalAvailability({
    all: [
      { record: { id: "r1" }, participation: 75 },
      { record: { id: "r2" }, participation: 100 },
      { record: null, participation: 100 },
    ],
    available: [{ participation: 100 }],
    limited: [{ participation: 75 }],
    unconfirmed: [{ participation: 100 }],
  });
  expect(medicalAvailability).toContain("<span>Availability</span>");
  expect(medicalAvailability).toContain("1 available · 1 limited · 1 not set");
  expect([...medicalAvailability.matchAll(/is-availability-(\d+) has-count/g)].map(([, level]) => level)).toEqual(["75", "100"]);
  expect(renderer.renderMedicalAvailability({ unconfirmed: [{}] })).toContain("1 not set");
  expect(renderer.renderMedicalAvailability({ unconfirmed: [{}] })).not.toContain("session-medical-summary");
});

for (const [weekDate, monday, sunday] of [
  ["2026-10-01", "2026-09-28", "2026-10-04"],
  ["2028-02-29", "2028-02-28", "2028-03-05"],
  ["2027-01-01", "2026-12-28", "2027-01-03"],
  ["2026-03-08", "2026-03-02", "2026-03-08"],
]) {
  test(`Session Planner renders the Monday–Sunday week containing ${weekDate}`, () => {
    const renderer = createSessionPlannerWorkspaceRenderer();
    const html = renderer.renderDateStrip({ selectedDate: weekDate });
    const values = [...html.matchAll(/data-session-date="([^"]+)"/g)].map((match) => match[1]);
    expect(values).toHaveLength(7);
    expect(new Set(values).size).toBe(7);
    expect(values[0]).toBe(monday);
    expect(values.at(-1)).toBe(sunday);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
}

test("Session Planner shortens match day labels and signed offsets", () => {
  const labels = ["Match Day -1", "Matchday", "Match Day +2", "MD − 3", "N/A", "Camp day", ""];
  expect(labels.map(formatSessionPlannerMatchDayLabel)).toEqual(["MD-1", "MD", "MD+2", "MD-3", "", "(Camp day)", ""]);
});
