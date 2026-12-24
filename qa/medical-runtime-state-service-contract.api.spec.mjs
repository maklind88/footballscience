import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createMedicalRuntimeStateService } from "../src/modules/medical/index.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    value: (key) => map.get(key) ?? null,
  };
}

function createServiceHarness(options = {}) {
  const medicalTeamStorageKey = "football-medical-team-v1";
  const storage = options.storageAdapter || createStorage(options.storage || {});
  const rawWrites = [];
  const centralWrites = [];
  const logs = [];
  const issues = [];
  let medicalState = options.state || null;
  const service = createMedicalRuntimeStateService({
    archiveMedicalPlayersRemovedFromSquad: options.archiveMedicalPlayersRemovedFromSquad || (() => {}),
    canEditMedicalTeam: () => Boolean(options.canEdit),
    compareMedicalPlayers: (first, second) => String(first.name || "").localeCompare(String(second.name || "")),
    createMedicalLinkedPlayerProfileIndex: () => ({
      ...(options.onCreateMedicalLinkedPlayerProfileIndex?.() || {}),
      profiles: Array.isArray(options.playerProfiles) ? options.playerProfiles : [],
      byId: new Map(
        (Array.isArray(options.playerProfiles) ? options.playerProfiles : [])
          .map((profile, index) => [String(profile?.id || "").trim(), { index, profile }])
          .filter(([id]) => id)
      ),
      byName: new Map(),
      byNameAndNumber: new Map(),
    }),
    defaultMedicalPlayers: [{ id: "p1", name: "Alex Morgan", createdAt: "2026-05-01T09:00:00.000Z" }],
    formatDateValue: () => "2026-05-31",
    getCurrentMedicalActorId: () => "medical-user",
    getArchiveFilter: options.getArchiveFilter,
    getCurrentPlatformUser: () => options.currentUser ?? { id: "user-1" },
    getMedicalLinkedPlayerProfile: (player) => options.profileById?.[player.id] || null,
    getMedicalRecommendationActivityContext: () => ({ type: "training" }),
    getMedicalRtpPhaseForRecommendation: () => "modified-team",
    getMedicalState: () => medicalState,
    getMedicalStatusForParticipation: (participation) => participation >= 100 ? "full" : participation > 0 ? "modified" : "unavailable",
    getMedicalStatusOptionForDateFromHelper: (statusKey, dateValue, rtpPhase) => ({ key: statusKey, dateValue, rtpPhase }),
    isMedicalDateValue: (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")),
    logEvent: (message) => logs.push(message),
    medicalActualParticipationFallback: "not-logged",
    medicalDefaultRosterVersion: "medical-roster-v1",
    medicalRtpPhaseOptions: [{ key: "modified-team" }],
    medicalStatusOptions: [{ key: "full" }, { key: "modified" }, { key: "unavailable" }],
    medicalTeamStorageKey,
    normalizeMedicalDataSafety: (value = {}) => ({ ...value }),
    normalizeMedicalGovernancePolicy: (value = {}) => ({ ...value }),
    normalizeMedicalInjuryPlan: (value = {}) => value && value.playerId ? { ...value } : null,
    normalizeMedicalParticipation: (value, fallback = 100) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : fallback;
    },
    normalizeMedicalPlayer: (value = {}) => value && value.id ? { ...value } : null,
    normalizeMedicalPlayerAvailabilityStatus: (value, fallback = "") => String(value || fallback || "").trim(),
    normalizeMedicalRecord: (value = {}) => value && value.playerId ? { ...value } : null,
    normalizeMedicalShareValue: (value) => value === true || value === "true" || value === "on" || value === "1",
    normalizePlayerProfileRosterType: (value, fallback = "squad") => {
      const cleanValue = String(value || fallback || "squad").trim().toLowerCase();
      return cleanValue === "guest-player" ? "guest" : cleanValue;
    },
    playerProfileRosterTypeCountsInSquad: (value) => String(value || "squad").trim().toLowerCase() === "squad",
    retainMedicalDraft: options.retainMedicalDraft,
    beginMedicalDraftWrite: options.beginMedicalDraftWrite,
    queueCentralStateWrite: (key, value, writeOptions) => {
      centralWrites.push({ key, value, options: writeOptions });
      return options.queueWrite ? options.queueWrite(key, value, writeOptions) : true;
    },
    rawDataSafetySetItem: (key, value) => {
      rawWrites.push({ key, value });
      storage.setItem(key, value);
    },
    sanitizeMedicalGovernancePolicyForCoachView: () => ({ coachSafe: true }),
    setMedicalState: (nextState) => {
      medicalState = nextState;
    },
    win: { localStorage: storage, sessionStorage: options.sessionStorage || createStorage(),
      footballScienceCentralState: { getReadScope: options.readScope || (() => "qa-scope"), ...options.centralBridge }, footballScienceDataSafety: { reportSaveIssue: (...args) => issues.push(args) } },
  });
  return {
    centralWrites,
    getState: () => medicalState,
    logs,
    issues,
    medicalTeamStorageKey,
    rawWrites,
    service,
    storage,
  };
}

