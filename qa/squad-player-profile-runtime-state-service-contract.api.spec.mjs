import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlayerProfileRuntimeStateService } from "../src/modules/squad/index.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    value: (key) => map.get(key) ?? null,
  };
}

function normalizeProfile(player = {}) {
  const name = String(player.name || player.displayName || "").trim();
  const id = String(player.id || player.playerId || player.profileId || name.toLowerCase().replace(/[^a-z0-9]+/g, "-")).trim();
  if (!id || !name) return null;
  const explicitRosterType = String(player.rosterType || "").trim();
  const rosterType = explicitRosterType || (player.countsInSquad === false ? "guest" : "squad");
  const countsInSquad = rosterType === "squad";
  return {
    ...player,
    id,
    name,
    primaryRole: player.primaryRole || "CB",
    roleGroup: player.roleGroup || "defender",
    rosterType,
    countsInSquad,
  };
}

function normalizeChangeLogEntry(entry = {}) {
  return {
    id: String(entry.id || "").trim(),
    type: String(entry.type || "").trim(),
    playerId: String(entry.playerId || "").trim(),
    playerName: String(entry.playerName || "").trim(),
    actor: String(entry.actor || "").trim(),
    summary: String(entry.summary || "").trim(),
    changes: Array.isArray(entry.changes) ? entry.changes : [],
    createdAt: String(entry.createdAt || "").trim(),
  };
}

