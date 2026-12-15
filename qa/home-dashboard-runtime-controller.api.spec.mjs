import { expect, test } from "@playwright/test";
import {
  createDashboardRuntimeController,
  dashboardNewsSeenStorageKey,
  dashboardTaskStorageKey,
  dashboardTutorialPrefsStorageKey,
} from "../src/modules/home/index.mjs";

function createStorageHarness() {
  const storage = new Map();
  return {
    storage,
    readJson: (key, fallback) => storage.has(key) ? storage.get(key) : fallback,
    writeJson: (key, value) => storage.set(key, value),
  };
}

function createRuntime(overrides = {}) {
  const harness = createStorageHarness();
  const dashboardListeners = {};
  const dashboardGrid = {
    innerHTML: "",
    addEventListener: (type, listener) => {
      dashboardListeners[type] = listener;
    },
  };
  const dashboardSchedulePreview = { innerHTML: "" };
  const dashboardClubName = { textContent: "" };
  const dashboardClubMark = { setAttribute: (name, value) => calls.clubMark.push([name, value]) };
  const dashboardClubLogoImage = { alt: "", hidden: true, removeAttribute: () => {} };
  const dashboardClubLogoInitials = { hidden: false, textContent: "" };
  const leaderboardSummary = { id: "leaderboardSummary" };
  const leaderboardDialogHost = { id: "leaderboardDialogHost" };
  const calls = {
    clubMark: [],
    leaderboardLifecycle: [],
    leaderboardMount: [],
    renderProfileWorkspace: [],
    syncChatNotificationCursor: 0,
  };
  const controller = createDashboardRuntimeController({
    documentRef: { addEventListener: () => {} },
    win: { setTimeout: (callback) => callback(), confirm: () => true },
    getElement: (id) => ({
      dashboardClubName,
      dashboardClubMark,
      dashboardClubLogoImage,
      dashboardClubLogoInitials,
      leaderboardSummary,
      leaderboardDialogHost,
    })[id] || null,
    getUi: () => ({ dashboardGrid, dashboardSchedulePreview }),
    homeContextSelectors: {
      getSessionPlannerState: () => ({ sessions: {} }),
      getSessionTotalMinutes: (session) =>
        (session?.blocks || []).reduce((total, block) => total + Number(block.minutes || 0), 0),
      getTodayValue: () => "2026-06-07",
      getScheduleState: () => ({ events: [{ id: "training" }] }),
      getHomeContext: (currentUser, users, tasks) => ({ currentUser, users, tasks }),
    },
    homeCardsRenderer: {
      render: (context, staffOptions, appearance) =>
        `<section data-task-count="${context.tasks.length}" data-theme="${appearance.theme || ""}">${staffOptions}</section>`,
      renderTutorialModal: ({ shouldShowNext }) => `<div data-tutorial="${shouldShowNext ? "next" : "once"}"></div>`,
    },
    scheduleMonthRenderer: {
      render: ({ state, todayValue }) =>
        `<aside data-schedule-events="${state.events.length}" data-schedule-today="${todayValue}"></aside>`,
    },
    readJson: harness.readJson,
    writeJson: harness.writeJson,
    createId: (prefix) => `${prefix}-stable`,
    getCurrentUser: () => ({ id: "coach-1" }),
    getPlatformStructureState: () => ({ clubs: [{ id: "club-ncc", name: "North Carolina Courage" }], teams: [] }),
    getPlatformTeamDisplayTeam: () => ({ name: "First Team", logoUrl: "/club-mark.png" }),
    getPlatformTeamLogoUrl: (team) => team.logoUrl || "",
    getUserClubName: () => "North Carolina Courage",
    getUsers: () => [
      { id: "coach-1", status: "active", name: "Coach One" },
      { id: "coach-2", status: "inactive", name: "Coach Two" },
      { id: "coach-3", status: "active", name: "Coach Three" },
    ],
    getActiveWorkspaceId: () => "my-profile",
    formatUserName: (user) => user.name,
    escapeHtml: (value) => String(value ?? "").replaceAll('"', "&quot;"),
    appearanceStorageKey: "appearance",
    readAppearanceRaw: (key) => harness.storage.get(key) || {},
    writeAppearanceRaw: (key, value) => harness.storage.set(key, value),
    normalizeAppearanceConfig: (value) => (typeof value === "string" ? JSON.parse(value) : value || {}),
    normalizeAppearanceValue: (config, meta) => JSON.stringify({ ...config, meta }),
    renderProfileWorkspace: (message) => calls.renderProfileWorkspace.push(message),
    syncChatNotificationCursor: () => {
      calls.syncChatNotificationCursor += 1;
    },
    canViewLeaderboard: () => false,
    mountLeaderboardHome: (options) => {
      calls.leaderboardLifecycle.push("mount");
      calls.leaderboardMount.push(options);
    },
    unmountLeaderboardHome: () => {
      calls.leaderboardLifecycle.push("unmount");
      return true;
    },
    ...overrides,
  });
  return {
    calls,
    controller,
    dashboardClubLogoImage,
    dashboardClubLogoInitials,
    dashboardClubName,
    dashboardGrid,
    dashboardListeners,
    dashboardSchedulePreview,
    leaderboardDialogHost,
    leaderboardSummary,
    storage: harness.storage,
  };
}

