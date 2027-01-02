import { expect, test } from "@playwright/test";
import { createMedicalPlanFormRenderer } from "../src/modules/medical/index.mjs";

test("Medical clearance stays with the edited plan and never substitutes another case after archival", () => {
  const player = { id: "p1" };
  const first = { id: "one", injuryType: "Knee" };
  const second = { id: "two", playerId: player.id, injuryType: "Ankle" };
  const plans = [first, second];
  const renderer = createMedicalPlanFormRenderer({
    getActiveMedicalInjuryPlan: () => first,
    getMedicalInjuryPlanDraft: () => ({ planId: second.id }),
    getMedicalPlayerInjuryPlans: id => id === player.id ? plans : [],
    normalizeMedicalClearance: () => ({}),
    normalizeMedicalLoadGates: () => ({}),
    isMedicalPlanCleared: () => false,
    renderMedicalRtpPhaseOptions: () => "",
  });
  const html = renderer.renderClearanceChecklist(player, true);
  expect(html).toContain('name="planId" value="two"');
  expect(html).toContain('data-medical-close-case="two"');
  expect(renderer.renderClearanceChecklist(player, false)).not.toContain("data-medical-close-case");
  expect(html).toContain("Ankle");
  expect(html).not.toContain("Knee");
  plans.pop();
  expect(renderer.renderClearanceChecklist(player, true)).not.toContain("medicalClearanceForm");
  expect(renderer.renderClearanceChecklist(player, true)).not.toContain("data-medical-close-case");
});

