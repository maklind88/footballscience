import { createMedicalPlanDraftSelectors } from "./medical-plan-draft-selectors.mjs";
import { getMedicalRtpLibraryProfiles } from "./medical-rtp-library-data.mjs";
import { getMedicalRtpExercisesForProfile } from "./medical-rtp-exercise-bank-data.mjs";

export function createMedicalRuntimeActivitySelectors(deps = {}) {
  const {
    addCalendarDays,
    canEditMedicalTeam = () => false,
    ensureMedicalState = () => {},
    formatDateValue,
    getArchiveFilter = () => () => false,
    getCurrentUser = () => null,
    getFormValues = () => ({}),
    getMedicalEntityUpdatedMs = () => 0,
    getMedicalPlayerAvailabilityStatusOption = () => ({ label: "Unavailable" }),
    getMedicalPlayerSquadAvailabilityBlockReason = () => "",
    getMedicalRtpPhaseOption = () => ({ key: "", status: "", participation: 0 }),
    getMedicalState = () => null,
    getMedicalStatusOptionForDate = () => ({ key: "not-set", label: "Not set", tone: "unset", defaultParticipation: null }),
    getMedicalTodayValue = () => formatDateValue(new Date()),
    getPlatformStructureState = () => null,
    getPlatformTeamDisplayName = () => "",
    getRemovedSquadPlayerIdSet = () => new Set(),
    getScheduleEventsForDate = () => [],
    getScheduleMainEvent = () => null,
    isAdmin = () => false,
    isDateValue = () => false,
    isItemArchived = () => false,
    isPlayerBlockedBySquadAvailability = () => false,
    isPlayerRemovedFromSquad = () => false,
    isScheduleSessionEvent = () => false,
    isTemporaryPlayerProfile = () => false,
    isTemporaryPlayerProfileActiveOnDate = () => true,
    medicalActualParticipationFallback = "not-logged",
    medicalClearanceRoles = [],
    medicalInjuryPlanDraftsByPlayerId = new Map(),
    medicalInjuryPlanStatusOptions = [],
    medicalLoadGateOptions = [],
    medicalWindowLength = 7,
    normalizeClearance = (value) => value || {},
    normalizeLoadGates = (value) => value || {},
    normalizeParticipation = (value, fallback = 100) => (Number.isFinite(Number(value)) ? Number(value) : fallback),
    normalizePlatformText = (value = "", fallback = "") => String(value || fallback || "").trim(),
    normalizeShareValue = (value) => value === true || value === "true" || value === "on" || value === "1",
    parseDateValue,
    scheduleEventTypes = {},
  } = deps;

  function readState() {
    ensureMedicalState();
    return getMedicalState() || { players: [], records: [], injuryPlans: [], selectedDate: "" };
  }

  function getSelectedDate() {
    return getMedicalState()?.selectedDate || "";
  }

  function getClinicalDateValue() {
    const todayValue = getMedicalTodayValue();
    return isDateValue(todayValue) ? todayValue : formatDateValue(new Date());
  }

  function getMedicalAccessLabel() {
    if (canEditMedicalTeam()) {
      return isAdmin() ? "Admin oversight" : "Medical edit access";
    }
    return "Coach view";
  }

  function getMedicalHeroTeamName() {
    const user = getCurrentUser();
    const teamName = getPlatformTeamDisplayName(user, getPlatformStructureState());
    if (teamName && teamName !== "Team") {
      return teamName;
    }
    return normalizePlatformText(user?.team || user?.teamName || user?.clubName || user?.club, "") || "Medical Team";
  }

  function isMedicalPlayerVisibleForDate(player = {}, dateValue = getSelectedDate()) {
    if (!isTemporaryPlayerProfile(player)) return true;
    const hasTrainingWindow = Boolean(String(player.temporaryFrom || "").trim() || String(player.temporaryTo || "").trim());
    return hasTrainingWindow && isTemporaryPlayerProfileActiveOnDate(player, dateValue);
  }

  function getActiveMedicalPlayers() {
    const state = readState();
    const removedPlayerIdSet = getRemovedSquadPlayerIdSet();
    const isArchived = getArchiveFilter();
    return (state.players || []).filter(
      (player) => !isItemArchived(player) && !isArchived(player) && !isPlayerRemovedFromSquad(player, removedPlayerIdSet, { isArchived })
    );
  }

  function getSelectedMedicalPlayer() {
    const state = readState();
    // Never switch an open editor to a different athlete when its subject is archived.
    const selected = state.players?.find(player => player.id === state.selectedPlayerId);
    if (getArchiveFilter()(selected || state.selectedPlayerId)) return null;
    const activePlayers = getActiveMedicalPlayers();
    return activePlayers.find((player) => player.id === state.selectedPlayerId) ?? activePlayers[0] ?? null;
  }

  function getActiveMedicalPlayersForDate(dateValue = getSelectedDate()) {
    return getActiveMedicalPlayers().filter((player) => isMedicalPlayerVisibleForDate(player, dateValue));
  }

  function isMedicalInjuryPlanActive(plan, dateValue = getSelectedDate()) {
    return Boolean(plan && !isItemArchived(plan) && isDateValue(dateValue) && plan.startDate <= dateValue && plan.endDate >= dateValue);
  }

  function getMedicalPlayerInjuryPlans(playerId, options = {}) {
    const state = readState();
    const includeArchived = Boolean(options.includeArchived);
    const clinicalDate = getClinicalDateValue();
    return (state.injuryPlans || [])
      .filter((plan) => plan.playerId === playerId && (includeArchived || !isItemArchived(plan)))
      .sort((first, second) => {
        const activeComparison =
          Number(isMedicalInjuryPlanActive(second, clinicalDate)) -
          Number(isMedicalInjuryPlanActive(first, clinicalDate));
        if (activeComparison !== 0) {
          return activeComparison;
        }
        const startComparison = second.startDate.localeCompare(first.startDate);
        if (startComparison !== 0) {
          return startComparison;
        }
        return new Date(second.createdAt) - new Date(first.createdAt);
      });
  }

  function getActiveMedicalInjuryPlan(playerId, dateValue = getClinicalDateValue()) {
    const state = readState();
    return (state.injuryPlans || [])
      .filter((plan) => plan.playerId === playerId && isMedicalInjuryPlanActive(plan, dateValue))
      .sort((first, second) => new Date(second.updatedAt || second.createdAt) - new Date(first.updatedAt || first.createdAt))[0] ?? null;
  }

  function createMedicalRecordFromSquadAvailabilityBlock(player, dateValue) {
    if (!player || !isDateValue(dateValue)) {
      return null;
    }
    const option = getMedicalPlayerAvailabilityStatusOption(player, dateValue);
    const clinicalFallback = ["injured", "managed", "rehab"].includes(option.key);
    if (!clinicalFallback && !isPlayerBlockedBySquadAvailability(player, dateValue)) return null;
    const reason = option.label || "Unavailable";
    return {
      id: `squad-availability:${player.id}:${dateValue}`,
      playerId: player.id,
      date: dateValue,
      status: "unavailable",
      participation: 0,
      actualParticipation: medicalActualParticipationFallback,
      comment: `${reason} in Squad Room`,
      coachNote: `${reason} - not available for team activity`,
      shareWithCoach: true,
      rtpPhase: "medical-restriction",
      createdAt: player.updatedAt || new Date().toISOString(),
      updatedAt: player.updatedAt || new Date().toISOString(),
      createdBy: "squad-room",
      source: "squad-availability",
    };
  }

  function isMedicalPlanCleared(plan) {
    if (!plan) {
      return true;
    }
    const clearance = normalizeClearance(plan.clearance);
    const gates = normalizeLoadGates(plan.gates);
    return medicalClearanceRoles.every((role) => clearance[role.key]) &&
      medicalLoadGateOptions.every((gate) => gates[gate.key] === "pass");
  }

  function getMedicalRecommendationBlockReason(playerId, participation, dateValue) {
    const activityContext = getMedicalRecommendationActivityContext(dateValue);
    if (!activityContext.isRecommendable) {
      return activityContext.blockReason;
    }
    const state = readState();
    const player = (state.players || []).find((candidate) => candidate.id === playerId);
    const squadBlockReason = getMedicalPlayerSquadAvailabilityBlockReason(player, dateValue);
    if (squadBlockReason) {
      return squadBlockReason;
    }
    const activePlan = getActiveMedicalInjuryPlan(playerId, dateValue);
    if (participation === 100 && activePlan && !isMedicalPlanCleared(activePlan)) {
      return activityContext.type === "match"
        ? "Clearance checklist required before match availability."
        : "Clearance checklist required before full training.";
    }
    return "";
  }

  function getMedicalReviewAlerts(dateValue = getSelectedDate()) {
    const state = readState();
    if (!isDateValue(dateValue)) {
      return [];
    }
    const endDate = formatDateValue(addCalendarDays(parseDateValue(dateValue), 7));
    const isArchived = getArchiveFilter();
    return (state.injuryPlans || [])
      .filter((plan) => !isItemArchived(plan) && plan.reviewDate && plan.reviewDate <= endDate && plan.endDate >= dateValue)
      .map((plan) => ({
        plan,
        player: (state.players || []).find((player) => player.id === plan.playerId) ?? null,
        isOverdue: plan.reviewDate < dateValue,
      }))
      .filter((item) => item.player && !isArchived(item.player))
      .sort((first, second) => {
        if (first.isOverdue !== second.isOverdue) {
          return Number(second.isOverdue) - Number(first.isOverdue);
        }
        return first.plan.reviewDate.localeCompare(second.plan.reviewDate);
      });
  }

  function getMedicalCoachComment(record) {
    if (!record || !record.shareWithCoach) {
      return "";
    }
    return String(record.coachNote ?? "").trim();
  }

  function getMedicalVisibleComment(record) {
    if (!record) {
      return "";
    }
    return canEditMedicalTeam() ? String(record.comment ?? "").trim() : getMedicalCoachComment(record);
  }

  function createMedicalRecordFromInjuryPlan(plan, dateValue) {
    if (!plan) {
      return null;
    }
    const injuryLabel = [plan.injuryType, plan.bodyArea].filter(Boolean).join(" / ");
    const clearancePending = plan.participation === 100 && !isMedicalPlanCleared(plan);
    return {
      id: `injury-plan:${plan.id}:${dateValue}`,
      playerId: plan.playerId,
      date: dateValue,
      status: clearancePending ? "modified" : plan.status,
      participation: clearancePending ? 75 : plan.participation,
      actualParticipation: medicalActualParticipationFallback,
      comment: [injuryLabel, plan.phase, clearancePending ? "Clearance pending" : "", plan.comment].filter(Boolean).join(" - "),
      coachNote: plan.coachNote,
      shareWithCoach: plan.shareWithCoach,
      rtpPhase: plan.rtpPhase,
      clearance: plan.clearance,
      gates: plan.gates,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      createdBy: plan.createdBy,
      source: "injury-plan",
      injuryPlanId: plan.id,
    };
  }

  function getLatestMedicalRecord(playerId, dateValue = getSelectedDate()) {
    const state = readState();
    const player = (state.players || []).find((candidate) => candidate.id === playerId);
    const squadBlockRecord = createMedicalRecordFromSquadAvailabilityBlock(player, dateValue);
    if (squadBlockRecord && isPlayerBlockedBySquadAvailability(player, dateValue)) {
      return squadBlockRecord;
    }
    const manualRecord = (state.records || [])
      .filter((record) => record.playerId === playerId && record.date === dateValue && !isItemArchived(record))
      .sort((first, second) => new Date(second.updatedAt || second.createdAt) - new Date(first.updatedAt || first.createdAt))[0] ?? null;
    const activePlan = getActiveMedicalInjuryPlan(playerId, dateValue);
    const planRecord = createMedicalRecordFromInjuryPlan(activePlan, dateValue);
    if (manualRecord && planRecord) {
      return getMedicalEntityUpdatedMs(activePlan) >= getMedicalEntityUpdatedMs(manualRecord) ? planRecord : manualRecord;
    }
    // Clinical Squad status remains absence unless Medical supplies a dated recommendation or plan.
    return manualRecord || planRecord || squadBlockRecord;
  }

  function getMedicalPlayerRecords(playerId, options = {}) {
    const state = readState();
    const includeArchived = Boolean(options.includeArchived);
    return (state.records || [])
      .filter((record) => record.playerId === playerId && (includeArchived || !isItemArchived(record)))
      .sort((first, second) => {
        const dateComparison = second.date.localeCompare(first.date);
        if (dateComparison !== 0) {
          return dateComparison;
        }
        return new Date(second.updatedAt || second.createdAt) - new Date(first.updatedAt || first.createdAt);
      });
  }

  function isMedicalRestrictedRecommendationRecord(record) {
    return normalizeParticipation(record?.participation, 100) !== 100;
  }

  function getMedicalPlayerRestrictedLogRecords(playerId, options = {}) {
    return getMedicalPlayerRecords(playerId, options).filter(isMedicalRestrictedRecommendationRecord);
  }

  function getMedicalWindowDates() {
    const state = readState();
    const startDate = parseDateValue(state.selectedDate);
    return Array.from({ length: medicalWindowLength }, (_, index) => formatDateValue(addCalendarDays(startDate, index)));
  }

  function getMedicalPastWindowDates(dateValue = getSelectedDate()) {
    readState();
    const endDate = parseDateValue(dateValue);
    const windowLength = Math.max(1, Number(medicalWindowLength) || 5);
    const targetCount = Math.min(5, windowLength);
    const scanLimit = windowLength;
    const plannedDates = [];
    for (let offset = 0; offset < scanLimit && plannedDates.length < targetCount; offset += 1) {
      const candidateDate = formatDateValue(addCalendarDays(endDate, -offset));
      if (getMedicalRecommendationActivityContext(candidateDate).isRecommendable) {
        plannedDates.push(candidateDate);
      }
    }
    return plannedDates.reverse();
  }

  function getMedicalDaySpan(startDateValue, endDateValue) {
    if (!isDateValue(startDateValue) || !isDateValue(endDateValue)) {
      return null;
    }
    const dayMs = 24 * 60 * 60 * 1000;
    return Math.max(1, Math.round((parseDateValue(endDateValue) - parseDateValue(startDateValue)) / dayMs) + 1);
  }

  function getMedicalMonthToDateDates(referenceDate = new Date()) {
    const today = new Date(referenceDate);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const dayCount = getMedicalDaySpan(formatDateValue(monthStart), formatDateValue(today)) ?? 1;
    return Array.from({ length: dayCount }, (_, index) => formatDateValue(addCalendarDays(monthStart, index)))
      .filter((dateValue) => getMedicalRecommendationActivityContext(dateValue).isRecommendable);
  }

  function getMedicalScheduleSummary(dateValue) {
    const events = getScheduleEventsForDate(dateValue);
    const mainEvent = getScheduleMainEvent(events);
    if (!mainEvent) {
      return "No team event";
    }
    return mainEvent.title || scheduleEventTypes[mainEvent.type]?.label || "Team event";
  }

  function getMedicalRecommendationEvent(events = []) {
    const matchEvent = events.find((event) => event?.type === "match");
    if (matchEvent) {
      return { event: matchEvent, type: "match" };
    }
    const trainingEvent = events.find(isScheduleSessionEvent);
    if (trainingEvent) {
      return { event: trainingEvent, type: "training" };
    }
    return { event: getScheduleMainEvent(events) ?? null, type: "none" };
  }

  function getMedicalRecommendationActivityContext(dateValue = getSelectedDate()) {
    const cleanDate = isDateValue(dateValue) ? dateValue : formatDateValue(new Date());
    const events = getScheduleEventsForDate(cleanDate);
    const { event: mainEvent, type: activityType } = getMedicalRecommendationEvent(events);
    const rawType = mainEvent?.type || activityType;
    const isMatch = activityType === "match";
    const isTraining = activityType === "training";
    const isRecommendable = isMatch || isTraining;
    const scheduleLabel = mainEvent?.title || scheduleEventTypes[rawType]?.label || "No team event";
    const activityLabel = isMatch ? "Match" : isTraining ? "Training" : "No team activity";
    return {
      date: cleanDate,
      type: isRecommendable ? activityType : "none",
      rawType,
      mainEvent,
      scheduleLabel,
      isRecommendable,
      activityLabel,
      availabilityLabel: isRecommendable ? `${activityLabel} Availability` : "No Team Activity",
      recommendationLabel: isRecommendable ? `${activityLabel} Recommendation` : "No Team Recommendation",
      quickLabel: isRecommendable ? `Quick ${activityLabel.toLowerCase()} recommendation` : "Locked",
      blockReason: isRecommendable ? "" : "No scheduled training or match for this date.",
    };
  }

  function getMedicalRecordStatus(record) {
    if (!record) {
      return { key: "not-set", label: "Not set", tone: "unset", defaultParticipation: null };
    }
    return getMedicalStatusOptionForDate(record.status, record.date, record.rtpPhase);
  }

  const {
    getDefaultMedicalInjuryPlanDraft, normalizeMedicalInjuryPlanDraft, getMedicalInjuryPlanDraft,
    setMedicalInjuryPlanDraft, setMedicalInjuryPlanDraftFromPlan, getMedicalRtpLibraryProfile,
    getMedicalRtpLibraryStarterDraft, getMedicalRtpLibraryStarterDraftForPlan,
    clearMedicalInjuryPlanDraft, getMedicalInjuryPlanFormDraft, persistMedicalInjuryPlanDraftFromForm,
  } = createMedicalPlanDraftSelectors({
    formatDateValue, getFormValues, getMedicalRtpPhaseOption, getMedicalState, isDateValue,
    isItemArchived, medicalInjuryPlanDraftsByPlayerId, medicalInjuryPlanStatusOptions,
    normalizeParticipation, normalizeShareValue, getSelectedDate,
  });

  return {
    clearMedicalInjuryPlanDraft,
    createMedicalRecordFromInjuryPlan,
    createMedicalRecordFromSquadAvailabilityBlock,
    getActiveMedicalInjuryPlan,
    getActiveMedicalPlayers,
    getActiveMedicalPlayersForDate,
    getDefaultMedicalInjuryPlanDraft,
    getLatestMedicalRecord,
    getMedicalAccessLabel,
    getMedicalCoachComment,
    getMedicalDaySpan,
    getMedicalHeroTeamName,
    getMedicalInjuryPlanDraft,
    getMedicalInjuryPlanFormDraft,
    getMedicalRtpLibraryProfile,
    getMedicalRtpLibraryProfiles,
    getMedicalRtpExercisesForProfile,
    getMedicalRtpLibraryStarterDraft,
    getMedicalRtpLibraryStarterDraftForPlan,
    getMedicalMonthToDateDates,
    getMedicalPastWindowDates,
    getMedicalPlayerInjuryPlans,
    getMedicalPlayerRecords,
    getMedicalPlayerRestrictedLogRecords,
    getMedicalRecommendationActivityContext,
    getMedicalRecommendationBlockReason,
    getMedicalRecommendationEvent,
    getMedicalRecordStatus,
    getMedicalReviewAlerts,
    getMedicalScheduleSummary,
    getMedicalVisibleComment,
    getMedicalWindowDates,
    getSelectedMedicalPlayer,
    isMedicalInjuryPlanActive,
    isMedicalPlanCleared,
    isMedicalPlayerVisibleForDate,
    isMedicalRestrictedRecommendationRecord,
    normalizeMedicalInjuryPlanDraft,
    persistMedicalInjuryPlanDraftFromForm,
    setMedicalInjuryPlanDraft,
    setMedicalInjuryPlanDraftFromPlan,
  };
}