function createStoredMedicalState() {
  return {
    selectedDate: "2026-05-31",
    selectedPlayerId: "p1",
    rosterVersion: "medical-roster-v1",
    players: [{ id: "p1", name: "Alex Morgan", status: "available", createdAt: "2026-05-01T09:00:00.000Z" }],
    records: [
      {
        id: "r1",
        playerId: "p1",
        date: "2026-05-31",
        status: "modified",
        participation: 75,
        comment: "Private clinical note",
        coachNote: "Coach-safe note",
        shareWithCoach: true,
        rtpPhase: "modified-team",
        createdAt: "2026-05-31T09:00:00.000Z",
      },
    ],
    injuryPlans: [
      {
        id: "plan-1",
        playerId: "p1",
        startDate: "2026-05-01",
        endDate: "2026-06-15",
        reviewDate: "2026-06-01",
        status: "modified",
        participation: 75,
        injuryType: "Hamstring",
        bodyArea: "Left",
        coachNote: "Shared plan",
        shareWithCoach: true,
        rtpPhase: "modified-team",
        rtpLibraryProfileId: "hamstring-strain",
        rtpLibraryProfileName: "Hamstring Strain",
        rtpLibraryEvidenceLevel: "Moderate to high",
        rtpProgramGateCriteria: ["Pain-free sprinting"],
        rtpProgramExercises: ["Nordic hamstring progression"],
        rtpProgramNextSteps: ["Controlled sprint exposure"],
        rtpProgramHoldRules: ["Pain increase"],
        createdAt: "2026-05-01T09:00:00.000Z",
      },
    ],
    dataSafety: {},
    policy: { policyOwner: "Medical Lead" },
  };
}

test("Medical runtime state service owns protected storage and sanitizer bodies outside app-runtime", () => {
  const app = readProjectFile("app-runtime.js");
  const accessors = readProjectFile("src/modules/medical/medical-runtime-accessors.mjs");
  const runtimeService = readProjectFile("src/modules/medical/medical-runtime-service.mjs");
  const service = readProjectFile("src/modules/medical/medical-runtime-state-service.mjs");
  const index = readProjectFile("src/modules/medical/index.mjs");

  expect(typeof createMedicalRuntimeStateService).toBe("function");
  expect(app).toContain("configureMedicalRuntimeAccessors(() => medicalRuntimeService);");
  expect(app).not.toContain("createMedicalRuntimeStateService({");
  expect(runtimeService).toContain("createMedicalRuntimeStateService({");
  expect(accessors).toContain('export function readMedicalState(...args) { return callStateService("readMedicalState", args); }');
  expect(app).not.toContain("function readMedicalState() {\ntry {");
  expect(app).not.toContain("function cloneMedicalState(source = {}) {");
  expect(service).toContain("function readMedicalState()");
  expect(service).toContain("function cloneMedicalState(source = {})");
  expect(service).toContain("win.localStorage.setItem");
  expect(service).toContain("rawDataSafetySetItem");
  expect(service).toContain('from "./medical-roster-sync.mjs"');
  expect(readProjectFile("src/modules/medical/medical-roster-sync.mjs")).toContain("lastClinicalChangeAt");
  expect(service).not.toContain("renderDashboardChatWidget");
  expect(index).toContain('export * from "./medical-runtime-state-service.mjs";');
});

test("Medical runtime state service preserves private and coach-safe read behavior", () => {
  const storedState = createStoredMedicalState();
  const privateHarness = createServiceHarness({
    canEdit: true,
    storage: { "football-medical-team-v1": JSON.stringify(storedState) },
  });
  const privateState = privateHarness.service.readMedicalState();

  expect(privateState.records[0]).toMatchObject({
    comment: "Private clinical note",
    coachNote: "Coach-safe note",
  });
  expect(privateState.injuryPlans[0]).toMatchObject({
    rtpLibraryProfileName: "Hamstring Strain",
    rtpProgramGateCriteria: ["Pain-free sprinting"],
    rtpProgramExercises: ["Nordic hamstring progression"],
  });
  expect(privateState.records[0]).not.toHaveProperty("createdBy");
  expect(privateState.policy).toMatchObject({ policyOwner: "Medical Lead" });

  const coachHarness = createServiceHarness({
    canEdit: false,
    currentUser: null,
    storage: { "football-medical-team-v1": JSON.stringify(storedState) },
  });
  const coachState = coachHarness.service.readMedicalState();

  expect(coachState.records[0]).toMatchObject({
    comment: "",
    coachNote: "Coach-safe note",
    createdBy: "coach-safe",
    shareWithCoach: true,
  });
  expect(coachState.injuryPlans[0]).toMatchObject({
    injuryType: "Availability plan",
    bodyArea: "",
    comment: "",
    coachNote: "Shared plan",
    createdBy: "coach-safe",
    rtpLibraryProfileName: "",
    rtpProgramGateCriteria: [],
    rtpProgramExercises: [],
  });
  expect(coachState.policy).toMatchObject({ coachSafe: true });
});

test("Reading Medical leaves unreported participation in the Squad archive unchanged", () => {
  const storedState = { ...createStoredMedicalState(), records: [
    { id: "past", playerId: "p1", date: "2026-05-30", participation: 75, actualParticipation: "not-logged" },
  ] };
  const harness = createServiceHarness({ canEdit: true, getArchiveFilter: () => id => id === "p1",
    storage: { "football-medical-team-v1": JSON.stringify(storedState) } });
  expect(harness.service.readMedicalState().records[0].actualParticipation).toBe("not-logged");
  expect(harness.rawWrites).toHaveLength(0);
});

