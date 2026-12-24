import { expect, test } from "@playwright/test";
import { createProfileStaffWorkspaceController } from "../src/modules/profile/index.mjs";

test("Profile and staff workspace controller owns render state outside app.js", async () => {
  const fs = await import("node:fs/promises");
  const appSource = await fs.readFile("app-runtime.js", "utf8");
  const composerSource = await fs.readFile("src/core/workspace-runtime-composer.mjs", "utf8");
  expect(appSource).not.toContain("function getProfileWorkspaceMessage");
  expect(appSource).toContain("createWorkspaceRuntimeComposition({");
  expect(appSource).not.toContain("createProfileStaffWorkspaceController({");
  expect(composerSource).toContain("createProfileStaffWorkspaceController({");
});

test("Profile and staff workspace controller renders profile tasks and selected staff", () => {
  const ui = {
    profileWorkspace: { innerHTML: "" },
    staffWorkspace: { innerHTML: "" },
    teamLogoUploadControl: { hidden: true },
    teamLogoUploadInput: { disabled: true },
  };
  let selectedStaffUserId = "";
  let canEditTeam = false;
  const users = [
    { id: "user-1", firstName: "Mak", role: "coach" },
    { id: "user-2", firstName: "Ana", role: "analyst" },
  ];
  const controller = createProfileStaffWorkspaceController({
    getActiveWorkspaceId: () => "my-profile",
    canEditTeam: () => canEditTeam,
    getAssignableRolesForUser: () => ["coach", "analyst"],
    getCurrentUser: () => users[0],
    getScopedUsers: (sourceUsers) => sourceUsers,
    getSelectedStaffUserId: () => selectedStaffUserId,
    getStaffCreateUserEditorOpen: () => true,
    getTeamId: () => "team-1",
    getUi: () => ui,
    getUserProfileImageUrl: () => "https://example.com/profile.png",
    getUsers: () => users,
    isAdmin: () => true,
    profileWorkspaceRenderer: {
      renderWorkspace: (context) => `profile:${context.user.id}:${context.openPersonalTasks.length}:${context.message}:${context.hasProfilePhoto}`,
    },
    readDashboardTasks: () => [
      { id: "task-1", assignedTo: "user-1", createdBy: "user-1", scope: "personal", status: "open" },
      { id: "task-2", assignedTo: "user-1", createdBy: "user-1", scope: "personal", status: "done" },
    ],
    renderAdminRoleOptions: () => "<option>Coach</option>",
    renderAdminTeamOptions: () => "<option>Team</option>",
    setSelectedStaffUserId: (userId) => {
      selectedStaffUserId = userId;
    },
    staffWorkspaceRenderer: {
      renderWorkspace: (context) => `staff:${context.selectedUserId}:${context.createUserEditorOpen}:${context.isAdmin}:${context.message}`,
    },
    syncStructure: () => ({ teams: [{ id: "team-1" }] }),
    win: {
      clearTimeout() {},
      setTimeout: () => 1,
    },
  });

  controller.renderProfileWorkspace("Saved.");
  expect(ui.profileWorkspace.innerHTML).toBe("profile:user-1:1:Saved.:true");

  selectedStaffUserId = "user-2";
  controller.renderStaffWorkspace("Ready.");
  expect(ui.staffWorkspace.innerHTML).toBe("staff:user-2:true:true:Ready.");
  expect(ui.teamLogoUploadControl.hidden).toBe(true);
  expect(ui.teamLogoUploadInput.disabled).toBe(true);

  canEditTeam = true;
  controller.renderStaffWorkspace();
  expect(ui.teamLogoUploadControl.hidden).toBe(false);
  expect(ui.teamLogoUploadInput.disabled).toBe(false);
});

test("Team admits authorized archive viewers separately from Player App account reviewers", () => {
  const buttons = Object.fromEntries(["staff", "player", "archive"].map((view) => [view, {
    dataset: { teamAccountView: view },
    setAttribute(name, value) { this[name] = value; },
  }]));
  const ui = {
    staffWorkspace: {},
    teamPlayerAppWorkspace: {},
    teamArchivedPlayersWorkspace: {},
    teamAccountViews: {
      addEventListener() {},
      querySelectorAll: () => Object.values(buttons),
    },
  };
  let user = { id: "coach", role: "coach", status: "active", clubId: "club-1", teamId: "team-1" };
  let activeWorkspace = "staff";
  const changes = [];
  const controller = createProfileStaffWorkspaceController({
    getActiveWorkspaceId: () => activeWorkspace,
    canViewArchivedPlayers: () => user.teamId === "team-1",
    getCurrentUser: () => user,
    getUi: () => ui,
    onArchiveViewChange: (...args) => changes.push(args),
    win: { platformAuthStore: { canPreviewWorkspaces: () => true } },
  });

  controller.renderStaffWorkspace();
  expect(buttons.archive.hidden).toBe(false);
  expect(buttons.player.hidden).toBe(true);
  expect(controller.selectTeamAccountView("player")).toBe(false);
  expect(controller.getPlayerAppReviewerKey()).toBe("");

  expect(controller.selectTeamAccountView("archive")).toBe(true);
  expect(controller.isArchiveViewActive()).toBe(true);
  expect(buttons.archive["aria-pressed"]).toBe("true");
  expect(ui.staffWorkspace.hidden).toBe(true);
  expect(ui.teamArchivedPlayersWorkspace.hidden).toBe(false);
  controller.renderStaffWorkspace();
  expect(changes).toEqual([[true, ui.teamArchivedPlayersWorkspace], [true, ui.teamArchivedPlayersWorkspace]]);

  user = { ...user, teamId: "team-2" };
  expect(controller.isArchiveViewActive()).toBe(false);
  controller.renderStaffWorkspace();
  expect(changes.at(-1)).toEqual([false, ui.teamArchivedPlayersWorkspace]);
  expect(ui.staffWorkspace.hidden).toBe(false);
  expect(ui.teamArchivedPlayersWorkspace.hidden).toBe(true);
  expect(controller.selectTeamAccountView("archive")).toBe(false);

  user = { ...user, id: "admin", role: "admin", teamId: "team-1" };
  controller.renderStaffWorkspace();
  expect(buttons.player.hidden).toBe(false);
  expect(controller.getPlayerAppReviewerKey()).toContain('"admin"');
  expect(controller.selectTeamAccountView("archive")).toBe(true);
  activeWorkspace = "player-profiles";
  expect(controller.isArchiveViewActive()).toBe(false);
  controller.leaveArchiveView();
  expect(changes.at(-1)).toEqual([false, ui.teamArchivedPlayersWorkspace]);
  expect(buttons.staff["aria-pressed"]).toBe("true");
  expect(ui.teamArchivedPlayersWorkspace.hidden).toBe(true);
});
