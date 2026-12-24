import { createMedicalRosterSync } from "./medical-roster-sync.mjs";
import { createMedicalViewPreferences } from "./medical-view-preferences.mjs";

export function createMedicalRuntimeStateService(deps = {}) {
  const {
    archiveMedicalPlayersRemovedFromSquad = () => {},
    canEditMedicalTeam = () => false,
    compareMedicalPlayers = () => 0,
    createMedicalLinkedPlayerProfileIndex = () => null,
    defaultMedicalPlayers = [],
    formatDateValue = (date) => new Date(date).toISOString().slice(0, 10),
    getCurrentMedicalActorId = () => "",
    getCurrentPlatformUser = () => null,
    getMedicalLinkedPlayerProfile = () => null,
    getMedicalRecommendationActivityContext = () => ({ type: "" }),
    getMedicalRtpPhaseForRecommendation = () => "",
    getMedicalState = () => null,
    getMedicalStatusForParticipation = () => "not-set",
    getMedicalStatusOptionForDateFromHelper = (statusKey) => ({ key: statusKey }),
    isMedicalDateValue = () => false,
    logEvent = () => {},
    medicalActualParticipationFallback = "not-logged",
    medicalDefaultRosterVersion = "",
    medicalRtpPhaseOptions = [],
    medicalStatusOptions = [],
    medicalTeamStorageKey = "",
    normalizeMedicalDataSafety = (value) => value || {},
    normalizeMedicalGovernancePolicy = (value) => value || {},
    normalizeMedicalInjuryPlan = (value) => value || null,
    normalizeMedicalParticipation = (value, fallback = 100) => (Number.isFinite(Number(value)) ? Number(value) : fallback),
    normalizeMedicalPlayer = (value) => value || null,
    normalizeMedicalPlayerAvailabilityStatus = (value, fallback = "") => String(value || fallback || "").trim(),
    normalizeMedicalRecord = (value) => value || null,
    getArchiveFilter = () => () => false,
    normalizeMedicalShareValue = (value) => value === true || value === "true" || value === "on" || value === "1",
    normalizePlayerProfileRosterType = (value, fallback = "squad") => String(value || fallback || "squad").trim(),
    playerProfileRosterTypeCountsInSquad = (value) => String(value || "squad").trim() === "squad",
    queueCentralStateWrite = () => {},
    retainMedicalDraft = () => {},
    readMedicalWorkingDraft = () => undefined,
    beginMedicalDraftWrite = () => {},
    rawDataSafetySetItem = (key, value) => win.localStorage?.setItem?.(key, value),
    sanitizeMedicalGovernancePolicyForCoachView = () => ({}),
    setMedicalState = () => {},
    win = globalThis,
  } = deps;
  const viewPreferences = createMedicalViewPreferences({ win, isDateValue: isMedicalDateValue, logEvent });
  let medicalReadBatchDepth = 0;
  let medicalReadScope = "";
  // Bind retry authority to the actual state object returned by a read. A later
  // cache/metadata read must not relabel an older editor's clinical baseline.
  const medicalReadContexts = new WeakMap();
  function readRetryContext(raw) {
    const bridge = win.footballScienceCentralState;
    const revision = bridge?.getStatus?.()?.metadata?.[medicalTeamStorageKey]?.revision;
    if (!canViewPrivateMedicalDetails() || typeof raw !== "string" || !medicalReadScope ||
        bridge?.getReadScope?.() !== medicalReadScope || bridge?.isKeyHydrated?.(medicalTeamStorageKey) !== true ||
        bridge?.getCachedValueInfo?.(medicalTeamStorageKey)?.source === "central-readonly-baseline" ||
        !Number.isSafeInteger(revision) || revision < 1) return undefined;
    return Object.freeze({ scope: medicalReadScope, value: raw, revision });
  }
  function trackMedicalRead(state, context) {
    if (context) medicalReadContexts.set(state, context);
    return state;
  }

  function isStorageQuotaError(error) {
    return (
      error?.name === "QuotaExceededError" ||
      error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      Number(error?.code) === 22 ||
      Number(error?.code) === 1014 ||
      /quota/i.test(String(error?.message || ""))
    );
  }

  function getMedicalStatusOptionForDate(statusKey, dateValue = getMedicalState()?.selectedDate, rtpPhase = "") {
    return getMedicalStatusOptionForDateFromHelper(statusKey, dateValue, rtpPhase);
  }

  function getMedicalTodayValue() {
    const todayValue = formatDateValue(new Date());
    return isMedicalDateValue(todayValue) ? todayValue : new Date().toISOString().slice(0, 10);
  }

  function shouldAutoCloseMedicalActual(record = {}, rawRecord = {}, todayValue = getMedicalTodayValue()) {
    if (!record || record.archivedAt || record.deletedAt || rawRecord.source || rawRecord.injuryPlanId) {
      return false;
    }
    if (!isMedicalDateValue(record.date) || record.date >= todayValue) {
      return false;
    }
    return (record.actualParticipation ?? medicalActualParticipationFallback) === medicalActualParticipationFallback
      && Number.isFinite(Number(record.participation));
  }

  function normalizeMedicalRecordForState(rawRecord = {}, todayValue = getMedicalTodayValue(), isArchived) {
    const record = normalizeMedicalRecord(rawRecord);
    if (!record) {
      return null;
    }
    if (isArchived(record.playerId) || !shouldAutoCloseMedicalActual(record, rawRecord, todayValue)) {
      if (!Object.prototype.hasOwnProperty.call(rawRecord, "actualParticipation")) {
        const { actualParticipation, ...legacyRecord } = record;
        return legacyRecord;
      }
      return record;
    }
    return {
      ...record,
      actualParticipation: normalizeMedicalParticipation(record.participation, record.participation),
    };
  }

  function hasAutoClosedMedicalActualRecords(rawRecords = [], records = [], todayValue = getMedicalTodayValue()) {
    if (!Array.isArray(rawRecords) || !Array.isArray(records)) {
      return false;
    }
    const rawById = new Map(rawRecords.filter((record) => record?.id).map((record) => [record.id, record]));
    const isArchived = getArchiveFilter();
    return records.some((record) => {
      if (isArchived(record.playerId)) return false;
      const rawRecord = rawById.get(record.id) || {};
      return shouldAutoCloseMedicalActual(
        {
          ...record,
          actualParticipation: rawRecord.actualParticipation ?? medicalActualParticipationFallback,
        },
        rawRecord,
        todayValue
      );
    });
  }

  const {
    syncMedicalPlayerAvailabilityStatusesFromProfiles, isActivePlayerProfileForMedicalRoster,
    buildMedicalPlayerFromProfile, syncMedicalRosterFromPlayerProfiles, markMedicalClinicalChange,
    commitMedicalClinicalState,
  } = createMedicalRosterSync({
    compareMedicalPlayers, createMedicalLinkedPlayerProfileIndex, getCurrentMedicalActorId,
    getMedicalLinkedPlayerProfile, getMedicalState, normalizeMedicalDataSafety, normalizeMedicalPlayer,
    normalizeMedicalPlayerAvailabilityStatus, normalizePlayerProfileRosterType,
    playerProfileRosterTypeCountsInSquad, writeMedicalState, ensureMedicalState,
  });

  function updateMedicalDatabaseSyncStatus(eventType, result = {}) {
    const medicalState = getMedicalState();
    if (!medicalState) {
      return;
    }
    const status = result.ok
      ? result.stored
        ? "stored"
        : result.duplicate
          ? "duplicate"
          : result.enabled === false || result.localDev
            ? "legacy"
            : "legacy"
      : "failed";
    medicalState.dataSafety = normalizeMedicalDataSafety(
      {
        ...medicalState.dataSafety,
        lastDatabaseSyncAt: new Date().toISOString(),
        lastDatabaseSyncStatus: status,
        lastDatabaseSyncEvent: eventType,
        lastPayloadHash: result.payloadHash || medicalState.dataSafety?.lastPayloadHash || "",
      },
      medicalState
    );
    writeMedicalState();
  }

  function linkCanonicalReadRoster(players, source) {
    // Keep the roster filter. Only link a missing ID to an active profile that
    // the existing Squad-to-Medical read projection already supplies in this scope.
    const scope = win.footballScienceCentralState?.getReadScope?.() || "";
    if (!getCurrentPlatformUser() || !medicalReadScope || scope !== medicalReadScope) return players;
    const known = new Set(players.map(player => player.id));
    const missing = new Set([...(Array.isArray(source.records) ? source.records : []),
      ...(Array.isArray(source.injuryPlans) ? source.injuryPlans : [])]
      .map(row => row?.playerId).filter(id => typeof id === "string" && id && !known.has(id)));
    if (!missing.size) return players;
    const index = createMedicalLinkedPlayerProfileIndex();
    if (scope !== win.footballScienceCentralState?.getReadScope?.()) return players;
    const profiles = Array.isArray(index?.profiles) ? index.profiles : [];
    const linked = [];
    for (const id of missing) {
      // Never infer identity from a name, adopt an unknown player, or resurrect
      // an archived profile. Ambiguous duplicate IDs remain filtered out.
      const matches = profiles.filter(profile => profile?.id === id);
      if (matches.length !== 1 || !isActivePlayerProfileForMedicalRoster(matches[0])) continue;
      const player = buildMedicalPlayerFromProfile(matches[0]);
      if (player?.id === id) linked.push(player);
    }
    return linked.length ? [...players, ...linked].sort(compareMedicalPlayers) : players;
  }

  function cloneMedicalState(source = {}) {
    const todayValue = getMedicalTodayValue();
    const shouldAutoCloseActual = source.__medicalAutoCloseActual !== false;
    const isArchived = getArchiveFilter();
    const shouldSeedDefaultRoster =
      !Array.isArray(source.players) || (!source.rosterVersion && source.players.length === 0);
    const players = linkCanonicalReadRoster((shouldSeedDefaultRoster ? defaultMedicalPlayers : source.players)
      .map(normalizeMedicalPlayer)
      .filter(Boolean)
      .sort(compareMedicalPlayers), source);
    const playerIds = new Set(players.map((player) => player.id));
    const records = Array.isArray(source.records)
      ? source.records
        .map((record) => shouldAutoCloseActual ? normalizeMedicalRecordForState(record, todayValue, isArchived) : normalizeMedicalRecord(record))
        .filter((record) => record && playerIds.has(record.playerId))
        .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt))
      : [];
    const injuryPlans = Array.isArray(source.injuryPlans)
      ? source.injuryPlans
        .map(normalizeMedicalInjuryPlan)
        .filter((plan) => plan && playerIds.has(plan.playerId))
        .sort((first, second) => {
          const startComparison = second.startDate.localeCompare(first.startDate);
          if (startComparison !== 0) {
            return startComparison;
          }
          return new Date(second.createdAt) - new Date(first.createdAt);
        })
      : [];
    const selectedDate = isMedicalDateValue(source.selectedDate)
      ? source.selectedDate
      : formatDateValue(new Date());
    const activePlayers = players.filter((player) => !player.archivedAt);
    const selectedPlayerId = activePlayers.some((player) => player.id === source.selectedPlayerId)
      ? source.selectedPlayerId
      : activePlayers[0]?.id || "";
    return {
      selectedDate,
      selectedPlayerId,
      players,
      records,
      injuryPlans,
      dataSafety: normalizeMedicalDataSafety(source.dataSafety, { players, records, injuryPlans }),
      policy: normalizeMedicalGovernancePolicy(source.policy),
      rosterVersion: source.rosterVersion || medicalDefaultRosterVersion,
    };
  }

  function canViewPrivateMedicalDetails() { return canEditMedicalTeam(); }

  function sanitizeMedicalRecordForCoachView(record = {}) {
    const participation = normalizeMedicalParticipation(record.participation, 100);
    const statusKey = medicalStatusOptions.some((status) => status.key === record.status)
      ? record.status
      : getMedicalStatusForParticipation(participation);
    return {
      ...record,
      status: statusKey,
      participation,
      actualParticipation: medicalActualParticipationFallback,
      comment: "",
      coachNote: record.shareWithCoach ? String(record.coachNote ?? "").trim() : "",
      shareWithCoach: normalizeMedicalShareValue(record.shareWithCoach),
      rtpPhase: medicalRtpPhaseOptions.some((phase) => phase.key === record.rtpPhase)
        ? record.rtpPhase
        : getMedicalRtpPhaseForRecommendation(
          statusKey,
          participation,
          getMedicalRecommendationActivityContext(record.date).type
        ),
      clearance: {},
      gates: {},
      createdBy: "coach-safe",
    };
  }

  function sanitizeMedicalInjuryPlanForCoachView(plan = {}) {
    const participation = normalizeMedicalParticipation(plan.participation, 0);
    const statusKey = medicalStatusOptions.some((status) => status.key === plan.status)
      ? plan.status
      : getMedicalStatusForParticipation(participation);
    return {
      ...plan,
      injuryType: "Availability plan",
      bodyArea: "",
      status: statusKey,
      participation,
      reviewDate: "",
      rtpPhase: medicalRtpPhaseOptions.some((phase) => phase.key === plan.rtpPhase)
        ? plan.rtpPhase
        : getMedicalRtpPhaseForRecommendation(statusKey, participation),
      phase: "Coach-safe availability plan",
      clearance: {},
      gates: {},
      coachNote: plan.shareWithCoach ? String(plan.coachNote ?? "").trim() : "",
      shareWithCoach: normalizeMedicalShareValue(plan.shareWithCoach),
      comment: "",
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
      createdBy: "coach-safe",
    };
  }

  function sanitizeMedicalStateForCurrentUser(state = {}) {
    if (getCurrentPlatformUser() && canViewPrivateMedicalDetails()) {
      return state;
    }
    return cloneMedicalState({
      ...state,
      __medicalAutoCloseActual: false,
      records: Array.isArray(state.records) ? state.records.map(sanitizeMedicalRecordForCoachView) : [],
      injuryPlans: Array.isArray(state.injuryPlans) ? state.injuryPlans.map(sanitizeMedicalInjuryPlanForCoachView) : [],
      policy: sanitizeMedicalGovernancePolicyForCoachView(),
    });
  }

  function serializeMedicalStateForStorage(state) {
    // Display filtering is not deletion intent. Keep unlisted clinical rows only
    // in the serialized private state, never in the rendered Medical projection.
    if (!state || typeof state !== "object" || Array.isArray(state)) return JSON.stringify(state);
    const scope = win.footballScienceCentralState?.getReadScope?.() || "";
    if (!getCurrentPlatformUser() || !canViewPrivateMedicalDetails() || !medicalReadScope ||
        scope !== medicalReadScope) return JSON.stringify(state);
    const raw = win.localStorage.getItem(medicalTeamStorageKey);
    let source;
    try { source = raw ? JSON.parse(raw) : null; } catch { return JSON.stringify(state); }
    if (scope !== win.footballScienceCentralState?.getReadScope?.()) {
      throw new Error("Medical saving was blocked because the account or team changed.");
    }
    if (!source || typeof source !== "object" || Array.isArray(source)) return JSON.stringify(state);
    const playerIds = new Set((state.players || []).map(player => player.id));
    const persisted = { ...state };
    for (const key of ["records", "injuryPlans"]) {
      const rows = Array.isArray(state[key]) ? state[key] : [];
      const ids = new Set(rows.map(row => row.id));
      const unlisted = (Array.isArray(source[key]) ? source[key] : []).filter(row =>
        row && typeof row.id === "string" && row.id && typeof row.playerId === "string" && row.playerId &&
        !playerIds.has(row.playerId) && !ids.has(row.id));
      if (unlisted.length) persisted[key] = [...rows, ...unlisted];
    }
    return JSON.stringify(persisted);
  }

  function setMedicalStateStorageValue(state = getMedicalState(), suppressCentralSync = false,
    serialized = serializeMedicalStateForStorage(state)) {
    if (suppressCentralSync) {
      rawDataSafetySetItem(medicalTeamStorageKey, serialized);
      return;
    }
    win.localStorage.setItem(medicalTeamStorageKey, serialized);
  }

  function readMedicalState() {
    const bridge = win.footballScienceCentralState;
    medicalReadScope = bridge?.getReadScope?.() || "";
    // The server read can be memory-only. Startup seeding, auto-closing
    // participation in the view and parse fallbacks must not turn that read
    // into a new local generation or overwrite its retry baseline.
    const standalone = !bridge?.isCentralKey?.(medicalTeamStorageKey) || bridge.getStatus?.()?.localDev === true;
    try {
      const raw = win.localStorage.getItem(medicalTeamStorageKey);
      const retryContext = readRetryContext(raw);
      const workingDraft = canViewPrivateMedicalDetails() ? readMedicalWorkingDraft(raw, medicalReadScope) : undefined;
      if (typeof workingDraft === "string") {
        // A working projection is neither cache maintenance nor a save receipt.
        return trackMedicalRead(viewPreferences.apply(sanitizeMedicalStateForCurrentUser(cloneMedicalState(JSON.parse(workingDraft)))), retryContext);
      }
      const parsed = raw ? JSON.parse(raw) : {};
      const state = sanitizeMedicalStateForCurrentUser(cloneMedicalState(parsed));
      const shouldPersistSeededRoster =
        !raw || (!parsed?.rosterVersion && Array.isArray(parsed?.players) && parsed.players.length === 0);
      const shouldPersistAutoClosedActual = canViewPrivateMedicalDetails()
        && hasAutoClosedMedicalActualRecords(parsed?.records, state.records);
      if (standalone && (shouldPersistSeededRoster || shouldPersistAutoClosedActual)) {
        try {
          setMedicalStateStorageValue(state, true);
        } catch {
          // Cache maintenance must not invalidate a successfully parsed saved state.
          logEvent("Medical Team data loaded; the browser cache could not be updated.");
        }
      }
      return trackMedicalRead(viewPreferences.apply(state), retryContext);
    } catch {
      const state = sanitizeMedicalStateForCurrentUser(cloneMedicalState({}));
      if (!standalone) return viewPreferences.apply(state);
      try {
        setMedicalStateStorageValue(state, true);
      } catch {
        logEvent("Medical Team data could not be written to local storage.");
      }
      return viewPreferences.apply(state);
    }
  }

  function writeMedicalState({ viewOnly = false } = {}) {
    const activeScope = win.footballScienceCentralState?.getReadScope?.() || "";
    const retryContext = medicalReadContexts.get(getMedicalState());
    if ((medicalReadScope && medicalReadScope !== activeScope) || (retryContext && retryContext.scope !== activeScope)) {
      const message = "Medical saving was blocked because the account or team changed. Return to the original account to review unsaved work.";
      logEvent(message);
      win.footballScienceDataSafety?.reportSaveIssue?.(medicalTeamStorageKey, message);
      return false;
    }
    if (viewOnly) return viewPreferences.write(getMedicalState());
    const medicalState = getMedicalState();
    if (!medicalState) {
      return;
    }
    beginMedicalDraftWrite();
    viewPreferences.write(medicalState);
    let nextStateJson = "";
    let previousValue = null;
    try {
      const coachSafeOnly = !canViewPrivateMedicalDetails();
      const nextState = coachSafeOnly ? sanitizeMedicalStateForCurrentUser(medicalState) : medicalState;
      nextStateJson = serializeMedicalStateForStorage(nextState);
      const currentStateJson = win.localStorage.getItem(medicalTeamStorageKey);
      previousValue = currentStateJson;
      if (currentStateJson === nextStateJson) {
        return;
      }
      setMedicalStateStorageValue(nextState, coachSafeOnly, nextStateJson);
    } catch (error) {
      const quota = isStorageQuotaError(error) ? {
        baseline: retryContext, previousValue,
        advance: revision => trackMedicalRead(medicalState, Object.freeze({ scope: activeScope, value: nextStateJson, revision })),
      } : null;
      if (nextStateJson && canViewPrivateMedicalDetails()) {
        // Retain working intent independently of cache, rescue storage and transport.
        try { Promise.resolve(retainMedicalDraft(nextStateJson, previousValue, medicalReadScope, retryContext, quota)).catch(() => {}); } catch {}
      }
      if (nextStateJson && canViewPrivateMedicalDetails() && quota) {
        try {
          if (queueCentralStateWrite(medicalTeamStorageKey, nextStateJson, {
            automatic: false, medicalQuota: quota, principalScope: medicalReadScope, baseRevision: retryContext?.revision,
          }) === true) {
            logEvent("Medical Team browser cache is full; the protected state was queued directly for central sync. Keep this page open until central saving is confirmed.");
            return;
          }
        } catch { /* Retain the draft in memory and report the rejected save below. */ }
        const message = "Medical changes are not saved on this device and central queueing failed. Keep this page open and retry when saving is available.";
        logEvent(message);
        win.footballScienceDataSafety?.reportSaveIssue?.(medicalTeamStorageKey, message);
        return false;
      }
      const message = "Medical saving is not confirmed. Keep this page open and retry when saving is available.";
      logEvent(message);
      win.footballScienceDataSafety?.reportSaveIssue?.(medicalTeamStorageKey, message);
      return false;
    }
  }

  function ensureMedicalState(options) {
    if (medicalReadBatchDepth > 0 && getMedicalState()) {
      return getMedicalState();
    }
    if (!getMedicalState()) setMedicalState(readMedicalState());
    // An explicit Squad removal needs the active rows before the passive roster
    // projection hides them. The caller commits only the matched clinical rows.
    if (options?.forSquadRemoval === true) return getMedicalState();
    // Home alerts and roster views also read this projection. Only explicit
    // removal in Squad or a clinical edit should commit roster changes.
    archiveMedicalPlayersRemovedFromSquad({ persist: false });
    syncMedicalRosterFromPlayerProfiles();
    syncMedicalPlayerAvailabilityStatusesFromProfiles();
    return getMedicalState();
  }

  function withMedicalStateReadBatch(callback) {
    ensureMedicalState();
    medicalReadBatchDepth += 1;
    try {
      return typeof callback === "function" ? callback(getMedicalState()) : getMedicalState();
    } finally {
      medicalReadBatchDepth = Math.max(0, medicalReadBatchDepth - 1);
    }
  }

  return {
    canViewPrivateMedicalDetails,
    cloneMedicalState,
    commitMedicalClinicalState,
    ensureMedicalState,
    getMedicalStatusOptionForDate,
    markMedicalClinicalChange,
    readMedicalState,
    sanitizeMedicalInjuryPlanForCoachView,
    sanitizeMedicalRecordForCoachView,
    sanitizeMedicalStateForCurrentUser,
    setMedicalStateStorageValue,
    syncMedicalRosterFromPlayerProfiles,
    syncMedicalPlayerAvailabilityStatusesFromProfiles,
    updateMedicalDatabaseSyncStatus,
    withMedicalStateReadBatch,
    writeMedicalState,
  };
}
