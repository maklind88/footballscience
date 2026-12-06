import { formatSecondaryRoles, squadSecondaryRolePopoverId } from "./squad-secondary-role-popover.mjs";

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

const overviewIcons = {
  player: '<circle cx="12" cy="8" r="3"/><path d="M6 19v-1.5a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4V19"/>',
  pitch: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14M3 9h4v6H3m18-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>',
  roster: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 8h6m-6 5 2 2 4-4"/>',
};

const editablePanelTitles = {
  overview: "Profile settings",
  idp: "Player Development",
  performance: "Performance notes",
  notes: "Staff notes",
};

function overviewHeading(icon, label) {
  return `<h3 class="squad-overview-heading">
    <span class="squad-overview-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" focusable="false">${overviewIcons[icon]}</svg></span>${label}
  </h3>`;
}

export function createSquadProfileSelectedRenderer({
  escapeHtml = defaultEscapeHtml,
  canEditPlayerProfiles,
  canOpenPerformancePlan = () => false,
  getActiveTab,
  getPlayerProfileDisplayBirthDateValue,
  getPlayerProfileEffectiveStatusFromSnapshot,
  getPlayerProfileMedicalSnapshot,
  getPlayerProfileOption,
  isCurrentPlatformUserAdmin,
  isProfileModalOpen,
  normalizePlayerProfileTab,
  playerProfileCareerPhaseOptions = [],
  playerProfileIdpStatusOptions = [],
  playerProfilePreferredSideOptions = [],
  playerProfileRoleGroupOptions = [],
  playerProfileRosterTypeOptions = [],
  playerProfileSquadStatusOptions = [],
  playerProfileStatusOptions = [],
  playerProfileTabOptions = [],
  playerProfileCountsInSquad,
  renderPlayerProfileAvatarUpload,
  renderPlayerProfileFuturePanel,
  renderPlayerProfileHistoryPanel,
  renderPlayerProfileMedicalPanel,
  renderPlayerProfileOptionSet,
  renderPlayerProfileRoleOptions,
  renderPlayerProfileSecondaryRoleChoices,
  renderPlayerProfileStatusChip,
  renderPlayerProfileTabs,
} = {}) {
  function renderOverview(player, canEdit) {
    const disabled = canEdit ? "" : "disabled";
    const secondaryRoles = (player.secondaryRoles || []).filter((role) => role !== player.primaryRole);
    const secondaryCaption = escapeHtml(formatSecondaryRoles(secondaryRoles));
    const temporaryFields = playerProfileCountsInSquad(player) ? "" : `
      <label class="squad-tab-field-overview squad-overview-temporary-group">
        <span>Temporary group</span>
        <input name="temporaryGroup" value="${escapeHtml(player.temporaryGroup)}" placeholder="Academy Training Group" ${disabled} />
      </label>
      <label class="squad-tab-field-overview">
        <span>Temporary from</span>
        <input name="temporaryFrom" type="date" value="${escapeHtml(player.temporaryFrom)}" ${disabled} />
      </label>
      <label class="squad-tab-field-overview">
        <span>Temporary to</span>
        <input name="temporaryTo" type="date" value="${escapeHtml(player.temporaryTo)}" ${disabled} />
      </label>`;

    return `
      <div class="squad-form-grid squad-core-grid squad-profile-overview">
        <section class="squad-overview-group squad-overview-details">
          ${overviewHeading("player", "Player details")}
          <div class="squad-overview-fields">
            <label class="squad-tab-field-overview">
              <span>Name</span>
              <input name="name" value="${escapeHtml(player.name)}" ${canEdit ? "required" : "disabled"} />
            </label>
            <label class="squad-tab-field-overview">
              <span>Number</span>
              <input name="number" value="${escapeHtml(player.number)}" inputmode="numeric" ${disabled} />
            </label>
            <label class="squad-tab-field-overview">
              <span>Birth date</span>
              <input name="birthDate" type="date" value="${escapeHtml(getPlayerProfileDisplayBirthDateValue(player))}" ${disabled} />
            </label>
          </div>
        </section>
        <section class="squad-overview-group squad-overview-roles">
          ${overviewHeading("pitch", "Position &amp; roles")}
          <div class="squad-overview-fields">
            <label class="squad-tab-field-overview">
              <span>Position</span>
              <input name="position" value="${escapeHtml(player.position)}" ${disabled} />
            </label>
            <div class="squad-overview-role-pair">
              <label class="squad-tab-field-overview">
                <span>Primary role</span>
                <select class="squad-role-select" name="primaryRole" ${disabled}>
                  ${renderPlayerProfileRoleOptions(player.primaryRole)}
                </select>
              </label>
              <fieldset class="squad-tab-field-overview squad-secondary-role-field">
                <legend>Secondary roles</legend>
                <button type="button" class="squad-secondary-role-trigger" data-squad-secondary-role-trigger
                  aria-label="Secondary roles" aria-describedby="squadSecondaryRoleCaption" aria-expanded="false" title="${secondaryCaption}"
                  popovertarget="${squadSecondaryRolePopoverId}" ${disabled}>
                  <span id="squadSecondaryRoleCaption" data-squad-secondary-role-caption>${secondaryCaption}</span>
                </button>
                <div id="${squadSecondaryRolePopoverId}" class="squad-secondary-role-menu" data-squad-secondary-role-menu popover="auto">
                  <div class="squad-secondary-role-picker">
                    ${renderPlayerProfileSecondaryRoleChoices(secondaryRoles, { disabled: !canEdit, primaryRole: player.primaryRole })}
                  </div>
                </div>
              </fieldset>
            </div>
            <label class="squad-tab-field-overview">
              <span>Role group</span>
              <select name="roleGroup" ${disabled}>
                ${renderPlayerProfileOptionSet(playerProfileRoleGroupOptions, player.roleGroup)}
              </select>
            </label>
            <label class="squad-tab-field-overview">
              <span>Preferred side</span>
              <select name="preferredSide" ${disabled}>
                ${renderPlayerProfileOptionSet(playerProfilePreferredSideOptions, player.preferredSide)}
              </select>
            </label>
          </div>
        </section>
        <section class="squad-overview-group squad-overview-roster">
          ${overviewHeading("roster", "Roster &amp; availability")}
          <div class="squad-overview-fields">
            <label class="squad-tab-field-overview">
              <span>Availability status</span>
              <select name="status" ${disabled}>
                ${renderPlayerProfileOptionSet(playerProfileStatusOptions, player.status)}
              </select>
            </label>
            <label class="squad-tab-field-overview">
              <span>Roster type</span>
              <select name="rosterType" ${disabled}>
                ${renderPlayerProfileOptionSet(playerProfileRosterTypeOptions, player.rosterType)}
              </select>
            </label>
            ${temporaryFields}
          </div>
        </section>
      </div>`;
  }

  const renderSelectedPanel = (player, history) => {
    if (!player) {
      return `
      <aside class="squad-player-workbench">
        <article class="squad-profile-section">
          <p>Player Profile</p>
          <h2>Select a player</h2>
        </article>
      </aside>
    `;
    }
    const canEdit = canEditPlayerProfiles();
    const activeTab = normalizePlayerProfileTab(getActiveTab());
    const panelTitle = editablePanelTitles[activeTab];
    const medicalSnapshot = getPlayerProfileMedicalSnapshot(player.id, undefined, { includeTrainingAvailability: false });
    const effectiveStatus = getPlayerProfileEffectiveStatusFromSnapshot(player, medicalSnapshot);
    const removePlayerAction =
      activeTab === "history" && isCurrentPlatformUserAdmin()
        ? `
      <article class="squad-profile-section squad-history-danger-zone">
        <div class="squad-form-actions">
          <button type="button" class="squad-danger-button" data-player-profile-remove="${escapeHtml(player.id)}">Remove player</button>
        </div>
      </article>
    `
        : "";
    const idpStatusControl =
      activeTab === "idp"
        ? `
          <label class="squad-idp-status-control">
            <span>IDP status</span>
            <select class="squad-idp-status-select" name="idpStatus" ${canEdit ? "" : "disabled"} aria-label="IDP status">
              ${renderPlayerProfileOptionSet(playerProfileIdpStatusOptions, player.idp?.status || "active")}
            </select>
          </label>
        `
        : "";
    return `
    <aside class="squad-player-workbench" data-active-tab="${escapeHtml(activeTab)}" aria-label="Selected player profile">
      <article class="squad-profile-identity">
        <header>
          ${renderPlayerProfileAvatarUpload(player, canEdit)}
          <div>
            <h2>${escapeHtml(player.name)}</h2>
            <span>${escapeHtml([player.number ? `#${player.number}` : "", player.position || "Position not set"].filter(Boolean).join(" · "))}</span>
          </div>
          ${renderPlayerProfileStatusChip(effectiveStatus, medicalSnapshot)}
        </header>
      </article>
      ${renderPlayerProfileTabs()}
      <div class="squad-profile-content">
      ${activeTab === "performance" ? `
        ${canOpenPerformancePlan() && !player.archivedAt && !player.deletedAt ? `
          <section class="squad-profile-section squad-performance-plan-card">
            <h3>Physical load plan</h3>
            <a class="squad-profile-action" href="?workspace=performance-room&amp;performancePlayer=${escapeHtml(encodeURIComponent(player.id))}">Open performance plan</a>
          </section>` : ""}
        ${renderPlayerProfileFuturePanel(player)}` : ""}
      <article class="squad-profile-section squad-editor-section"${panelTitle ? "" : " hidden"}>
        <form id="playerProfileEditForm" class="squad-profile-form">
          <input type="hidden" name="playerId" value="${escapeHtml(player.id)}" />
          <div data-player-profile-save-feedback hidden>
            <p role="status"></p>
            <button type="button" data-player-profile-retry-save>Retry save</button>
          </div>
          ${panelTitle ? `<h3 class="squad-profile-panel-title">${escapeHtml(panelTitle)}</h3>` : ""}
          ${renderOverview(player, canEdit)}
          <section class="squad-idp-editor squad-tab-panel-idp">
            ${idpStatusControl}
            <div class="squad-idp-profile-action">
              <p>Open this player's focus, observations and reviews.</p>
              <a class="squad-profile-action squad-idp-system-link" href="?workspace=idp&amp;idpPlayer=${escapeHtml(encodeURIComponent(player.id))}">Open Player Development</a>
            </div>
          </section>
          <section class="squad-data-editor squad-tab-panel-performance">
            <div class="squad-form-grid">
              <label>
                <span>Performance notes</span>
                <textarea name="performanceNotes" rows="5" ${canEdit ? "" : "disabled"}>${escapeHtml(player.futureData.performanceNotes)}</textarea>
              </label>
              <label>
                <span>Scouting / analysis notes</span>
                <textarea name="scoutingNotes" rows="5" ${canEdit ? "" : "disabled"}>${escapeHtml(player.futureData.scoutingNotes)}</textarea>
              </label>
            </div>
          </section>
          <section class="squad-notes-editor squad-tab-panel-notes">
            <div class="squad-form-grid">
              <label>
                <span>Coach notes</span>
                <textarea name="coachNotes" rows="7" ${canEdit ? "" : "disabled"}>${escapeHtml(player.coachNotes || "")}</textarea>
              </label>
              <label>
                <span>Analysis notes</span>
                <textarea name="analysisNotes" rows="7" ${canEdit ? "" : "disabled"}>${escapeHtml(player.futureData.analysisNotes || "")}</textarea>
              </label>
            </div>
          </section>
        </form>
      </article>
      ${activeTab === "medical" ? renderPlayerProfileMedicalPanel(player) : ""}
      ${activeTab === "history" ? `${renderPlayerProfileHistoryPanel(player, history)}${removePlayerAction}` : ""}
      </div>
    </aside>
  `;
  };

  const renderModal = (player, history) => {
    if (!isProfileModalOpen() || !player) {
      return "";
    }
    return `
    <div class="squad-profile-modal-overlay" data-player-profile-modal-overlay>
      <div
        class="squad-profile-modal squad-edit-player-modal"
        role="dialog"
        aria-modal="true"
        aria-label="${escapeHtml(`${player.name} player profile`)}"
        tabindex="-1"
      >
        <button
          type="button"
          class="squad-profile-modal-close"
          data-player-profile-modal-close
          aria-label="Close player profile"
        >
          &times;
        </button>
        <div class="squad-profile-modal-body">${renderSelectedPanel(player, history)}</div>
      </div>
    </div>
  `;
  };

  return {
    renderSelectedPanel,
    renderModal,
  };
}