function createHarness(options = {}) {
  const playerProfilesStorageKey = "football-player-profiles-v1";
  const playerProfileAgeCacheStorageKey = "football-player-profile-age-cache-v1";
  const storage = createStorage(options.storage || {});
  const rawWrites = [];
  const renders = [];
  const logs = [];
  let nextId = 0;
  let playerProfilesState = options.playerProfilesState ?? null;
  let playerProfileAgeCacheState = options.ageCacheState ?? null;
  let medicalState = options.medicalState || { players: [] };
  let modalOpen = false;
  let newModalOpen = false;
  let ageHydrationPending = false;
  let ageHydrationLastFingerprint = "";
  let ageHydrationTimer = 0;
  let autosaveSignature = "";
  let flushes = 0;
  const timers = [];
  const playerProfileCountsInSquad = (player = {}) =>
    typeof player.countsInSquad === "boolean" ? player.countsInSquad : String(player.rosterType || "squad") === "squad";
  const service = createPlayerProfileRuntimeStateService({
    canCurrentUserEditWorkspace: () => options.canEdit !== false,
    comparePlayerProfiles: (first = {}, second = {}) => String(first.name || "").localeCompare(String(second.name || "")),
    createDashboardId: (prefix) => `${prefix}-${++nextId}`,
    defaultMedicalPlayers: options.defaultMedicalPlayers || [{ id: "seed-1", name: "Seed Player", position: "Defender" }],
    ensureMedicalState: () => medicalState,
    fetchFn: options.fetchFn || (async () => ({
      ok: true,
      text: async () => JSON.stringify({ ok: true, players: [{ profileId: "p1", birthDate: "2001-02-03", age: "25", playerId: "db-p1" }] }),
    })),
    flushPlayerProfileAutosave: () => {
      flushes += 1;
      return options.flush?.();
    },
    getCurrentPlatformUser: () => options.currentUser ?? { firstName: "Mak", lastName: "Lind", email: "mak@example.com" },
    getDefaultPlayerProfileRole: () => "CB",
    getHubState: () => options.hubState || { activeWorkspaceId: "player-profiles" },
    getMedicalState: () => medicalState,
    getNow: () => "2026-05-31T11:14:00.000Z",
    getPlatformApiAccessToken: async () => "token-1",
    getPlatformStructureState: () => ({}),
    getPlatformTeamDisplayName: () => "North Carolina Courage",
    getPlatformTeamDisplayTeam: () => ({ id: "team-1", name: "North Carolina Courage", clubId: "club-1" }),
    getPlayerProfileAgeCacheKey: (player = {}) => String(player.id || player.name || "").trim(),
    getPlayerProfileAgeCacheState: () => playerProfileAgeCacheState,
    getPlayerProfileAgeHydrationLastFingerprint: () => ageHydrationLastFingerprint,
    getPlayerProfileAgeHydrationPending: () => ageHydrationPending,
    getPlayerProfileAgeHydrationTimer: () => ageHydrationTimer,
    getPlayerProfileAgeLookupSignature: (player = {}) => [player.id, player.name, player.number, player.position].map((value) => String(value || "")).join("|"),
    getPlayerProfileBirthDateValue: (player = {}) => String(player.birthDate || "").trim(),
    getPlayerProfileFormSignature: () => "form-signature",
    getPlayerProfileModalOpen: () => modalOpen,
    getPlayerProfileNewPlayerModalOpen: () => newModalOpen,
    getPlayerProfileRoleGroupForRole: () => "defender",
    getPlayerProfileRosterTypeOption: (key) => ({ key, label: key, shortLabel: key || "Guest" }),
    getPlayerProfileSyncIdentityKeys: (player = {}) => {
      const keys = [];
      const id = String(player.id || "").trim();
      const name = String(player.name || "").trim().toLowerCase();
      const number = String(player.number || "").trim().toLowerCase();
      if (id) keys.push(`id:${id}`);
      if (name) keys.push(`name:${name}|${number}`);
      return keys;
    },
    getPlayerProfilesState: () => playerProfilesState,
    getPlayerProfilesRosterFilter: () => options.rosterFilter || "all",
    getPlayerProfilesWorkspace: () => ({ querySelector: () => ({ id: "playerProfileEditForm" }) }),
    getSquadChangeSummary: (type, player, changes) => `${type}:${player?.name || "squad"}:${changes.length}`,
    getTemporaryRosterTypeFromPlayerSource: (player = {}) => String(player.rosterType || "guest").trim(),
    isCurrentPlatformUserAdmin: () => Boolean(options.admin),
    isMedicalItemArchived: (item = {}) => Boolean(item.archivedAt),
    isTemporaryPlayerProfile: (player = {}) => !playerProfileCountsInSquad(player),
    logEvent: (message) => logs.push(message),
    normalizePlayerProfile: normalizeProfile,
    normalizePlayerProfileAgeCacheEntry: (entry = {}) => ({
      signature: String(entry.signature || "").trim(),
      birthDate: String(entry.birthDate || "").trim(),
      age: String(entry.age || "").trim(),
      databasePlayerId: String(entry.databasePlayerId || entry.playerId || "").trim(),
      source: String(entry.source || "squad_players").trim(),
      checkedAt: String(entry.checkedAt || "").trim(),
      birthDateCheckedAt: String(entry.birthDateCheckedAt || "").trim(),
    }),
    normalizePlayerProfileAgeValue: (value) => String(value || "").trim(),
    normalizePlayerProfileBirthDate: (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : ""),
    normalizePlayerProfileChangeLog: (entries = []) => (Array.isArray(entries) ? entries : []).map(normalizeChangeLogEntry),
    normalizePlayerProfileChangeLogEntry: normalizeChangeLogEntry,
    normalizePlayerProfileRemovedIds: (value = []) => Array.from(new Set((Array.isArray(value) ? value : []).map((entry) => String(entry || "").trim()).filter(Boolean))),
    normalizePlayerProfileRosterType: createPlayerProfileHelpers().normalizePlayerProfileRosterType,
    playerProfileAgeCacheStorageKey,
    playerProfileCountsInSquad,
    playerProfileRosterTypeCountsInSquad: (value) => String(value || "squad").trim() === "squad",
    playerProfilesDefaultRosterVersion: "player-profiles-test-roster",
    playerProfilesSchemaVersion: 3,
    playerProfilesStorageKey,
    rawDataSafetySetItem: (key, value) => {
      rawWrites.push({ key, value });
      if (value.length > (options.maxCacheLength ?? Infinity)) throw new DOMException("Full storage", "QuotaExceededError");
      storage.setItem(key, value);
    },
    renderPlayerProfilesRosterListOnly: () => renders.push("roster-list"),
    renderPlayerProfilesWorkspace: (...args) => renders.push({ type: "workspace", args }),
    setPlayerProfileAgeCacheState: (nextState) => {
      playerProfileAgeCacheState = nextState;
    },
    setPlayerProfileAgeHydrationLastFingerprint: (nextValue) => {
      ageHydrationLastFingerprint = nextValue;
    },
    setPlayerProfileAgeHydrationPending: (nextValue) => {
      ageHydrationPending = Boolean(nextValue);
    },
    setPlayerProfileAgeHydrationTimer: (nextValue) => {
      ageHydrationTimer = nextValue;
    },
    setPlayerProfileAutosaveLastSignature: (nextValue) => {
      autosaveSignature = nextValue;
    },
    setPlayerProfileModalOpen: (nextValue) => {
      modalOpen = Boolean(nextValue);
    },
    setPlayerProfileNewPlayerModalOpen: (nextValue) => {
      newModalOpen = Boolean(nextValue);
    },
    setPlayerProfilesState: (nextState) => {
      playerProfilesState = nextState;
    },
    win: {
      footballScienceCentralState: options.bridge,
      localStorage: storage,
      clearTimeout: () => {},
      setTimeout: (callback, delay) => {
        timers.push({ callback, delay });
        return timers.length;
      },
    },
  });
  return {
    getAgeCacheState: () => playerProfileAgeCacheState,
    getAutosaveSignature: () => autosaveSignature,
    getFlags: () => ({ modalOpen, newModalOpen, ageHydrationPending, ageHydrationLastFingerprint, ageHydrationTimer }),
    getFlushes: () => flushes,
    getMedicalState: () => medicalState,
    getState: () => playerProfilesState,
    logs,
    playerProfileAgeCacheStorageKey,
    playerProfilesStorageKey,
    rawWrites,
    renders,
    service,
    setMedicalState: (nextState) => {
      medicalState = nextState;
    },
    storage,
    timers,
  };
}

