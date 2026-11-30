const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export function createProfileWorkspaceRenderer({
  escapeHtml = defaultEscapeHtml,
  formatUserName,
  getRoleLabel,
  renderTaskList,
  renderUserAvatar,
} = {}) {
  const renderWorkspace = ({
    user,
    users = [],
    openPersonalTasks = [],
    completedPersonalTasks = [],
    hasProfilePhoto = false,
    message = "",
  } = {}) => `
    <section class="profile-shell">
      <header class="profile-hero-card">
        ${renderUserAvatar(user, "profile-avatar")}
        <div>
          <p class="placeholder-tag">Profile</p>
          <h1 class="profile-title">${escapeHtml(formatUserName(user))}</h1>
        </div>
        <span class="profile-role-pill">${escapeHtml(getRoleLabel(user.role))}</span>
      </header>
      <section class="profile-todo-card" data-player-invitations aria-labelledby="playerInvitationsTitle" hidden>
        <header class="dashboard-panel-head"><h2 id="playerInvitationsTitle">Player invitations</h2></header>
        <p>Choose a player and share their one-time code. The code expires after seven days.</p>
        <form class="platform-form player-request-approval" data-player-invitation-form>
          <label>Squad player <select name="player" required></select></label>
          <button type="submit" class="dashboard-row-action">Create invitation code</button>
        </form>
        <div class="profile-image-field" data-player-invitation-result hidden>
          <label class="platform-form">Invitation code <input type="text" readonly autocomplete="off"></label>
          <button type="button" class="dashboard-row-action" data-copy-invitation>Copy code</button>
        </div>
        <p role="status" data-player-invitation-status></p>
        <div class="dashboard-task-list" role="list" data-player-invitation-list></div>
      </section>
      <section class="profile-todo-card" data-player-account-requests aria-labelledby="playerAccountRequestsTitle" hidden>
        <header class="dashboard-panel-head">
          <div><h2 id="playerAccountRequestsTitle">Player account requests</h2></div>
          <button type="button" class="dashboard-row-action" data-player-requests-refresh>Refresh</button>
        </header>
        <p role="status" data-player-requests-status></p>
        <div class="dashboard-task-list" role="list" data-player-requests-list></div>
      </section>
      <form id="profileForm" class="platform-form profile-form">
        ${message ? `<p class="staff-message profile-wide platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</p>` : ""}
        <div class="profile-image-field profile-wide">
          <div>
            <span>Profile image</span>
            <strong>${hasProfilePhoto ? "Custom photo" : "Initials avatar"}</strong>
          </div>
          <div class="profile-photo-controls">
            <label class="profile-upload-button" for="profileImageUpload">
              <input id="profileImageUpload" type="file" accept="image/*" />
              <span>Upload photo</span>
            </label>
            ${
              hasProfilePhoto
                ? `<button type="button" class="profile-remove-photo-button" data-profile-remove-photo>Remove</button>`
                : ""
            }
          </div>
        </div>
        <label>
          <span>First name</span>
          <input name="firstName" value="${escapeHtml(user.firstName)}" autocomplete="given-name" required />
        </label>
        <label>
          <span>Last name</span>
          <input name="lastName" value="${escapeHtml(user.lastName)}" autocomplete="family-name" required />
        </label>
        <label>
          <span>Email</span>
          <input name="email" type="email" value="${escapeHtml(user.email)}" autocomplete="email" required />
        </label>
        <label>
          <span>Username</span>
          <input name="username" value="${escapeHtml(user.username)}" autocomplete="username" required />
        </label>
        <label>
          <span>Title</span>
          <input name="title" value="${escapeHtml(user.title)}" />
        </label>
        <label>
          <span>Department</span>
          <input name="department" value="${escapeHtml(user.department)}" />
        </label>
        <label class="profile-wide">
          <span>Team</span>
          <input name="team" value="${escapeHtml(user.team)}" />
        </label>
        <div class="profile-form-footer">
          <span>${escapeHtml(getRoleLabel(user.role))}</span>
          <button type="submit">Save</button>
        </div>
      </form>
      <section class="profile-todo-card">
        <header class="dashboard-panel-head">
          <div>
            <p class="dashboard-card-kicker">Personal</p>
            <h2>To-Do</h2>
          </div>
          <span class="profile-role-pill">${openPersonalTasks.length} open</span>
        </header>
        <form id="profileTodoForm" class="profile-todo-form" novalidate>
          <input name="title" type="text" autocomplete="off" placeholder="Add your own To-Do" required />
          <button type="submit">Add</button>
        </form>
        ${renderTaskList(openPersonalTasks, users, user)}
        ${
          completedPersonalTasks.length
            ? `<div class="profile-completed-todos">${renderTaskList(completedPersonalTasks, users, user)}</div>`
            : ""
        }
      </section>
    </section>
  `;

  return {
    renderWorkspace,
  };
}
