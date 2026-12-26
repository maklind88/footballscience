import {
  createMedicalRtpLibraryStarterDraft, getMedicalRtpLibraryProfileById,
} from "./medical-rtp-library-data.mjs";
import { normalizeMedicalRtpProgramLists, normalizeMedicalRtpProgramTracker } from "./medical-rtp-tracker-helpers.mjs";
import { medicalPlanDays, medicalPlanEndDate } from "./medical-plan-window.mjs";

export function createMedicalPlanDraftSelectors({
  formatDateValue, getFormValues, getMedicalRtpPhaseOption, getMedicalState, isDateValue,
  isItemArchived, medicalInjuryPlanDraftsByPlayerId, medicalInjuryPlanStatusOptions,
  normalizeParticipation, normalizeShareValue, getSelectedDate,
}) {
  function getDefaultMedicalInjuryPlanDraft(playerId = getMedicalState()?.selectedPlayerId || "") {
    return {
      planId: "",
      playerId: String(playerId ?? "").trim(),
      injuryType: "",
      bodyArea: "",
      startDate: isDateValue(getSelectedDate()) ? getSelectedDate() : formatDateValue(new Date()),
      duration: 4,
      durationUnit: "weeks",
      status: "unavailable",
      rtpPhase: "medical-restriction",
      participation: 0,
      reviewDate: "",
      phase: "",
      comment: "",
      coachNote: "",
      shareWithCoach: false,
      rtpLibraryProfileId: "",
      rtpLibraryProfileName: "",
      rtpLibraryEvidenceLevel: "",
      rtpLibrarySummary: "",
      rtpProgramPhases: [],
      rtpProgramLoadText: [],
      rtpProgramRiskFactors: [],
      rtpProgramWarningPoints: [],
      rtpProgramGateCriteria: [],
      rtpProgramExercises: [],
      rtpProgramNextSteps: [],
      rtpProgramHoldRules: [],
      rtpProgramTracker: {},
      medicalBoard: { pitchMode: "full-wide", elements: [], exercises: [], updatedAt: "" },
    };
  }

  function normalizeMedicalBoardDraft(value = {}) {
    const source = value && typeof value === "object" ? value : {};
    return {
      ...(source.fieldDrawing?.version === 1 ? { fieldDrawing: structuredClone(source.fieldDrawing) } : {}),
      pitchMode: String(source.pitchMode || "full-wide").trim() || "full-wide",
      elements: (Array.isArray(source.elements) ? source.elements : []).map((item) => ({ ...item })).slice(0, 40),
      exercises: (Array.isArray(source.exercises) ? source.exercises : []).map((item) => ({ ...item })).slice(0, 24),
      updatedAt: String(source.updatedAt || "").trim(),
    };
  }

  function normalizeMedicalInjuryPlanDraft(draft = {}, playerId = draft.playerId) {
    const defaults = getDefaultMedicalInjuryPlanDraft(playerId);
    const draftPlayerId = String(draft.playerId ?? defaults.playerId).trim() || defaults.playerId;
    const rtpPhase = getMedicalRtpPhaseOption(draft.rtpPhase || defaults.rtpPhase);
    const status = medicalInjuryPlanStatusOptions.some((option) => option.key === draft.status) ? draft.status : rtpPhase.status;
    const durationUnit = ["days", "weeks", "months"].includes(draft.durationUnit) ? draft.durationUnit : defaults.durationUnit;
    const rtpProgramSource = normalizeMedicalRtpProgramLists(draft, defaults);
    return {
      ...defaults,
      planId: String(draft.planId ?? draft.id ?? defaults.planId).trim(),
      playerId: draftPlayerId,
      injuryType: String(draft.injuryType ?? defaults.injuryType).trim(),
      bodyArea: String(draft.bodyArea ?? defaults.bodyArea).trim(),
      startDate: isDateValue(draft.startDate) ? draft.startDate : defaults.startDate,
      duration: Math.max(1, Number(draft.duration) || defaults.duration),
      durationUnit,
      status,
      rtpPhase: rtpPhase.key,
      participation: normalizeParticipation(draft.participation, rtpPhase.participation),
      reviewDate: isDateValue(draft.reviewDate) ? draft.reviewDate : "",
      phase: String(draft.phase ?? defaults.phase).trim(),
      comment: String(draft.comment ?? defaults.comment).trim(),
      coachNote: String(draft.coachNote ?? defaults.coachNote).trim(),
      shareWithCoach: normalizeShareValue(draft.shareWithCoach),
      rtpLibraryProfileId: String(draft.rtpLibraryProfileId ?? defaults.rtpLibraryProfileId).trim(),
      rtpLibraryProfileName: String(draft.rtpLibraryProfileName ?? defaults.rtpLibraryProfileName).trim(),
      rtpLibraryEvidenceLevel: String(draft.rtpLibraryEvidenceLevel ?? defaults.rtpLibraryEvidenceLevel).trim(),
      rtpLibrarySummary: String(draft.rtpLibrarySummary ?? defaults.rtpLibrarySummary).trim(),
      ...rtpProgramSource,
      rtpProgramTracker: normalizeMedicalRtpProgramTracker(draft.rtpProgramTracker || draft, rtpProgramSource),
      medicalBoard: normalizeMedicalBoardDraft(draft.medicalBoard ?? defaults.medicalBoard),
    };
  }

  function getMedicalInjuryPlanDraft(playerId = getMedicalState()?.selectedPlayerId || "") {
    const draftPlayerId = String(playerId ?? "").trim();
    const draft = normalizeMedicalInjuryPlanDraft(
      medicalInjuryPlanDraftsByPlayerId.get(draftPlayerId) ?? { playerId: draftPlayerId },
      draftPlayerId
    );
    if (draftPlayerId) {
      medicalInjuryPlanDraftsByPlayerId.set(draftPlayerId, draft);
    }
    return draft;
  }

  function setMedicalInjuryPlanDraft(playerId, values = {}) {
    const draftPlayerId = String(playerId ?? values.playerId ?? "").trim();
    if (!draftPlayerId) {
      return null;
    }
    const draft = normalizeMedicalInjuryPlanDraft({ ...values, playerId: draftPlayerId }, draftPlayerId);
    medicalInjuryPlanDraftsByPlayerId.set(draftPlayerId, draft);
    return draft;
  }

  function setMedicalInjuryPlanDraftFromPlan(plan) {
    if (!plan?.playerId) {
      return null;
    }
    // A previously saved window can disagree with its duration. Show the stored dates.
    const draft = { ...plan, planId: plan.id };
    if (isDateValue(plan.endDate) && isDateValue(plan.startDate) &&
        medicalPlanEndDate(plan.startDate, plan.duration, plan.durationUnit) !== plan.endDate) {
      draft.duration = medicalPlanDays(plan.startDate, plan.endDate);
      draft.durationUnit = "days";
    }
    return setMedicalInjuryPlanDraft(plan.playerId, draft);
  }

  function getMedicalRtpLibraryProfile(profileId = "") {
    return getMedicalRtpLibraryProfileById(profileId);
  }

  function getMedicalRtpLibraryStarterDraft(profileId = "", playerId = getMedicalState()?.selectedPlayerId || "") {
    const starterDraft = createMedicalRtpLibraryStarterDraft(profileId, playerId, getSelectedDate());
    return starterDraft ? normalizeMedicalInjuryPlanDraft(starterDraft, playerId) : null;
  }

  function getMedicalRtpLibraryStarterDraftForPlan(profileId = "", planId = "") {
    const normalizedPlanId = String(planId ?? "").trim();
    const state = getMedicalState();
    const plan = state?.injuryPlans?.find((entry) => entry.id === normalizedPlanId && !isItemArchived(entry));
    if (!plan?.playerId) {
      return null;
    }
    const starterDraft = createMedicalRtpLibraryStarterDraft(profileId, plan.playerId, getSelectedDate());
    if (!starterDraft) {
      return null;
    }
    return normalizeMedicalInjuryPlanDraft(
      {
        ...plan,
        planId: plan.id,
        playerId: plan.playerId,
        injuryType: plan.injuryType || starterDraft.injuryType,
        bodyArea: plan.bodyArea || starterDraft.bodyArea,
        phase: plan.phase || starterDraft.phase,
        coachNote: plan.coachNote || starterDraft.coachNote,
        shareWithCoach: plan.shareWithCoach,
        rtpLibraryProfileId: starterDraft.rtpLibraryProfileId,
        rtpLibraryProfileName: starterDraft.rtpLibraryProfileName,
        rtpLibraryEvidenceLevel: starterDraft.rtpLibraryEvidenceLevel,
        rtpLibrarySummary: starterDraft.rtpLibrarySummary,
        rtpProgramPhases: starterDraft.rtpProgramPhases,
        rtpProgramLoadText: starterDraft.rtpProgramLoadText,
        rtpProgramRiskFactors: starterDraft.rtpProgramRiskFactors,
        rtpProgramWarningPoints: starterDraft.rtpProgramWarningPoints,
        rtpProgramGateCriteria: starterDraft.rtpProgramGateCriteria,
        rtpProgramExercises: starterDraft.rtpProgramExercises,
        rtpProgramNextSteps: starterDraft.rtpProgramNextSteps,
        rtpProgramHoldRules: starterDraft.rtpProgramHoldRules,
      },
      plan.playerId
    );
  }

  function clearMedicalInjuryPlanDraft(playerId) {
    const draftPlayerId = String(playerId ?? "").trim();
    if (draftPlayerId) {
      medicalInjuryPlanDraftsByPlayerId.delete(draftPlayerId);
    }
  }

  function getMedicalInjuryPlanFormDraft(form) {
    if (!form) {
      return null;
    }
    const values = getFormValues(form);
    return {
      ...values,
      playerId: values.playerId || form.querySelector("[name='playerId']")?.value || getMedicalState()?.selectedPlayerId || "",
      shareWithCoach: Boolean(form.querySelector("[name='shareWithCoach']")?.checked),
      rtpProgramTracker: normalizeMedicalRtpProgramTracker(values, values),
    };
  }

  function persistMedicalInjuryPlanDraftFromForm(form) {
    const draft = getMedicalInjuryPlanFormDraft(form);
    if (!draft) {
      return null;
    }
    return setMedicalInjuryPlanDraft(draft.playerId, draft);
  }

  return {
    getDefaultMedicalInjuryPlanDraft, normalizeMedicalInjuryPlanDraft, getMedicalInjuryPlanDraft,
    setMedicalInjuryPlanDraft, setMedicalInjuryPlanDraftFromPlan, getMedicalRtpLibraryProfile,
    getMedicalRtpLibraryStarterDraft, getMedicalRtpLibraryStarterDraftForPlan,
    clearMedicalInjuryPlanDraft, getMedicalInjuryPlanFormDraft, persistMedicalInjuryPlanDraftFromForm,
  };
}