const profilesKey = "football-player-profiles-v1";
const ageKey = "football-player-profile-age-cache-v1";
function centralRoster(getReadScope = () => "team-a") {
  return { isCentralKey: (key) => key === profilesKey, getReadScope, getStatus: () => ({ localDev: false }) };
}

test("Server-backed reads never reseed a missing, malformed or legacy roster, even before sign-in", () => {
  for (const raw of [null, "invalid", JSON.stringify({ schemaVersion: 2, players: [{ id: "p1", name: "Original" }] })]) {
    const harness = createHarness({ bridge: centralRoster(() => ""), storage: { [profilesKey]: raw } });
    expect(harness.service.ensurePlayerProfilesState().players.length).toBeGreaterThan(0);
    expect(harness.rawWrites).toEqual([]);
    expect(harness.storage.value(profilesKey)).toBe(raw);
  }
});

test("Server roster, read-only profile selection and Medical guest display are passive and scoped", () => {
  let scope = "team-a";
  const raw = JSON.stringify({ schemaVersion: 2, selectedPlayerId: "seed-1", players: [
    { id: "p1", name: "First Player", photoUrl: "data:image/png;base64," + "A".repeat(30000) },
  ] });
  const harness = createHarness({
    bridge: centralRoster(() => scope), canEdit: false, storage: { [profilesKey]: raw },
    medicalState: { players: [{ id: "guest", name: "Trial Player", rosterType: "trialist", countsInSquad: false }] },
  });
  const { service, storage } = harness;
  storage.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  service.ensurePlayerProfilesState();
  service.openPlayerProfileModal("p1");
  expect(service.getSelectedPlayerProfile().id).toBe("p1");
  expect(service.readPlayerProfilesState().selectedPlayerId).toBe("p1");
  expect(service.syncPlayerProfilesFromMedicalTrainingGuests({ medicalStateReady: true })).toBe(true);
  service.openPlayerProfileModal("guest");
  expect(service.getSelectedPlayerProfile().id).toBe("guest");
  expect(service.readPlayerProfilesState().selectedPlayerId).toBe("guest");
  expect(service.syncPlayerProfilesFromMedicalTrainingGuests()).toBe(false);
  service.openPlayerProfileModal("p1");
  scope = "team-b";
  const nextRoster = service.readPlayerProfilesState();
  expect(nextRoster.selectedPlayerId).toBe("seed-1");
  expect(nextRoster.players.some((player) => player.id === "guest")).toBe(false);
  expect(harness.rawWrites).toEqual([]);
  expect(harness.logs).toEqual([]);
  expect(storage.value(profilesKey)).toBe(raw);
});

