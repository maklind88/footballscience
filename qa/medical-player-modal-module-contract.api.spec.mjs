import { expect, test } from "@playwright/test";
import { createMedicalPlayerModalRenderer } from "../src/modules/medical/index.mjs";

test("Medical player modal renderer keeps edit and coach-safe modal contracts", () => {
  const player = { id: "p1", name: "Mak Player", number: "8", position: "CM" };
  const record = {
    participation: 75,
    status: "modified",
    actualParticipation: "not-logged",
    rtpPhase: "phase-2",
    coachNote: "Limit sprinting",
    shareWithCoach: true,
  };
  const baseOptions = {
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    formatMedicalDateLabel: (value) => value,
    getLatestMedicalRecord: () => record,
    getMedicalCoachComment: () => "Limit sprinting",
    getMedicalPlayerSquadAvailabilityBlockReason: () => "",
    getMedicalRecommendationActivityContext: () => ({
      isRecommendable: true,
      type: "training",
      recommendationLabel: "Training recommendation",
      blockReason: "",
    }),
    getMedicalRecordStatus: () => ({ label: "Modified", tone: "modified" }),
    getMedicalRtpPhaseForRecommendation: () => "phase-2",
    getMedicalRtpPhaseOption: () => ({ label: "Phase 2" }),
    getMedicalStatusForParticipation: () => "modified",
    getMedicalStatusOption: () => ({ defaultParticipation: 75 }),
    getMedicalStatusOptionForDate: () => ({ label: "Modified" }),
    getMedicalWindowDates: () => ["2026-05-31"],
    getMedicalPlayerRestrictedLogRecords: () => [record],
    getPlayerModalOpen: () => true,
    getPlayerModalTab: () => "availability",
    getSelectedDate: () => "2026-05-31",
    getSelectedMedicalPlayer: () => player,
    medicalActualParticipationFallback: "not-logged",
    medicalPlayerModalTabOptions: [
      { key: "availability", label: "Availability" },
      { key: "plan", label: "Plan" },
      { key: "profile", label: "Profile" },
    ],
    normalizeMedicalPlayerModalTab: (tab) => tab,
    renderMedicalActualPresets: () => '<div data-actual-presets></div>',
    renderMedicalClearanceChecklist: () => '<section data-clearance></section>',
    renderMedicalInjuryPlanForm: () => '<form id="medicalInjuryPlanForm"></form>',
    renderMedicalLog: () => '<article data-medical-log></article>',
    renderMedicalLogCard: () => '<article data-log-card></article>',
    renderMedicalNewPlayerCard: () => '<article data-new-player></article>',
    renderMedicalPlanListCard: () => '<article data-plan-list></article>',
    renderMedicalRtpProgramCard: () => '<article data-rtp-program-card></article>',
    renderMedicalActualParticipationOptions: () => '<option value="not-logged">Not logged</option>',
    renderMedicalParticipationOptions: () => '<option value="75">75%</option>',
    renderMedicalPlayerAvatar: () => '<span data-avatar></span>',
    renderMedicalPlayerProfileSummary: () => '<section data-profile-summary></section>',
    renderMedicalRecommendationPresets: () => '<div data-recommendation-presets></div>',
    renderMedicalRtpPhaseOptions: () => '<option value="phase-2">Phase 2</option>',
    renderMedicalStatusOptions: () => '<option value="modified">Modified</option>',
  };

  const editRenderer = createMedicalPlayerModalRenderer({
    ...baseOptions,
    canEditMedicalTeam: () => true,
  });
  const editModal = editRenderer.renderPlayerModal();
  expect(editModal).toContain("medical-modal-card");
  expect(editModal).toContain("data-medical-modal-tab");
  expect(editModal).toContain('id="medicalRecommendationForm"');
  expect(editModal).toContain("data-medical-recommendation-preview");
  expect(editModal).toContain("data-medical-close-modal");

  const coachRenderer = createMedicalPlayerModalRenderer({
    ...baseOptions,
    canEditMedicalTeam: () => false,
  });
  const coachModal = coachRenderer.renderPlayerModal();
  expect(coachModal).toContain("medical-coach-modal");
  expect(coachModal).toContain("Approved Share");
  expect(coachModal).not.toContain("Coach Availability");
  expect(coachModal).not.toContain("medical-coach-safe-grid");
  expect(coachModal).toContain("medical-modal-current");
  expect(coachModal).toContain("RTP:");
  expect(coachModal).toContain("Next 7 Days");
  expect(coachModal).toContain("Limit sprinting");

  const selectedPanel = editRenderer.renderSelectedPanel();
  expect(selectedPanel).toContain('id="medicalSidebarRecommendationForm"');
  expect(selectedPanel).toContain('id="medicalPlayerProfileForm"');
  expect(selectedPanel).toContain("data-rtp-program-card");
  expect(selectedPanel).toContain('data-medical-remove-player="p1"');
  expect(selectedPanel).toContain("data-medical-log");

  const planTabRenderer = createMedicalPlayerModalRenderer({
    ...baseOptions,
    canEditMedicalTeam: () => true,
    getPlayerModalTab: () => "plan",
  });
  // Each saved plan now owns its program, never a second player-level selection.
  expect(planTabRenderer.renderPlayerModal()).toContain("data-plan-list");
  expect(planTabRenderer.renderPlayerModal()).not.toContain("data-rtp-program-card");

  const profileTabRenderer = createMedicalPlayerModalRenderer({
    ...baseOptions,
    canEditMedicalTeam: () => true,
    getPlayerModalTab: () => "profile",
  });
  const profile = profileTabRenderer.renderPlayerModal();
  expect(profile).toContain("data-profile-summary");
  expect(profile).toContain("data-log-card");
  expect(profile).not.toContain("data-rtp-program-card");
  expect(profile).not.toContain("medical-modal-current");
});

