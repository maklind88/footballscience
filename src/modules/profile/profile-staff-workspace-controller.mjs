import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import { formatPlatformUserName } from "../platform/display-helpers.mjs";
import { createPlayerAccountRequestsInbox } from "../staff/player-account-requests-inbox.mjs";
import { renderPlayerAppManagement } from "../staff/player-app-management-renderer.mjs";
import { mountStaffDirectorySearch } from "../staff/staff-directory-search.mjs";

const staffNameOrder = new Intl.Collator(undefined, { sensitivity: "base" });

export function createProfileStaffWorkspaceController(deps = {}) {
  const {
    getActiveWorkspaceId = () => "",
    canEditTeam = () => false,
    getAssignableRolesForUser = () => [],
    getCurrentUser = () => null,
    getScopedUsers = (users) => users,
    getSelectedStaffUserId = () => null,
    getStaffCreateUserDraft = () => null,
    getTeamId = () => "",
    getUi = () => ({}),
    getUserProfileImageUrl = () => "",
    getUsers = () => [],
    isAdmin = () => false,
    profileWorkspaceRenderer = { renderWorkspace: () => "" },
    readDashboardTasks = () => [],
    renderAdminRoleOptions = () => "",
    renderAdminTeamOptions = () => "",
    setSelectedStaffUserId = () => {},
    staffWorkspaceRenderer = { renderWorkspace: () => "" },
    syncStructure = () => ({ clubs: [], teams: [] }),
    win = globalThis,
  } = deps;
  let profileWorkspaceFlashMessage = "";
  let profileWorkspaceFlashTimer = null;
  const playerRequestsInbox = createPlayerAccountRequestsInbox({ getActiveWorkspaceId, getCurrentUser, win });
  let accountView = "staff";
  let reviewerScope = "";
  let accountViewControls = null;
  let directoryScope = "";
  let directoryQuery = "";

  function syncTeamAccountView(ui) {
    const { staffWorkspace, teamAccountViews, teamPlayerAppWorkspace } = ui;
    if (!teamAccountViews || !teamPlayerAppWorkspace) return;
    const scope = playerRequestsInbox.getReviewerKey();
    if (scope !== reviewerScope) {
      reviewerScope = scope;
      accountView = "staff";
    }
    const canSwitch = Boolean(scope) && getActiveWorkspaceId() === "staff";
    const showPlayerApp = canSwitch && accountView === "player";
    teamAccountViews.hidden = !canSwitch;
    staffWorkspace.hidden = showPlayerApp;
    teamPlayerAppWorkspace.hidden = !showPlayerApp;
    for (const button of teamAccountViews.querySelectorAll("[data-team-account-view]")) {
      const pressed = (button.dataset.teamAccountView === "player") === showPlayerApp;
      button.setAttribute("aria-pressed", String(pressed));
    }

    if (showPlayerApp) {
      if (!teamPlayerAppWorkspace.firstElementChild) {
        teamPlayerAppWorkspace.innerHTML = renderPlayerAppManagement();
      }
      playerRequestsInbox.mount(teamPlayerAppWorkspace.firstElementChild);
    } else {
      playerRequestsInbox.clear();
    }

    if (accountViewControls === teamAccountViews) return;
    accountViewControls = teamAccountViews;
    teamAccountViews.addEventListener("click", (event) => {
      const button = event.target.closest("[data-team-account-view]");
      if (button) selectTeamAccountView(button.dataset.teamAccountView);
    });
  }

  function canManagePlayerApp() {
    return Boolean(playerRequestsInbox.getReviewerKey());
  }

  function selectTeamAccountView(view) {
    if (getActiveWorkspaceId() !== "staff" || !canManagePlayerApp()) return false;
    accountView = view === "player" ? "player" : "staff";
    syncTeamAccountView(getUi());
    return true;
  }

  function getProfileWorkspaceMessage(message = "") {
    const nextMessage = String(message || "");
    if (!nextMessage) return profileWorkspaceFlashMessage;
    profileWorkspaceFlashMessage = nextMessage;
    if (profileWorkspaceFlashTimer) {
      win.clearTimeout(profileWorkspaceFlashTimer);
    }
    profileWorkspaceFlashTimer = win.setTimeout(() => {
      profileWorkspaceFlashTimer = null;
      profileWorkspaceFlashMessage = "";
      if (getActiveWorkspaceId() === "my-profile") {
        renderProfileWorkspace();
      }
    }, 5000);
    return profileWorkspaceFlashMessage;
  }

  function renderProfileWorkspace(message = "") {
    const ui = getUi();
    if (!ui.profileWorkspace) return;
    const user = getCurrentUser();
    if (!user) {
      ui.profileWorkspace.innerHTML = "";
      return;
    }
    const users = getUsers();
    const personalTasks = readDashboardTasks().filter(
      (task) => task.assignedTo === user.id && task.createdBy === user.id && task.scope === "personal"
    );
    ui.profileWorkspace.innerHTML = profileWorkspaceRenderer.renderWorkspace({
      user,
      users,
      openPersonalTasks: personalTasks.filter((task) => task.status !== "done"),
      completedPersonalTasks: personalTasks.filter((task) => task.status === "done").slice(0, 3),
      hasProfilePhoto: Boolean(getUserProfileImageUrl(user)),
      message: getProfileWorkspaceMessage(message),
    });
  }

  function renderStaffWorkspace(message = "") {
    const ui = getUi();
    if (!ui.staffWorkspace) return;
    const user = getCurrentUser();
    const users = getUsers();
    const structure = syncStructure(users);
    const scope = JSON.stringify([user?.id, user?.role, user?.status, user?.clubId, user?.teamId]);
    const sameScope = directoryScope === scope;
    const mayUploadLogo = Boolean(user) && canEditTeam();
    if (ui.teamLogoUploadControl) ui.teamLogoUploadControl.hidden = !mayUploadLogo;
    if (ui.teamLogoUploadInput) ui.teamLogoUploadInput.disabled = !mayUploadLogo;
    if (!sameScope && ui.teamLogoUploadStatus) ui.teamLogoUploadStatus.textContent = "";
    const listScroll = sameScope ? ui.staffWorkspace.querySelector?.(".staff-user-list")?.scrollTop : 0;
    const oldFocus = win.document?.activeElement;
    const focusedSearch = sameScope && oldFocus?.matches?.("[data-staff-search]");
    const focusedRow = sameScope ? oldFocus?.dataset?.staffSelectUser : null;
    if (!sameScope) {
      directoryScope = scope;
      directoryQuery = "";
    }
    const scopedUsers = getScopedUsers(users, user, structure);
    const staffUsers = scopedUsers.filter(isStaffPlatformAccount).sort((a, b) =>
      staffNameOrder.compare(formatPlatformUserName(a), formatPlatformUserName(b)));
    const selectedUser =
      staffUsers.find((staffUser) => staffUser.id === getSelectedStaffUserId()) ??
      staffUsers.find((staffUser) => staffUser.id === user?.id) ??
      staffUsers[0] ??
      null;
    setSelectedStaffUserId(selectedUser?.id ?? null);
    const assignableRoles = getAssignableRolesForUser(user);
    const rawCreateUserDraft = getStaffCreateUserDraft();
    const createUserDraft = rawCreateUserDraft && typeof rawCreateUserDraft === "object" ? rawCreateUserDraft : {};
    const roleOptions = renderAdminRoleOptions(
      user,
      createUserDraft.role || (assignableRoles.includes("coach") ? "coach" : assignableRoles[0])
    );
    const teamOptions = renderAdminTeamOptions(user, structure, createUserDraft.teamId || getTeamId(user, structure));
    ui.staffWorkspace.innerHTML = staffWorkspaceRenderer.renderWorkspace({
      currentUser: user,
      users: staffUsers,
      structure,
      selectedUser,
      selectedUserId: selectedUser?.id ?? null,
      isAdmin: isAdmin(),
      canManageSelectedUser: Boolean(selectedUser && deps.canAdminManageUser?.(user, selectedUser, structure)),
      canRemoveSelectedUser: Boolean(selectedUser && deps.canAdminManageUser?.(user, selectedUser, structure, { remove: true })),
      createUserEditorOpen: Boolean(deps.getStaffCreateUserEditorOpen?.()),
      createUserDraft,
      roleOptions,
      teamOptions,
      message: message || (scopedUsers.some(({ staffIdentityUnknown }) => staffIdentityUnknown === true)
        ? "Some accounts are temporarily hidden while their account type is being verified."
        : ""),
    });
    mountStaffDirectorySearch(ui.staffWorkspace, directoryQuery, (query) => { directoryQuery = query; });
    const list = ui.staffWorkspace.querySelector?.(".staff-user-list");
    if (list && listScroll) list.scrollTop = listScroll;
    if (focusedSearch) ui.staffWorkspace.querySelector("[data-staff-search]")?.focus({ preventScroll: true });
    if (focusedRow && list) {
      Array.from(list.querySelectorAll("[data-staff-select-user]"))
        .find((button) => button.dataset.staffSelectUser === focusedRow)?.focus({ preventScroll: true });
    }
    syncTeamAccountView(ui);
  }

  return {
    canManagePlayerApp,
    selectTeamAccountView,
    getProfileWorkspaceMessage,
    renderProfileWorkspace,
    renderStaffWorkspace,
  };
}