test("Switching profiles preserves the just-saved roster and a failed edit blocks switching", () => {
  const players = [{ id: "p1", name: "First Player" }, { id: "p2", name: "Second Player" }];
  const harness = createHarness({
    bridge: centralRoster(), playerProfilesState: { players, selectedPlayerId: "p1" },
    flush() {
      const state = harness.getState();
      const next = state.players.map((player) => ({ ...player, name: player.name + " edited" }));
      return { saveFailed: !harness.service.writePlayerProfilesState({ ...state, players: next }) };
    },
  });
  harness.service.openPlayerProfileModal("p1");
  expect(harness.storage.value(profilesKey)).toBeNull();
  harness.service.openPlayerProfileModal("p2");
  const saved = harness.storage.value(profilesKey);
  expect(JSON.parse(saved).selectedPlayerId).toBe("p1");
  expect(harness.getState().players[0].name).toBe("First Player edited");
  expect(harness.getState().selectedPlayerId).toBe("p2");
  harness.storage.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  harness.service.openPlayerProfileModal("p1");
  expect(harness.getState().selectedPlayerId).toBe("p2");
  expect(harness.storage.value(profilesKey)).toBe(saved);
  expect(harness.logs).toHaveLength(1);
});

test("Ages stay in the signed-in roster scope while the legacy cache is left untouched", async () => {
  let scope = "team-a";
  const legacy = JSON.stringify({ players: { p1: { age: "40" } } });
  const player = { id: "p1", name: "Example" };
  const harness = createHarness({
    bridge: centralRoster(() => scope), storage: { [ageKey]: legacy }, playerProfilesState: { players: [player] },
  });
  expect(harness.service.getPlayerProfileAgeCacheEntry(player)).toBeNull();
  await harness.service.hydratePlayerProfileAgesOnce();
  expect(harness.service.getPlayerProfileAgeCacheEntry(player)?.age).toBe("25");
  scope = "team-b";
  expect(harness.service.getPlayerProfileAgeCacheEntry(player)).toBeNull();
  expect(harness.storage.value(ageKey)).toBe(legacy);
});

test("An age response received after an account switch cannot populate the new roster", async () => {
  let scope = "team-a";
  const player = { id: "p1", name: "Example" };
  const harness = createHarness({
    bridge: centralRoster(() => scope), playerProfilesState: { players: [player] },
    fetchFn: async () => {
      scope = "team-b";
      return { ok: true, text: async () => JSON.stringify({ players: [{ profileId: "p1", age: "25" }] }) };
    },
  });
  await harness.service.hydratePlayerProfileAgesOnce();
  expect(harness.service.getPlayerProfileAgeCacheEntry(player)).toBeNull();
  expect(harness.renders).toEqual([]);
  expect(harness.storage.value(ageKey)).toBeNull();
  expect(harness.timers).toEqual([]);
});

test("A scheduled age request is discarded if the user changes before it starts", () => {
  let scope = "team-a";
  const harness = createHarness({
    bridge: centralRoster(() => scope), playerProfilesState: { players: [{ id: "p1", name: "Example" }] },
  });
  harness.service.queuePlayerProfileAgeHydration();
  scope = "team-b";
  harness.timers[0].callback();
  expect(harness.getFlags().ageHydrationPending).toBe(false);
  expect(harness.getAgeCacheState()).toBeNull();
});