test("Player Rehab never mixes an old program with an active case or exposes private exercises to coaches", () => {
  const exercises = Array.from({ length: 5 }, (_, index) => ({
    title: `Movement ${index}`, phase: "Rehab", dose: "2 x 5", detail: "Check <response>",
  }));
  const plan = {
    id: "case-1", injuryType: "Current case", medicalBoard: { exercises },
    rtpProgramExercises: ["Movement 0 | Rehab | 2 x 5 | Check <response>", "Separate starter"],
    rtpProgramNextSteps: ["Read <notes>"], rtpProgramTracker: { nextSteps: ["passed"] },
  };
  const render = (active, canEdit = true) => createMedicalPlayerModalRenderer({
    getPlayerModalOpen: () => true, getPlayerModalTab: () => "rehab",
    normalizeMedicalPlayerModalTab: value => value,
    getSelectedMedicalPlayer: () => ({ id: "p1", name: "Test" }),
    getSelectedDate: () => "2026-09-08", getLatestMedicalRecord: () => null,
    getMedicalRecordStatus: () => ({ tone: "unset" }), getMedicalStatusOptionForDate: () => ({ label: "" }),
    getMedicalRecommendationActivityContext: () => ({}), getMedicalPlayerSquadAvailabilityBlockReason: () => "",
    getMedicalStatusForParticipation: () => "", getMedicalRtpPhaseForRecommendation: () => "",
    formatMedicalDateLabel: value => value, renderMedicalPlayerAvatar: () => "",
    getMedicalWindowDates: () => [], getMedicalCoachComment: () => "",
    getActiveMedicalInjuryPlan: () => active, canEditMedicalTeam: () => canEdit,
    renderMedicalRtpProgramCard: () => "Expired plan",
  }).renderPlayerModal();
  const active = render(plan);
  expect(active).toContain('data-medical-open-program-detail="case-1"');
  expect(active).toContain("Movement 4");
  expect(active.match(/Movement 0/g)).toHaveLength(1);
  expect(active).toContain("Separate starter");
  expect(active).toContain("Read &lt;notes&gt;");
  expect(active).not.toContain("<response>");
  expect(active).toContain("1 of 1 passed");
  expect(active).not.toContain("Expired plan");
  expect(render({ id: "case-2" })).toContain('data-rehab-agenda="case-2"');
  expect(render({ id: "case-2" })).not.toContain("No exercises assigned");
  expect(render(plan, false)).not.toContain("data-rehab-agenda");
  expect(render(null)).not.toContain("Expired plan");
  expect(render(plan, false)).not.toMatch(/Movement 0|Separate starter|Current case|Expired plan/);
});