test("Medical runtime state service auto-closes past unlogged actual participation only", () => {
  const storedState = {
    ...createStoredMedicalState(),
    records: [
      {
        id: "past-unlogged",
        playerId: "p1",
        date: "2026-05-30",
        status: "modified",
        participation: 75,
        actualParticipation: "not-logged",
        createdAt: "2026-05-30T09:00:00.000Z",
      },
      {
        id: "past-missing-actual",
        playerId: "p1",
        date: "2026-05-29",
        status: "modified",
        participation: 50,
        createdAt: "2026-05-29T09:00:00.000Z",
      },
      {
        id: "past-manual-actual",
        playerId: "p1",
        date: "2026-05-28",
        status: "modified",
        participation: 75,
        actualParticipation: 10,
        createdAt: "2026-05-28T09:00:00.000Z",
      },
      {
        id: "today-unlogged",
        playerId: "p1",
        date: "2026-05-31",
        status: "modified",
        participation: 25,
        actualParticipation: "not-logged",
        createdAt: "2026-05-31T09:00:00.000Z",
      },
      {
        id: "today-legacy-missing-actual",
        playerId: "p1",
        date: "2026-05-31",
        status: "modified",
        participation: 75,
        createdAt: "2026-05-31T10:00:00.000Z",
      },
      {
        id: "future-unlogged",
        playerId: "p1",
        date: "2026-06-01",
        status: "modified",
        participation: 25,
        actualParticipation: "not-logged",
        createdAt: "2026-06-01T09:00:00.000Z",
      },
      {
        id: "archived-unlogged",
        playerId: "p1",
        date: "2026-05-27",
        status: "modified",
        participation: 25,
        actualParticipation: "not-logged",
        archivedAt: "2026-05-27T12:00:00.000Z",
        createdAt: "2026-05-27T09:00:00.000Z",
      },
      {
        id: "synthetic-unlogged",
        playerId: "p1",
        date: "2026-05-26",
        status: "modified",
        participation: 25,
        actualParticipation: "not-logged",
        source: "injury-plan",
        injuryPlanId: "plan-1",
        createdAt: "2026-05-26T09:00:00.000Z",
      },
    ],
  };
  const harness = createServiceHarness({
    canEdit: true,
    storage: { "football-medical-team-v1": JSON.stringify(storedState) },
  });

  const state = harness.service.readMedicalState();
  const byId = new Map(state.records.map((record) => [record.id, record]));

  expect(byId.get("past-unlogged").actualParticipation).toBe(75);
  expect(byId.get("past-missing-actual").actualParticipation).toBe(50);
  expect(byId.get("past-manual-actual").actualParticipation).toBe(10);
  expect(byId.get("today-unlogged").actualParticipation).toBe("not-logged");
  expect(byId.get("today-legacy-missing-actual")).not.toHaveProperty("actualParticipation");
  expect(byId.get("future-unlogged").actualParticipation).toBe("not-logged");
  expect(byId.get("archived-unlogged").actualParticipation).toBe("not-logged");
  expect(byId.get("synthetic-unlogged").actualParticipation).toBe("not-logged");

  expect(harness.rawWrites).toHaveLength(1);
  const persisted = JSON.parse(harness.storage.value(harness.medicalTeamStorageKey));
  const persistedById = new Map(persisted.records.map((record) => [record.id, record]));
  expect(persistedById.get("past-unlogged").actualParticipation).toBe(75);
  expect(persistedById.get("today-unlogged").actualParticipation).toBe("not-logged");
  expect(persistedById.get("today-legacy-missing-actual")).not.toHaveProperty("actualParticipation");

  const coachHarness = createServiceHarness({
    canEdit: false,
    currentUser: null,
    storage: { "football-medical-team-v1": JSON.stringify(storedState) },
  });
  const coachState = coachHarness.service.readMedicalState();
  const coachById = new Map(coachState.records.map((record) => [record.id, record]));
  expect(coachById.get("past-unlogged").actualParticipation).toBe("not-logged");
  expect(coachHarness.rawWrites).toHaveLength(0);
});

test("Medical runtime state service preserves write, sync-status, and profile status updates", () => {
  const harness = createServiceHarness({
    canEdit: true,
    profileById: { p1: { status: "modified" } },
    state: createStoredMedicalState(),
  });

  expect(harness.service.syncMedicalPlayerAvailabilityStatusesFromProfiles()).toBe(true);
  expect(harness.getState().players[0]).toMatchObject({
    status: "modified",
    availabilityStatus: "modified",
    availability_status: "modified",
  });

  harness.service.commitMedicalClinicalState("recommendation-saved", "Alex Morgan saved.");
  const committed = JSON.parse(harness.storage.value(harness.medicalTeamStorageKey));
  expect(committed.dataSafety).toMatchObject({
    lastClinicalChangeBy: "medical-user",
    lastClinicalChangeType: "recommendation-saved",
    lastClinicalChangeSummary: "Alex Morgan saved.",
    lastDatabaseSyncStatus: "pending",
  });

  harness.service.updateMedicalDatabaseSyncStatus("recommendation-saved", { ok: true, stored: true, payloadHash: "hash-1" });
  const synced = JSON.parse(harness.storage.value(harness.medicalTeamStorageKey));
  expect(synced.dataSafety).toMatchObject({
    lastDatabaseSyncStatus: "stored",
    lastDatabaseSyncEvent: "recommendation-saved",
    lastPayloadHash: "hash-1",
  });
});

test("Medical runtime state service queues protected central state when browser storage is full", () => {
  const quotaError = new Error("Setting football-medical-team-v1 exceeded the quota.");
  quotaError.name = "QuotaExceededError";
  const storage = {
    getItem: () => null,
    setItem: () => { throw quotaError; },
    value: () => null,
  };
  const state = createStoredMedicalState();
  const harness = createServiceHarness({ canEdit: true, state, storageAdapter: storage });

  harness.service.writeMedicalState();

  expect(harness.centralWrites).toHaveLength(1);
  expect(harness.centralWrites[0]).toMatchObject({
    key: harness.medicalTeamStorageKey,
    options: { automatic: false },
  });
  expect(JSON.parse(harness.centralWrites[0].value).injuryPlans[0].id).toBe("plan-1");
  expect(harness.logs).toContain(
    "Medical Team browser cache is full; the protected state was queued directly for central sync. Keep this page open until central saving is confirmed."
  );
});