test("Local development retains standalone seeding and selection persistence", () => {
  const bridge = { ...centralRoster(), getStatus: () => ({ localDev: true }) };
  const harness = createHarness({ bridge, defaultMedicalPlayers: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }] });
  harness.service.ensurePlayerProfilesState();
  expect(harness.rawWrites).toHaveLength(1);
  harness.service.openPlayerProfileModal("p2");
  expect(JSON.parse(harness.storage.value(profilesKey)).selectedPlayerId).toBe("p2");
});

test("A seed stays archived after reload and opening it only changes local selection", () => {
  const active = { id: "active-1", name: "Current Player" };
  const former = { id: "seed-1", name: "Former Player", archiveVersion: 1, archivedAt: "2026-05-31T11:14:00.000Z" };
  const key = "football-player-profiles-v1";
  const raw = JSON.stringify({ schemaVersion: 3, selectedPlayerId: active.id, players: [active], archivedPlayers: [former] });
  const harness = createHarness({ storage: { [key]: raw }, rosterFilter: "archived" });
  const state = harness.service.ensurePlayerProfilesState();
  expect(state.players.map(({ id }) => id)).toEqual([active.id]);
  expect(state.archivedPlayers).toEqual([expect.objectContaining(former)]);
  expect(harness.service.getSelectedPlayerProfile()).toBeNull();
  harness.service.openPlayerProfileModal(former.id);
  expect(harness.service.getSelectedPlayerProfile()).toMatchObject(former);
  expect(harness.getState().selectedPlayerId).toBe(active.id);
  expect(harness.storage.value(key)).toBe(raw);
});

test("Squad player profile runtime state service owns state/cache/modal bodies outside app-runtime", () => {
  const app = readProjectFile("app-runtime.js");
  const workspaceComposer = readProjectFile("src/core/workspace-runtime-composer.mjs");
  const facade = readProjectFile("src/modules/squad/player-profile-runtime-facade.mjs");
  const service = readProjectFile("src/modules/squad/player-profile-runtime-state-service.mjs");
  const ageHydration = readProjectFile("src/modules/squad/player-profile-age-hydration.mjs");
  const index = readProjectFile("src/modules/squad/index.mjs");

  expect(typeof createPlayerProfileRuntimeStateService).toBe("function");
  expect(app).toContain("createWorkspaceRuntimeComposition({");
  expect(app).not.toContain("createPlayerProfileRuntimeFacade({");
  expect(workspaceComposer).toContain("createPlayerProfileRuntimeFacade({");
  expect(app).toContain('import * as playerProfileRuntimeAccessors from "./src/modules/squad/player-profile-runtime-accessors.mjs";');
  expect(app).toContain("readPlayerProfilesState,");
  expect(workspaceComposer).toContain("deps.configurePlayerProfileRuntimeAccessors(() => playerProfileRuntimeFacade);");
  expect(facade).toContain("createPlayerProfileRuntimeStateService({");
  expect(app).not.toContain("function readPlayerProfilesState() {\ntry {");
  expect(app).not.toContain("function readPlayerProfilesState(...args)");
  expect(app).not.toContain("function hydratePlayerProfileAgesOnce() {\nif (playerProfileAgeHydrationPending");
  expect(service).toContain("function readPlayerProfilesState()");
  expect(service).toContain("createPlayerProfileAgeHydration({");
  expect(ageHydration).toContain("function hydratePlayerProfileAgesOnce()");
  expect(ageHydration).not.toContain("createDashboardChat");
  expect(service).toContain("rawDataSafetySetItem");
  expect(service).not.toContain("createDashboardChat");
  expect(index).toContain('export * from "./player-profile-runtime-state-service.mjs";');
  expect(index).toContain('export * from "./player-profile-runtime-facade.mjs";');
});

