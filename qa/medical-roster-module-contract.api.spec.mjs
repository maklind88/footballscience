import { expect, test } from "@playwright/test";
import { createMedicalRosterRenderer } from "../src/modules/medical/index.mjs";

test("Medical roster renderer owns availability workspace and roster rows", () => {
  const player = { id: "p1", name: "Mak Player", number: "8", position: "CM" };
  const availableGuest = { id: "guest-1", name: "Available Guest", number: "91", position: "Forward", rosterType: "guest", countsInSquad: false, status: "available" };
  const blockedGuest = { id: "guest-2", name: "Unavailable Guest", number: "92", position: "Forward", rosterType: "guest", countsInSquad: false, status: "unavailable" };
  const renderer = createMedicalRosterRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    canEditMedicalTeam: () => true,
    canViewPrivateMedicalDetails: () => false,
    formatMedicalDateLabel: () => "31 May",
    formatScheduleDateValue: () => "2026-05-31",
    getActiveMedicalPlayers: () => [player, availableGuest, blockedGuest],
    getFilteredMedicalPlayers: () => [player, availableGuest, blockedGuest],
    getLatestMedicalRecord: () => ({ participation: 75 }),
    getMedicalPlayerSquadAvailabilityBlockReason: (candidate) => candidate.status === "available" || !candidate.status ? "" : "Blocked in Squad Room",
    getMedicalRecommendationActivityContext: () => ({
      isRecommendable: true,
      type: "training",
      quickLabel: "Training",
      activityLabel: "Training",
      availabilityLabel: "Training Availability",
      recommendationLabel: "Training recommendation",
      date: "2026-05-31",
      scheduleLabel: "Training",
    }),
    getMedicalRecordStatus: () => ({ key: "modified", label: "Modified", tone: "modified" }),
    getMedicalRosterPositionGroups: () => [{ position: "CM", players: [player] }],
    getMedicalRosterPositionStats: () => ({ total: 1, full: 0, modified: 1, unavailable: 0, missing: 0 }),
    getMedicalScheduleSummary: () => "Training",
    getMedicalStatusForParticipation: () => "modified",
    getMedicalStatusOptionForDate: () => ({ label: "Modified" }),
    getMedicalVisibleComment: () => "Monitor load",
    getMedicalWindowDates: () => ["2026-05-31"],
    getRosterSearchQuery: () => "",
    getSelectedDate: () => "2026-05-31",
    getSelectedPlayerId: () => "p1",
    getStatusFilter: () => "all",
    isPlayerModalOpen: () => true,
    isTemporaryPlayerProfile: (candidate) => candidate.countsInSquad === false,
    medicalParticipationOptions: [0, 75, 100],
    medicalStatusOptions: [{ key: "modified", label: "Modified" }],
    renderMedicalOperationsSystem: () => '<section class="ops"></section>',
    renderMedicalPlayerAvatar: () => '<span class="avatar"></span>',
    renderMedicalSquadAvailabilityBadge: () => "",
    renderMedicalTemporaryPlayerBadge: () => "",
  });

  const workspace = renderer.renderAvailabilityWorkspace("Saved.");
  expect(workspace).toContain("medical-availability-workspace");
  expect(workspace).toContain("Saved.");
  expect(workspace).toContain("medical-roster-panel");
  expect(workspace).not.toContain("medical-metrics-grid");
  expect(workspace).not.toContain("medical-date-strip");
  expect(workspace).not.toContain("medical-header-dates");
  expect(workspace.indexOf("data-medical-roster-search")).toBeLessThan(workspace.indexOf("data-medical-date-picker"));
  expect(workspace.indexOf("data-medical-roster-search")).toBeLessThan(workspace.indexOf("data-medical-status-filter"));
  expect(workspace.indexOf("data-medical-status-filter")).toBeLessThan(workspace.indexOf("data-medical-date-picker"));
  expect(workspace).toContain('placeholder="Search Player"');
  expect(workspace).toContain('aria-label="Search Player"');
  expect(workspace).toContain('class="medical-player-search-icon" aria-hidden="true"');
  expect(workspace).toContain("Mak Player");
  expect(workspace).toContain("Available Guest");
  expect(workspace).not.toContain("Unavailable Guest");
  expect(workspace).toContain("<strong>Training guests</strong>");
  expect(workspace).toContain("<p>1 player</p>");
  expect(workspace).toContain("medical-position-count\">1 player</span>");
  expect(workspace).toContain("<span>1 modified</span>");
  expect(workspace).not.toContain("<span>0 full</span>");
  expect(workspace).not.toContain("<span>0 unavailable</span>");
  expect(workspace).not.toContain("<span>0 not set</span>");
  expect(workspace).toContain("data-medical-quick-recommend");
  expect(workspace).toContain("data-medical-quick-clear");
  expect(workspace).toContain("medical-quick-rec-row has-clear");
  expect(workspace).not.toContain("medical-bulk-panel");
  expect(workspace).not.toContain("data-medical-bulk-toggle");
  expect(renderer.renderRosterSetup()).toContain("medicalRosterImportForm");
  expect(renderer.renderNewPlayerCard()).toContain("medicalNewPlayerForm");
});

test("Medical header renders a Sunday-to-Saturday week across month and year boundaries", () => {
  const renderer = createMedicalRosterRenderer({
    getSelectedDate: () => "2027-01-01",
    formatScheduleDateValue: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    formatMedicalDateLabel: value => value,
    getMedicalScheduleSummary: () => "Training & recovery",
    getMedicalRecommendationActivityContext: date => ({ isRecommendable: date === "2027-01-01" }),
  });
  const html = renderer.renderDateStrip();
  expect([...html.matchAll(/data-medical-set-date="([^"]+)"/g)].map(match => match[1])).toEqual([
    "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html.match(/has-activity/g)).toHaveLength(1);
  expect(html).toContain('data-medical-shift-date="-7"');
  expect(html).toContain('data-medical-shift-date="7"');
  expect(html).toContain("Training &amp; recovery");
  expect(html).not.toContain("data-medical-date-picker");
});