test("Medical runtime state service materializes Squad players and date-bound training guests into Medical roster", () => {
  const storedState = {
    ...createStoredMedicalState(),
    players: [
      {
        id: "p1",
        name: "Alex Morgan",
        number: "10",
        position: "Forward",
        rosterType: "squad",
        status: "Available",
        availabilityStatus: "Available",
        availability_status: "Available",
      },
    ],
    records: [],
    injuryPlans: [],
  };
  const harness = createServiceHarness({
    canEdit: true,
    playerProfiles: [
      { id: "p1", name: "Alex Morgan", number: "10", position: "Forward", rosterType: "squad", countsInSquad: true },
      {
        id: "new-squad-player",
        name: "New Squad Player",
        number: "27",
        position: "Midfielder",
        primaryRole: "8",
        rosterType: "squad",
        countsInSquad: true,
        createdAt: "2026-05-30T09:00:00.000Z",
        updatedAt: "2026-05-30T09:00:00.000Z",
      },
      {
        id: "academy-guest",
        name: "Academy Guest",
        number: "91",
        position: "Forward",
        rosterType: "academy",
        countsInSquad: false,
        temporaryGroup: "Academy Training",
        temporaryFrom: "2026-05-31",
        temporaryTo: "2026-06-02",
      },
    ],
    state: storedState,
  });

  expect(harness.service.syncMedicalRosterFromPlayerProfiles()).toBe(true);
  expect(harness.getState().players.map((player) => player.id)).toEqual(["academy-guest", "p1", "new-squad-player"]);
  expect(harness.getState().players.find((player) => player.id === "p1")).toMatchObject({
    status: "Available",
    availabilityStatus: "Available",
    availability_status: "Available",
  });
  expect(harness.getState().players.find((player) => player.id === "new-squad-player")).toMatchObject({
    name: "New Squad Player",
    number: "27",
    rosterType: "squad",
    countsInSquad: true,
    primaryRole: "8",
  });
  expect(harness.getState().players.find((player) => player.id === "academy-guest")).toMatchObject({
    rosterType: "academy",
    countsInSquad: false,
    temporaryGroup: "Academy Training",
    temporaryFrom: "2026-05-31",
    temporaryTo: "2026-06-02",
  });
});

test("Medical runtime state service projects roster sync without saving until an explicit write", () => {
  const harness = createServiceHarness({
    canEdit: true,
    playerProfiles: [
      { id: "p1", name: "Alex Morgan", rosterType: "squad", countsInSquad: true },
      { id: "p2", name: "Central Sync Player", position: "Defender", rosterType: "squad", countsInSquad: true },
    ],
    state: {
      selectedDate: "2026-05-31",
      selectedPlayerId: "p1",
      rosterVersion: "medical-roster-v1",
      players: [{ id: "p1", name: "Alex Morgan", rosterType: "squad" }],
      records: [],
      injuryPlans: [],
      dataSafety: {},
      policy: {},
    },
  });

  harness.service.ensureMedicalState();

  expect(harness.getState().players.map((player) => player.id)).toContain("p2");
  expect(harness.storage.value(harness.medicalTeamStorageKey)).toBeNull();
  harness.service.writeMedicalState();
  const persisted = JSON.parse(harness.storage.value(harness.medicalTeamStorageKey));
  expect(persisted.players.map((player) => player.id)).toContain("p2");
  expect(persisted.players.find((player) => player.id === "p2")).toMatchObject({
    name: "Central Sync Player",
    position: "Defender",
    rosterType: "squad",
  });
});

test("a roster read cannot overwrite a newer cached recommendation or Medical Plan", () => {
  const oldState = createStoredMedicalState();
  const newer = structuredClone(oldState);
  newer.records[0].participation = 25;
  newer.injuryPlans[0].endDate = "2026-08-01";
  const raw = JSON.stringify(newer);
  const harness = createServiceHarness({ canEdit: true, state: oldState,
    storage: { "football-medical-team-v1": raw },
    playerProfiles: [{ ...oldState.players[0], name: "Updated Squad Name" }],
  });
  harness.service.ensureMedicalState();
  expect(harness.getState().players[0].name).toBe("Updated Squad Name");
  expect(harness.storage.value(harness.medicalTeamStorageKey)).toBe(raw);
});

for (const errorName of ["QuotaExceededError", "SecurityError"]) {
  test(`Medical roster reads do not create clinical drafts when storage throws ${errorName}`, () => {
    const baseline = createStoredMedicalState();
    const raw = JSON.stringify(baseline);
    const retained = [], edits = [], writes = [];
    const harness = createServiceHarness({
      canEdit: true,
      state: structuredClone(baseline),
      playerProfiles: [{ ...baseline.players[0], name: "Updated Squad Name", position: "Forward", status: "Available" }],
      storageAdapter: {
        getItem: () => raw,
        setItem: (...args) => { writes.push(args); throw Object.assign(new Error("Synthetic storage failure"), { name: errorName }); },
      },
      retainMedicalDraft: (...args) => retained.push(args),
      beginMedicalDraftWrite: () => edits.push(true),
    });
    for (let pass = 0; pass < 3; pass++) harness.service.ensureMedicalState();
    expect(harness.getState().players[0].name).toBe("Updated Squad Name");
    expect(harness.getState().records).toEqual(baseline.records);
    expect(harness.getState().injuryPlans).toEqual(baseline.injuryPlans);
    expect(writes).toEqual([]);
    expect(retained).toEqual([]);
    expect(edits).toEqual([]);
    expect(harness.centralWrites).toEqual([]);
    expect(harness.issues).toEqual([]);

    // An actual edit must still enter the existing recovery path.
    harness.getState().records[0].participation = 25;
    harness.getState().injuryPlans[0].endDate = "2026-07-01";
    harness.service.writeMedicalState();
    expect(retained).toHaveLength(1);
    expect(JSON.parse(retained[0][0])).toMatchObject({
      records: [{ participation: 25 }], injuryPlans: [{ endDate: "2026-07-01" }],
    });
    expect(retained[0][1]).toBe(raw);
    expect(edits).toHaveLength(1);
  });
}