test("Squad player profile runtime state service preserves clone/read/write behavior", () => {
  const storedState = {
    schemaVersion: 2,
    selectedPlayerId: "missing",
    removedPlayerIds: ["removed-1", "removed-1"],
    players: [
      { id: "p2", name: "Zoe Player", rosterType: "squad" },
      { id: "removed-1", name: "Removed Player", rosterType: "squad" },
    ],
  };
  const harness = createHarness({
    storage: { "football-player-profiles-v1": JSON.stringify(storedState) },
  });

  const state = harness.service.readPlayerProfilesState();

  expect(state.players.map((player) => player.id)).toEqual(["seed-1", "p2"]);
  expect(state.selectedPlayerId).toBe("seed-1");
  expect(state.removedPlayerIds).toEqual(["removed-1"]);
  expect(harness.rawWrites).toHaveLength(1);

  harness.service.ensurePlayerProfilesState();
  harness.getState().players.push({ id: "removed-1", name: "Removed Player" });
  harness.getState().removedPlayerIds = ["removed-1", "removed-1"];
  harness.service.writePlayerProfilesState();
  const written = JSON.parse(harness.storage.value(harness.playerProfilesStorageKey));

  expect(written.players.map((player) => player.id)).toEqual(["seed-1", "p2"]);
  expect(written.removedPlayerIds).toEqual(["removed-1"]);
  expect(written.updatedAt).toBe("2026-05-31T11:14:00.000Z");
});

test("Squad player profile runtime state service respects legacy removedIds during clone", () => {
  const storedState = {
    schemaVersion: 2,
    removedIds: ["legacy-1"],
    players: [
      { id: "legacy-1", name: "Legacy Removed", rosterType: "squad" },
      { id: "active-1", name: "Active Player", rosterType: "squad" },
    ],
  };
  const harness = createHarness({
    storage: { "football-player-profiles-v1": JSON.stringify(storedState) },
  });

  const state = harness.service.readPlayerProfilesState();

  expect(state.removedPlayerIds).toEqual(["legacy-1"]);
  expect(state.players.map((player) => player.id)).toContain("active-1");
});

test("Squad reads a legacy roster and preserves its exact bytes when cache normalization is denied", () => {
  const key = "football-player-profiles-v1";
  const legacy = { id: "legacy-1", name: "Legacy Player", rosterType: "squad", coachNotes: "Existing work".repeat(100) };
  const raw = JSON.stringify({ schemaVersion: 2, players: [legacy] });
  const fallbackLength = JSON.stringify(createHarness().service.clonePlayerProfilesState({})).length;
  const harness = createHarness({ storage: { [key]: raw }, maxCacheLength: fallbackLength });

  expect(harness.service.readPlayerProfilesState().players).toContainEqual(expect.objectContaining({ id: "legacy-1" }));
  expect(harness.storage.value(key)).toBe(raw);
  expect(harness.rawWrites).toHaveLength(1);
  expect(harness.rawWrites[0].value.length).toBeGreaterThan(fallbackLength);
});

test("Squad player profile runtime state service hides removed players restored with a different id", () => {
  const storedState = {
    schemaVersion: 3,
    selectedPlayerId: "cortnee-new",
    removedPlayerIds: ["cortnee-old"],
    players: [
      { id: "cortnee-new", name: "Cortnee Vine", rosterType: "squad" },
      { id: "active-1", name: "Active Player", rosterType: "squad" },
    ],
    changeLog: [
      {
        id: "remove-cortnee",
        type: "player-removed",
        playerId: "cortnee-old",
        playerName: "Cortnee Vine",
        createdAt: "2026-06-10T12:00:00.000Z",
      },
    ],
  };
  const harness = createHarness({
    storage: { "football-player-profiles-v1": JSON.stringify(storedState) },
  });

  const state = harness.service.readPlayerProfilesState();

  expect(state.players.map((player) => player.name)).toEqual(["Active Player", "Seed Player"]);
  expect(state.selectedPlayerId).toBe("active-1");
});

