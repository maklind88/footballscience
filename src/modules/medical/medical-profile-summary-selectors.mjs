import { getMedicalActualParticipation } from "./medical-selector-helpers.mjs";

export function createMedicalProfileSummarySelectors({
  getActiveMedicalInjuryPlan = () => null,
  getLatestMedicalRecord = () => null,
  getMedicalCoachComment = () => "",
  getMedicalDaySpan = () => null,
  getMedicalPastWindowDates = () => [],
  getMedicalPlanReviewState = () => null,
  getMedicalPlayerInjuryPlans = () => [],
  getMedicalPlayerRecords = () => [],
  getMedicalRecordStatus = (record) => ({ key: record?.status || "not-set", label: record?.status || "Not set" }),
  getMedicalRtpPhaseOption = () => ({ label: "Not set" }),
  isMedicalPlanCleared = () => false,
  isMedicalRestrictedRecommendationRecord = () => false,
  medicalActualParticipationFallback = "not-logged",
  medicalClearanceRoles = [],
  medicalLoadGateOptions = [],
  normalizeMedicalClearance = () => ({}),
  normalizeMedicalLoadGates = () => ({}),
} = {}) {
  function getMedicalPlayerProfileSummary(player, dateValue = "") {
    const currentRecord = getLatestMedicalRecord(player.id, dateValue);
    const manualRecords = getMedicalPlayerRecords(player.id);
    const restrictedManualRecords = manualRecords.filter(isMedicalRestrictedRecommendationRecord);
    const plans = getMedicalPlayerInjuryPlans(player.id);
    const activePlan = getActiveMedicalInjuryPlan(player.id, dateValue);
    const primaryPlan = activePlan ?? plans[0] ?? null;
    const windowRecords = getMedicalPastWindowDates(dateValue)
      .map((windowDate) => getLatestMedicalRecord(player.id, windowDate))
      .map((record) => {
        const actualParticipation = getMedicalActualParticipation(record, medicalActualParticipationFallback);
        return record && actualParticipation !== null ? { ...record, actualParticipationValue: actualParticipation } : null;
      })
      .filter(Boolean);
    const windowAverage = windowRecords.length
      ? Math.round(windowRecords.reduce((sum, record) => sum + record.actualParticipationValue, 0) / windowRecords.length)
      : null;
    const status = getMedicalRecordStatus(currentRecord);
    const phaseLabel = currentRecord
      ? getMedicalRtpPhaseOption(currentRecord.rtpPhase).label
      : activePlan
        ? getMedicalRtpPhaseOption(activePlan.rtpPhase).label
        : "Not set";
    const clearance = primaryPlan ? normalizeMedicalClearance(primaryPlan.clearance) : {};
    const gates = primaryPlan ? normalizeMedicalLoadGates(primaryPlan.gates) : {};
    const signOffCount = primaryPlan
      ? medicalClearanceRoles.filter((role) => clearance[role.key]).length
      : 0;
    const gatePassCount = primaryPlan
      ? medicalLoadGateOptions.filter((gate) => gates[gate.key] === "pass").length
      : 0;
    const latestManualRecord = restrictedManualRecords[0] ?? null;
    const activeDays = activePlan ? getMedicalDaySpan(activePlan.startDate, dateValue) : null;
    // An older shared note must never read as today's restriction.
    const coachNote = getMedicalCoachComment(currentRecord);
    return {
      dateValue,
      currentRecord,
      status,
      phaseLabel,
      plans,
      activePlan,
      review: activePlan ? getMedicalPlanReviewState(activePlan, dateValue) : null,
      primaryPlan,
      windowAverage,
      loggedSessions: windowRecords.map(record => ({ date: record.date, actual: record.actualParticipationValue })),
      windowLoggedCount: windowRecords.length,
      manualLogCount: restrictedManualRecords.length,
      latestManualRecord,
      activeDays,
      signOffCount,
      gatePassCount,
      coachNote,
      cleared: primaryPlan ? isMedicalPlanCleared(primaryPlan) : false,
    };
  }

  return { getMedicalPlayerProfileSummary };
}