test("Medical runtime state service batches repeated render reads behind one roster sync", () => {
  const players = Array.from({ length: 28 }, (_, index) => ({
    id: `player-${index + 1}`,
    name: `Player ${String(index + 1).padStart(2, "0")}`,
    number: String(index + 1),
    position: index < 3 ? "Goalkeeper" : index < 11 ? "Defender" : index < 19 ? "Midfielder" : "Forward",
    rosterType: "squad",
    countsInSquad: true,
  }));
  const createHarness = (counters) => createServiceHarness({
    archiveMedicalPlayersRemovedFromSquad: () => {
      counters.archivePasses += 1;
    },
    onCreateMedicalLinkedPlayerProfileIndex: () => {
      counters.profileIndexPasses += 1;
    },
    playerProfiles: players,
    state: {
      selectedDate: "2026-05-31",
      selectedPlayerId: players[0].id,
      rosterVersion: "medical-roster-v1",
      players,
      records: [],
      injuryPlans: [],
      dataSafety: {},
      policy: {},
    },
  });
  const readCount = 200;
  const baselineCounters = { archivePasses: 0, profileIndexPasses: 0 };
  const baselineHarness = createHarness(baselineCounters);
  for (let index = 0; index < readCount; index += 1) {
    baselineHarness.service.ensureMedicalState();
  }

  const batchedCounters = { archivePasses: 0, profileIndexPasses: 0 };
  const batchedHarness = createHarness(batchedCounters);
  batchedHarness.service.withMedicalStateReadBatch(() => {
    for (let index = 0; index < readCount; index += 1) {
      batchedHarness.service.ensureMedicalState();
    }
  });

  expect(baselineCounters).toEqual({ archivePasses: readCount, profileIndexPasses: readCount * 2 });
  expect(batchedCounters).toEqual({ archivePasses: 1, profileIndexPasses: 2 });
  expect(batchedHarness.getState().players.map((player) => player.id)).toEqual(
    baselineHarness.getState().players.map((player) => player.id)
  );
});

test("Medical runtime state service seeds missing roster through raw data-safety storage", () => {
  const harness = createServiceHarness({ canEdit: true });
  const state = harness.service.readMedicalState();

  expect(state.players.map((player) => player.id)).toEqual(["p1"]);
  expect(harness.rawWrites).toHaveLength(1);
  expect(harness.rawWrites[0].key).toBe(harness.medicalTeamStorageKey);
  expect(JSON.parse(harness.rawWrites[0].value).rosterVersion).toBe("medical-roster-v1");
});

for (const errorName of ['QuotaExceededError', 'SecurityError']) {
  test(`Medical read retains valid saved records when cache normalization fails with ${errorName}`, () => {
    const stored = createStoredMedicalState();
    stored.records = [{ id: 'saved-before-cache-error', playerId: 'p1', date: '2026-05-30',
      participation: 50, actualParticipation: 'not-logged', createdAt: '2026-05-30T09:00:00Z' }];
    const value = JSON.stringify(stored);
    const harness = createServiceHarness({ canEdit: true, storageAdapter: {
      getItem: () => value,
      setItem: () => { const error = new Error('Synthetic cache failure'); error.name = errorName; throw error; },
    } });
    const state = harness.service.readMedicalState();
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({ id: 'saved-before-cache-error', date: '2026-05-30', participation: 50 });
    expect(harness.centralWrites).toEqual([]);
    expect(harness.rawWrites).toHaveLength(1);
    expect(JSON.parse(harness.rawWrites[0].value).records[0].id).toBe('saved-before-cache-error');
  });
}

for (const outcome of [false, undefined, "throws"]) {
  test(`Medical does not claim a rejected full-cache save was queued (${outcome})`, () => {
    const previous = JSON.stringify(createStoredMedicalState());
    const state = createStoredMedicalState();
    state.records[0].coachNote = "New draft";
    const quota = Object.assign(new Error("quota"), { name: "QuotaExceededError" });
    const harness = createServiceHarness({ canEdit: true, state,
      storageAdapter: { getItem: () => previous, setItem: () => { throw quota; } },
      queueWrite: () => { if (outcome === "throws") throw new Error("queue failed"); return outcome; },
    });
    expect(() => harness.service.writeMedicalState()).not.toThrow();
    expect(harness.logs.some((message) => /was queued/.test(message))).toBe(false);
    expect(harness.logs.some((message) => /not saved.*Keep this page open/i.test(message))).toBe(true);
    expect(harness.issues).toHaveLength(1);
    expect(harness.issues[0][0]).toBe(harness.medicalTeamStorageKey);
    expect(harness.getState().records[0].coachNote).toBe("New draft");
    expect(harness.storage.getItem()).toBe(previous);
  });
}

