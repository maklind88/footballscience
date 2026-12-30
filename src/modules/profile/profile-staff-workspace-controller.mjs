import { bindReloadView } from "../../core/workspace-reload-position.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import { formatPlatformUserName } from "../platform/display-helpers.mjs";
import { createPlayerAccountRequestsInbox } from "../staff/player-account-requests-inbox.mjs";
import { renderPlayerAppManagement } from "../staff/player-app-management-renderer.mjs";
import { mountStaffDirectorySearch } from "../staff/staff-directory-search.mjs";

const staffNameOrder = new Intl.Collator(undefined, { sensitivity: "base" });
const getStaffViewScope = (user) => JSON.stringify([user?.id, user?.role, user?.status, user?.clubId, user?.teamId]);

// Task updates redraw both cards. Carry edits across that one redraw only,
// and never replace a newer value supplied by the account store.
function mountProfileEdits(workspace, previous) {
  const form = workspace.querySelector?.("#profileForm");
  if (!form) return;
  const task = previous?.querySelector("#profileTodoForm input")?.value;
  if (task) workspace.querySelector("#profileTodoForm input").value = task;
  const previousForm = previous?.querySelector("#profileForm");
  const fields = [...form.querySelectorAll("input[name]")];
  for (const field of fields) {
    const old = previousForm?.elements.namedItem(field.name);
    if (old && old.defaultValue === field.defaultValue && old.value !== old.defaultValue) {
      field.value = old.value;
    }
  }
  const indicators = form.querySelectorAll("[data-profile-dirty]");
  const setDirty = (dirty) => {
    for (const item of indicators) item.hidden = !dirty;
  };
  const refresh = () => setDirty(fields.some(field => field.value !== field.defaultValue));
  form.addEventListener("input", refresh);
  form.addEventListener("reset", () => setDirty(false));
  refresh();
}