test("Home dashboard runtime preserves legacy task create/update/remove behavior", () => {
  const { controller, storage } = createRuntime();

  const created = controller.createTask({ title: "  Prep meeting  ", assignedTo: "coach-3", scope: "team" });
  expect(created).toMatchObject({
    id: "task-stable",
    title: "Prep meeting",
    assignedTo: "coach-3",
    createdBy: "coach-1",
    scope: "team",
    status: "open",
  });
  expect(storage.get(dashboardTaskStorageKey)).toHaveLength(1);

  controller.updateTask("task-stable", { status: "done" });
  expect(controller.readTasks()[0]).toMatchObject({ id: "task-stable", status: "done" });
  expect(controller.readTasks()[0].completedAt).toBeTruthy();

  controller.removeTask("task-stable");
  expect(controller.readTasks()).toEqual([]);
});

test("Home dashboard reads only the current participant's tasks from an older shared cache", () => {
  let user = { id: "coach-1" };
  const { controller, storage } = createRuntime({ getCurrentUser: () => user });
  const records = [
    { id: "own-personal", scope: "personal", createdBy: "coach-1", assignedTo: "coach-1" },
    { id: "other-personal", scope: "personal", createdBy: "coach-2", assignedTo: "coach-2" },
    { id: "delegated", scope: "team", createdBy: "coach-1", assignedTo: "coach-2" },
    { id: "assigned-legacy", createdBy: "coach-3", assignedTo: "coach-1" },
    { id: "other-assignment", scope: "team", createdBy: "coach-3", assignedTo: "coach-4" },
    { id: "invalid-personal", scope: "personal", createdBy: "coach-2", assignedTo: "coach-1" },
    { id: "ambiguous-personal", scope: "personal", assignedTo: "coach-1" },
    { scope: "personal", createdBy: "coach-1", assignedTo: "coach-1" },
  ].map(task => ({ ...task, title: "Synthetic task", createdAt: "2026-05-07T12:00:00.000Z" }));
  storage.set(dashboardTaskStorageKey, records);

  const visibleIds = () => controller.readTasks().map(task => task.id).sort();
  expect(visibleIds()).toEqual(["assigned-legacy", "delegated", "own-personal"]);
  user = { id: "coach-2" };
  expect(visibleIds()).toEqual(["delegated", "other-personal"]);
  user = null;
  expect(visibleIds()).toEqual([]);
  expect(storage.get(dashboardTaskStorageKey)).toEqual(records);
});

test("Home dashboard runtime renders Home from active users, tasks, and appearance state", () => {
  const {
    calls,
    controller,
    dashboardClubLogoImage,
    dashboardClubLogoInitials,
    dashboardClubName,
    dashboardGrid,
    dashboardSchedulePreview,
    storage,
  } = createRuntime();
  storage.set("appearance", JSON.stringify({ theme: "dark" }));

  controller.createTask({ title: "Personal note", scope: "personal" });
  controller.renderCards();

  expect(dashboardGrid.innerHTML).toContain('data-task-count="1"');
  expect(dashboardGrid.innerHTML).toContain('data-theme="dark"');
  expect(dashboardGrid.innerHTML).toContain('value="coach-1" selected');
  expect(dashboardGrid.innerHTML).not.toContain("coach-2");
  expect(dashboardSchedulePreview.innerHTML).toContain('data-schedule-events="1"');
  expect(dashboardSchedulePreview.innerHTML).toContain('data-schedule-today="2026-06-07"');
  expect(dashboardClubName.textContent).toBe("North Carolina Courage");
  expect(dashboardClubLogoImage.src).toBe("/club-mark.png");
  expect(dashboardClubLogoImage.alt).toBe("North Carolina Courage logo");
  expect(dashboardClubLogoImage.hidden).toBe(false);
  expect(dashboardClubLogoInitials.textContent).toBe("NCC");
  expect(dashboardClubLogoInitials.hidden).toBe(true);
  expect(calls.clubMark).toContainEqual(["aria-label", "North Carolina Courage logo"]);
  expect(calls.syncChatNotificationCursor).toBe(1);

  controller.refreshSurfaces("Saved.");
  expect(calls.renderProfileWorkspace).toEqual(["Saved."]);
});

test("Home dashboard runtime falls back to club initials when no logo is available", () => {
  const {
    controller,
    dashboardClubLogoImage,
    dashboardClubLogoInitials,
    dashboardClubName,
  } = createRuntime({
    getPlatformTeamDisplayTeam: () => ({ name: "First Team", logoUrl: "" }),
    getPlatformTeamLogoUrl: () => "",
    getUserClubName: () => "Riverside Athletic",
  });

  controller.renderCards();

  expect(dashboardClubName.textContent).toBe("Riverside Athletic");
  expect(dashboardClubLogoImage.hidden).toBe(true);
  expect(dashboardClubLogoImage.alt).toBe("");
  expect(dashboardClubLogoInitials.textContent).toBe("RA");
  expect(dashboardClubLogoInitials.hidden).toBe(false);
});

