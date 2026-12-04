import { renderSquadAvailabilityTrigger } from "./squad-availability-period-controls.mjs";
import { coachLabel, statusTone } from "../idp/idp-status-presentation.mjs";
import { getIdpAttentionLink } from "../idp/idp-player-route.mjs";

const limitedStatusKeys = new Set(["injured", "managed", "rehab", "unavailable"]);

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

function getExpectedReturnLabel(statusKey, medicalSnapshot) {
  return statusKey === "injured" ? String(medicalSnapshot?.returnLabel || "").trim() : "";
}

export function createSquadRosterRenderer({
  escapeHtml = defaultEscapeHtml,
  getAllTemporaryPlayerProfiles,
  getPlayerProfileDisplayAgeValue,
  getPlayerProfileEffectiveStatusFromSnapshot,
  getPlayerProfileIdpFollowUpLabel,
  getPlayerProfileMedicalSnapshot,
  getPlayerProfileOption,
  getPlayerProfileRosterLabel,
  getPlayerProfileRosterTypeOption,
  getPlayerProfileTemporaryWindowLabel,
  getSelectedPlayerId,
  getTemporarySectionCollapsed = () => true,
  isTemporaryPlayerProfile,
  playerProfileCountsInSquad,
  playerProfileIdpStatusOptions = [],
  playerProfileStatusOptions = [],
  renderPlayerProfileAvatar,
} = {}) {
  const renderStatusChip = (statusKey, medicalSnapshot = null) => {
    const option = getPlayerProfileOption(playerProfileStatusOptions, statusKey, playerProfileStatusOptions[0]);
    const returnLabel = getExpectedReturnLabel(statusKey, medicalSnapshot);
    const statusPill = `<span class="squad-status-pill is-${escapeHtml(option.tone)}">${escapeHtml(option.label)}</span>`;
    if (!returnLabel) {
      return statusPill;
    }
    return `
    <span class="squad-status-stack" title="${escapeHtml(`${option.label} - ${returnLabel}`)}">
      ${statusPill}
      <small class="squad-return-date">${escapeHtml(returnLabel)}</small>
    </span>
  `;
  };

  const renderRoleStack = (player) => {
    const roles = [player.primaryRole, ...player.secondaryRoles].filter(Boolean);
    return `
    <div class="squad-role-stack">
      ${roles.slice(0, 4).map((role, index) => `<span class="${index === 0 ? "is-primary" : ""}">${escapeHtml(role)}</span>`).join("")}
    </div>
  `;
  };

  const renderRosterMeta = (player) => {
    if (!isTemporaryPlayerProfile(player)) {
      return "";
    }
    const rosterLabel =
      String(
        getPlayerProfileRosterLabel(player) ||
          getPlayerProfileRosterTypeOption(player.rosterType).label ||
          getPlayerProfileRosterTypeOption(player.rosterType).shortLabel ||
          "Temporary",
      ).trim() ||
      "Temporary";
    const windowLabel = getPlayerProfileTemporaryWindowLabel(player);
    return `
    <small class="squad-player-temporary-meta">
      ${escapeHtml(rosterLabel)}
      ${windowLabel ? ` / ${escapeHtml(windowLabel)}` : ""}
    </small>
  `;
  };

  const renderRoleCell = (player) => `<div class="squad-role-cell">${renderRoleStack(player)}</div>`;

  const renderAgeCell = (player) => {
    const age = getPlayerProfileDisplayAgeValue(player);
    return `<span class="squad-age-cell">${escapeHtml(age || "-")}</span>`;
  };

  const renderIdpCell = (player, overallStatus) => {
    if (overallStatus) {
      const label = escapeHtml(coachLabel(overallStatus));
      const badgeClass = `squad-idp-work-status is-${statusTone(overallStatus)}`;
      const link = getIdpAttentionLink(player.id, overallStatus);
      const badge = link
        ? `<a class="${badgeClass}" data-squad-idp-link href="${escapeHtml(link.href)}"
            aria-label="${label} for ${escapeHtml(player.name)}. ${escapeHtml(link.label)}." title="${escapeHtml(link.label)}">
            ${label}
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 4 4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </a>`
        : `<span class="${badgeClass}">${label}</span>`;
      return `<div class="squad-idp-cell" data-squad-idp-status="${escapeHtml(overallStatus)}">${badge}</div>`;
    }
    const statusOption = getPlayerProfileOption(playerProfileIdpStatusOptions, player.idp?.status || "none", playerProfileIdpStatusOptions[0]);
    const detail = getPlayerProfileIdpFollowUpLabel(player, statusOption);
    return `
    <div class="squad-idp-cell" data-squad-idp-status="">
      <span class="squad-option-pill is-idp-${escapeHtml(statusOption.key)}">${escapeHtml(statusOption.label)}</span>
      ${detail ? `<small>${escapeHtml(detail)}</small>` : ""}
    </div>
  `;
  };

  const getAvailabilityTone = (average) => {
    if (average === null) return "empty";
    if (average >= 85) return "high";
    if (average >= 65) return "medium";
    return "low";
  };

  const renderAvailabilityCell = (item = {}, emptyLabel = "No training data", options = {}) => {
    const count = Number(item?.count);
    const cleanCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
    const number = String(item?.average ?? "").trim() === "" ? NaN : Number(item.average);
    const average = cleanCount && Number.isFinite(number)
      ? Math.max(0, Math.min(100, Math.round(number)))
      : null;
    const value = average === null ? "-" : `${average}%`;
    const tone = getAvailabilityTone(average);
    const countLabel = average === null ? emptyLabel : `${cleanCount} training${cleanCount === 1 ? "" : "s"}`;
    const title = average === null ? emptyLabel : `${value} - ${countLabel}`;
    return `
    <div class="squad-availability-cell is-${escapeHtml(tone)}" title="${escapeHtml(title)}"${options.pending ? ' aria-busy="true"' : ""}>
      <strong>${escapeHtml(value)}</strong>
      ${average === null ? "" : `<span class="squad-availability-track" aria-hidden="true"><i style="width:${average}%"></i></span>`}
      <small>${escapeHtml(countLabel)}</small>
    </div>
  `;
  };

  const getRosterMedicalSnapshot = (player, options) => {
    const indexedMedicalSnapshot = options.medicalSnapshotsByPlayerId?.get(player.id);
    const availabilityStartDateValue = String(player.temporaryFrom || player.createdAt || "").slice(0, 10);
    return indexedMedicalSnapshot || getPlayerProfileMedicalSnapshot(player.id, undefined, {
      medicalStateReady: options.medicalStateReady === true,
      includeTrainingAvailability: options.includeTrainingAvailability !== false,
      ...(options.availabilityRange ? { availabilityRange: options.availabilityRange } : {}),
      ...(availabilityStartDateValue ? { availabilityStartDateValue } : {}),
      snapshotContext: options.medicalSnapshotContext,
    });
  };

  const renderPlayerRow = (player, options = {}) => {
    const medicalSnapshot = getRosterMedicalSnapshot(player, options);
    const effectiveStatus = getPlayerProfileEffectiveStatusFromSnapshot(player, medicalSnapshot);
    const isSelected = player.id === getSelectedPlayerId();
    const trainingAvailability = medicalSnapshot?.trainingAvailability;
    const availability = options.availabilityRange ? trainingAvailability?.range : trainingAvailability?.season;
    const availabilityPending = options.includeTrainingAvailability === false;
    return `
    <tr
      class="squad-player-row${isSelected ? " is-selected" : ""}${isTemporaryPlayerProfile(player) ? " is-temporary" : ""}"
      data-player-profile-select="${escapeHtml(player.id)}"
      tabindex="0"
    >
      <td class="squad-table-player" data-label="Player">
        <div class="squad-player-cell">
          ${renderPlayerProfileAvatar(player, "squad-player-avatar")}
          <div>
            <strong>${escapeHtml(player.name)}</strong>
            <small>${escapeHtml([player.number ? `#${player.number}` : "", player.position || "Position not set"].filter(Boolean).join(" - "))}</small>
            ${renderRosterMeta(player)}
          </div>
        </div>
      </td>
      <td class="squad-table-age" data-label="Age">${renderAgeCell(player)}</td>
      <td class="squad-table-roles" data-label="Roles">${renderRoleCell(player)}</td>
      <td class="squad-table-status" data-label="Status">${renderStatusChip(effectiveStatus, medicalSnapshot)}</td>
      <td class="squad-table-idp" data-label="IDP">${renderIdpCell(player, options.idpStatuses?.get(player.id))}</td>
      <td class="squad-table-availability" data-label="Availability">
        ${renderAvailabilityCell(availability, availabilityPending ? "Loading availability" : "No training data", { pending: availabilityPending })}
      </td>
    </tr>
  `;
  };

  const renderPlayerTable = (players = [], emptyText = "No players found. Adjust search or role group filter.", options = {}) => {
    const periodTrigger = options.showAvailabilityPicker
      ? renderSquadAvailabilityTrigger(options.availabilityRange, escapeHtml)
      : "";
    return `
    <div class="squad-table-wrap">
      <table class="squad-table${periodTrigger ? " has-availability-picker" : ""}">
        <thead>
          <tr>
            <th>Player</th>
            <th>Age</th>
            <th>Roles</th>
            <th>Status</th>
            <th>IDP</th>
            ${periodTrigger ? `
              <th class="squad-availability-heading-cell" scope="col" aria-label="Availability">
                <div class="squad-availability-heading"><span>Availability</span>${periodTrigger}</div>
              </th>` : '<th scope="col">Availability</th>'}
          </tr>
        </thead>
        <tbody>
          ${
            players.length
              ? players.map((player) => renderPlayerRow(player, options)).join("")
              : `<tr class="squad-empty-table-row"><td colspan="6"><div class="squad-empty-row">${escapeHtml(emptyText)}</div></td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
  };

  const renderRosterSection = (section = {}, options = {}) => {
    const players = Array.isArray(section.players) ? section.players : [];
    const key = section.key || "squad";
    const isCollapsed = Boolean(section.collapsed);
    const toggleLabel = isCollapsed ? `Show ${players.length}` : "Hide";
    return `
    <section class="squad-roster-section is-${escapeHtml(key)}${isCollapsed ? " is-collapsed" : ""}" data-squad-roster-section="${escapeHtml(key)}">
      ${section.title ? `
        <header class="squad-roster-section-head">
          <div>
            <h2>${escapeHtml(section.title)}</h2>
            <span>${escapeHtml(section.subtitle)}</span>
          </div>
          ${isCollapsed && section.showAvailabilityPicker ? renderSquadAvailabilityTrigger(options.availabilityRange, escapeHtml) : ""}
          ${
            section.collapsible
              ? `<button type="button" class="squad-roster-pill is-temporary squad-roster-section-toggle" style="margin-left:auto;border:0;cursor:pointer;" data-squad-temporary-toggle aria-expanded="${isCollapsed ? "false" : "true"}">${escapeHtml(toggleLabel)}</button>`
              : ""
          }
        </header>
      ` : ""}
      ${isCollapsed ? "" : renderPlayerTable(players, section.emptyText, {
        ...options,
        showAvailabilityPicker: section.showAvailabilityPicker,
      })}
    </section>
  `;
  };

  const renderRosterSections = (visiblePlayers = [], summaries = {}) => {
    const renderOptions = {
      availabilityRange: summaries.availabilityRange,
      medicalStateReady: summaries.medicalStateReady === true,
      includeTrainingAvailability: summaries.includeTrainingAvailability !== false,
      medicalSnapshotContext: summaries.medicalSnapshotContext,
      medicalSnapshotsByPlayerId: summaries.medicalSnapshotsByPlayerId,
      idpStatuses: summaries.idpStatuses,
    };
    let matchedPlayers = visiblePlayers;
    const { statusFilter } = summaries;
    if (statusFilter === "limited" || statusFilter === "return-date") {
      const matchedSnapshots = new Map();
      matchedPlayers = visiblePlayers.filter((player) => {
        const snapshot = getRosterMedicalSnapshot(player, renderOptions);
        const statusKey = getPlayerProfileEffectiveStatusFromSnapshot(player, snapshot);
        const matches = statusFilter === "limited"
          ? limitedStatusKeys.has(statusKey)
          : Boolean(getExpectedReturnLabel(statusKey, snapshot));
        if (matches) matchedSnapshots.set(player.id, snapshot);
        return matches;
      });
      renderOptions.medicalSnapshotsByPlayerId = matchedSnapshots;
    }
    const squadPlayers = matchedPlayers.filter(playerProfileCountsInSquad);
    const matchedPlayerIds = new Set(matchedPlayers.map((player) => player.id));
    const temporaryPlayers = getAllTemporaryPlayerProfiles().filter((player) => matchedPlayerIds.has(player.id));
    if (!squadPlayers.length && !temporaryPlayers.length) {
      return renderRosterSection({
        key: "empty",
        showAvailabilityPicker: true,
        players: [],
        emptyText: "No players found. Adjust the search or filters.",
      }, renderOptions);
    }
    return [
      squadPlayers.length
        ? renderRosterSection({
            key: "squad",
            showAvailabilityPicker: true,
            players: squadPlayers,
          }, renderOptions)
        : "",
      temporaryPlayers.length
        ? renderRosterSection({
            key: "temporary",
            showAvailabilityPicker: !squadPlayers.length,
            title: "Training guests",
            subtitle: `${temporaryPlayers.length} not counted in squad total`,
            players: temporaryPlayers,
            collapsible: true,
            collapsed: getTemporarySectionCollapsed(),
          }, renderOptions)
        : "",
    ].join("");
  };

  return {
    renderStatusChip,
    renderRoleStack,
    renderRosterMeta,
    renderRoleCell,
    renderAgeCell,
    renderIdpCell,
    renderAvailabilityCell,
    renderPlayerRow,
    renderPlayerTable,
    renderRosterSection,
    renderRosterSections,
  };
}
