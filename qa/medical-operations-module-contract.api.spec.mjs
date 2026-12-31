import { expect, test } from "@playwright/test";
import { createMedicalOperationsRenderer, getMedicalRtpActionQueueSummary, medicalOperationsTabOptions } from "../src/modules/medical/index.mjs";

test("Medical operations renderer owns operations tabs, private system, and coach-safe summary", () => {
  expect(medicalOperationsTabOptions.map((tab) => tab.key)).toEqual([
    "availability",
    "signals",
    "cases",
    "programs",
    "history",
    "rtp-library",
    "season",
    "recovery",
  ]);
  expect(medicalOperationsTabOptions.map((tab) => tab.label)).toEqual([
    "Availability",
    "Inbox",
    "Cases",
    "Rehab",
    "History",
    "RTP Library",
    "Reports",
    "Recovery",
  ]);

  const signal = {
    player: { id: "p1", name: "Mak Player", position: "CM" },
    record: { participation: 75 },
    status: { label: "Modified" },
    trailing: { average: 80, records: [1, 2] },
    actionTone: "medium",
    tone: "medium",
    actionLabel: "Review soon",
    primaryActionDriver: "RTP review",
    actionSeverity: 2,
    label: "Monitor",
    drivers: [{ label: "75% recommendation", severity: 2 }],
    activePlan: null,
  };
  const clearSignal = {
    player: { id: "p3", name: "Clear Player", position: "GK" },
    record: null,
    status: { label: "Not set" },
    trailing: { average: null, records: [] },
    actionTone: "clear",
    tone: "clear",
    actionLabel: "No action",
    primaryActionDriver: "No action required",
    actionSeverity: 0,
    label: "Clear",
    drivers: [],
    activePlan: null,
  };
  const summary = {
    actionSignals: [signal],
    signals: [signal, clearSignal],
    activeCases: [
      {
        player: signal.player,
        plan: {
          id: "plan-1",
          injuryType: "Hamstring Strain",
          bodyArea: "Posterior thigh",
          startDate: "2026-05-20",
          endDate: "2026-06-10",
          participation: 50,
          rtpPhase: "modified-team",
          rtpLibraryProfileId: "hamstring-strain",
          rtpLibraryProfileName: "Hamstring Strain",
          rtpLibraryEvidenceLevel: "Moderate to high",
          rtpProgramLoadText: ["Speed"],
          rtpProgramRiskFactors: ["Fatigue"],
          rtpProgramWarningPoints: ["Stop if sore"],
          rtpProgramGateCriteria: ["pain-free maximal isometric contraction"],
          rtpProgramExercises: ["Nordic hamstring progression | phase: full | demand: max velocity"],
          rtpProgramNextSteps: ["linear sprint exposure"],
          rtpProgramHoldRules: ["pain with walking after 48 hours"],
          medicalBoard: {
            exercises: [
              {
                id: "exercise-1",
                title: "Nordic hamstring progression",
                phase: "Strength",
                dose: "3 sets x 5 reps",
                focusArea: "posterior-thigh",
                detail: "Stop if sprint pain increases next day.",
              },
            ],
          },
          rtpProgramTracker: {
            gateCriteria: ["passed"],
            nextSteps: ["in-progress"],
            holdRules: ["hold"],
          },
        },
        severity: { tone: "medium", label: "Moderate" },
        daysRemaining: 10,
        elapsedDays: 4,
        review: { label: "Review due" },
        clearance: { signOffCount: 1, gatePassCount: 0 },
      },
      {
        player: { id: "p2", name: "Case Player", position: "CB" },
        plan: {
          id: "plan-2",
          injuryType: "ACL reconstruction",
          bodyArea: "Knee",
          startDate: "2026-05-18",
          endDate: "2026-08-10",
          participation: 0,
          rtpPhase: "medical-restriction",
        },
        severity: { tone: "high", label: "Major" },
        daysRemaining: 60,
        elapsedDays: 14,
        review: { label: "RTP starter needed" },
        clearance: { signOffCount: 0, gatePassCount: 0 },
      },
    ],
    clearanceBlockers: [],
    actionRequired: 1,
    actualMissing: 0,
    season: {
      plans: [],
      activeCount: 0,
      returnedCount: 0,
      managedDays: 0,
      unavailableDays: 0,
      major: 0,
      moderate: 0,
      minor: 0,
      light: 0,
      topPlayerDays: [],
    },
  };
  signal.activePlan = summary.activeCases[0].plan;
  const renderer = createMedicalOperationsRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    formatMedicalDateLabel: () => "31 May",
    getMedicalCoachHandoverItems: () => [{ id: "note-1" }],
    getMedicalDailyStats: () => ({ fullCount: 8, modifiedCount: 2, unavailableCount: 1, unloggedCount: 3 }),
    getMedicalMonthAverageStats: () => ({ averageParticipation: 82 }),
    getMedicalHistoryDateFilter: () => "all",
    getMedicalHistoryEvents: () => [
      { player: signal.player, date: "2026-05-31", type: "Recommendation", title: "75% / Modified", detail: "RTP", coachShared: true },
      { player: { id: "p2", name: "Ava Player", position: "CB" }, date: "2026-05-30", type: "Case opened", title: "ACL", detail: "Medical restriction / 0%", coachShared: false },
    ],
    getMedicalHistoryPlayerFilter: () => "all",
    getMedicalHistorySearchQuery: () => "",
    getMedicalRtpPhaseOption: () => ({ label: "Return to train" }),
    getMedicalWindowAverage: () => 76,
    medicalClearanceRoles: [{ key: "doctor" }],
    medicalLoadGateOptions: [{ key: "load" }],
    renderMedicalCoachHandoverPanel: () => '<section class="handover"></section>',
    renderMedicalDailyHuddle: () => '<section class="huddle"></section>',
    renderMedicalMetric: (label, value, meta = "", tone = "") =>
      `<article class="medical-metric-card medical-metric-card-${tone || "neutral"}">${label}:${value}:${meta}</article>`,
  });

  expect(renderer.renderTopMenu("availability", [{ key: "availability", label: "Availability" }])).toContain("medical-ops-top-menu");
  expect(renderer.renderSignalDrivers(signal)).toContain("75% recommendation");
  const overviewMarkup = renderer.renderOverview(summary, "2026-05-31");
  expect(overviewMarkup).toContain("Medical Briefing");
  const privateMarkup = renderer.renderPrivateSystem(summary, "signals", "2026-05-31");
  expect(privateMarkup).toContain("medical-operations-system");
  expect(privateMarkup).toContain('data-medical-wellness-team="inbox"');
  expect(privateMarkup).not.toContain("medical-ops-signals-table");
  expect(privateMarkup).not.toContain("Mak Player");
  expect(privateMarkup).not.toContain("Clear Player");
  const casesMarkup = renderer.renderPrivateSystem(summary, "cases", "2026-05-31");
  expect(casesMarkup).toContain("Active Cases");
  expect(casesMarkup).toContain("Clearance &amp; return to play");
  expect(casesMarkup).toContain("Next step");
  expect(casesMarkup).not.toContain("medical-rtp-action-queue");
  expect(casesMarkup).not.toContain("medical-rtp-action-metrics");
  expect(casesMarkup).toContain("Review hold");
  expect(casesMarkup).toContain('data-medical-rtp-focus="review-date"');
  expect(casesMarkup).toContain("Set review date");
  expect(casesMarkup).toContain('data-medical-rtp-focus="hold"');
  expect(casesMarkup).toContain('data-medical-rtp-focus-group="holdRules"');
  expect(casesMarkup).toContain('data-medical-rtp-focus-index="0"');
  expect(casesMarkup).toContain("Hamstring Strain");
  expect(casesMarkup).toContain("Gate criteria");
  expect(casesMarkup).toContain("Exercise starters");
  expect(casesMarkup).toContain("Nordic hamstring progression");
  expect(casesMarkup).toContain("Tracker");
  expect(casesMarkup).toContain("1/3 passed");
  expect(casesMarkup).toContain("Hold: pain with walking after 48 hours");
  expect(casesMarkup).toContain("Medical plan for Mak Player");
  expect(casesMarkup).not.toContain("RTP Starter Queue");
  expect(casesMarkup).not.toContain("medical-rtp-case-linker");
  expect(casesMarkup).toContain("Load focus");
  expect(casesMarkup).toContain("Risk watch");
  expect(casesMarkup).toContain("Warning point");
  const cases = casesMarkup.split('<article class="medical-case-item"').slice(1);
  expect(cases).toHaveLength(2);
  expect(cases[0]).toContain("Moderate to high");
  expect(cases[0]).toContain("RTP review");
  expect(cases[1]).not.toContain("RTP review");
  expect(cases[0]).toContain('data-medical-open-program-detail="plan-1"');
  expect(cases[0]).toContain("Hold: pain with walking after 48 hours");
  expect(cases[1]).not.toContain("Hold:");
  expect(cases[1]).toContain('data-medical-edit-injury-plan="plan-2"');
  expect(cases[1]).toContain('data-medical-open-program-detail="plan-2"');
  const noPlan = renderer.renderCases({ actionSignals: [{ ...signal, activePlan: null,
    actionDrivers: [{ label: "75% without active plan", severity: 2 }] }] });
  expect(noPlan).toContain("Needs attention (1)");
  expect(noPlan).toContain("75% without active plan");
  expect(noPlan).toContain('data-medical-select-player="p1"');
  expect(noPlan).not.toContain("data-no-plan hidden");
  expect(noPlan).not.toContain("data-medical-edit-injury-plan");
  expect(noPlan).not.toContain("No active clinical cases");
  const emptyCasesMarkup = renderer.renderPrivateSystem({ ...summary, activeCases: [], actionSignals: [] }, "cases", "2026-05-31");
  expect(emptyCasesMarkup).toContain("No active clinical cases today.");
  expect(emptyCasesMarkup).not.toContain("medical-rtp-case-workspace");
  const programsMarkup = renderer.renderPrivateSystem(summary, "programs", "2026-05-31");
  expect(programsMarkup).toContain("medical-rtp-programs-workspace");
  expect(programsMarkup).toContain("medical-programs-layout");
  expect(programsMarkup).toContain('data-medical-program-view="list"');
  expect(programsMarkup).toContain("data-medical-program-list-panel");
  expect(programsMarkup).toContain("Rehab programs");
  expect(programsMarkup).toContain("Player programs");
  const menu = renderer.renderTopMenu("recovery", medicalOperationsTabOptions);
  expect(menu).not.toContain("medical-submenu");
  expect(menu).not.toContain('data-medical-ops-tab="recovery"');
  expect(menu).toMatch(/>Reports<\/button>\s*<button[^>]*data-medical-ops-tab="history"\s*aria-pressed="true"[^>]*>History/);
  expect(programsMarkup).toContain('data-medical-subtab="rtp-library"');
  expect(programsMarkup).toContain('data-medical-rtp-exercise-open="plan-2"');
  expect(programsMarkup).toContain("<strong>1 exercise</strong>");
  expect(programsMarkup).not.toContain('data-medical-create-program="p1"');
  expect(programsMarkup).not.toContain('data-medical-create-program="p2"');
  expect(programsMarkup).toContain("2 active");
  const samePlayer = renderer.renderPrivateSystem({
    ...summary,
    activeCases: [...summary.activeCases, {
      player: signal.player, plan: { id: "another-plan", injuryType: "Shoulder" },
    }],
  }, "programs", "2026-05-31");
  expect(samePlayer).toContain("3 active");
  expect(samePlayer).toContain('data-medical-open-program-detail="another-plan"');
  expect(samePlayer).not.toContain("100% recommended");
  expect(samePlayer).not.toContain('data-medical-create-program="p1"');
  expect(programsMarkup).toContain("Create program");
  expect(programsMarkup).not.toContain("<h3>Field Board</h3>");
  expect(programsMarkup).toContain('aria-label="Field board for ');
  expect(programsMarkup).toContain("medical-field-preview");
  expect(programsMarkup).toContain("Mak Player");
  expect(programsMarkup).toContain("Case Player");
  expect(programsMarkup).toContain("Clear Player");
  expect(programsMarkup).toContain("Hamstring Strain");
  expect(programsMarkup).toContain("Return to train");
  expect(programsMarkup).toContain('data-medical-open-program-detail="plan-1"');
  expect(programsMarkup).toContain('data-medical-create-program="p3"');
  expect(programsMarkup).toContain('session-pitch-diagram-mode-full"');
  expect(programsMarkup).not.toContain("session-pitch-diagram-landscape");
  expect(programsMarkup).toContain("session-pitch-goal-photo");
  expect(programsMarkup).toContain("medical-field-player");
  expect(programsMarkup).not.toContain("data-session-tactical-canvas");
  expect(programsMarkup).toContain("Individual rehab program");
  expect(programsMarkup).toMatch(/data-medical-exercise-add="plan-1"[^>]*>Add exercise</);
  expect(programsMarkup).toContain('data-medical-exercise-create="plan-1">Create exercise</button>');
  expect(programsMarkup).toContain('data-medical-rtp-exercise-open="plan-1">Choose from library</button>');
  expect(programsMarkup).not.toContain("rehab-review-heading");
  expect(programsMarkup).not.toContain("Set review criteria");
  expect(programsMarkup).not.toContain("Set review date");
  expect(programsMarkup).toContain("Review progress");
  expect(programsMarkup).toContain("Hold: pain with walking after 48 hours");
  expect(programsMarkup).toContain("rehab-training");
  expect(programsMarkup).not.toContain("medical-program-phase-rail");
  expect(programsMarkup).toContain("medical-program-secondary-tool");
  expect(programsMarkup).toContain("Nordic hamstring progression");
  expect(programsMarkup).toContain("3 sets x 5 reps");
  expect(programsMarkup).toContain("Posterior thigh");
  expect(programsMarkup).toContain("data-medical-board-exercise-form");
  expect(programsMarkup).not.toContain("medical-rtp-program-guide-loader");
  expect(programsMarkup).not.toContain("medical-rtp-programs-stats");
  expect(programsMarkup).not.toContain("Program starters");
  expect(programsMarkup).not.toContain("medical-rtp-program-activation");
  expect(programsMarkup).not.toContain("Program workflow");
  expect(programsMarkup).not.toContain("Convert an active Medical case into a player RTP program");
  expect(programsMarkup).not.toContain("medical-rtp-programs-header");
  expect(programsMarkup).not.toContain("Medical-owned RTP command center");
  expect(programsMarkup).not.toContain("One flow: player case, Library guide, Medical Plan, Player Profile");
  expect(programsMarkup).not.toContain("medical-rtp-case-workspace");
  expect(programsMarkup).not.toContain("Saved Medical Plans using RTP Library starters");
  expect(programsMarkup).not.toContain("medical-rtp-exercise-drawer");
  expect(programsMarkup).not.toContain("medical-rtp-exercise-launcher");
  expect(programsMarkup).toContain("medical-programs-resource-bar");
  expect(programsMarkup).toContain("data-medical-rtp-exercise-open");
  expect(programsMarkup).toContain("data-medical-rtp-exercise-overlay");
  expect(programsMarkup).toContain("Browse exercises");
  expect(programsMarkup).not.toContain("Clinical exercise catalogue for RTP programs");
  expect(programsMarkup).not.toContain("medical-rtp-exercise-catalog-card");
  expect(programsMarkup).not.toContain("RTP Starter Queue");
  expect(programsMarkup).not.toContain("medical-rtp-case-linker");
  expect(programsMarkup).not.toContain("RTP Action Queue");
  const selectedProgramsMarkup = renderer.renderPrivateSystem(
    { ...summary, selectedMedicalBoardPlanId: "plan-1" },
    "programs",
    "2026-05-31"
  );
  expect(selectedProgramsMarkup).toContain('data-medical-program-view="detail"');
  expect(selectedProgramsMarkup).toContain("data-medical-programs-back");
  expect(selectedProgramsMarkup).toContain("Medical RTP program");
  expect(selectedProgramsMarkup).toContain("Mak Player");
  expect(selectedProgramsMarkup).toContain("Individual rehab program");
  expect(selectedProgramsMarkup).toContain("Before progressing");
  expect(selectedProgramsMarkup).toContain("Stop or review if");
  expect(selectedProgramsMarkup).toContain("Nordic hamstring progression");
  const emptyProgramsMarkup = renderer.renderPrivateSystem(
    {
      ...summary,
      signals: [clearSignal],
      actionSignals: [],
      activeCases: [],
      clearanceBlockers: [],
      actionRequired: 0,
    },
    "programs",
    "2026-05-31"
  );
  expect(emptyProgramsMarkup).toContain('data-medical-program-view="list"');
  expect(emptyProgramsMarkup).toContain("No active programs");
  expect(emptyProgramsMarkup).toContain("Create program");
  expect(emptyProgramsMarkup).not.toContain("data-medical-board-canvas");
  expect(emptyProgramsMarkup).not.toContain("data-medical-open-board-plan");
  const rtpMarkup = renderer.renderPrivateSystem(summary, "rtp-library", "2026-05-31");
  expect(rtpMarkup).not.toContain("medical-rtp-library-hero");
  expect(rtpMarkup).not.toContain("<h2>RTP Library</h2>");
  expect(rtpMarkup).not.toContain("Medical-safe injury knowledge");
  expect(rtpMarkup).toContain("Find an injury");
  expect(rtpMarkup).toContain("Movement / demand");
  expect(rtpMarkup).toContain("Injury guides");
  expect(rtpMarkup).toContain("Common football guides");
  expect(rtpMarkup).not.toContain("RTP Exercise Bank");
  expect(rtpMarkup).not.toContain("Professional exercise catalogue");
  expect(rtpMarkup).not.toContain('data-medical-rtp-exercise-catalog');
  expect(rtpMarkup).not.toContain('data-medical-rtp-exercise-search');
  expect(rtpMarkup).not.toContain('data-medical-rtp-exercise-filter="tissue"');
  expect(rtpMarkup).not.toContain('data-medical-rtp-exercise-filter="phase"');
  expect(rtpMarkup).not.toContain('data-medical-rtp-exercise-filter="risk"');
  expect(rtpMarkup).toContain("Create guide draft");
  expect(rtpMarkup).not.toContain("Medical authoring");
  expect(rtpMarkup).toContain("Template only. Custom guide saving is not available.");
  expect(rtpMarkup).toContain("Copy guide template");
  expect(rtpMarkup).toContain('data-medical-rtp-library-filter="body"');
  expect(rtpMarkup).toContain("24</strong> shown");
  expect(rtpMarkup).toContain("Load 24 more");
  expect(rtpMarkup).toContain("data-body-group");
  expect(rtpMarkup).toContain('data-medical-rtp-library-filter="movement"');
  expect(rtpMarkup).toContain("data-clinical-symptoms");
  expect(rtpMarkup).toContain("data-clinical-mechanism");
  expect(rtpMarkup).toContain("data-clinical-red-flags");
  expect(rtpMarkup).toContain("data-clinical-position-demand");
  expect(rtpMarkup).not.toContain('data-medical-rtp-library-filter="position"');
  expect(rtpMarkup).not.toContain('data-medical-rtp-library-filter="season"');
  expect(rtpMarkup).not.toContain('data-medical-rtp-library-filter="sex"');
  expect(rtpMarkup).not.toContain('data-medical-rtp-library-filter="level"');
  expect(rtpMarkup).not.toContain("Search injury, system, body area, symptom, position or risk");
  expect(rtpMarkup).not.toContain("Open profile");
  expect(rtpMarkup).not.toContain("Evidence and expert consensus are separated in every profile.");
  expect(rtpMarkup).toContain('data-medical-open-rtp-profile="hamstring-strain"');
  expect(rtpMarkup).toContain('data-medical-open-rtp-profile="distal-hamstring-injury"');
  expect(rtpMarkup).toContain('data-medical-rtp-profile-modal');
  expect(rtpMarkup).not.toContain('data-medical-rtp-profile-modal="hamstring-strain"');
  expect(rtpMarkup).toContain('role="dialog"');
  expect(rtpMarkup).toContain('aria-haspopup="dialog"');
  expect(rtpMarkup).not.toContain("<details");
  expect(rtpMarkup).not.toContain("<summary");
  expect(rtpMarkup).toContain("200</strong> guides");
  const historyMarkup = renderer.renderHistory();
  expect(historyMarkup).toContain("data-medical-history-filter-form");
  expect(historyMarkup).toContain("data-medical-history-search");
  expect(historyMarkup).toContain("data-medical-history-date-filter");
  expect(historyMarkup).toContain("data-medical-history-player-filter");
  expect(historyMarkup).toContain("Recommendation");
  const checkins = renderer.renderPrivateSystem(summary, "season", "2026-05-31");
  expect(checkins).toContain('data-medical-wellness-team="checkins"');
  expect(checkins).not.toContain("data-medical-reports-workspace");
  const reportsMarkup = renderer.renderPrivateSystem(summary, "history", "2026-05-31");
  expect(reportsMarkup).not.toContain('data-medical-wellness-team="checkins"');
  expect(reportsMarkup).toContain("data-medical-reports-workspace");
  expect(reportsMarkup).toContain("Availability report");
  expect(reportsMarkup).toContain("31 May");
  expect(reportsMarkup).toContain("Full:8:100%");
  expect(reportsMarkup).toContain("Modified:2:10-75%");
  expect(reportsMarkup).toContain("Unavailable:1:0%");
  expect(reportsMarkup).toContain("Not set:3:no entry");
  expect(reportsMarkup).toContain("Month average:82%:");
  expect(reportsMarkup).toContain("5-session average:76%:planned sessions");
  expect(reportsMarkup).toContain("Season summary");
  const coachMarkup = renderer.renderCoachSafeSummary("2026-05-31");
  expect(coachMarkup).toContain("Coach-Safe Summary");
  expect(coachMarkup).toContain("Coach notes");
});

