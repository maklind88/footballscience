import { playerProfileRoleFamilies } from "./player-profile-options.mjs";
import { createSquadPlayerHistoryTimeline } from "./squad-player-history-timeline.mjs";

const profileTabIcons = {
  overview: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16m-9 0v10"/>',
  idp: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l8-8"/>',
  medical: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M9 6V4h6v2m-3 4v6m-3-3h6"/>',
  performance: '<path d="M4 4v16h16M7 15l4-4 3 2 5-7"/>',
  notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  history: '<path d="M4 11a8 8 0 1 1 2 6m-2-6V5m0 6h6m2-3v5l3 2"/>',
};

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export function createSquadProfileSupportRenderer({
  escapeHtml = defaultEscapeHtml,
  formatPlayerProfileChangeTime,
  formatMedicalDateLabel = (value) => String(value || ""),
  getActiveTab,
  getMedicalPlayerInjuryPlans = () => [],
  getMedicalPlayerRecords = () => [],
  getMedicalRecordStatus = () => ({ label: "" }),
  getMedicalRtpPhaseOption = () => ({ label: "" }),
  getPlayerProfileChangeLog,
  getPlayerProfileMedicalSnapshot,
  getRecentPlayerProfileChangeLog,
  isNewPlayerModalOpen,
  canEditPlayerProfiles,
  playerProfileRoleOptions = [],
  playerProfileRosterTypeOptions = [],
  playerProfileTabOptions = [],
  resolvePlayerWorkActorLabel = (_actorId, fallback = "Football Science") => fallback,
} = {}) {
  const formatHistoryTime = (value) =>
    typeof formatPlayerProfileChangeTime === "function" ? formatPlayerProfileChangeTime(value) : String(value || "");

  const renderRoleOptions = (selectedRole = "") =>
    playerProfileRoleOptions
      .map((role) => `<option value="${escapeHtml(role)}" ${role === selectedRole ? "selected" : ""}>${escapeHtml(role)}</option>`)
      .join("");

  const renderSecondaryRoleOptions = (selectedRoles = []) => {
    const selected = new Set(selectedRoles);
    return playerProfileRoleOptions
      .map((role) => `<option value="${escapeHtml(role)}" ${selected.has(role) ? "selected" : ""}>${escapeHtml(role)}</option>`)
      .join("");
  };

  const renderSecondaryRoleChoices = (selectedRoles = [], { disabled = false, primaryRole = "" } = {}) => {
    const selected = new Set(selectedRoles);
    return playerProfileRoleFamilies.map(({ key, label, roles }) => {
      const choices = playerProfileRoleOptions.filter((role) => roles.includes(role));
      if (!choices.length) return "";
      return `
        <div class="squad-secondary-role-group" data-role-family="${key}" role="group" aria-label="${escapeHtml(label)}">
          <span class="squad-secondary-role-group-label" aria-hidden="true">${escapeHtml(label)}</span>
          <div class="squad-secondary-role-choices">
            ${choices.map((role) => `
              <label class="squad-secondary-role-option">
                <input type="checkbox" name="secondaryRoles" value="${escapeHtml(role)}" ${selected.has(role) && role !== primaryRole ? "checked" : ""} ${disabled || role === primaryRole ? "disabled" : ""} />
                <span class="squad-secondary-role-chip">${escapeHtml(role)}</span>
              </label>
            `).join("")}
          </div>
        </div>`;
    }).join("");
  };

  const renderOptionSet = (options, selectedKey = "") =>
    options
      .map((option) => `<option value="${escapeHtml(option.key)}" ${option.key === selectedKey ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
      .join("");

  const renderAvailabilityWindow = (label, item = {}) => {
    const value = item?.average;
    const numericAverage = value == null ? NaN : Number(value);
    const average = Number.isFinite(numericAverage) ? Math.max(0, Math.min(100, numericAverage)) : null;
    const tone = average === null ? "empty" : average >= 85 ? "high" : average >= 65 ? "medium" : "low";
    return `
    <div class="squad-training-availability-window is-${tone}" style="--availability:${average ?? 0}%">
      <span>${escapeHtml(label)}</span>
      <strong>${average === null ? "–" : `${average}%`}</strong>
      <i aria-hidden="true"></i>
    </div>`;
  };

  const renderTrainingAvailability = (availability = {}) => `
    <section class="squad-training-availability-card squad-medical-support">
      <header class="squad-training-availability-head">
        <h3>Training availability</h3>
        ${availability.hasData
          ? `<span>${escapeHtml(availability.loggedCount)} logged training decision${availability.loggedCount === 1 ? "" : "s"}</span>`
          : ""}
      </header>
      ${availability.hasData
        ? `<div class="squad-training-availability-windows">
          ${renderAvailabilityWindow("7d", availability.week)}
          ${renderAvailabilityWindow("30d", availability.month)}
          ${renderAvailabilityWindow("Season", availability.season)}
        </div>`
        : '<p class="squad-training-availability-empty">No training data yet</p>'}
    </section>`;

  const renderMedicalPanel = (player) => {
    const snapshot = getPlayerProfileMedicalSnapshot(player.id);
    return `
    <article class="squad-profile-section squad-profile-information squad-medical-snapshot">
      <header class="squad-medical-current">
        <h2 class="squad-profile-information-title">Medical Snapshot</h2>
        <div>
          <span>Current availability</span>
          <strong class="squad-medical-cell medical-tone-${escapeHtml(snapshot.tone)}">${escapeHtml(snapshot.currentAvailability)}</strong>
        </div>
      </header>
      <section class="squad-medical-workflow">
        <h3>Plan and recommendations</h3>
        <dl class="squad-snapshot-grid squad-profile-facts">
          <div>
            <dt>RTP / status</dt>
            <dd>${escapeHtml(snapshot.rtpStatus)}</dd>
          </div>
          ${snapshot.returnDateLabel ? `<div>
            <dt>Expected return</dt>
            <dd>
              ${escapeHtml(snapshot.returnDateLabel)}
              ${snapshot.activeInjuryLabel ? `<small>${escapeHtml(snapshot.activeInjuryLabel)}</small>` : ""}
            </dd>
          </div>` : ""}
          <div>
            <dt>Latest medical log</dt>
            <dd>${escapeHtml(snapshot.latestLogSummary)}</dd>
          </div>
          <div class="squad-medical-coach-note">
            <dt>Coach note</dt>
            <dd>${escapeHtml(snapshot.coachNote || "No coach note")}</dd>
          </div>
        </dl>
      </section>
      ${renderTrainingAvailability(snapshot.trainingAvailability || {})}
    </article>`;
  };

  const renderFuturePanel = (player) => {
    const { matchData, load, minutes } = player.futureData;
    return `
    <article class="squad-profile-section squad-profile-information squad-performance-records">
      <h2 class="squad-profile-information-title">Match / Load / Analysis</h2>
      <dl class="squad-snapshot-grid squad-profile-facts">
        <div>
          <dt>Match records</dt>
          <dd>${matchData.length}</dd>
        </div>
        <div>
          <dt>Load records</dt>
          <dd>${load.length}</dd>
        </div>
        <div>
          <dt>Minutes records</dt>
          <dd>${minutes.length}</dd>
        </div>
      </dl>
    </article>`;
  };

  const renderHistoryRows = (entries = []) => {
    if (!entries.length) {
      return '<p class="squad-change-empty">No player work has been recorded yet.</p>';
    }
    return entries.map((entry) => `
      <li class="squad-change-row squad-work-history-row">
        <header>
          <div>
            <strong>${escapeHtml(entry.title || "Player work updated")}</strong>
            <p class="squad-work-history-meta">
              <span>${escapeHtml(entry.module || "Player")} · ${escapeHtml(entry.actor || "Football Science")}</span>
              <time datetime="${escapeHtml(entry.createdAt)}">${escapeHtml(formatHistoryTime(entry.createdAt))}</time>
            </p>
          </div>
          <em>${escapeHtml(entry.typeLabel || "update")}</em>
        </header>
        ${entry.summary ? `<p class="squad-work-history-summary">${escapeHtml(entry.summary)}</p>` : ""}
        ${entry.details.length ? `<dl class="squad-change-diff">
          ${entry.details.slice(0, 8).map((detail) => `
            <div>
              <dt>${escapeHtml(detail.label)}</dt>
              <dd>${escapeHtml(detail.value)}</dd>
            </div>`).join("")}
        </dl>` : ""}
      </li>`).join("");
  };

  const renderHistoryPanel = (player) => {
    const playerEntries = createSquadPlayerHistoryTimeline({
      player,
      profileChanges: getPlayerProfileChangeLog(player.id),
      medicalRecords: getMedicalPlayerRecords(player.id, { includeArchived: true }),
      medicalPlans: getMedicalPlayerInjuryPlans(player.id, { includeArchived: true }),
      getMedicalRecordStatus,
      getMedicalRtpPhaseOption,
      formatMedicalDateLabel,
      resolveActorLabel: resolvePlayerWorkActorLabel,
    });
    return `
    <article class="squad-profile-section squad-profile-information squad-change-history">
      <h2 class="squad-profile-information-title">Player Work History</h2>
      <div class="squad-change-history-grid squad-change-history-grid-single">
        ${playerEntries.length
          ? `<ol class="squad-change-list" role="list" aria-label="History for ${escapeHtml(player.name)}">
            ${renderHistoryRows(playerEntries)}
          </ol>`
          : renderHistoryRows()}
      </div>
    </article>`;
  };

  const renderTabs = () => `
    <nav class="squad-profile-tabs" aria-label="Player profile sections">
      ${playerProfileTabOptions
        .map(
          (tab) => `
<button
type="button"
class="${tab.key === getActiveTab() ? "is-active" : ""}"
${tab.key === getActiveTab() ? 'aria-current="true"' : ""}
data-player-profile-tab="${escapeHtml(tab.key)}"
>
${profileTabIcons[tab.key] ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${profileTabIcons[tab.key]}</svg>` : ""}
${escapeHtml(tab.label)}
</button>
`
        )
        .join("")}
    </nav>
  `;

  const getDraftValue = (draft = {}, key = "") => String(draft?.[key] ?? "").trim();

  const renderNewPlayerCard = (draft = {}) => {
    const canEdit = canEditPlayerProfiles();
    const draftPrimaryRole = getDraftValue(draft, "primaryRole") || "CB";
    const draftRosterType = getDraftValue(draft, "rosterType") || "squad";
    const showTemporaryFields = draftRosterType !== "squad";
    return `
    <article class="squad-add-player-card">
      <header class="squad-section-head">
        <div>
          <p>Squad Setup</p>
          <h2>Add Player</h2>
        </div>
      </header>
      <form
        id="playerProfileNewPlayerForm"
        class="squad-profile-form"
        data-player-profile-new-roster-type="${escapeHtml(draftRosterType)}"
      >
        <div class="squad-form-grid">
          <label>
            <span>Name</span>
            <input name="name" value="${escapeHtml(getDraftValue(draft, "name"))}" placeholder="Player name" ${canEdit ? "required" : "disabled"} />
          </label>
          <label>
            <span>Number</span>
            <input name="number" value="${escapeHtml(getDraftValue(draft, "number"))}" placeholder="#" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Birth date</span>
            <input name="birthDate" type="date" value="${escapeHtml(getDraftValue(draft, "birthDate"))}" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Position</span>
            <input name="position" value="${escapeHtml(getDraftValue(draft, "position"))}" placeholder="Defender" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Primary role</span>
            <select name="primaryRole" ${canEdit ? "" : "disabled"}>
              ${renderRoleOptions(draftPrimaryRole)}
            </select>
          </label>
          <label>
            <span>Roster type</span>
            <select name="rosterType" ${canEdit ? "" : "disabled"}>
              ${renderOptionSet(playerProfileRosterTypeOptions, draftRosterType)}
            </select>
          </label>
        </div>
        <fieldset
          class="squad-new-player-temporary-fields"
          data-player-profile-new-temporary-fields
          ${showTemporaryFields ? "" : "hidden"}
        >
          <legend>Training guest details</legend>
          <label>
            <span>Temporary group</span>
            <input name="temporaryGroup" value="${escapeHtml(getDraftValue(draft, "temporaryGroup"))}" placeholder="Academy Training Group" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Temporary from</span>
            <input name="temporaryFrom" type="date" value="${escapeHtml(getDraftValue(draft, "temporaryFrom"))}" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Temporary to</span>
            <input name="temporaryTo" type="date" value="${escapeHtml(getDraftValue(draft, "temporaryTo"))}" ${canEdit ? "" : "disabled"} />
          </label>
        </fieldset>
        <button type="submit" ${canEdit ? "" : "disabled"}>Add player</button>
      </form>
    </article>
  `;
  };

  const renderNewPlayerModal = (draft = {}) => {
    if (!isNewPlayerModalOpen()) {
      return "";
    }
    return `
    <div class="squad-profile-modal-overlay" data-player-profile-new-modal-overlay>
      <div
        class="squad-profile-modal squad-new-player-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add player"
        tabindex="-1"
      >
        <button
          type="button"
          class="squad-profile-modal-close"
          data-player-profile-new-modal-close
          aria-label="Close add player"
        >
          &times;
        </button>
        <div class="squad-profile-modal-body">${renderNewPlayerCard(draft)}</div>
      </div>
    </div>
  `;
  };

  return {
    renderRoleOptions,
    renderSecondaryRoleOptions,
    renderSecondaryRoleChoices,
    renderOptionSet,
    renderMedicalPanel,
    renderFuturePanel,
    renderChangeLogRows: renderHistoryRows,
    renderHistoryRows,
    renderHistoryPanel,
    renderTabs,
    renderNewPlayerCard,
    renderNewPlayerModal,
  };
}