for (const canEdit of [true, false]) {
  test(`Medical view preferences preserve a newer cached clinical generation (can edit: ${canEdit})`, () => {
    const key = 'football-medical-team-v1';
    const cached = { selectedDate: '2026-10-07', selectedPlayerId: 'new-player',
      players: [{ id: 'new-player' }, { id: 'chosen-player' }],
      records: [{ id: 'new-record', playerId: 'new-player', participation: 50 }],
      injuryPlans: [{ id: 'new-plan' }], policy: { revision: 3 } };
    const state = { selectedDate: '2026-10-05', selectedPlayerId: 'chosen-player', players: [], records: [], injuryPlans: [] };
    const h = createServiceHarness({ canEdit, state, storage: { [key]: JSON.stringify(cached) } });
    expect(h.service.writeMedicalState({ viewOnly: true })).toBe(true);
    expect(h.storage.value(key)).toBe(JSON.stringify(cached));
    expect(h.rawWrites).toEqual([]);
    expect(h.service.readMedicalState()).toMatchObject({ selectedDate: '2026-10-05', selectedPlayerId: 'chosen-player' });
    expect(h.centralWrites).toEqual([]);
    expect(h.getState()).toBe(state);
    expect(state.records).toEqual([]); // The deferred authorized reload still owns state replacement.
  });
}

for (const raw of [null, '{invalid', '[]']) {
  test(`Medical view preferences never create a clinical snapshot from an unusable cache (${raw})`, () => {
    const key = 'football-medical-team-v1';
    const h = createServiceHarness({ canEdit: true, state: { selectedDate: '2026-10-05', records: [] },
      storage: raw === null ? {} : { [key]: raw } });
    expect(h.service.writeMedicalState({ viewOnly: true })).toBe(true);
    expect(h.storage.value(key)).toBe(raw);
    expect(h.rawWrites).toEqual([]);
    expect(h.centralWrites).toEqual([]);
  });
}

test('Medical view selection survives denied cache writes without queueing clinical data', () => {
  const raw = JSON.stringify({ selectedDate: '2026-10-07', records: [{ id: 'retained' }] });
  const state = { selectedDate: '2026-10-05', records: [] };
  const h = createServiceHarness({ canEdit: true, state, storage: { 'football-medical-team-v1': raw }, sessionStorage: {
    getItem: () => null, setItem: () => { throw new DOMException('Quota', 'QuotaExceededError'); },
  } });
  expect(h.service.writeMedicalState({ viewOnly: true })).toBe(false);
  expect(h.getState().selectedDate).toBe('2026-10-05');
  expect(h.centralWrites).toEqual([]);
  expect(h.issues).toEqual([]);
  expect(h.logs.at(-1)).toContain('view selection');
});

for (const storedScope of ['foreign-user-team', '']) {
  test(`Medical read ignores view preferences from an unauthorized scope (${storedScope})`, () => {
    const state = createStoredMedicalState();
    const h = createServiceHarness({ canEdit: true,
      storage: { 'football-medical-team-v1': JSON.stringify(state) },
      sessionStorage: createStorage({ 'football-medical-view-v1': JSON.stringify({
        scope: storedScope, selectedDate: '2026-10-05', selectedPlayerId: 'p1',
      }) }),
    });
    expect(h.service.readMedicalState().selectedDate).toBe(state.selectedDate);
  });
}

test('Medical view preferences need an authorized scope and never resurrect an archived selected player', () => {
  const sessionStorage = createStorage();
  const h = createServiceHarness({ state: { selectedDate: '2026-10-05' }, readScope: () => '', sessionStorage });
  expect(h.service.writeMedicalState({ viewOnly: true })).toBe(false);
  expect(sessionStorage.getItem('football-medical-view-v1')).toBe(null);
  const stored = createStoredMedicalState();
  stored.players.push({ id: 'archived', name: 'Archived', archivedAt: '2026-05-30' });
  const reader = createServiceHarness({ canEdit: true, storage: { 'football-medical-team-v1': JSON.stringify(stored) },
    sessionStorage: createStorage({ 'football-medical-view-v1': JSON.stringify({ scope: 'qa-scope', selectedDate: 'invalid', selectedPlayerId: 'archived' }) }),
  });
  expect(reader.service.readMedicalState()).toMatchObject({ selectedDate: stored.selectedDate, selectedPlayerId: 'p1' });
});


test('A clinical action that changes the selected date updates the tab preference for reload', () => {
  const state = createStoredMedicalState();
  state.selectedDate = '2026-06-02';
  const sessionStorage = createStorage({ 'football-medical-view-v1': JSON.stringify({
    scope: 'qa-scope', selectedDate: '2026-05-30', selectedPlayerId: 'p1',
  }) });
  const h = createServiceHarness({ canEdit: true, state, sessionStorage });
  h.service.writeMedicalState();
  expect(h.service.readMedicalState().selectedDate).toBe('2026-06-02');
  expect(JSON.parse(sessionStorage.getItem('football-medical-view-v1')).selectedDate).toBe('2026-06-02');
});

test('Denied view-preference storage cannot prevent a clinical save', () => {
  const state = createStoredMedicalState();
  const h = createServiceHarness({ canEdit: true, state, sessionStorage: {
    getItem: () => null, setItem: () => { throw new DOMException('Denied', 'SecurityError'); },
  } });
  expect(() => h.service.writeMedicalState()).not.toThrow();
  expect(h.storage.value(h.medicalTeamStorageKey)).toBe(JSON.stringify(state));
  expect(h.issues).toEqual([]);
});