test("Medical RTP action queue prioritizes hold, ready review, and exposure decisions", () => {
  const summary = getMedicalRtpActionQueueSummary([
    {
      player: { id: "p1", name: "Hold Player", position: "FW" },
      plan: {
        id: "plan-hold",
        injuryType: "Hamstring Strain",
        bodyArea: "Posterior thigh",
        rtpLibraryProfileId: "hamstring-strain",
        rtpProgramGateCriteria: ["pain-free maximal isometric contraction"],
        rtpProgramNextSteps: ["linear sprint exposure"],
        rtpProgramHoldRules: ["pain with walking after 48 hours"],
        rtpProgramTracker: {
          gateCriteria: ["passed"],
          nextSteps: ["in-progress"],
          holdRules: ["hold"],
        },
      },
      review: { label: "Review 31 May", severity: 2 },
    },
    {
      player: { id: "p2", name: "Ready Player", position: "CM" },
      plan: {
        id: "plan-ready",
        injuryType: "Adductor Strain",
        rtpLibraryProfileName: "Adductor Strain",
        rtpProgramGateCriteria: ["pain-free squeeze"],
        rtpProgramTracker: { gateCriteria: ["passed"] },
      },
      review: { label: "Review next week", severity: 0 },
    },
    {
      player: { id: "p3", name: "Exposure Player", position: "FB" },
      plan: {
        id: "plan-exposure",
        injuryType: "Soleus Strain",
        rtpLibraryProfileName: "Soleus Strain",
        rtpProgramNextSteps: ["controlled accelerations"],
        rtpProgramTracker: { nextSteps: ["in-progress"] },
      },
      review: { label: "No review date", severity: 0 },
    },
  ]);

  expect(summary.total).toBe(3);
  expect(summary.hold).toBe(1);
  expect(summary.ready).toBe(1);
  expect(summary.exposure).toBe(1);
  expect(summary.items.map((item) => item.label)).toEqual([
    "Blocked by hold rule",
    "Ready for Medical review",
    "Needs next exposure decision",
  ]);
  expect(summary.items[0]).toMatchObject({
    planId: "plan-hold",
    action: "Hold progression",
    tone: "high",
  });
});

