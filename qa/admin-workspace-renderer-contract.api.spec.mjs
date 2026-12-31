import { expect, test } from "@playwright/test";
import { createAdminWorkspaceRenderer } from "../src/modules/admin/index.mjs";

const renderer = createAdminWorkspaceRenderer({
  escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
  formatAdminDateTime: (value) => `date:${value}`,
  formatUserName: (user) => `${user.firstName} ${user.lastName}`.trim(),
  getRoleLabel: (role) => ({ admin: "Admin", coach: "Coach", scout: "Scout" })[role] || role,
  renderAdminAccountSummary: () => '<section data-account-summary></section>',
  renderAdminAuditLog: () => '<article data-audit-row></article>',
  renderAdminGroupedUsers: () => '<article data-user-row></article>',
  renderAdminRoleAccessForm: () => '<section data-role-access></section>',
  renderAdminRoleOptions: (_currentUser, selectedRole) => `<option value="${selectedRole}" selected>${selectedRole}</option>`,
  renderAdminStructurePanel: () => '<section data-structure></section>',
  renderAdminTeamOptions: () => '<option value="team-1" selected>Team 1</option>',
  renderAdminTransferRoomAccessPanel: () => '<section data-transfer-access></section>',
  renderPasswordRevealInput: (name, _placeholder, _autocomplete, value = "") => `<input name="${name}" value="${value}" />`,
  titleSuggestions: ["Sporting Director"],
  departmentSuggestions: ["Performance"],
});

test("Admin workspace renderer owns non-admin shell", () => {
  const markup = renderer.renderNotAdmin();
  expect(markup).toContain("Admin only");
  expect(markup).toContain("admin-shell");
});

test("only a platform administrator can opt another NCC staff member into the shared FS Player library", () => {
  const currentUser = { id: "a", role: "admin" };
  const member = { id: "b", role: "analyst", teamId: "team-north-carolina-courage", clubId: "club-north-carolina-courage" };
  const render = (user = {}, context = {}) => renderer.renderWorkspace({
    currentUser, selectedUser: { ...member, ...user }, adminUserEditorOpen: true, canManageSelectedUser: true,
    ...context,
  });
  expect(render()).toContain('name="fsPlayerLibrary"');
  expect(render()).not.toContain('value="ncc-first" selected');
  expect(render({ fsPlayerLibrary: "ncc-first" })).toContain('value="ncc-first" selected');
  for (const html of [render({ teamId: "other" }), render({ role: "guest" }), render({ playerOnly:true }),
    render({}, { selectedUserIsSelf:true }), render({}, { currentUser:{ role:"team-admin" } })]) {
    expect(html).not.toContain('name="fsPlayerLibrary"');
  }
});

test("Staff recovery is scoped to manageable accounts, escapes names and disables ineligible recipients", () => {
  const render = (changes, canManageSelectedUser = true) => renderer.renderWorkspace({
    currentUser: { id: "a", role: "admin" },
    selectedUser: { id: "b", role: "coach", email: "qa@example.test", firstName: "<em>A</em>", status: "active", ...changes },
    adminUserEditorOpen: true, canManageSelectedUser,
  });
  expect(render()).toContain("Only &lt;em&gt;A&lt;/em&gt; can choose");
  for (const html of [render({}, false), render({ staffIdentityUnknown: true }), render({ playerOnly: true })]) {
    expect(html).not.toContain("data-admin-recovery");
  }
  for (const html of [render({ status: "paused" }), render({ email: "" })]) {
    expect(html).toMatch(/aria-expanded="false" disabled>Send reset code/);
  }
});

test("Admin workspace renderer owns admin layout, modals, and platform admin panels", () => {
  const currentUser = { id: "admin-1", firstName: "Mak", lastName: "Lind", role: "admin" };
  const selectedUser = { id: "coach-1", firstName: "Scout", lastName: "One", email: "scout@example.com", username: "scout", role: "scout", status: "active" };
  const markup = renderer.renderWorkspace({
    adminAuditLoadedAt: "2026-06-06T12:00:00Z",
    adminCreateUserEditorOpen: true,
    adminUserEditorOpen: true,
    canManageSelectedUser: true,
    canRemoveSelectedUser: true,
    createRole: "scout",
    createUserDraft: {
      firstName: "Jess",
      lastName: "Silva",
      email: "jess@example.com",
      username: "jess.silva",
      role: "scout",
      status: "active",
      title: "Assistant Coach",
      department: "Football",
      password: "secret123",
      passwordConfirm: "secret123",
      teamId: "team-1",
    },
    createUserClub: { name: "NCC" },
    createUserTeam: { name: "First Team" },
    createUserTeamId: "team-1",
    currentUser,
    currentUserIsPlatformAdmin: true,
    message: "Saved",
    roles: [{ key: "admin" }],
    selectedUser,
    selectedUserFieldDisabled: "",
    selectedUserIsSelf: false,
    selectedUserTeamId: "team-1",
    structure: { teams: [{ id: "team-1" }] },
    users: [currentUser, selectedUser],
  });

  expect(markup).toContain('class="workspace-top-card__title">Access &amp; Users</h1>');
  expect(markup).toContain("Saved");
  expect(markup).toContain("data-structure");
  expect(markup).toContain("adminUserForm");
  expect(markup).toContain("adminCreateUserForm");
  expect(markup).toContain('value="Jess"');
  expect(markup).toContain('value="jess@example.com"');
  expect(markup).toContain('value="secret123"');
  expect(markup).toContain("data-transfer-access");
  expect(markup).toContain("data-role-access");
  expect(markup).toContain('<details class="admin-card admin-settings-disclosure admin-audit-card">');
  expect(markup).toContain('data-admin-section="users" aria-controls="admin-section-users" aria-current="page"');
  expect(markup).toContain('data-admin-panel="clubs" aria-labelledby="admin-nav-clubs" hidden');
  expect(markup).toContain('data-admin-panel="permissions" aria-labelledby="admin-nav-permissions" hidden');
  expect(markup).toContain("<summary>Recent Admin Activity</summary>");
  expect(markup).toContain("data-audit-row");
  expect(markup).toContain("Sporting Director");
});

test("Incident navigation and restore require both the platform role and the verified owner grant", () => {
  for (const currentUserIsPlatformAdmin of [false, true]) {
    for (const canViewIncidents of [false, true]) {
      const markup = renderer.renderWorkspace({ currentUserIsPlatformAdmin, canViewIncidents, adminSection: "incidents" });
      if (currentUserIsPlatformAdmin && canViewIncidents) {
        expect(markup).toContain('data-admin-section="incidents" aria-controls="admin-section-incidents" aria-current="page"');
        expect(markup).toContain('data-admin-panel="incidents" aria-labelledby="admin-nav-incidents">');
      } else {
        expect(markup).not.toContain('data-admin-section="incidents"');
        expect(markup).not.toContain('data-admin-panel="incidents"');
        expect(markup).toContain('data-admin-section="users" aria-controls="admin-section-users" aria-current="page"');
      }
    }
  }
});

test("Admin workspace exposes permissions and activity only to platform admins", () => {
  const markup = renderer.renderWorkspace({ adminSection: "permissions", currentUserIsPlatformAdmin: false });
  expect(markup).toContain('data-admin-section="users" aria-controls="admin-section-users" aria-current="page"');
  expect(markup).toContain('data-admin-section="clubs"');
  expect(markup).not.toContain('data-admin-section="permissions"');
  expect(markup).not.toContain("data-role-access");
  expect(markup).not.toContain("data-transfer-access");
  expect(markup).not.toContain("Recent Admin Activity");
});
