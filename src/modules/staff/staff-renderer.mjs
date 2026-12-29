const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export function createStaffWorkspaceRenderer({
  escapeHtml = defaultEscapeHtml,
  formatUserName,
  getRoleLabel,
  getUserClubName,
  getUserScopeLabel,
  getUserTeamName,
  renderPasswordRevealInput,
  renderUserAvatar,
} = {}) {
  const renderUserRow = ({ staffUser, selectedUserId }) => {
    const isSelected = staffUser.id === selectedUserId;
    const role = getRoleLabel(staffUser.role);
    const title = String(staffUser.title ?? "").trim();
    const showTitle = title && title !== "-" && title.toLowerCase() !== role.toLowerCase();
    return `
      <article class="staff-user-row${isSelected ? " is-selected" : ""}">
        <button type="button" class="team-directory-row-button" data-staff-select-user="${escapeHtml(staffUser.id)}" aria-pressed="${isSelected}">
          ${renderUserAvatar(staffUser, "staff-user-avatar")}
          <span class="team-directory-row-copy">
            <strong>${escapeHtml(formatUserName(staffUser))}</strong>
            ${showTitle ? `<small>${escapeHtml(title)}</small>` : ""}
          </span>
          <span class="team-directory-row-role">${escapeHtml(role)}</span>
        </button>
      </article>
    `;
  };

  const renderCreateUserEditor = ({
    createUserDraft = {},
    departments = [],
    currentUser,
    structure,
    roleOptions = "",
    teamOptions = "",
    isOpen = false,
  }) => {
    if (!isOpen) return "";
    const draft = createUserDraft && typeof createUserDraft === "object" ? createUserDraft : {};
    const getDraftValue = (name, fallback = "") => draft[name] ?? fallback;
    return `
      <div class="admin-user-editor-overlay" data-staff-create-user-overlay role="dialog" aria-modal="true" aria-label="Add user">
        <article class="admin-card admin-user-editor-modal staff-create-user-modal" tabindex="-1">
          <div class="staff-card-head admin-user-editor-head">
            <div>
              <h2>Add user</h2>
              <span>${escapeHtml(getUserScopeLabel(currentUser, structure))}</span>
            </div>
            <button type="button" class="admin-send-button admin-user-editor-close" data-staff-close-create-user>Close</button>
          </div>
          <form id="staffUserForm" class="platform-form staff-create-form">
            <label>
              <span>First name</span>
              <input name="firstName" value="${escapeHtml(getDraftValue("firstName"))}" required />
            </label>
            <label>
              <span>Last name</span>
              <input name="lastName" value="${escapeHtml(getDraftValue("lastName"))}" required />
            </label>
            <label>
              <span>Email</span>
              <input name="email" type="email" value="${escapeHtml(getDraftValue("email"))}" required />
            </label>
            <label>
              <span>Username</span>
              <input name="username" value="${escapeHtml(getDraftValue("username"))}" required />
            </label>
            <label>
              <span>Password</span>
              ${renderPasswordRevealInput("password", "Optional; leave empty for temporary", "new-password", getDraftValue("password"))}
            </label>
            <label>
              <span>Confirm password</span>
              ${renderPasswordRevealInput("passwordConfirm", "Repeat password", "new-password", getDraftValue("passwordConfirm"))}
            </label>
            <label>
              <span>Role</span>
              <select name="role">${roleOptions}</select>
            </label>
            <label>
              <span>Title</span>
              <input name="title" value="${escapeHtml(getDraftValue("title", "Coach"))}" />
            </label>
            <label>
              <span>Department</span>
              <input name="department" list="staffDepartmentSuggestions" placeholder="No department" value="${escapeHtml(getDraftValue("department"))}" />
              <datalist id="staffDepartmentSuggestions">${departments.map(value => `<option value="${escapeHtml(value)}"></option>`).join("")}</datalist>
            </label>
            <label class="profile-wide">
              <span>Team scope</span>
              <select name="teamId">${teamOptions}</select>
            </label>
            <div class="profile-form-footer">
              <span>${currentUser?.role === "admin" ? "New staff inherit access from the selected team and department." : "Department access requires platform admin approval."}</span>
              <button type="submit">Add user</button>
            </div>
          </form>
        </article>
      </div>
    `;
  };

  const renderSelectedProfile = ({ selectedUser, structure, canManageSelectedUser, canRemoveSelectedUser }) => {
    if (!selectedUser) return "";
    const club = getUserClubName(selectedUser, structure);
    const team = getUserTeamName(selectedUser, structure);
    const status = String(selectedUser.status ?? "").trim();
    const fields = [
      ["Role", getRoleLabel(selectedUser.role)],
      ["Status", status.charAt(0).toUpperCase() + status.slice(1)],
      ["Title", selectedUser.title],
      ["Department", selectedUser.department],
      ...(club === team ? [["Club / Team", club]] : [["Club", club], ["Team", team]]),
    ].filter(([, value]) => value && value !== "-");
    const accountId = escapeHtml(selectedUser.id);
    return `
      <div data-staff-details>
        <header class="team-profile-head">
          <div class="team-profile-identity">
            ${renderUserAvatar(selectedUser, "profile-avatar")}
            <div>
              <h2>${escapeHtml(formatUserName(selectedUser))}</h2>
              <span>${escapeHtml(selectedUser.email)}</span>
            </div>
          </div>
          ${canManageSelectedUser ? `<button type="button" class="admin-send-button team-profile-primary" data-staff-manage-login="${accountId}">Manage login</button>` : ""}
        </header>
        <dl class="team-profile-fields">
          ${fields.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
        </dl>
        ${canRemoveSelectedUser ? `
          <footer class="team-profile-footer">
            <button type="button" class="staff-remove-button team-profile-remove" data-staff-remove-user="${accountId}">Remove account</button>
          </footer>` : ""}
      </div>
    `;
  };

  const renderWorkspace = ({
    currentUser,
    users = [],
    structure,
    selectedUser = null,
    selectedUserId = "",
    isAdmin = false,
    canManageSelectedUser = false,
    canRemoveSelectedUser = false,
    createUserEditorOpen = false,
    roleOptions = "",
    teamOptions = "",
    createUserDraft = {},
    message = "",
  } = {}) => {
    const userRows = users.map((staffUser) => renderUserRow({ staffUser, selectedUserId })).join("");
    const staffCreateUserEditor = renderCreateUserEditor({
      createUserDraft,
      departments: [...new Set(users.map(user => user.department).filter(Boolean))],
      currentUser,
      structure,
      roleOptions,
      teamOptions,
      isOpen: isAdmin && createUserEditorOpen,
    });

    return `
      <section class="staff-shell team-directory">
        ${message ? `<p class="staff-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</p>` : ""}
        <div class="staff-layout team-directory-layout">
          <div class="staff-list-card team-directory-list">
            <header class="team-directory-list-head">
              <h2>Staff accounts</h2>
              ${isAdmin ? `<button type="button" class="admin-send-button staff-open-create-user team-directory-add" data-staff-open-create-user>Add user</button>` : ""}
            </header>
            ${users.length ? `
              <div class="team-directory-search">
                <input type="search" aria-label="Search staff accounts" aria-controls="staffAccountList" placeholder="Search by name, title or role" autocomplete="off" spellcheck="false" data-staff-search>
              </div>
              <p class="team-directory-results" aria-live="polite">Showing <span data-staff-match-count>${users.length}</span></p>
              <div class="staff-user-list team-directory-rows" id="staffAccountList">${userRows}</div>
              <p class="staff-directory-placeholder" data-staff-search-empty hidden>No staff accounts match your search.</p>
            ` : `<p class="staff-directory-placeholder">No staff accounts to display.</p>`}
          </div>
          ${users.length ? `
            <div class="staff-profile-card team-profile-panel">
              ${renderSelectedProfile({ selectedUser, structure, canManageSelectedUser, canRemoveSelectedUser })}
              <p class="staff-directory-placeholder" data-staff-unselected ${selectedUser ? "hidden" : ""}>Choose a staff account to view its details.</p>
            </div>
          ` : ""}
        </div>
        ${staffCreateUserEditor}
      </section>
    `;
  };

  return {
    renderWorkspace,
  };
}
