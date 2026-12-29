import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { renderAcademyAccess } from "./admin-academy-access.mjs";
import { renderPermissionEditor } from "./admin-permission-editor.mjs";

export function createAdminAccessRenderer({
  escapeHtml = defaultEscapeHtml,
  getTransferRoomState,
  getTransferRoomAccessTeamId,
  getManagedWorkspaces,
  renderIcon,
  getRoleLabel,
  getWorkspaceAccessConfig,
  normalizeWorkspaceAccessEntry,
  normalizePlatformRole,
} = {}) {
  const renderTransferRoomAccessPanel = (users = [], structure = {}) => {
    const state = getTransferRoomState();
    const teamId = getTransferRoomAccessTeamId(state, structure);
    const selectedIds = new Set(state.accessByTeam?.[teamId]?.userIds || []);
    const activeUsers = users.filter((user) => user && user.status !== "paused");
    const userRows = activeUsers.length
      ? activeUsers
          .map((user) => {
            const role = normalizePlatformRole(user.role, "coach");
            const isAutomatic = role === "admin" || role === "team-admin";
            const checked = isAutomatic || selectedIds.has(user.id);
            const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || user.email || "User";
            return `
              <label class="admin-access-toggle admin-access-level${isAutomatic ? " is-locked" : ""}">
                <input
                  type="checkbox"
                  ${isAutomatic ? "" : `data-admin-transfer-room-access-user="${escapeHtml(user.id)}"`}
                  ${checked ? "checked" : ""}
                  ${isAutomatic ? "disabled" : ""}
                />
                <span>${escapeHtml(name)}</span>
              </label>
            `;
          })
          .join("")
      : `<p class="pr-empty">No active users.</p>`;

    return `
<form id="adminTransferRoomAccessForm" class="admin-access-card" aria-label="Transfer Room access">
<div class="admin-access-roles">${userRows}</div>
<div class="profile-form-footer admin-access-footer">
<button type="submit">Save</button>
</div>
</form>
`;
  };

  return {
    renderTransferRoomAccessPanel,
    renderAcademyAccessPanel: (users, currentUser) => renderAcademyAccess({
      users, currentUser, access: getWorkspaceAccessConfig(), getRoleLabel,
    }),
    renderRoleAccessForm: (roles = [], users = [], binding) => {
      const workspaces = getManagedWorkspaces();
      const raw = getWorkspaceAccessConfig();
      // A tool with no hub record is a valid baseline for its very first rule.
      // Do not invent role arrays that would fail the stale-draft check.
      const config = Object.fromEntries(workspaces.filter(({ id }) => Object.hasOwn(raw, id))
        .map(({ id }) => [id, normalizeWorkspaceAccessEntry(id, raw[id])]));
      return renderPermissionEditor({ roles, users, workspaces, label: getRoleLabel, config, renderIcon }, binding);
    },
  };
}
