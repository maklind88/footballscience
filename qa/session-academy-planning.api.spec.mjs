import { expect, test } from "@playwright/test";
import { createSessionPlannerRuntimeRenderers } from "../src/modules/session-planner/session-planner-runtime-renderers.mjs";
import { createSessionPlannerPlayerInsights } from "../src/modules/session-planner/session-planner-player-insights.mjs";
import { createSessionPlannerPlayerBoardRenderer } from "../src/modules/session-planner/session-planner-player-board-renderer.mjs";
import { defaultClamp } from "../src/modules/session-planner/session-planner-player-board-profile-helpers.mjs";
import { getTacticalRosterChoices } from "../src/modules/session-planner/session-planner-tactical-roster-controller.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";

const date = "2027-01-09";
const block = { id: "block-1", playerBoardLayoutMode: "manual", playerBoardPositions: { youth: { x: 23, y: 74 } } };
const profile = { id: "youth", name: "Test Guest", rosterType: "academy", countsInSquad: false, primaryRole: "", roleGroup: "" };
const day = status => ({ status, reason: "" });

function fixture(overrides = {}) {
  const days = { "2027-01-07": day("available"), "2027-01-08": day("unavailable"), [date]: day("scheduled") };
  const state = {
    players: [{ ...profile }], archivedPlayers: [],
    academy: { members: [{ playerId: profile.id, from: "2027-01-05", days }] },
  };
  const session = { date, blocks: [structuredClone(block)] };
  const local = { sessionPlannerState: { selectedDate: date, sessions: { [date]: session } } };
  const deps = {
    ...createPlayerProfileHelpers(),
    clamp: defaultClamp,
    ensurePlayerProfilesState: () => state,
    buildMedicalPlayerFromPlayerProfile: player => ({ ...player, position: "Midfielder" }),
    createSessionPlannerPlayerProfileContract: player => ({ ...player, roleFit: { CB: 80 } }),
    playerProfileRoleOptions: ["CB", "GK"],
    getPlayerProfileRoleFitScore: () => 80,
    getSessionPlannerPlayerBoardSquadStatusPriority: () => 0,
    getSessionPlannerPlayerBoardCareerPhasePriority: () => 0,
    getSessionPlannerPlayerBoardPositionGroup: () => ({ order: 0 }),
    compareMedicalPlayers: (a, b) => a.id.localeCompare(b.id),
    normalizeSessionPlannerPlayerBoardCustomPeople: () => [],
    normalizeSessionPlannerPlayerBoardProfileKey: name => name,
    isMedicalPlayerBlockedBySquadAvailability: () => false,
    getMedicalRecordStatus: () => ({ key: "limited", label: "Limited" }),
    ...overrides,
  };
  const board = createSessionPlannerPlayerInsights({
    deps, local,
    getSessionPlannerSelectedSession: () => session,
    getSessionPlannerSelectedBlock: () => session.blocks[0],
    getSessionPlannerAvailabilityItems: value => selectors.getAvailabilityItems(value),
  });
  const {
    sessionPlannerMedicalAvailabilitySelectors: selectors,
    sessionPlannerWorkspaceRenderer: workspace,
  } = createSessionPlannerRuntimeRenderers({ ...deps, ...board });
  return { board, selectors, workspace, state, session, days, local };
}

test("removing a training day from Schedule suppresses Academy invitations without erasing the plan", () => {
  let training = null;
  const { selectors, state, session } = fixture({ getScheduleSessionEventForDate: () => training });
  const original = structuredClone(session);
  expect(selectors.getAvailabilityItems(date)).toHaveLength(0);
  expect(getTacticalRosterChoices(state.players, date, state, false)).toHaveLength(0);
  training = { date, type: "training" };
  expect(selectors.getAvailabilityItems(date)).toHaveLength(1);
  expect(session).toEqual(original);
});