test("Medical plan form renderer keeps injury plan and clearance form contracts", () => {
  const player = { id: "p1", name: "Mak Player" };
  const plan = {
    id: "plan1",
    playerId: player.id,
    rtpPhase: "phase-2",
    clearance: { medical: true },
    gates: { pain: "pass" },
  };
  const renderer = createMedicalPlanFormRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getActiveMedicalInjuryPlan: () => plan,
    getMedicalInjuryPlanDraft: () => ({
      planId: "plan1",
      injuryType: "Hamstring",
      bodyArea: "Posterior chain",
      startDate: "2026-05-31",
      duration: 14,
      durationUnit: "days",
      status: "modified",
      rtpPhase: "phase-2",
      participation: 50,
      reviewDate: "2026-06-10",
      phase: "Week 1-2 controlled rehab",
      comment: "Internal",
      coachNote: "Coach-safe",
      shareWithCoach: true,
      rtpLibraryProfileId: "hamstring-strain",
      rtpLibraryProfileName: "Hamstring Strain",
      rtpLibraryEvidenceLevel: "Moderate to high",
      rtpLibrarySummary: "Sprint exposure must be rebuilt before match return.",
      rtpProgramPhases: ["Rehab: restore pain-free strength", "Modified football: controlled acceleration"],
      rtpProgramLoadText: ["Rebuild high-speed running before repeated sprint exposure"],
      rtpProgramRiskFactors: ["Previous hamstring injury", "Sprint exposure gap"],
      rtpProgramWarningPoints: ["Pain during acceleration"],
      rtpProgramGateCriteria: ["Pain-free maximal isometric contraction", "Tolerates repeated high-speed running"],
      rtpProgramExercises: ["Nordic hamstring progression | phase: full | demand: max velocity | hold: sharp pain"],
      rtpProgramNextSteps: ["Controlled acceleration session", "Position-specific sprint exposure"],
      rtpProgramHoldRules: ["Pain above acceptable threshold"],
      rtpProgramTracker: {
        gateCriteria: ["passed", "in-progress"],
        nextSteps: ["in-progress", "not-started"],
        holdRules: ["hold"],
      },
    }),
    getMedicalPlayerInjuryPlans: () => [plan],
    getSelectedDate: () => "2026-05-31",
    isMedicalPlanCleared: () => false,
    medicalClearanceRoles: [{ key: "medical", label: "Medical" }],
    medicalInjuryDurationPresets: [{ duration: 14, unit: "days", label: "2 weeks" }],
    medicalLoadGateOptions: [{ key: "pain", label: "Pain" }],
    normalizeMedicalClearance: (value) => value,
    normalizeMedicalLoadGates: (value) => value,
    renderMedicalDurationUnitOptions: () => '<option value="days" selected>Days</option>',
    renderMedicalGateOptions: () => '<option value="pass" selected>Pass</option>',
    renderMedicalInjuryPlanStatusOptions: () => '<option value="modified" selected>Modified</option>',
    renderMedicalParticipationOptions: () => '<option value="50" selected>50%</option>',
    renderMedicalRtpPhaseOptions: () => '<option value="phase-2" selected>Phase 2</option>',
  });

  const form = renderer.renderInjuryPlanForm(player, true);
  expect(form).toContain('id="medicalInjuryPlanForm"');
  expect(form).toContain('class="medical-plan-case-section"');
  expect(form).toContain('<section id="medicalPlanRtp" class="medical-plan-program-section"');
  expect(form.indexOf("medical-plan-case-section")).toBeLessThan(form.indexOf("medical-plan-program-section"));
  expect(form).toContain('name="planId" value="plan1"');
  expect(form).toContain('data-medical-close-case="plan1"');
  expect(renderer.renderInjuryPlanForm(player, false)).not.toContain("data-medical-close-case");
  expect(form).toContain("RTP Library starter");
  expect(form).toContain("Hamstring Strain");
  expect(form).toContain('name="rtpLibraryProfileId" value="hamstring-strain"');
  expect(form).toContain("<h3>Return to play</h3>");
  expect(form).toContain("Medical only");
  expect(form).toContain("RTP Library guide");
  expect(form).toContain("data-medical-plan-rtp-guide");
  expect(form).toContain("data-medical-plan-load-rtp-guide");
  expect(form).toContain("Load guide into draft");
  expect(form).not.toContain('class="medical-rtp-program-flow"');
  expect(form).toContain("Starter preview");
  expect(form).toContain("Starter preview: Hamstring Strain");
  expect(form).toContain("<b>Phases</b>");
  expect(form).toContain("<b>Load focus</b>");
  expect(form).toContain("<b>Gate</b>");
  expect(form).toContain("<b>Exercise</b>");
  expect(form).toContain("<b>Next exposure</b>");
  expect(form).toContain("<b>Hold rule</b>");
  expect(form).toContain("Exercise Bank starters");
  expect(form).toContain("Review before saving");
  expect(form).toContain("Choose a rehab guide");
  expect(form).toContain("plan1");
  expect(form).toContain("RTP phases");
  expect(form).toContain("Before progressing");
  expect(form).toContain("Exercise reference notes");
  expect(form).toContain("Nordic hamstring progression");
  expect(form).toContain('<textarea name="rtpProgramExercises"');
  expect(form).toContain("Pain-free maximal isometric contraction");
  expect(form).toContain('<textarea name="rtpProgramPhases"');
  expect(form).toContain("One item per line");
  expect(form).toContain("Progress review");
  expect(form).toContain("1/5 passed");
  expect(form).toContain("Hold: Pain above acceptable threshold");
  expect(form).toContain('name="rtpProgramTrackerGate0"');
  expect(form).toContain('<option value="passed" selected>Passed</option>');
  expect(form).toContain('name="rtpProgramTrackerHold0"');
  expect(form).toContain('<option value="hold" selected>Hold</option>');
  expect(form).toContain("data-medical-duration-preset");
  expect(form).toContain("data-medical-cancel-injury-plan-edit");
  expect(form).toContain('datalist id="medicalInjuryTypes"');
  expect(form).not.toContain("data-medical-rtp-focus-target");

  const focusedForm = renderer.renderInjuryPlanForm(player, true, {
    focusMedicalRtpPlan: true,
    rtpFocusPlanId: "plan1",
    rtpFocusKey: "hold",
    rtpFocusGroupKey: "holdRules",
    rtpFocusIndex: "0",
  });
  expect(focusedForm).toContain("Blocked by hold rule");
  expect(focusedForm).toContain("Hold: Pain above acceptable threshold");
  expect(focusedForm).toContain('aria-label="Progress review"');
  expect(focusedForm).toContain("data-medical-rtp-focus-target");
  expect(focusedForm).toContain("data-medical-rtp-focus-row");
  expect(focusedForm).toContain("medical-rtp-tracker-row medical-rtp-tracker-high is-rtp-focus");

  const dateFocus = { focusMedicalRtpPlan: true, rtpFocusPlanId: "plan1", rtpFocusKey: "review-date" };
  const dateForm = renderer.renderInjuryPlanForm(player, true, dateFocus);
  expect(dateForm).toMatch(/<input name="reviewDate"[^>]*data-medical-rtp-focus-target/);
  expect(dateForm.match(/data-medical-rtp-focus-target/g)).toHaveLength(1);
  expect(renderer.renderInjuryPlanForm(player, true, { ...dateFocus, rtpFocusPlanId: "other" }))
    .not.toContain("data-medical-rtp-focus-target");

  const checklist = renderer.renderClearanceChecklist(player, true);
  expect(checklist).toContain('id="medicalClearanceForm"');
  expect(checklist).toContain('name="clearance.medical" checked');
  expect(checklist).toContain('name="gates.pain"');
  expect(checklist).toContain("Save clearance");

  const emptyRenderer = createMedicalPlanFormRenderer({
    escapeHtml: (value) => String(value ?? ""),
    getActiveMedicalInjuryPlan: () => null,
    getMedicalPlayerInjuryPlans: () => [],
    getSelectedDate: () => "2026-05-31",
  });
  expect(emptyRenderer.renderClearanceChecklist(player, true)).toContain("No plan");
});
