import { expect, test } from "@playwright/test";
import { createWorkspaceAccessRuntimeService } from "../src/core/workspace-access-runtime-service.mjs";
import { workspaceLevel, workspaceRoleLevel } from "../src/core/workspace-person-access.mjs";
import { createNutritionRuntime } from "../src/modules/platform/nutrition-runtime.mjs";
import { nutritionSchedule } from "../src/modules/nutrition/integration.mjs";

const id = "nutrition";
const legacy = "team-north-carolina-courage";

function setup() {
  const state = { user: { id: "one", role: "admin", status: "active", teamId: "team-ncc-first" },
    team: { id: legacy }, pending: [], mounts: [], closed: 0, cleaned: 0, notifications: [] };
  const win = new EventTarget();
  win.platformAuthStore = { canPreviewWorkspaces: () => true };
  const root = { replaceChildren() { state.cleaned++; } };
  const getCurrentUser = () => state.user;
  const hub = { activeWorkspaceId: id, workspaces: [{ id: "home" }],
    workspaceAccess: { nutrition: { view: ["admin"], edit: ["admin"], people: { one: "edit" } } } };
  const runtime = createNutritionRuntime({
    root, win, getCurrentUser, getActiveTeam: () => state.team, defaultTeamId: legacy,
    getHubState: () => hub, getAuthToken: async () => "account",
    checkAccess: options => new Promise(resolve => state.pending.push({ ...options, resolve })),
    loader: {
      loadStylesheet: async () => true,
      loadModule: async () => ({ mountNutrition(options) {
        state.mounts.push(options);
        return () => { state.closed++; };
      } }),
    },
  });
  const service = createWorkspaceAccessRuntimeService({
    window: win, getCurrentPlatformUser: getCurrentUser, getHubState: () => hub,
    defaultHubState: { workspaces: [{ id: "home" }] }, canAccessNutrition: runtime.allowed,
  });
  return { state, win, service, runtime, observe: () => runtime.observe(change => state.notifications.push(change)) };
}

test("Shared hub, admin, preview and personal rules cannot grant Nutrition", async () => {
  const { service, state, observe, runtime } = setup();
  observe();
  expect(service.getWorkspaceAccessConfig()).not.toHaveProperty(id);
  expect(service.getSafeWorkspaceId(id)).toBeNull();
  expect(service.canCurrentUserEditWorkspace(id)).toBe(false);
  expect(workspaceRoleLevel(id, { edit: ["admin"] }, "admin")).toBe("none");
  expect(workspaceLevel(id, { people: { one: "edit" } }, state.user)).toBe("none");
  await runtime.sync(id);
  expect(state.mounts).toHaveLength(0);
  expect(state.pending[0].teamId).toBe(legacy);
  state.pending[0].resolve(true);
  await Promise.resolve();
  expect(service.getSafeWorkspaceId(id)).toBe(id);
  expect(service.getWorkspaceViewId(id)).toBe(id);
  expect(service.canCurrentUserEditWorkspace(id)).toBe(true);
  expect(service.canUserEditWorkspace(id, { id: "other", role: "admin" })).toBe(false);
  expect(service.canUserEditWorkspace(id, { ...state.user, teamId: "other" })).toBe(false);
  await runtime.sync(id);
  await runtime.sync(id);
  expect(state.mounts).toHaveLength(1);
  state.mounts[0].onUnauthorized();
  expect(state.cleaned).toBe(1);
  expect(state.closed).toBe(1);
  expect(state.mounts[0].signal.aborted).toBe(true);
  expect(service.getWorkspaceById(id)).toBeNull();
});

test("Late grants are discarded and changes of team or account clear private editor state", async () => {
  const { service, state, observe, runtime, win } = setup();
  observe();
  state.team.id = "team-two";
  state.user.teamId = "team-two";
  observe();
  expect(state.pending[0].signal.aborted).toBe(true);
  expect(state.pending[1].teamId).toBe("team-two");
  state.pending[0].resolve(true);
  await Promise.resolve();
  expect(service.getSafeWorkspaceId(id)).toBeNull();
  state.pending[1].resolve(true);
  await Promise.resolve();
  await runtime.sync(id);
  expect(state.mounts).toHaveLength(1);
  state.team.id = "team-three";
  expect(state.mounts[0].isCurrent()).toBe(false);
  observe();
  expect(state.closed).toBe(1);
  expect(state.pending).toHaveLength(2);
  state.user.teamId = "team-three";
  observe();
  state.pending[2].resolve(true);
  await Promise.resolve();
  await runtime.sync(id);
  win.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user: null } }));
  expect(state.closed).toBe(2);
  expect(state.mounts[1].signal.aborted).toBe(true);
  expect(service.getWorkspaceById(id)).toBeNull();
});

test("Schedule and Periodization supply only public activity labels, times and suggested days", () => {
  const schedule = nutritionSchedule({
    schedule: { events: [
      { date: "2027-01-29", type: "training", time: "15:00", title: "Main training" },
      { date: "2027-01-29", type: "training", time: "09:00", note: "Private" },
      { date: "2027-01-31", type: "training", time: "9:45–11:00", title: "Main training" },
      { date: "2027-02-01", type: "match", time: "19:30", title: "Away vs Opponent" },
      { date: "2027-02-02", type: "recovery", time: "private" },
    ] },
    periodization: { days: {
      "2027-01-28": { physicalLoad: "Hard", daySchedule: "Training" },
      "2027-01-30": { physicalLoad: "Moderate", sessionType: "Private" },
      "2027-01-31": { physicalLoad: "Low", sessionType: "Activation" },
    } },
  });
  expect(schedule("2027-01-28")).toMatchObject({ c: 3, activity: "Training" });
  expect(schedule("2027-01-29")).toMatchObject({ c: 2, activity: "Two sessions · 09:00 / 15:00" });
  expect(schedule("2027-01-30")).toMatchObject({ c: 1, activity: "" });
  expect(schedule("2027-01-31")).toMatchObject({ c: 0, activity: "Activation · 09:45", md: true });
  expect(schedule("2027-02-01")).toMatchObject({ game: true, away: true, activity: "Away game · 19:30" });
  expect(schedule("2027-02-02")).toMatchObject({ c: 0, activity: "Recovery" });
  expect(nutritionSchedule()("2027-02-01")).toEqual({ activity: "", c: -1, game: false, away: false, md: false });
});

test("An unavailable activity cannot surface a time, change the load or set a match marker", () => {
  const date = "2027-02-01";
  const previous = "2027-01-31";
  for (const flags of [
    { private: true }, { visibility: " Private " }, { staffOnly: true }, { draft: true }, { audience: "STAFF" },
    { visibleToPlayers: false }, { playerId: "one" }, { teamId: "other" }, { archivedAt: date }, { status: "Cancelled" },
    { canceled: true }, { cancelledAt: date }, { state: "postponed" }, { title: "Away (cancelled)" },
    { removedAt: date }, { movedTo: date }, { participantIds: ["a"] }, { player_ids: [] },
  ]) {
    const schedule = nutritionSchedule({
      schedule: { events: [{ type: "match", time: "12:00", title: "Away", date, ...flags }] },
      periodization: { days: { [date]: { sessionType: "Match" }, [previous]: { matchDay: "Match Day -1" } } },
    });
    expect(schedule(date)).toEqual({ activity: "", c: -1, game: false, away: false, md: false });
    expect(schedule(previous).md).toBe(false);
  }
});