for (const failure of ["SecurityError", "read-denied", "guard-rejected"]) {
  test(`Medical reports unconfirmed save and retains draft when storage is ${failure}`, () => {
    const previous = JSON.stringify(createStoredMedicalState());
    const state = createStoredMedicalState(); state.records[0].coachNote = "Unsaved synthetic draft";
    const error = Object.assign(new Error("private diagnostic detail"), { name: failure === "guard-rejected" ? "Error" : "SecurityError" });
    const harness = createServiceHarness({ canEdit: true, state, storageAdapter: {
      getItem: () => { if (failure === "read-denied") throw error; return previous; },
      setItem: () => { throw error; },
    } });
    expect(harness.service.writeMedicalState()).toBe(false);
    expect(harness.issues).toHaveLength(1);
    expect(harness.issues[0][1]).toMatch(/not confirmed.*Keep this page open/i);
    expect(harness.issues[0][1]).not.toContain("private diagnostic detail");
    expect(harness.centralWrites).toEqual([]);
    expect(harness.getState().records[0].coachNote).toBe("Unsaved synthetic draft");
  });
}

for (const queueAccepted of [true, false]) {
  test(`Quota rescue captures exact draft and previous value independently of central queue (${queueAccepted})`, async () => {
    const previous = JSON.stringify(createStoredMedicalState());
    const state = createStoredMedicalState(); state.records[0].coachNote = "Rescue me";
    const copies = [];
    const h = createServiceHarness({ canEdit: true, state, queueWrite: () => queueAccepted,
      retainMedicalDraft: (value, previousValue, readScope) => { copies.push({ value, previousValue, readScope }); return Promise.resolve(true); },
      storageAdapter: { getItem: () => previous, setItem: () => { throw new DOMException("Full", "QuotaExceededError"); } },
    });
    h.service.readMedicalState();
    h.service.writeMedicalState();
    expect(copies).toEqual([{ value: JSON.stringify(state), previousValue: previous, readScope: "qa-scope" }]);
    expect(h.centralWrites).toHaveLength(1);
    expect(h.getState()).toBe(state);
  });
}

test("Successful writes and view-only changes do not allocate rescue copies", () => {
  const copies = [];
  const h = createServiceHarness({ canEdit: true, state: createStoredMedicalState(), retainMedicalDraft: (...args) => copies.push(args) });
  h.service.writeMedicalState(); h.service.writeMedicalState({ viewOnly: true });
  expect(copies).toEqual([]);
});


test("ordinary Medical clinical saves supersede older rescue status; view navigation does not", () => {
  let generations = 0;
  const h = createServiceHarness({ canEdit: true, state: createStoredMedicalState(), beginMedicalDraftWrite: () => { generations++; } });
  h.service.writeMedicalState({ viewOnly: true }); expect(generations).toBe(0);
  h.service.writeMedicalState(); expect(generations).toBe(1);
  expect(h.storage.value(h.medicalTeamStorageKey)).toBe(JSON.stringify(h.getState()));
});


test("a late write after account change cannot relabel clinical state or send it under the new owner", () => {
  let scope = "original-owner";
  const copies = [];
  const previous = JSON.stringify(createStoredMedicalState());
  const h = createServiceHarness({ canEdit: true, state: createStoredMedicalState(), readScope: () => scope,
    retainMedicalDraft: (...args) => copies.push(args),
    storageAdapter: { getItem: () => previous, setItem: () => { throw new DOMException("Full", "QuotaExceededError"); } },
  });
  h.service.readMedicalState(); scope = "other-owner";
  h.getState().records[0].coachNote = "Late original-owner edit";
  expect(h.service.writeMedicalState()).toBe(false);
  expect(copies).toEqual([]);
  expect(h.centralWrites).toEqual([]);
  expect(h.issues.at(-1)?.[1]).toContain("account or team changed");
});


for (const canEdit of [true, false]) test(`canonical work links only to an exact active roster identity, private access=${canEdit}`, () => {
  const source = createStoredMedicalState(); source.players = []; source.selectedPlayerId = '';
  source.records.push({ ...source.records[0], id: 'unknown-record', playerId: 'unknown' });
  source.injuryPlans.push({ ...source.injuryPlans[0], id: 'unknown-plan', playerId: 'unknown' });
  const raw = JSON.stringify(source);
  const h = createServiceHarness({ canEdit, playerProfiles: [{ id: 'p1', name: 'Alex Morgan' }], storage: { 'football-medical-team-v1': raw } });
  const read = h.service.readMedicalState();
  expect(read.records.map(row => row.id)).toEqual(['r1']);
  expect(read.injuryPlans.map(row => row.id)).toEqual(['plan-1']);
  expect(read.players.map(row => row.id)).toEqual(['p1']);
  expect(read.records[0].comment).toBe(canEdit ? 'Private clinical note' : '');
  expect(read.injuryPlans[0].bodyArea).toBe(canEdit ? 'Left' : '');
  expect(h.rawWrites).toEqual([]); expect(h.centralWrites).toEqual([]);
  expect(h.storage.value(h.medicalTeamStorageKey)).toBe(raw);
});
for (const scenario of ['unknown', 'same-name', 'archived', 'deleted', 'duplicate', 'no-scope', 'no-user', 'changed-scope']) {
  test(`canonical read roster refuses ${scenario} identity`, () => {
    const source = createStoredMedicalState(); source.players = []; source.selectedPlayerId = '';
    let profiles = [{ id: 'p1', name: 'Alex Morgan' }];
    if (scenario === 'unknown') profiles = [];
    if (scenario === 'same-name') profiles[0].id = 'other-id';
    if (scenario === 'archived') profiles[0].archivedAt = '2026-05-30';
    if (scenario === 'deleted') profiles[0].deletedAt = '2026-05-30';
    if (scenario === 'duplicate') profiles.push({ ...profiles[0] });
    let scope = scenario === 'no-scope' ? '' : 'qa-scope';
    const h = createServiceHarness({ canEdit: true, currentUser: scenario === 'no-user' ? false : { id: 'user-1' }, playerProfiles: profiles, readScope: () => scope,
      onCreateMedicalLinkedPlayerProfileIndex: () => { if (scenario === 'changed-scope') scope = 'other-scope'; },
      storage: { 'football-medical-team-v1': JSON.stringify(source) } });
    const read = h.service.readMedicalState();
    expect(read.records).toEqual([]); expect(read.injuryPlans).toEqual([]);
    expect(h.rawWrites).toEqual([]); expect(h.centralWrites).toEqual([]);
  });
}


