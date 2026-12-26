import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { escapeHtml as defaultEscapeHtml } from "../../core/runtime-ui-helpers.mjs";

const pitch = `
  <svg class="profile-pitch" viewBox="0 0 400 180" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
    <g transform="rotate(-18 220 90)">
      <path d="M358-55V235 M133-55V235 M358 6H286V174H358 M358 52H334V128H358"/>
      <circle cx="133" cy="90" r="41"/>
      <path d="M286 57a41 41 0 0 0 0 66 M358 75h10v30h-10"/>
      <circle cx="133" cy="90" r="3" fill="currentColor"/>
      <circle cx="310" cy="90" r="2" fill="currentColor"/>
    </g>
  </svg>`;

const emptyTasks = `
  <div class="profile-tasks-empty">
    <svg width="72" height="64" viewBox="0 0 72 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="16" y="10" width="38" height="46" rx="6" fill="var(--fs-control-selection)" stroke="none" transform="rotate(-10 35 33)"/>
      <rect x="20" y="10" width="35" height="44" rx="5" fill="var(--fs-surface-strong)"/>
      <rect x="30" y="6" width="15" height="8" rx="3" fill="var(--fs-surface-strong)"/>
      <path d="m27 24 2 2 4-5m-6 12 2 2 4-5m-6 12 2 2 4-5m5-15h9m-9 9h9m-9 9h4"/>
      <circle cx="53" cy="47" r="11" fill="var(--fs-control-selection)"/>
      <path d="m48 47 3 3 7-7"/>
    </svg>
    <strong>No open tasks</strong>
    <p>Add a task for your next session.</p>
  </div>`;

export function createProfileWorkspaceRenderer({
  escapeHtml = defaultEscapeHtml,
  formatUserName,
  getRoleLabel,
  renderTaskList,
  renderUserAvatar,
} = {}) {
  function renderIdentity(user, hasPhoto) {
    const role = getRoleLabel(user.role);
    const title = String(user.title || "").trim();
    return `
      <div class="profile-identity">
        ${pitch}
        <div class="profile-portrait" title="${hasPhoto ? "Custom photo" : "Initials avatar"}">
          ${renderUserAvatar(user, "profile-avatar")}
        </div>
        <div class="profile-bio">
          <h2 class="profile-title">${escapeHtml(formatUserName(user))}</h2>
          ${title && title !== role ? `<p>${escapeHtml(title)}</p>` : ""}
          <span class="profile-access">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
              <path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-6"/>
            </svg>
            ${escapeHtml(role)}
          </span>
        </div>
        <div class="profile-photo-controls">
          <label class="profile-upload-button" for="profileImageUpload">
            <input id="profileImageUpload" type="file" accept="image/*" />
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/>
              <circle cx="12" cy="13" r="4"/>
            </svg>
            <span>${hasPhoto ? "Change photo" : "Upload photo"}</span>
          </label>
          ${hasPhoto ? `<button type="button" data-profile-remove-photo aria-label="Remove photo" title="Remove photo">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
            </svg>
          </button>` : ""}
        </div>
      </div>`;
  }

  function field(user, name, label, autocomplete = "") {
    return `<label>
      <span>${label}</span>
      <input name="${name}" value="${escapeHtml(user[name] ?? "")}"
        ${name === "email" ? 'type="email"' : ""}
        ${autocomplete ? `autocomplete="${autocomplete}" required` : ""} />
    </label>`;
  }

  const renderWorkspace = ({
    user,
    users = [],
    openPersonalTasks = [],
    completedPersonalTasks = [],
    hasProfilePhoto = false,
    message = "",
  } = {}) => `
    <section class="profile-shell">
      <header class="workspace-top-card">
        ${renderWorkspaceTopCardIdentity({ title: "Profile" })}
      </header>
      <form id="profileForm" class="platform-form profile-form">
        ${renderIdentity(user, hasProfilePhoto)}
        ${message ? `<p class="staff-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message)}</p>` : ""}
        <section class="profile-details" aria-labelledby="profilePersonal">
          <h3 id="profilePersonal">Personal details</h3>
          ${field(user, "firstName", "First name", "given-name")}
          ${field(user, "lastName", "Last name", "family-name")}
          ${field(user, "email", "Email", "email")}
          ${field(user, "username", "Username", "username")}
        </section>
        <section class="profile-details profile-team" aria-labelledby="profileTeam">
          <h3 id="profileTeam">Team details</h3>
          ${field(user, "title", "Title")}
          ${field(user, "department", "Department")}
          ${field(user, "team", "Team")}
        </section>
        <footer class="profile-actions">
          <span data-profile-dirty hidden>Unsaved changes<small>Uploading a photo also saves your edits.</small></span>
          <button type="reset" data-profile-dirty hidden>Discard</button>
          <button type="submit" class="is-primary">Save</button>
        </footer>
      </form>
      <section class="profile-todo-card" aria-labelledby="profileTasks">
        <header>
          <h2 id="profileTasks">My To-Do</h2>
          <span>${openPersonalTasks.length} open</span>
        </header>
        <form id="profileTodoForm" class="profile-todo-form">
          <input name="title" type="text" autocomplete="off" aria-label="New personal task" placeholder="Add your own To-Do" required />
          <button type="submit" class="is-primary">Add</button>
        </form>
        ${openPersonalTasks.length ? renderTaskList(openPersonalTasks, users, user) : emptyTasks}
        ${completedPersonalTasks.length ? `
          <section class="profile-completed-todos">
            <h3>Recently completed</h3>
            ${renderTaskList(completedPersonalTasks, users, user)}
          </section>` : ""}
      </section>
    </section>
  `;

  return { renderWorkspace };
}