export function createProfileStaffWorkspaceController(deps = {}) {
  const {
    getActiveWorkspaceId = () => "",
    canEditTeam = () => false,
    canViewArchivedPlayers = () => false,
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
    onArchiveViewChange = () => {},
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
  let profileViewScope = "";
  const playerRequestsInbox = createPlayerAccountRequestsInbox({ getActiveWorkspaceId, getCurrentUser, getPlayerProfilesState: deps.getPlayerProfilesState, win });
  let accountView = "staff";
  let accountViewScope = "";
  let archiveViewMounted = false;
  let accountViewControls = null;
  let directoryScope = "";
  let directoryQuery = "";

  function syncTeamAccountView(ui) {
    const { staffWorkspace, teamAccountViews, teamPlayerAppWorkspace, teamArchivedPlayersWorkspace } = ui;
    if (!staffWorkspace || !teamAccountViews || !teamPlayerAppWorkspace) return;
    const scope = getStaffViewScope(getCurrentUser());
    if (scope !== accountViewScope) {
      accountViewScope = scope;
      accountView = "staff";
    }
    const previous = bindReloadView(win, "staff", () => ({ accountView }));
    if (["player", "archive"].includes(previous?.accountView)) accountView = previous.accountView;
    const staffActive = getActiveWorkspaceId() === "staff";
    const canViewPlayerApp = staffActive && canManagePlayerApp();
    const canViewArchive = staffActive && Boolean(teamArchivedPlayersWorkspace) && canViewArchivedPlayers();
    if ((accountView === "player" && !canViewPlayerApp) || (accountView === "archive" && !canViewArchive)) {
      accountView = "staff";
    }
    const showPlayerApp = accountView === "player";
    const showArchive = accountView === "archive";
    teamAccountViews.hidden = !canViewPlayerApp && !canViewArchive;
    staffWorkspace.hidden = showPlayerApp || showArchive;
    teamPlayerAppWorkspace.hidden = !showPlayerApp;
    if (teamArchivedPlayersWorkspace) teamArchivedPlayersWorkspace.hidden = !showArchive;
    for (const button of teamAccountViews.querySelectorAll("[data-team-account-view]")) {
      const view = button.dataset.teamAccountView;
      button.hidden = (view === "player" && !canViewPlayerApp) || (view === "archive" && !canViewArchive);
      button.setAttribute("aria-pressed", String(view === accountView));
    }

    if (showPlayerApp) {
      if (!teamPlayerAppWorkspace.firstElementChild) {
        teamPlayerAppWorkspace.innerHTML = renderPlayerAppManagement();
      }
      playerRequestsInbox.mount(teamPlayerAppWorkspace.firstElementChild);
    } else {
      playerRequestsInbox.clear();
    }

    if (showArchive || archiveViewMounted) {
      archiveViewMounted = showArchive;
      onArchiveViewChange(showArchive, teamArchivedPlayersWorkspace);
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
    if (getActiveWorkspaceId() !== "staff") return false;
    const ui = getUi();
    if ((view === "player" && !canManagePlayerApp())
      || (view === "archive" && (!ui.teamArchivedPlayersWorkspace || !canViewArchivedPlayers()))
      || !["staff", "player", "archive"].includes(view)) return false;
    if (accountViewScope !== getStaffViewScope(getCurrentUser())) syncTeamAccountView(ui);
    accountView = view;
    syncTeamAccountView(ui);
    return true;
  }

  function isArchiveViewActive() {
    return archiveViewMounted && accountViewScope === getStaffViewScope(getCurrentUser())
      && getActiveWorkspaceId() === "staff" && canViewArchivedPlayers();
  }

  function leaveArchiveView() {
    if (accountView !== "archive" && !archiveViewMounted) return;
    accountView = "staff";
    syncTeamAccountView(getUi());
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
      getUi().profileWorkspace?.querySelector?.("#profileForm .platform-inline-toast")?.remove();
    }, 5000);
    return profileWorkspaceFlashMessage;
  }

  function renderProfileWorkspace(message = "") {
    const ui = getUi();
    if (!ui.profileWorkspace) return;
    const user = getCurrentUser();
    if (!user) {
      profileViewScope = "";
      profileWorkspaceFlashMessage = "";
      ui.profileWorkspace.innerHTML = "";
      return;
    }
    const scope = JSON.stringify([getStaffViewScope(user), user.organizationId ?? user.organization_id]);
    const sameAccount = Boolean(user.id) && scope === profileViewScope;
    if (!sameAccount) profileWorkspaceFlashMessage = "";
    profileViewScope = scope;
    const previous = sameAccount && getActiveWorkspaceId() === "my-profile"
      ? ui.profileWorkspace.querySelector?.(".profile-shell") : null;
    const users = getUsers();
    const personalTasks = readDashboardTasks().filter(
      (task) => task.assignedTo === user.id && task.createdBy === user.id && task.scope === "personal"
    );
    // The next account refresh can check the chat dock before the shell observer runs.
    const tools = ui.profileWorkspace.querySelector?.(".workspace-top-card > .platform-masthead");
    ui.profileWorkspace.innerHTML = profileWorkspaceRenderer.renderWorkspace({
      user,
      users,
      openPersonalTasks: personalTasks.filter((task) => task.status !== "done"),
      completedPersonalTasks: personalTasks.filter((task) => task.status === "done").slice(0, 3),
      hasProfilePhoto: Boolean(getUserProfileImageUrl(user)),
      message: getProfileWorkspaceMessage(message),
    });
    if (tools) ui.profileWorkspace.querySelector(".workspace-top-card__identity").after(tools);
    mountProfileEdits(ui.profileWorkspace, previous);
  }

  function renderStaffWorkspace(message = "") {
    const ui = getUi();
    if (!ui.staffWorkspace) return;
    const user = getCurrentUser();
    const users = getUsers();
    const structure = syncStructure(users);
    const scope = getStaffViewScope(user);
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
    getPlayerAppReviewerKey: playerRequestsInbox.getReviewerKey,
    isArchiveViewActive,
    leaveArchiveView,
    selectTeamAccountView,
    getProfileWorkspaceMessage,
    renderProfileWorkspace,
    renderStaffWorkspace,
  };
}