test("Squad player profile runtime state service restores guest roster type from history when stored row drifted", () => {
  const storedState = {
    schemaVersion: 3,
    selectedPlayerId: "erin-1",
    players: [
      { id: "erin-1", name: "Erin", rosterType: "squad", countsInSquad: true, status: "vacation" },
      { id: "active-1", name: "Active Player", rosterType: "squad" },
    ],
    changeLog: [
      {
        id: "erin-to-guest",
        type: "profile-updated",
        playerId: "erin-1",
        playerName: "Erin",
        changes: [{ field: "Roster type", from: "Squad player", to: "Guest player" }],
        createdAt: "2026-06-10T12:00:00.000Z",
      },
    ],
  };
  const harness = createHarness({
    storage: { "football-player-profiles-v1": JSON.stringify(storedState) },
  });

  const state = harness.service.readPlayerProfilesState();
  const erin = state.players.find((player) => player.id === "erin-1");

  expect(erin).toMatchObject({
    rosterType: "guest",
    countsInSquad: false,
    status: "vacation",
  });
});

test("Squad player profile runtime state service preserves change-log and guest sync behavior", () => {
  const harness = createHarness({
    playerProfilesState: {
      selectedPlayerId: "seed-1",
      players: [{ id: "seed-1", name: "Seed Player", rosterType: "squad", countsInSquad: true }],
      removedPlayerIds: [],
      changeLog: [],
      rosterVersion: "player-profiles-test-roster",
      schemaVersion: 3,
    },
    medicalState: {
      players: [
        { id: "guest-1", name: "Trial Player", rosterType: "trialist", countsInSquad: false, trainingGroup: "Trial" },
        { id: "archived-1", name: "Archived Player", rosterType: "guest", archivedAt: "2026-05-01T09:00:00.000Z" },
      ],
    },
  });

  harness.service.recordPlayerProfileChange("profile-updated", { id: "seed-1", name: "Seed Player" }, [
    { field: "Role", from: "8", to: "10" },
  ]);

  expect(harness.service.getPlayerProfileChangeLog("seed-1")[0]).toMatchObject({
    actor: "Mak Lind",
    playerName: "Seed Player",
    summary: "profile-updated:Seed Player:1",
  });

  expect(harness.service.syncPlayerProfilesFromMedicalTrainingGuests({ persist: false })).toBe(true);
  expect(harness.getState().players.map((player) => player.id)).toEqual(["seed-1", "guest-1"]);
  expect(harness.service.syncPlayerProfilesFromMedicalTrainingGuests({ persist: false })).toBe(false);
});

test("Squad player profile runtime state service preserves modal and age hydration behavior", async () => {
  const harness = createHarness({
    playerProfilesState: {
      selectedPlayerId: "p1",
      players: [{ id: "p1", name: "Hydrate Player", number: "9", position: "Forward", rosterType: "squad" }],
      removedPlayerIds: [],
      changeLog: [],
      rosterVersion: "player-profiles-test-roster",
      schemaVersion: 3,
    },
  });

  harness.service.openPlayerProfileModal("p1");
  expect(harness.getFlags()).toMatchObject({ modalOpen: true, newModalOpen: false });
  expect(harness.getAutosaveSignature()).toBe("form-signature");
  expect(harness.renders).toContainEqual({ type: "workspace", args: [] });

  harness.service.closePlayerProfileModal();
  expect(harness.getFlags()).toMatchObject({ modalOpen: false });
  expect(harness.getFlushes()).toBe(1);

  harness.service.openPlayerProfileNewPlayerModal();
  expect(harness.renders).toContainEqual({ type: "workspace", args: ["", { canEdit: true }] });

  const candidates = harness.service.getPlayerProfileAgeHydrationCandidates(harness.getState().players);
  expect(candidates).toEqual([
    { profileId: "p1", cacheKey: "p1", signature: "p1|Hydrate Player|9|Forward", name: "Hydrate Player", number: "9", position: "Forward" },
  ]);

  await harness.service.hydratePlayerProfileAgesOnce();
  const ageCache = harness.getAgeCacheState();
  expect(ageCache.players.p1).toMatchObject({
    signature: "p1|Hydrate Player|9|Forward",
    birthDate: "2001-02-03",
    age: "25",
    databasePlayerId: "db-p1",
  });
  expect(harness.renders).toContain("roster-list");
});