test("Cases preserve every plan in clinical order, including multiple injuries for the same player", () => {
  const renderer = createMedicalOperationsRenderer({
    formatMedicalDateLabel: value => value,
    getMedicalRtpPhaseOption: () => ({ label: "Medical restriction" }),
    medicalClearanceRoles: [{ key: "physio", label: "Physio" }],
    medicalLoadGateOptions: [{ key: "load", label: "Load" }],
    medicalGateOptions: [{ key: "fail", label: "Fail" }],
  });
  const activeCases = Array.from({ length: 8 }, (_, index) => ({
    player: { id: "same-player", name: "Test <Player>" },
    plan: {
      id: "injury-" + index, injuryType: "Case " + index, participation: 0,
      startDate: "2026-09-05", endDate: "2027-01-04", reviewDate: "2026-12-17",
      clearance: { physio: true }, gates: { load: "fail" },
      rtpProgramNextSteps: ["Step <" + index + ">"],
      rtpProgramTracker: { nextSteps: [index === 7 ? "hold" : "not-started"] },
    },
    severity: { label: "Major" }, daysRemaining: 18, elapsedDays: 105,
    review: { key: "overdue", severity: 3, label: "Review overdue" },
    clearance: { signOffCount: 1, gatePassCount: 0, gateFailCount: 1 },
  }));
  const markup = renderer.renderCases({ activeCases, clinicalDate: "2026-12-18", actionSignals: [{
    player: activeCases[6].player, activePlan: activeCases[6].plan,
    actionDrivers: [{ label: "Actual exceeded recommendation", severity: 3 }],
  }] });
  expect(markup).not.toContain("As of 2026-12-18");
  const rows = markup.split('<article class="medical-case-item"').slice(1);
  expect(rows).toHaveLength(activeCases.length);
  rows.forEach((row, index) => {
    expect(row.includes("Actual exceeded recommendation")).toBe(index === 6);
    expect(row).toContain('data-medical-edit-injury-plan="injury-' + index + '"');
    expect(row).toContain('data-medical-open-program-detail="injury-' + index + '"');
    expect(row).toContain("Test &lt;Player&gt;");
    expect(row).toContain("Step &lt;" + index + "&gt;");
    expect(row).toContain("Review overdue");
    expect(row).toContain("5 Sept 2026 &ndash; 4 Jan 2027");
    expect(row).toContain("1 failed");
    expect(row).toContain("Signed");
    expect(row).toContain('data-medical-rtp-focus="' + (index === 7 ? "hold" : "review") + '"');
  });
});

test("Medical history renders restricted items in batches of 25", () => {
  const events = Array.from({ length: 30 }, (_, index) => ({
    player: { id: `p-${index}`, name: `Player ${index + 1}`, position: "Defender" },
    date: `2026-06-${String(26 - (index % 3)).padStart(2, "0")}`,
    type: "Recommendation",
    title: `${index + 1}% / Rehab`,
    detail: "Medical restriction",
    coachShared: index % 2 === 0,
  }));
  const renderer = createMedicalOperationsRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    formatMedicalDateLabel: (value) => value,
    getMedicalHistoryEvents: () => events,
  });

  const markup = renderer.renderHistory();

  expect((markup.match(/data-medical-history-row(\s|>)/g) || []).length).toBe(30);
  expect((markup.match(/data-medical-history-row-visible="true"/g) || []).length).toBe(25);
  expect((markup.match(/data-medical-history-row-visible="false"/g) || []).length).toBe(5);
  expect(markup).toContain('data-medical-history-show-more');
  expect(markup).toContain("Showing 25 of 30");
  expect(markup).not.toContain("restricted items");
});
