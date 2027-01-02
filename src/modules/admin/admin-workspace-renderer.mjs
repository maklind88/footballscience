import { renderAdminPasswordRecovery } from "./admin-password-recovery.mjs";
import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";

export function createAdminWorkspaceRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const formatAdminDateTime = typeof options.formatAdminDateTime === "function" ? options.formatAdminDateTime : (value) => value || "";
  const formatUserName = typeof options.formatUserName === "function" ? options.formatUserName : (user = {}) => user.name || user.email || "User";
  const getRoleLabel = typeof options.getRoleLabel === "function" ? options.getRoleLabel : (role) => role || "Role";
  const renderAdminAccountSummary = typeof options.renderAdminAccountSummary === "function" ? options.renderAdminAccountSummary : () => "";
  const renderAdminAuditLog = typeof options.renderAdminAuditLog === "function" ? options.renderAdminAuditLog : () => "";
  const renderAdminGroupedUsers = typeof options.renderAdminGroupedUsers === "function" ? options.renderAdminGroupedUsers : () => "";
  const renderAdminRoleAccessForm = typeof options.renderAdminRoleAccessForm === "function" ? options.renderAdminRoleAccessForm : () => "";
  const renderAdminAcademyAccessPanel = typeof options.renderAdminAcademyAccessPanel === "function" ? options.renderAdminAcademyAccessPanel : () => "";
  const renderAdminRoleOptions = typeof options.renderAdminRoleOptions === "function" ? options.renderAdminRoleOptions : () => "";
  const renderAdminStructurePanel = typeof options.renderAdminStructurePanel === "function" ? options.renderAdminStructurePanel : () => "";
  const renderAdminTeamOptions = typeof options.renderAdminTeamOptions === "function" ? options.renderAdminTeamOptions : () => "";
  const renderAdminTransferRoomAccessPanel = typeof options.renderAdminTransferRoomAccessPanel === "function" ? options.renderAdminTransferRoomAccessPanel : () => "";
  const renderPasswordRevealInput = typeof options.renderPasswordRevealInput === "function" ? options.renderPasswordRevealInput : () => "";
  const renderUserAvatar = typeof options.renderUserAvatar === "function" ? options.renderUserAvatar : () => "";
  const titleSuggestions = Array.isArray(options.titleSuggestions) ? options.titleSuggestions : [];
  const departmentSuggestions = Array.isArray(options.departmentSuggestions) ? options.departmentSuggestions : [];

  function renderNotAdmin() {
    return `
      <section class="admin-shell">
        <header class="workspace-top-card">
          ${renderWorkspaceTopCardIdentity({ title: "Admin" })}
          <span class="profile-role-pill">Admin only</span>
        </header>
      </section>
    `;
  }

  function renderSelectedUserEditor(context = {}) {
    const { currentUser, selectedUser, selectedUserFieldDisabled = "", selectedUserIsSelf = false, canManageSelectedUser = false, canRemoveSelectedUser = false, structure } = context;
    if (!selectedUser || !context.adminUserEditorOpen) {
      return "";
    }
    const roleOptions = renderAdminRoleOptions(currentUser, selectedUser?.role || "coach");
    const statusOptions = ["active", "paused"]
      .map(
        (status) =>
          `<option value="${escapeHtml(status)}" ${status === selectedUser?.status ? "selected" : ""}>${escapeHtml(status === "active" ? "Enabled" : "Paused")}</option>`
      )
      .join("");
    const userId = escapeHtml(selectedUser.id);
    const userName = escapeHtml(formatUserName(selectedUser));
    const accessDisabled = selectedUserIsSelf || !canManageSelectedUser ? "disabled" : "";
    const teamName = structure?.teams?.find(team => team.id === context.selectedUserTeamId)?.name || selectedUser.teamName || "";
    const canAssignDepartment = !accessDisabled && currentUser?.role === "admin" && !selectedUser.playerOnly && !selectedUser.staffIdentityUnknown;
    const canLinkLibrary = !accessDisabled && currentUser?.role === "admin" && !selectedUser.playerOnly
      && ["coach", "analyst"].includes(selectedUser.role) && selectedUser.clubId === "club-north-carolina-courage"
      && selectedUser.teamId === "team-north-carolina-courage";
    return `
      <div class="admin-user-editor-overlay admin-edit-user-overlay" data-admin-user-editor-overlay>
        <article class="admin-card admin-user-editor-modal admin-edit-user-modal" role="dialog" aria-modal="true" aria-label="Edit ${userName}">
          <header class="admin-edit-user-header">
            <div class="admin-edit-user-identity">
              ${renderUserAvatar(selectedUser, "admin-edit-user-avatar")}
              <div>
                <h2>${userName}</h2>
                <p>${escapeHtml([getRoleLabel(selectedUser.role), teamName].filter(Boolean).join(" · "))}</p>
              </div>
            </div>
            ${selectedUser.status === "active" ? '<span class="admin-edit-status">Enabled</span>' : ""}
            <button type="button" class="admin-edit-close" data-admin-close-user-editor aria-label="Close"><span aria-hidden="true">×</span></button>
          </header>
          <form id="adminUserForm" class="platform-form admin-user-form">
            <div class="admin-edit-user-body">
              ${canManageSelectedUser ? renderAdminPasswordRecovery(selectedUser, escapeHtml) : ""}
              <section class="admin-edit-section" aria-labelledby="adminEditProfile">
                <h3 id="adminEditProfile">Profile</h3>
                <div class="admin-edit-fields">
                  <label><span>First name</span><input name="firstName" value="${escapeHtml(selectedUser.firstName)}" ${selectedUserFieldDisabled} required /></label>
                  <label><span>Last name</span><input name="lastName" value="${escapeHtml(selectedUser.lastName)}" ${selectedUserFieldDisabled} required /></label>
                  <label><span>Email</span><input name="email" type="email" value="${escapeHtml(selectedUser.email)}" ${selectedUserFieldDisabled} required /></label>
                  <label><span>Username</span><input name="username" value="${escapeHtml(selectedUser.username)}" ${selectedUserFieldDisabled} required /></label>
                  <label><span>Title</span><input name="title" list="adminTitleSuggestions" value="${escapeHtml(selectedUser.title)}" ${selectedUserFieldDisabled} /></label>
                  <label><span>Department</span><input name="department" list="adminDepartmentSuggestions" value="${escapeHtml(selectedUser.staffDepartment === "" ? "" : selectedUser.department)}" ${canAssignDepartment ? "" : "disabled"} /></label>
                </div>
              </section>
              <section class="admin-edit-section" aria-labelledby="adminEditAccess">
                <h3 id="adminEditAccess">Access</h3>
                <div class="admin-edit-fields admin-edit-access-fields">
                  <label><span>Role</span><select name="role" ${accessDisabled}>${roleOptions}</select></label>
                  <label><span>Status</span><select name="status" ${accessDisabled}>${statusOptions}</select></label>
                  <label><span>Team scope</span><select name="teamId" ${accessDisabled}>${renderAdminTeamOptions(currentUser, structure, context.selectedUserTeamId)}</select></label>
                  ${canLinkLibrary ? `<label><span>FS Player</span><select name="fsPlayerLibrary">
                    <option value="default">Default library</option>
                    <option value="ncc-first" ${selectedUser.fsPlayerLibrary === "ncc-first" ? "selected" : ""}>First team · shared timeline</option>
                  </select></label>` : ""}
                </div>
                ${canAssignDepartment && selectedUser.staffDepartment === undefined
                  ? '<label class="admin-edit-note admin-approve-department"><input type="checkbox" data-approve-department> Confirm this team and department for automatic access</label>'
                  : ""}
                ${canAssignDepartment ? '<p class="admin-edit-note">Changing the team or department updates inherited access. Personal exceptions still apply.</p>' : ""}
                ${selectedUserIsSelf ? '<p class="admin-edit-note">Your own role, status and team scope are protected.</p>' : ""}
              </section>
              <details class="admin-edit-activity">
                <summary>Account activity</summary>
                ${renderAdminAccountSummary(context.canViewPresence ? selectedUser : { ...selectedUser, lastSignInAt: "" })}
              </details>
              ${canRemoveSelectedUser ? `
                <div class="admin-edit-remove">
                  <button type="button" class="staff-remove-button" data-admin-remove-user="${userId}">Remove user</button>
                </div>
              ` : ""}
            </div>
            <footer class="admin-edit-user-footer">
              <button type="button" data-admin-close-user-editor>${canManageSelectedUser ? "Cancel" : "Close"}</button>
              ${canManageSelectedUser ? '<button type="submit">Save</button>' : ""}
            </footer>
          </form>
        </article>
      </div>
    `;
  }

  function renderCreateUserEditor(context = {}) {
    if (!context.adminCreateUserEditorOpen) {
      return "";
    }
    const { createUserTeam, createUserClub, createUserTeamId, currentUser, structure } = context;
    const draft = context.createUserDraft && typeof context.createUserDraft === "object" ? context.createUserDraft : {};
    const getDraftValue = (name, fallback = "") => draft[name] ?? fallback;
    const createRoleOptions = renderAdminRoleOptions(currentUser, getDraftValue("role", context.createRole));
    const createStatusValue = getDraftValue("status", "active");
    const createStatusOptions = ["active", "paused"]
      .map((status) => `<option value="${escapeHtml(status)}" ${status === createStatusValue ? "selected" : ""}>${escapeHtml(status === "active" ? "Enabled" : "Paused")}</option>`)
      .join("");
    return `
      <div class="admin-user-editor-overlay" data-admin-create-user-overlay role="dialog" aria-modal="true" aria-label="Create user">
        <article class="admin-card admin-user-editor-modal admin-create-user-modal" tabindex="-1">
          <div class="staff-card-head admin-user-editor-head">
            <div>
              <h2>New User</h2>
              <span>${escapeHtml(createUserTeam ? `${createUserClub?.name || "Club"} · ${createUserTeam.name}` : "Choose team scope")}</span>
            </div>
            <button type="button" class="admin-send-button admin-user-editor-close" data-admin-close-create-user>Close</button>
          </div>
          <form id="adminCreateUserForm" class="platform-form admin-user-form admin-create-form">
            <label><span>First name</span><input name="firstName" value="${escapeHtml(getDraftValue("firstName"))}" required /></label>
            <label><span>Last name</span><input name="lastName" value="${escapeHtml(getDraftValue("lastName"))}" required /></label>
            <label><span>Email</span><input name="email" type="email" value="${escapeHtml(getDraftValue("email"))}" required /></label>
            <label><span>Username</span><input name="username" value="${escapeHtml(getDraftValue("username"))}" required /></label>
            <label><span>Role</span><select name="role">${createRoleOptions}</select></label>
            <label><span>Status</span><select name="status">${createStatusOptions}</select></label>
            <label><span>Title</span><input name="title" list="adminTitleSuggestions" value="${escapeHtml(getDraftValue("title", "Scout"))}" /></label>
            <label><span>Password</span>${renderPasswordRevealInput("password", "Optional, or send a reset code after creation", "new-password", getDraftValue("password"))}</label>
            <label><span>Confirm password</span>${renderPasswordRevealInput("passwordConfirm", "Repeat password", "new-password", getDraftValue("passwordConfirm"))}</label>
            <label><span>Department</span><input name="department" list="adminDepartmentSuggestions" placeholder="No department" value="${escapeHtml(getDraftValue("department"))}" /></label>
            <label class="profile-wide"><span>Team scope</span><select name="teamId">${renderAdminTeamOptions(currentUser, structure, getDraftValue("teamId", createUserTeamId))}</select></label>
            <div class="profile-form-footer"><span>${currentUser?.role === "admin" ? "New staff inherit access from the selected team and department." : "Creates the account directly in this team's admin scope."}</span><button type="button" data-admin-create-user-submit>Create user</button></div>
          </form>
        </article>
      </div>
    `;
  }

  function renderSuggestionDatalists(users) {
    const departments = [...new Set([...departmentSuggestions, ...users.map(user => user.department).filter(Boolean)])];
    return `
      <datalist id="adminTitleSuggestions">${titleSuggestions.map((title) => `<option value="${escapeHtml(title)}"></option>`).join("")}</datalist>
      <datalist id="adminDepartmentSuggestions">${departments.map((department) => `<option value="${escapeHtml(department)}"></option>`).join("")}</datalist>
    `;
  }

  function renderAuditPanel({ adminAuditOpen = false, adminAuditLoadedAt = 0 } = {}) {
    return `
      <details class="admin-card admin-settings-disclosure admin-audit-card"${adminAuditOpen ? " open" : ""}>
        <summary>Recent Admin Activity</summary>
        <div class="admin-audit-content">
          <div class="staff-card-head">
            <span>${adminAuditLoadedAt ? `Updated ${escapeHtml(formatAdminDateTime(adminAuditLoadedAt))}` : "Central audit log"}</span>
            <button type="button" class="admin-send-button" data-admin-refresh-audit>Refresh</button>
          </div>
          <div class="admin-audit-list">${renderAdminAuditLog()}</div>
        </div>
      </details>
    `;
  }

  function renderWorkspace(context = {}) {
    const {
      adminPermissionsOpen = [], adminSearchQuery = "", adminSection, adminStructureSetupOpen = false,
      canOpenPlayerApp = false, currentUser, currentUserIsPlatformAdmin = false, message = "", roles = [], structure, users = [],
    } = context;
    const sections = [["users", "Staff accounts"], ["clubs", "Clubs & teams"]];
    const playerAppShortcut = canOpenPlayerApp
      ? `<button type="button" class="admin-player-app-shortcut" data-admin-open-player-app>Player App<span aria-hidden="true">›</span></button>`
      : "";
    if (currentUserIsPlatformAdmin) sections.push(["permissions", "Permissions"]);
    const showIncidents = currentUserIsPlatformAdmin && context.canViewIncidents === true;
    if (showIncidents) sections.push(["incidents", "Incidents"]);
    const selectedSection = sections.some(([id]) => id === adminSection) ? adminSection : "users";
    const renderSection = (id, content) => `
      <section id="admin-section-${id}" class="admin-section-panel" data-admin-panel="${id}" aria-labelledby="admin-nav-${id}"${id === selectedSection ? "" : " hidden"}>
        ${content}
      </section>
    `;
    return `
    <section class="admin-shell admin-settings">
      <header class="workspace-top-card">
        ${renderWorkspaceTopCardIdentity({ title: "Access & Users" })}
      </header>
      ${message ? `<p class="staff-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</p>` : ""}
      <div class="admin-settings-layout">
        <nav class="admin-settings-nav workspace-settings-nav" aria-label="Admin sections">
          ${sections.map(([id, label]) => `
            <button type="button" id="admin-nav-${id}" data-admin-section="${id}" aria-controls="admin-section-${id}"${id === selectedSection ? ' aria-current="page"' : ""}>${escapeHtml(label)}</button>
            ${id === "users" ? playerAppShortcut : ""}
          `).join("")}
        </nav>
        <div class="admin-settings-content">
          ${renderSection("users", `
            <div class="admin-user-directory" data-admin-user-directory>
              <div class="admin-section-heading admin-directory-heading">
                <h2>Staff accounts <span class="admin-directory-count" data-admin-user-count>${users.length}</span></h2>
                <input type="search" data-admin-user-search-input aria-label="Search users" placeholder="Search name, email or username" value="${escapeHtml(adminSearchQuery)}" />
              </div>
              ${currentUserIsPlatformAdmin && context.canViewPresence ? `
                <div class="staff-presence-bar" data-presence-bar>
                  <div role="group" aria-label="Staff activity">
                    <button type="button" data-presence-filter="all" aria-pressed="true">All staff <span>${users.length}</span></button>
                    <button type="button" data-presence-filter="active" title="Staff active in a focused view within the last 2 minutes" aria-pressed="false" disabled>Active now <span>—</span></button>
                  </div>
                  <span data-presence-as-of role="status">Checking activity…</span>
                </div>` : ""}
              <div class="admin-user-list">${renderAdminGroupedUsers(users, currentUser, structure)}</div>
              <p class="admin-directory-empty" data-admin-user-empty role="status" hidden>No users match your search.</p>
            </div>
          `)}
          ${renderSection("clubs", renderAdminStructurePanel(currentUser, structure, users, { setupOpen: adminStructureSetupOpen }))}
          ${currentUserIsPlatformAdmin ? renderSection("permissions", `
            <header class="admin-section-heading"><h2>Permissions</h2></header>
            <details class="admin-card admin-settings-disclosure" data-admin-permission-panel="workspace"${adminPermissionsOpen.includes("workspace") ? " open" : ""}>
              <summary>Workspace access <span class="permission-caption">Roles, departments &amp; people</span></summary>
              ${renderAdminRoleAccessForm(roles, users, context.permissionBinding, structure)}
            </details>
            <details class="admin-card admin-settings-disclosure" data-admin-permission-panel="transfer-room"${adminPermissionsOpen.includes("transfer-room") ? " open" : ""}>
              <summary>Transfer Room access</summary>
              ${renderAdminTransferRoomAccessPanel(users, structure)}
            </details>
            <details class="admin-card admin-settings-disclosure" data-admin-permission-panel="academy"${adminPermissionsOpen.includes("academy") ? " open" : ""}>
              <summary>Academy access</summary>
              ${renderAdminAcademyAccessPanel(users, currentUser)}
            </details>
            ${renderAuditPanel(context)}
          `) : ""}
          ${showIncidents ? renderSection("incidents", "") : ""}
        </div>
      </div>
      ${renderSelectedUserEditor(context)}
      ${renderCreateUserEditor(context)}
      ${renderSuggestionDatalists(users)}
    </section>
  `;
  }

  return {
    renderNotAdmin,
    renderWorkspace,
    renderAuditPanel,
  };
}
