function defaultEscapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function createAdminStructureRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getAssignableRolesForUser = typeof options.getAssignableRolesForUser === "function" ? options.getAssignableRolesForUser : () => [];
  const getRoleLabel = typeof options.getRoleLabel === "function" ? options.getRoleLabel : (role) => role || "Role";
  const getScopedClubs = typeof options.getScopedClubs === "function" ? options.getScopedClubs : () => [];
  const getScopedTeams = typeof options.getScopedTeams === "function" ? options.getScopedTeams : () => [];
  const getClubById = typeof options.getClubById === "function" ? options.getClubById : () => null;
  const getUsersForTeam = typeof options.getUsersForTeam === "function" ? options.getUsersForTeam : () => [];
  const isPlatformAdminUser = typeof options.isPlatformAdminUser === "function" ? options.isPlatformAdminUser : () => false;
  const normalizePlatformRole = typeof options.normalizePlatformRole === "function" ? options.normalizePlatformRole : (role) => role || "";
  const isLegacyTeam = typeof options.isLegacyTeam === "function" ? options.isLegacyTeam : () => false;
  const isLegacyTeamPlaceholderName = typeof options.isLegacyTeamPlaceholderName === "function" ? options.isLegacyTeamPlaceholderName : () => false;
  const renderTeamLogoMark = typeof options.renderTeamLogoMark === "function" ? options.renderTeamLogoMark : () => "";
  const defaultTeamId = String(options.defaultTeamId || "").trim();

  function renderRoleOptions(actor, selectedRole = "coach") {
    const allowedRoles = getAssignableRolesForUser(actor);
    const roles = allowedRoles.includes(selectedRole) ? allowedRoles : [selectedRole, ...allowedRoles].filter(Boolean);
    return Array.from(new Set(roles))
      .map((role) => `<option value="${escapeHtml(role)}" ${role === selectedRole ? "selected" : ""}>${escapeHtml(getRoleLabel(role))}</option>`)
      .join("");
  }

  function renderTeamOptions(actor, structure, selectedTeamId = "") {
    const teams = getScopedTeams(actor, structure);
    const selectedId = selectedTeamId || teams[0]?.id || defaultTeamId;
    return teams
      .map((team) => {
        const club = getClubById(team.clubId, structure);
        const label = club?.name && club.name !== team.name ? `${club.name} / ${team.name}` : team.name;
        return `<option value="${escapeHtml(team.id)}" ${team.id === selectedId ? "selected" : ""}>${escapeHtml(label)}</option>`;
      })
      .join("");
  }

  function renderTeamList(teams, club, structure, visibleUsers) {
    const rows = teams.map((team) => {
      const teamClub = club || getClubById(team.clubId, structure);
      const metadata = [
        !club && teamClub?.name !== team.name ? teamClub?.name : "",
        team.level,
        team.season,
        team.status === "archived" ? "Archived" : "",
      ].filter(Boolean).join(" · ");
      const userCount = getUsersForTeam(visibleUsers, team.id, structure).length;
      return `
        <li class="admin-organization-team">
          <div class="admin-organization-team-name">
            <span class="admin-organization-team-logo" aria-hidden="true">${renderTeamLogoMark(team)}</span>
            <div>
              <strong>${escapeHtml(team.name)}</strong>
              ${metadata ? `<small>${escapeHtml(metadata)}</small>` : ""}
            </div>
          </div>
          <span class="admin-organization-user-count">${userCount} ${userCount === 1 ? "user" : "users"}</span>
          <button type="button" class="admin-organization-add-user" data-admin-open-create-user="${escapeHtml(team.id)}">Add user</button>
        </li>
      `;
    }).join("");
    return rows
      ? `<ul class="admin-organization-team-list">${rows}</ul>`
      : `<p class="admin-organization-empty">No teams yet.</p>`;
  }

  function renderClubGroup(club, teams, structure, visibleUsers) {
    return `
      <section class="admin-organization-group">
        <header>
          <h3>${escapeHtml(club?.name || "Other teams")}</h3>
          ${club?.status === "archived" ? '<span class="admin-organization-club-status">Archived</span>' : ""}
        </header>
        ${renderTeamList(teams, club, structure, visibleUsers)}
      </section>
    `;
  }

  function renderSetup(clubs, canCreateClub, canCreateTeam, setupOpen) {
    if (!canCreateClub && !canCreateTeam) return "";
    const clubOptions = clubs.map((club) => `<option value="${escapeHtml(club.id)}">${escapeHtml(club.name)}</option>`).join("");
    return `
      <details class="admin-organization-setup" data-admin-structure-setup${setupOpen ? " open" : ""}>
        <summary>${canCreateClub ? "Add club or team" : "Add team"}</summary>
        <div class="admin-organization-forms">
          ${canCreateClub ? `
            <form id="adminClubForm" class="admin-organization-form" aria-label="Add club">
              <label><span>Club name</span><input name="clubName" required /></label>
              <button type="submit">Create club</button>
            </form>
          ` : ""}
          ${canCreateTeam ? `
            <form id="adminTeamForm" class="admin-organization-form" aria-label="Add team">
              <label><span>Club</span><select name="clubId">${clubOptions}</select></label>
              <label><span>Team name</span><input name="teamName" required /></label>
              <button type="submit">Create team</button>
            </form>
          ` : ""}
        </div>
      </details>
    `;
  }

  function renderStructurePanel(currentUser, structure, visibleUsers = [], { setupOpen = false } = {}) {
    const clubs = getScopedClubs(currentUser, structure);
    const clubGroups = new Map(clubs.map((club) => [club.id, { club, teams: [] }]));
    const otherTeams = [];
    for (const team of getScopedTeams(currentUser, structure)) {
      if (isLegacyTeam(team) || isLegacyTeamPlaceholderName(team.name)) continue;
      const group = clubGroups.get(team.clubId);
      (group?.teams || otherTeams).push(team);
    }
    const groups = Array.from(clubGroups.values(), ({ club, teams }) => renderClubGroup(club, teams, structure, visibleUsers));
    if (otherTeams.length) groups.push(renderClubGroup(null, otherTeams, structure, visibleUsers));
    const canCreateClub = isPlatformAdminUser(currentUser);
    const canCreateTeam = canCreateClub || normalizePlatformRole(currentUser?.role, "") === "club-admin";
    return `
      <section class="admin-organization" aria-labelledby="adminOrganizationTitle">
        <h2 id="adminOrganizationTitle">Clubs &amp; teams</h2>
        <div data-admin-team-seasons></div>
        <div data-admin-reflection-readers hidden></div>
        ${renderSetup(clubs, canCreateClub, canCreateTeam, setupOpen)}
        ${groups.join("") || '<p class="admin-organization-empty">No clubs or teams in your scope.</p>'}
      </section>
    `;
  }

  return {
    renderRoleOptions,
    renderTeamOptions,
    renderStructurePanel,
  };
}
