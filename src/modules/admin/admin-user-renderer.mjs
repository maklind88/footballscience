import {
  formatAdminDateTime,
  formatAuditActionLabel,
  formatAuditActor,
  formatAuditTarget,
} from "./admin-display-helpers.mjs";

function defaultEscapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function getAdminActiveUserCount(users = []) {
  return users.filter((user) => user.status !== "paused").length;
}

export function createAdminUserRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const formatUserName = typeof options.formatUserName === "function" ? options.formatUserName : (user = {}) => user.name || user.email || "User";
  const getRoleLabel = typeof options.getRoleLabel === "function" ? options.getRoleLabel : (role) => role || "Role";
  const getUserScopeLabel = typeof options.getUserScopeLabel === "function" ? options.getUserScopeLabel : () => "";
  const renderUserAvatar = typeof options.renderUserAvatar === "function" ? options.renderUserAvatar : () => "";
  const getAdminUserInitials = typeof options.getAdminUserInitials === "function" ? options.getAdminUserInitials : () => "U";
  const getAuditState = typeof options.getAuditState === "function" ? options.getAuditState : () => ({ entries: [], loading: false, loadError: "" });
  const getSelectedUserId = typeof options.getSelectedUserId === "function" ? options.getSelectedUserId : () => "";
  const hasWorkspaceScope = typeof options.hasWorkspaceScope === "function" ? options.hasWorkspaceScope : () => false;
  const getScopedTeams = typeof options.getScopedTeams === "function" ? options.getScopedTeams : () => [];
  const getClubById = typeof options.getClubById === "function" ? options.getClubById : () => null;
  const getUsersForTeam = typeof options.getUsersForTeam === "function" ? options.getUsersForTeam : () => [];
  const isLegacyTeam = typeof options.isLegacyTeam === "function" ? options.isLegacyTeam : () => false;
  const isLegacyTeamPlaceholderName = typeof options.isLegacyTeamPlaceholderName === "function" ? options.isLegacyTeamPlaceholderName : () => false;

  function renderAccountSummary(user) {
    if (!user) {
      return "";
    }
    return `
    <section class="admin-account-summary" aria-label="Account summary">
      <div><span>Account status</span><strong>${escapeHtml(user.status === "paused" ? "Paused" : "Active")}</strong></div>
      <div><span>Last sign in</span><strong>${escapeHtml(formatAdminDateTime(user.lastSignInAt))}</strong></div>
      <div><span>Created</span><strong>${escapeHtml(formatAdminDateTime(user.createdAt))}</strong></div>
      <div><span>Updated</span><strong>${escapeHtml(formatAdminDateTime(user.updatedAt))}</strong></div>
    </section>
  `;
  }

  function renderAuditLog() {
    const { entries = [], loading = false, loadError = "" } = getAuditState();
    if (loading && !entries.length) {
      return `<div class="admin-audit-empty">Loading recent activity...</div>`;
    }
    if (loadError) {
      return `<div class="admin-audit-empty is-error">${escapeHtml(loadError)}</div>`;
    }
    if (!entries.length) {
      return `<div class="admin-audit-empty">No admin activity logged yet.</div>`;
    }
    return entries
      .slice(0, 12)
      .map((entry) => {
        const targetLabel = formatAuditTarget(entry);
        const details = Array.isArray(entry?.details?.changedFields) && entry.details.changedFields.length
          ? `${entry.details.changedFields.length} field${entry.details.changedFields.length === 1 ? "" : "s"} changed`
          : entry?.details?.passwordAction
            ? "Password access changed"
            : entry?.details?.changedAccess?.length
              ? `${entry.details.changedAccess.length} section${entry.details.changedAccess.length === 1 ? "" : "s"} changed`
              : "";
        return `
        <article class="admin-audit-row">
          <span class="admin-audit-dot" aria-hidden="true"></span>
          <div>
            <strong>${escapeHtml(formatAuditActionLabel(entry.action))}</strong>
            <small>${escapeHtml(entry.summary || targetLabel || "Admin activity")}</small>
            <small>${escapeHtml(formatAuditActor(entry))}${details ? ` · ${escapeHtml(details)}` : ""}</small>
          </div>
          <time>${escapeHtml(formatAdminDateTime(entry.createdAt))}</time>
        </article>
      `;
      })
      .join("");
  }

  function renderMiniUserStack(users = []) {
    const visibleUsers = users.slice(0, 5);
    if (!visibleUsers.length) {
      return `<span class="admin-org-empty">No users assigned</span>`;
    }
    const extraCount = Math.max(0, users.length - visibleUsers.length);
    return `
    <div class="admin-org-user-stack" aria-label="${escapeHtml(`${users.length} users`)}">
      ${visibleUsers
        .map(
          (user) => `
            <button type="button" title="${escapeHtml(formatUserName(user))}" data-admin-select-user="${escapeHtml(user.id)}">
              ${escapeHtml(getAdminUserInitials(user))}
            </button>
          `
        )
        .join("")}
      ${extraCount ? `<span>+${extraCount}</span>` : ""}
    </div>
  `;
  }

  const userCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

  function renderUserRow(adminUser, currentUser, structure, groupLabel = "") {
    const isSelected = adminUser.id === getSelectedUserId();
    const isSelf = adminUser.id === currentUser?.id;
    const isPaused = adminUser.status === "paused";
    const status = isPaused ? "Paused" : "Active";
    const name = formatUserName(adminUser);
    const role = getRoleLabel(adminUser.role);
    const userId = escapeHtml(adminUser.id);
    const signIn = adminUser.email || adminUser.username;
    const search = [name, adminUser.email, adminUser.username, role, status, getUserScopeLabel(adminUser, structure), groupLabel]
      .filter(Boolean)
      .join(" ");
    return `
      <article class="admin-user-row${isSelected ? " is-selected" : ""}" data-admin-user-search="${escapeHtml(search)}">
        <button type="button" class="admin-user-main" data-admin-select-user="${userId}">
          <span class="admin-directory-avatar" aria-hidden="true">${renderUserAvatar(adminUser, "staff-user-avatar")}</span>
          <span class="admin-user-copy">
            <span class="admin-directory-name">
              <strong>${escapeHtml(name)}</strong>
              ${isSelf ? '<span class="staff-self-pill">You</span>' : ""}
            </span>
            ${signIn ? `<small title="${escapeHtml(signIn)}">${escapeHtml(signIn)}</small>` : ""}
          </span>
        </button>
        <div class="admin-directory-user-meta">
          <span>${escapeHtml(role)}</span>
          <span class="admin-directory-status" data-status="${isPaused ? "paused" : "active"}">${status}</span>
        </div>
        <button type="button" class="admin-send-button admin-edit-user-button" data-admin-select-user="${userId}">Edit</button>
      </article>
    `;
  }

  function renderUserGroup({ label, subtitle = "", users, teamId, currentUser, structure }) {
    if (!users.length) return "";
    const orderedUsers = [...users].sort((first, second) =>
      userCollator.compare(formatUserName(first), formatUserName(second)) || userCollator.compare(first.email || "", second.email || "")
    );
    return `
      <section class="admin-user-team-group" data-admin-user-group>
        <header>
          <div>
            <h3>${escapeHtml(label)}</h3>
            ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
          </div>
          ${teamId ? `<button type="button" class="admin-send-button admin-add-user-button" data-admin-open-create-user="${escapeHtml(teamId)}">Add user</button>` : ""}
        </header>
        <div class="admin-user-team-list">
          ${orderedUsers.map((user) => renderUserRow(user, currentUser, structure, [label, subtitle].filter(Boolean).join(" "))).join("")}
        </div>
      </section>
    `;
  }

  function renderGroupedUsers(users, currentUser, structure) {
    const platformScopedUsers = users.filter((user) => hasWorkspaceScope(user));
    const platformScopedUserIds = new Set(platformScopedUsers.map((user) => user.id));
    const scopedTeams = getScopedTeams(currentUser, structure).filter((team) => !isLegacyTeam(team) && !isLegacyTeamPlaceholderName(team.name));
    const teamGroups = scopedTeams
      .map((team) => ({
        team,
        club: getClubById(team.clubId, structure),
        users: getUsersForTeam(users, team.id, structure),
      }))
      .filter((group) => group.users.length);
    const groupedIds = new Set(teamGroups.flatMap((group) => group.users.map((user) => user.id)));
    const unassignedUsers = users.filter((user) => !groupedIds.has(user.id) && !platformScopedUserIds.has(user.id));
    const platformMarkup = renderUserGroup({ label: "Football Science Live", subtitle: "Platform accounts", users: platformScopedUsers, currentUser, structure });
    const teamMarkup = teamGroups.map(({ team, club, users: teamUsers }) => renderUserGroup({
      label: team.name,
      subtitle: [club?.name !== team.name ? club?.name : "", team.level].filter(Boolean).join(" · "),
      users: teamUsers,
      teamId: team.id,
      currentUser,
      structure,
    })).join("");
    const unassignedMarkup = renderUserGroup({ label: "Unassigned users", users: unassignedUsers, currentUser, structure });
    return platformMarkup || teamMarkup || unassignedMarkup
      ? `${platformMarkup}${teamMarkup}${unassignedMarkup}`
      : '<p class="admin-directory-empty">No users in this admin scope.</p>';
  }

  return {
    renderAccountSummary,
    renderAuditLog,
    renderMiniUserStack,
    renderUserRow,
    renderGroupedUsers,
  };
}