for (const archived of [false, true]) test(`saving the visible Medical view preserves unlisted clinical rows without exposing them (archived=${archived})`, () => {
  const visible = createStoredMedicalState(), source = structuredClone(visible);
  const hiddenRecord = { ...source.records[0], id: "unlisted-record", playerId: "unlisted", comment: "Unlisted private note", ...(archived ? { archivedAt: "2026-05-30T12:00:00Z" } : {}) };
  const hiddenPlan = { ...source.injuryPlans[0], id: "unlisted-plan", playerId: "unlisted", bodyArea: "Unlisted private plan", ...(archived ? { archivedAt: "2026-05-30T12:00:00Z" } : {}) };
  source.records.push(hiddenRecord); source.injuryPlans.push(hiddenPlan);
  const h = createServiceHarness({ canEdit: true, state: visible, storage: { "football-medical-team-v1": JSON.stringify(source) } });
  const read = h.service.readMedicalState();
  expect(read.records.map(row => row.id)).toEqual(["r1"]);
  expect(read.injuryPlans.map(row => row.id)).toEqual(["plan-1"]);
  visible.records[0].participation = 50;
  h.service.writeMedicalState();
  const saved = JSON.parse(h.storage.value(h.medicalTeamStorageKey));
  expect(saved.records.find(row => row.id === hiddenRecord.id)).toEqual(hiddenRecord);
  expect(saved.injuryPlans.find(row => row.id === hiddenPlan.id)).toEqual(hiddenPlan);
  expect(saved.records.find(row => row.id === "r1").participation).toBe(50);
  expect(h.getState().records.map(row => row.id)).toEqual(["r1"]);
});


test("coach serialization never carries unlisted private rows into its cache", () => {
  const source = createStoredMedicalState();
  source.records.push({ ...source.records[0], id: "unlisted", playerId: "unknown", comment: "Unlisted private note" });
  const h = createServiceHarness({ canEdit: false, state: source, storage: { "football-medical-team-v1": JSON.stringify(source) } });
  h.service.readMedicalState();
  h.service.writeMedicalState();
  const saved = JSON.parse(h.storage.value(h.medicalTeamStorageKey));
  expect(saved.records.map(row => row.id)).toEqual(["r1"]);
  expect(saved.records[0].comment).toBe("");
  expect(h.centralWrites).toEqual([]);
});

test("Medical read maintenance preserves unlisted rows without including them in the view", () => {
  const source = createStoredMedicalState();
  source.records[0].date = "2026-05-30";
  const hidden = { ...source.records[0], id: "unlisted", playerId: "unknown", archivedAt: "2026-05-30T10:00:00Z" };
  source.records.push(hidden);
  const h = createServiceHarness({ canEdit: true, storage: { "football-medical-team-v1": JSON.stringify(source) } });
  const view = h.service.readMedicalState();
  expect(view.records.map(row => row.id)).toEqual(["r1"]);
  expect(JSON.parse(h.storage.value(h.medicalTeamStorageKey)).records.find(row => row.id === "unlisted")).toEqual(hidden);
});


test("Medical serialization stops if reading the preservation source changes account scope", () => {
  const source = createStoredMedicalState(), raw = JSON.stringify(source);
  const storage = createStorage({ "football-medical-team-v1": raw });
  let scope = "actor-A", changeDuringRead = false;
  const get = storage.getItem;
  storage.getItem = key => { const value = get(key); if (changeDuringRead) scope = "actor-B"; return value; };
  const h = createServiceHarness({ canEdit: true, state: structuredClone(source), storageAdapter: storage, readScope: () => scope });
  h.service.readMedicalState();
  h.getState().records[0].participation = 50;
  changeDuringRead = true;
  expect(h.service.writeMedicalState()).toBe(false);
  expect(storage.value(h.medicalTeamStorageKey)).toBe(raw);
  expect(h.centralWrites).toEqual([]);
});


test("Medical recovery retry keeps the editor's read baseline when cache and metadata advance before a failed save", () => {
  const old = JSON.stringify(createStoredMedicalState()); let cached = old, revision = 7;
  const copies = [];
  const h = createServiceHarness({ canEdit: true,
    centralBridge: { isKeyHydrated: () => true, getStatus: () => ({ metadata: { "football-medical-team-v1": { revision } } }) },
    storageAdapter: { getItem: () => cached, setItem: () => { throw new DOMException("Full", "QuotaExceededError"); } },
    retainMedicalDraft: (...args) => copies.push(args),
  });
  h.service.ensureMedicalState();
  cached = JSON.stringify({ ...JSON.parse(old), peer: "Accepted colleague work" }); revision = 8;
  h.service.readMedicalState(); // A separate read cannot relabel the older editor object.
  h.getState().records[0].coachNote = "Local intent from old view";
  h.service.writeMedicalState();
  expect(copies).toHaveLength(1);
  expect(copies[0][3]).toEqual({ scope: "qa-scope", value: old, revision: 7 });
});