test("Academy scheduled dates update existing plans, never log attendance and keep saved board positions", () => {
  const { board, selectors, workspace, state, session, days, local } = fixture();
  const original = structuredClone(session);
  const { boardPlayers, temporaryBoardCount } = board.getSessionPlannerPlayerBoardSummary();
  expect(boardPlayers).toHaveLength(1);
  expect(temporaryBoardCount).toBe(1);
  const [item] = boardPlayers;
  expect(item).toMatchObject({ player: { id: profile.id, position: "", roleFit: {} }, record: null, planningOnly: true, academyScheduled: true });
  expect(board.getSessionPlannerPlayerBoardBridgeRoleLabel(item.player)).toBe("");
  expect(board.getSessionPlannerPlayerBoardPosition(session.blocks[0], item, 0, boardPlayers)).toEqual({ x: 23, y: 74 });
  const availability = selectors.getMedicalAvailability(date);
  expect(availability.available).toEqual([]);
  expect(workspace.renderMedicalAvailability(availability)).toContain("Academy scheduled · 1");
  const renderer = createSessionPlannerPlayerBoardRenderer({
    getBridgeContract: board.getSessionPlannerPlayerBoardBridgeContract,
    getBridgeRoleLabel: board.getSessionPlannerPlayerBoardBridgeRoleLabel,
  });
  const token = renderer.renderPlayerBoardToken(item, 0, block, 1, new Map());
  expect(token).toContain("Test Guest, Planning only");
  const panel = renderer.renderPlayerBoardProfile(item, block, { label: "Block 1" }, 1);
  expect(panel).toContain("Not logged");
  expect(panel).not.toMatch(/100%|>CB</);
  expect(getTacticalRosterChoices(state.players, date, state).map(p => p.squadPlayerId)).toEqual([profile.id]);
  for (const other of ["2026-12-01", "2027-01-07", "2027-01-08", "2027-01-10"]) {
    local.sessionPlannerState.selectedDate = other;
    expect(board.getSessionPlannerPlayerBoardPlayers()).toEqual([]);
    expect(getTacticalRosterChoices(state.players, other, state)).toEqual([]);
  }
  local.sessionPlannerState.selectedDate = date;
  days[date] = day("available");
  expect(board.getSessionPlannerPlayerBoardPlayers()).toEqual([]);
  days[date] = day("scheduled");
  expect(board.getSessionPlannerPlayerBoardPlayers()).toHaveLength(1);
  expect(session).toEqual(original);
});

test("Legacy guests and past Academy windows retain their original boundaries", () => {
  const { selectors, state } = fixture();
  const older = { temporaryFrom: "2026-11-01", temporaryTo: "2026-11-15" };
  Object.assign(state.players[0], older);
  state.players.push({ ...profile, ...older, id: "legacy" }, { ...profile, id: "trial", rosterType: "trialist" });
  const ids = value => selectors.getAvailabilityItems(value).map(item => item.player.id);
  expect(ids("2026-11-15")).toEqual(["youth", "legacy", "trial"]);
  expect(ids("2026-11-16")).toEqual(["trial"]);
  expect(ids(date)).toEqual(["youth", "trial"]);
  state.players[0].temporaryTo = "2027-03-01";
  expect(ids("2027-01-07")).toEqual(["trial"]);
});

test("Scheduled call-ups respect Medical recommendations outside the old guest window and all Squad blocks", () => {
  const record = { participation: 50, date, source: "injury-plan" };
  let blocked = false;
  const { state, board, selectors } = fixture({
    getLatestMedicalRecord: (id, value) => id === profile.id && value === date ? record : null,
    isMedicalPlayerBlockedBySquadAvailability: () => blocked,
  });
  state.players[0].temporaryTo = "2026-12-31";
  expect(selectors.getMedicalAvailability(date).limited).toHaveLength(1);
  expect(board.getSessionPlannerPlayerBoardPlayers()).toMatchObject([{ participation: 50, record, planningOnly: false }]);
  expect(board.getSessionPlannerPlayerBoardPlayers({ id: "block-3" })).toEqual([]);
  record.participation = 0;
  expect(board.getSessionPlannerPlayerBoardPlayers()).toEqual([]);
  blocked = true;
  expect(selectors.getAvailabilityItems(date)).toEqual([]);
});

test("Medical aliases resolve to a single Academy profile without overriding a restriction or reviving archived players", () => {
  const player = { ...profile, id: "prior-medical-id", profileId: profile.id };
  const { selectors, board, state } = fixture({
    getMedicalAvailabilityItems: () => [
      { player, record: null, participation: null },
      { player: profile, record: { participation: 25 }, participation: 25 },
    ],
  });
  expect(board.getSessionPlannerPlayerBoardPlayers()).toMatchObject([{ participation: 25, academyScheduled: true }]);
  expect(selectors.getAvailabilityItems("2027-01-07")).toEqual([]);
  state.archivedPlayers = [state.players.pop()];
  expect(selectors.getAvailabilityItems(date)).toEqual([]);
});