test("Home dashboard runtime keeps tutorial/news and appearance storage scoped to Home keys", () => {
  const { controller, storage } = createRuntime();

  controller.saveTutorialPreference("coach-1", true);
  expect(storage.get(dashboardTutorialPrefsStorageKey)["coach-1"]).toMatchObject({ showOnLogin: true });

  controller.markNewsSeen("coach-1");
  expect(storage.get(dashboardNewsSeenStorageKey)["coach-1"]).toBe("home-dashboard-personal-todo-v2");

  const appearance = controller.writeAppearanceState({ theme: "auto" });
  expect(appearance).toMatchObject({ theme: "auto", meta: { updatedBy: "coach-1" } });
});

test("Home renders and opens the schedule link only while the user has access", () => {
  let allowed = false;
  const opened = [];
  const { controller, dashboardListeners, dashboardSchedulePreview } = createRuntime({
    canAccessSchedule: () => allowed,
    scheduleMonthRenderer: { render: ({ shortcutDate }) => shortcutDate },
    setActiveWorkspace: (id) => opened.push(id),
    openScheduleDate: (date) => opened.push(date),
  });
  controller.bindInteractions();
  controller.renderCards();
  expect(dashboardSchedulePreview.innerHTML).toBe("");
  allowed = true;
  controller.renderCards();
  expect(dashboardSchedulePreview.innerHTML).toBe("2026-06-07");
  const target = {
    dataset: { dashboardOpenScheduleDate: controller.getHomeDate() },
    closest: (selector) => (selector === "[data-dashboard-open-schedule-date]" ? target : null),
  };
  allowed = false;
  dashboardListeners.click({ target });
  expect(opened).toEqual([]);
  allowed = true;
  dashboardListeners.click({ target });
  expect(opened).toEqual(["schedule", "2026-06-07"]);
});

test("Home dashboard runtime opens the exact Presentation Mode selection target", () => {
  const presentationCalls = [];
  const { controller, dashboardListeners } = createRuntime({
    openPresentationMode: (...args) => presentationCalls.push(args),
  });
  controller.bindInteractions();

  const target = {
    dataset: {
      matchSelectionDate: "2026-08-24",
      matchSelectionMeetingType: "technical",
      matchSelectionTarget: "starting-xi",
      matchSelectionCreate: "true",
    },
    closest: (selector) => (selector === "[data-dashboard-open-match-selection]" ? target : null),
  };
  dashboardListeners.click({ target });

  expect(presentationCalls).toEqual([
    ["2026-08-24", "technical", { slideType: "starting-xi", createIfMissing: true }],
  ]);
});

test("Home dashboard runtime requests a safe Leaderboard unmount before rendering permitted staff cards", () => {
  const { calls, controller, leaderboardDialogHost, leaderboardSummary } = createRuntime({
    canViewLeaderboard: () => true,
  });

  controller.renderCards();

  expect(calls.leaderboardLifecycle).toEqual(["unmount", "mount"]);
  expect(calls.leaderboardMount).toEqual([{
    leaderboardSummary,
    leaderboardDialogHost,
  }]);
});

test("Home dashboard runtime never mounts Leaderboard for users without module view permission", () => {
  const { calls, controller } = createRuntime({ canViewLeaderboard: () => false });

  controller.renderCards();

  expect(calls.leaderboardLifecycle).toEqual(["unmount"]);
  expect(calls.leaderboardMount).toEqual([]);
});

test("Home dashboard runtime preserves the mounted DOM while Leaderboard rejects unmount", () => {
  const { calls, controller, dashboardGrid } = createRuntime({
    canViewLeaderboard: () => true,
    unmountLeaderboardHome: () => {
      calls.leaderboardLifecycle.push("blocked-unmount");
      return false;
    },
  });
  dashboardGrid.innerHTML = "pending reversal";

  expect(controller.renderCards()).toBe(false);
  expect(dashboardGrid.innerHTML).toBe("pending reversal");
  expect(calls.leaderboardLifecycle).toEqual(["blocked-unmount"]);
  expect(calls.leaderboardMount).toEqual([]);
});

for (const workspace of ["home", "schedule"]) {
  test(`Deferred Home cards replay only when Home remains active: ${workspace}`, async () => {
    let onDialogClose;
    let dialogOpen = true;
    const { controller, dashboardGrid } = createRuntime({
      getActiveWorkspaceId: () => workspace,
      unmountLeaderboardHome: (options) => {
        onDialogClose = options.onDialogClose;
        return !dialogOpen;
      },
    });
    dashboardGrid.innerHTML = "original cards";

    expect(controller.renderCards()).toBe(false);
    expect(onDialogClose).toEqual(expect.any(Function));
    expect(dashboardGrid.innerHTML).toBe("original cards");
    dialogOpen = false;
    onDialogClose();
    await Promise.resolve();
    expect(dashboardGrid.innerHTML === "original cards").toBe(workspace !== "home");
  });
}
