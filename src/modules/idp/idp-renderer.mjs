import { coachLabel, statusTone } from "./idp-status-presentation.mjs";
import { renderGameModelField } from "./game-model/action-renderer.mjs";
import {
  idpDevelopmentCategories,
  idpFocusStatuses,
  idpGoalCadences,
  idpGoalMetricTypes,
  idpGoalRoles,
  idpGoalStatuses,
} from "./constants/idp-options.mjs";
import {
  renderClipBankOrganizer,
  renderIdpClipPreviewOverlay,
} from "./idp-clip-bank-renderer.mjs";
import { renderIdpPlayerBoardPage } from "./idp-player-board-renderer.mjs";
import { activeFocusStatuses, activeProfileFocuses, focusLevel, focusLevels, selectIdpFocus } from "./domain/idp-focus-selection.mjs";
import { renderFocusSelect, renderFocusLevelSelect } from "./idp-focus-controls.mjs";
import { renderObservationForm } from "./idp-observation-form.mjs";
import { renderPlayerBio, renderConversationForm } from "./idp-player-bio.mjs";
import { renderMeetingForm } from "./idp-profile-meeting.mjs";
import { isPitchRole, positionRatingDialog } from "./idp-position-ratings.mjs";
import { renderEmptyDevelopmentSlot } from "./idp-development-slot.mjs";
import { formatGoalDate, formatGoalValue, renderCoachCheckins, renderGoalProgress } from "./idp-goal-progress.mjs";
import { renderGoalLogging } from "./idp-goal-logging.mjs";
import { linkedFocusItems, renderFocusOverview, mainProfileFocus } from "./idp-focus-overview.mjs";
import { canSharePlayerDevelopment, renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import { renderStaffPlayerFeedbackButton } from "./idp-staff-player-feedback.mjs";
import { formatPlayerReceiptTime } from "./idp-player-share-status.mjs";
import { historyFeedbackRows } from "./idp-history-feedback.mjs";
import { renderReviewForm, reviewContext, reviewHistoryRows, reviewMilestones } from "./idp-review.mjs";

const goalCategories = idpDevelopmentCategories.filter((category) => category !== "Leadership");

const defaultUiState = Object.freeze({
  selectedPlayerId: "",
  statusFilter: "All",
  ownerFilter: "All",
  openFilterMenu: "",
  searchQuery: "",
  profileView: "development",
  clipBankSearchQuery: "",
  actionMode: "",
  editGoalId: "",
  message: "",
  error: "",
  loading: false,
  selectedClipBankIds: [],
  idpPlayerBoardOpen: false,
  idpPlayerBoardPreviewOpen: false,
  idpPlayerBoardSelectedElementIds: [],
  idpPlayerBoardClipboard: [],
});

const profileWorkflowPreviewLimit = 5;

function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function optionList(options = [], selected = "", labelFormatter = (option) => option) {
  return options.map((option) => `<option value="${escapeHtml(option)}" ${option === selected ? "selected" : ""}>${escapeHtml(labelFormatter(option))}</option>`).join("");
}

function normalizeText(value = "", fallback = "") {
  return String(value || fallback).trim();
}

const staffDirectoryRoles = new Set(["admin", "club-admin", "team-admin", "coach", "analyst", "performance"]);
const idpCoachRole = "coach";

function normalizeUserRole(user = {}) {
  const rawRole = Array.isArray(user.roles) ? user.roles.find(Boolean) : user.role || user.platformRole || user.staffRole;
  return normalizeText(rawRole, "").toLowerCase();
}

function getUserId(user = {}) {
  return normalizeText(user.id || user.userId || user.user_id || user.email, "");
}

function defaultFormatUserName(user = {}) {
  return normalizeText(
    user.name
      || user.displayName
      || user.fullName
      || [user.firstName || user.first_name, user.lastName || user.last_name].filter(Boolean).join(" ")
      || user.email,
    "Staff"
  );
}

function getDirectoryUsers(options = {}) {
  const users = Array.isArray(options.users) ? options.users : [];
  const currentUser = options.currentUser ? [options.currentUser] : [];
  const unique = new Map();
  for (const user of [...users, ...currentUser]) {
    const id = getUserId(user);
    if (!id || unique.has(id)) continue;
    const role = normalizeUserRole(user);
    if (String(user.status || "active").toLowerCase() === "archived") continue;
    unique.set(id, { ...user, id, role });
  }
  return [...unique.values()].sort((a, b) => defaultFormatUserName(a).localeCompare(defaultFormatUserName(b)));
}

function getStaffUsers(options = {}) {
  return getDirectoryUsers(options).filter((user) => staffDirectoryRoles.has(normalizeUserRole(user)));
}

function getIdpCoachUsers(options = {}) {
  return getStaffUsers(options).filter((user) => normalizeUserRole(user) === idpCoachRole);
}

function resolveStaffName(id, options) {
  const user = getDirectoryUsers(options).find((entry) => getUserId(entry) === id);
  if (!user) return "";
  const formatter = typeof options.formatUserName === "function" ? options.formatUserName : defaultFormatUserName;
  const label = normalizeText(formatter(user), defaultFormatUserName(user));
  return label === id && isLikelyTechnicalId(id) ? "" : label;
}

function formatStaffName(ownerId = "", options = {}) {
  const id = normalizeText(ownerId, "");
  return id ? resolveStaffName(id, options) || "—" : "Unassigned";
}

function isLikelyTechnicalId(value = "") {
  return /^[0-9a-f-]{24,}$/i.test(String(value || ""));
}

function timelineActorLabel(milestone = {}, options = {}) {
  const actorId = normalizeText(milestone.createdBy || milestone.created_by, "");
  if (!actorId) return "Actor not captured";
  return resolveStaffName(actorId, options) || (isLikelyTechnicalId(actorId) ? "Staff member" : actorId);
}

function timelineSourceLabel(value = "") {
  const source = normalizeText(value, "");
  if (!source || source === "idp") return "";
  return coachLabel(source.replace(/[-_]/g, " "));
}

function primaryOwnerId(profile = {}, focus = {}) {
  return normalizeText(profile.ownerId || focus.ownerId, "");
}

function playerSquadNumber(profile = {}, fallback = "") {
  return normalizeText(profile.squadNumber || profile.squad_number || profile.number || profile.shirtNumber || profile.shirt_number, fallback);
}

function staffSelectOptions(options = {}, selectedOwnerId = "") {
  const staff = getIdpCoachUsers(options);
  const selected = normalizeText(selectedOwnerId, "");
  const selectedMissing = selected && !staff.some((user) => getUserId(user) === selected);
  return [
    `<option value="" ${selected ? "" : "selected"}>Unassigned</option>`,
    selectedMissing ? `<option value="" selected>Choose IDP coach</option>` : "",
    ...staff.map((user) => {
      const id = getUserId(user);
      const label = formatStaffName(id, options);
      return `<option value="${escapeHtml(id)}" ${id === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }),
  ].join("");
}

function ownerFilterItems(options = {}) {
  const coachUsers = getIdpCoachUsers(options);
  return [
    { value: "All", label: "All IDP Coaches", meta: "Whole squad" },
    { value: "__unassigned", label: "Unassigned", meta: "No IDP coach" },
    ...coachUsers.map((user) => {
      const id = getUserId(user);
      return { value: id, label: formatStaffName(id, options), meta: "Coach" };
    }),
  ];
}

function renderFilterDropdown({
  filter = "",
  selected = "All",
  items = [],
  openFilterMenu = "",
  ariaLabel = "",
} = {}) {
  const selectedItem = items.find((item) => item.value === selected) || items[0] || { value: "All", label: "All", meta: "" };
  const isOpen = openFilterMenu === filter;
  return `
    <div class="idp-control-select idp-filter-dropdown ${isOpen ? "is-open" : ""}" data-idp-filter-shell="${escapeHtml(filter)}">
      <button type="button" class="idp-filter-button" data-idp-filter="${escapeHtml(filter)}" data-idp-filter-toggle="${escapeHtml(filter)}" aria-haspopup="listbox" aria-expanded="${isOpen ? "true" : "false"}" aria-label="${escapeHtml(ariaLabel)}">
        <strong>${escapeHtml(selectedItem.label)}</strong>
        <i aria-hidden="true"></i>
      </button>
      ${isOpen ? `
        <div class="idp-filter-menu" role="listbox" aria-label="${escapeHtml(ariaLabel || label)}">
          ${items.map((item) => `
            <button type="button" class="idp-filter-option ${item.value === selectedItem.value ? "is-selected" : ""}" data-idp-filter-option="${escapeHtml(filter)}" data-idp-filter-value="${escapeHtml(item.value)}" role="option" aria-selected="${item.value === selectedItem.value ? "true" : "false"}">
              <span>${escapeHtml(item.label)}</span>
              ${item.meta ? `<small>${escapeHtml(item.meta)}</small>` : ""}
            </button>
          `).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function initialsFromName(value = "", fallback = "IDP") {
  const parts = normalizeText(value, fallback).split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback.slice(0, 3).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

function renderPlayerStatusBadge(status, playerName, { inProfile = false } = {}) {
  const label = escapeHtml(coachLabel(status));
  const classes = `idp-status-pill${inProfile ? " idp-profile-header-status" : ""} is-${statusTone(status)}`;
  if (status !== "New Clips To Review") return `<span class="${classes}">${label}</span>`;
  const profileView = inProfile ? ' data-idp-profile-view="clip-bank"' : "";
  return `<button type="button" class="${classes}" data-idp-clip-status${profileView}
    aria-label="${label} for ${escapeHtml(playerName)}. Open Clip Bank." title="Open Clip Bank">${label}</button>`;
}

function isInactiveIdpProfile(profile = {}) {
  return normalizeText(profile.status, "").toLowerCase() === "none";
}

function activeFocus(detail = {}, selectedId = "") {
  if (isInactiveIdpProfile(detail.profile || {})) return null;
  return selectIdpFocus(detail, selectedId);
}

function getTeamName(options = {}) {
  return normalizeText(
    options.teamName
      || options.team?.name
      || options.currentUser?.teamName
      || options.currentUser?.team
      || options.currentUser?.clubName
      || options.currentUser?.club,
    "North Carolina Courage"
  );
}

function getTeamLogoUrl(options = {}) {
  return normalizeText(
    options.teamLogoUrl
      || options.team?.logoUrl
      || options.team?.logo_url
      || options.team?.logo
      || options.team?.badgeUrl
      || options.team?.crestUrl
      || options.currentUser?.teamLogoUrl
      || options.currentUser?.team_logo_url
      || options.currentUser?.teamLogo,
    ""
  );
}

function renderTeamMark(options = {}) {
  const teamName = getTeamName(options);
  const logoUrl = getTeamLogoUrl(options);
  const shortName = normalizeText(options.team?.shortName || options.team?.short_name || options.currentUser?.teamShortName, "");
  return `
    <span class="idp-team-mark workspace-top-card__mark${logoUrl ? " has-logo" : " is-initials"}" data-workspace-club-mark aria-label="${escapeHtml(`${teamName} logo`)}">
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="">` : ""}
      <strong${logoUrl ? " hidden" : ""}>${escapeHtml((shortName && shortName.length <= 4 ? shortName : initialsFromName(teamName, "NCC")).toUpperCase())}</strong>
    </span>
  `;
}

function getPlayerPhotoUrl(profile = {}) {
  return normalizeText(
    profile.photoUrl
      || profile.photo_url
      || profile.imageUrl
      || profile.image_url
      || profile.profileImageUrl
      || profile.profile_image_url,
    ""
  );
}

function renderPlayerHeaderMark(profile = {}) {
  const playerName = normalizeText(profile.playerName || profile.name, "Player");
  const photoUrl = getPlayerPhotoUrl(profile);
  const initials = initialsFromName(playerName, "P");
  return `
    <span class="idp-team-mark idp-player-profile-mark${photoUrl ? " has-photo" : " is-initials"}" aria-label="${escapeHtml(`${playerName} profile image`)}">
      ${photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" onerror="this.hidden=true;this.closest('.idp-player-profile-mark')?.classList.remove('has-photo');this.closest('.idp-player-profile-mark')?.classList.add('is-initials');">`
        : ""}
      <strong class="idp-player-profile-mark-initials">${escapeHtml(initials)}</strong>
    </span>
  `;
}

function renderOverviewPlayerAvatar(profile = {}) {
  const playerName = normalizeText(profile.playerName || profile.name, "Player");
  const photoUrl = getPlayerPhotoUrl(profile);
  const initials = initialsFromName(playerName, "P");
  return `
    <span class="idp-player-avatar${photoUrl ? " has-photo" : " is-initials"}" aria-label="${escapeHtml(`${playerName} profile image`)}">
      ${photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" onerror="this.hidden=true;this.closest('.idp-player-avatar')?.classList.remove('has-photo');this.closest('.idp-player-avatar')?.classList.add('is-initials');">`
        : ""}
      <strong>${escapeHtml(initials)}</strong>
    </span>
  `;
}

function profilePositionLabel(profile = {}) {
  const position = normalizeText(profile.position);
  const role = normalizeText(profile.role);
  if (!position || !role) return position || role || "Squad";
  const positionKey = position.toLowerCase();
  const roleKey = role.toLowerCase();
  if (positionKey === roleKey || (positionKey === "goalkeeper" && roleKey === "gk")) return position;
  return `${position} / ${role}`;
}

function renderWorkspaceHeader(state = {}, canEdit = false, options = {}) {
  const ui = { ...defaultUiState, ...(state.ui || {}) };
  const hasSelectedPlayer = Boolean(ui.selectedPlayerId);
  const detail = state.playerDetail || {};
  const profile = detail.profile || {};
  const focus = activeFocus(detail, state.ui?.selectedFocusId);
  if (hasSelectedPlayer && profile.playerId === ui.selectedPlayerId) {
    const idpInactive = isInactiveIdpProfile(profile);
    const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
    const ownerId = primaryOwnerId(profile, focus || {});
    const playerSummary = state.dashboardPlayers?.find((entry) => entry.profile?.playerId === profile.playerId);
    const status = idpInactive ? "No Active IDP"
      : playerSummary?.overallStatus || activeFocus(detail)?.status || "No Active Focus";
    const position = profilePositionLabel(profile);
    const ownerLabel = formatStaffName(ownerId, options);
    const headerActions = [
      renderCoachAssist(detail, profile, focus, idpInactive, canEdit),
      renderStageQuickActions(canEdit, focusId, idpInactive),
    ].filter(Boolean).join("");
    return `
      <header class="idp-header is-player-context workspace-top-card">
        <div class="idp-title-lockup workspace-top-card__identity">
          ${renderPlayerHeaderMark(profile)}
          <div class="workspace-top-card__copy">
            <div class="idp-profile-header-name">
              <h1 class="workspace-top-card__title">${escapeHtml(profile.playerName || "Player")}</h1>
              ${renderPlayerStatusBadge(status, profile.playerName || "Player", { inProfile: true })}
            </div>
            <div class="idp-profile-header-meta">
              <span>${escapeHtml(position)}</span>
              <span class="idp-profile-header-coach"><small>IDP Coach</small> <strong>${escapeHtml(ownerLabel)}</strong></span>
            </div>
          </div>
        </div>
        ${headerActions ? `<div class="idp-stage-toolbar workspace-top-card__actions">${headerActions}</div>` : ""}
      </header>
    `;
  }
  const teamName = getTeamName(options);
  return `
    <header class="idp-header workspace-top-card">
      <div class="idp-title-lockup workspace-top-card__identity">
        ${renderTeamMark(options)}
        <div class="workspace-top-card__copy">
          <h1 class="workspace-top-card__title">Player Development</h1>
          <span class="workspace-top-card__club">${escapeHtml(teamName)}</span>
        </div>
      </div>
    </header>
  `;
}

function filterDashboardRows(state = {}, options = {}) {
  const { selectedPlayerId, statusFilter, ownerFilter, searchQuery } = { ...defaultUiState, ...(state.ui || {}) };
  const query = String(searchQuery || "").trim().toLowerCase();
  const rows = (state.dashboardPlayers || []).filter((entry) => {
    const focus = entry.focus || {};
    const profile = entry.profile || {};
    const ownerId = primaryOwnerId(profile, focus);
    const ownerLabel = formatStaffName(ownerId, options);
    const haystack = [profile.playerName, playerSquadNumber(profile), focus.title, focus.category, ownerId, ownerLabel, entry.nextAction, entry.overallStatus, coachLabel(entry.nextAction), coachLabel(entry.overallStatus)].join(" ").toLowerCase();
    if (query && !haystack.includes(query)) return false;
    if (statusFilter !== "All" && entry.overallStatus !== statusFilter) return false;
    if (ownerFilter === "__unassigned" && ownerId) return false;
    if (ownerFilter !== "All" && ownerFilter !== "__unassigned" && ownerId !== ownerFilter) return false;
    return true;
  });
  return { rows, selectedPlayerId };
}

function formatDate(value = "", fallback = "-") {
  const text = normalizeText(value, "");
  return text || fallback;
}

function formatShortDate(value = "", fallback = "-") {
  const text = normalizeText(value, "");
  if (!text) return fallback;
  const [, month = "", day = ""] = text.match(/^\d{4}-(\d{2})-(\d{2})/) || [];
  return month && day ? `${day}/${month}` : text;
}

const observationDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", timeZone: "UTC",
});

function renderObservationDate(value = "") {
  const original = normalizeText(value, "");
  const calendarDate = original.slice(0, 10);
  const date = new Date(`${calendarDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== calendarDate) {
    return `<time>${escapeHtml(original || "--")}</time>`;
  }
  return `<time datetime="${calendarDate}">${observationDateFormatter.format(date)}</time>`;
}

function daysUntil(value = "") {
  const text = normalizeText(value, "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const target = new Date(`${text}T00:00:00Z`);
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}

function upcomingReviewLabel(remaining) {
  if (remaining === null || remaining > 7) return "";
  if (remaining < 0) return "Review overdue";
  if (remaining === 0) return "Review today";
  if (remaining === 1) return "Review tomorrow";
  return `Review in ${remaining} days`;
}

function overviewStatusFilters(selected = "All") {
  const filters = [
    ["All", "All"],
    ["Needs Evidence", "Attention"],
    ["Review Due", "Review"],
    ["No Active IDP", "Paused"],
    ["New Clips To Review", "Clips"],
  ];
  return filters.map(([value, label]) => `
    <button type="button" class="${value === selected ? "is-active" : ""}" data-idp-status-filter="${escapeHtml(value)}">
      ${escapeHtml(label)}
    </button>
  `).join("");
}

function buildOverviewInsights(state = {}, options = {}) {
  const players = state.dashboardPlayers || [];
  const needsAttention = players.filter((entry) => statusTone(entry.overallStatus) === "warning").length;
  const reviewDue = players.filter((entry) => String(entry.overallStatus || "").toLowerCase().includes("review")).length;
  const inactive = players.filter((entry) => isInactiveIdpProfile(entry.profile || {}) || entry.overallStatus === "No Active IDP").length;
  const unassigned = players.filter((entry) => !primaryOwnerId(entry.profile || {}, entry.focus || {})).length;
  const clipQueue = players.reduce((total, entry) => total + Number(entry.newClipCount || 0), 0);
  const firstOwner = players.map((entry) => primaryOwnerId(entry.profile || {}, entry.focus || {})).find(Boolean);
  return [
    { label: "Attention", value: needsAttention, detail: reviewDue ? `${reviewDue} review loops close` : "No urgent review loops", tone: needsAttention ? "warning" : "good" },
    { label: "Unassigned", value: unassigned, detail: firstOwner ? `Lead: ${formatStaffName(firstOwner, options)}` : "No IDP Coach set", tone: unassigned ? "warning" : "neutral" },
    { label: "Paused", value: inactive, detail: "Injury or paused development plan", tone: inactive ? "info" : "neutral" },
    { label: "Clips", value: clipQueue, detail: clipQueue ? "Moments waiting for decision" : "No clips waiting", tone: clipQueue ? "info" : "good" },
  ];
}

function renderOverviewInsights(state = {}, options = {}) {
  return buildOverviewInsights(state, options).map((item) => `
    <article class="idp-overview-insight is-${escapeHtml(item.tone)}">
      <span>${escapeHtml(item.label)}</span>
      <strong>${escapeHtml(String(item.value))}</strong>
      <small>${escapeHtml(item.detail)}</small>
    </article>
  `).join("");
}

function renderOverviewRows(state = {}, dashboard = filterDashboardRows(state), options = {}) {
  const { rows, selectedPlayerId } = dashboard;
  if (!rows.length) {
    return `
      <div class="idp-empty-row">
        <strong>No players match your filters.</strong>
        <span>Clear the search or change the coach filter.</span>
      </div>
    `;
  }
  return rows.map((entry) => {
    const profile = entry.profile || {};
    const focus = entry.focus || {};
    const active = selectedPlayerId === profile.playerId;
    const playerName = profile.playerName || "Player";
    const ownerId = primaryOwnerId(profile, focus);
    const idpInactive = isInactiveIdpProfile(profile);
    const tone = statusTone(entry.overallStatus);
    return `
      <div class="idp-overview-row is-${escapeHtml(tone)}${active ? " is-active" : ""}" role="row" data-idp-player="${escapeHtml(profile.playerId)}">
        <span class="idp-overview-player" role="cell">
          <button type="button" class="idp-overview-player-button" aria-label="${escapeHtml(playerName)}">
            ${renderOverviewPlayerAvatar(profile)}
            <strong>${escapeHtml(playerName)}</strong>
          </button>
        </span>
        <span class="idp-overview-status" role="cell">
          ${renderPlayerStatusBadge(entry.overallStatus, playerName)}
        </span>
        <span class="idp-overview-focus" role="cell">
          <strong>${escapeHtml(idpInactive ? "No active IDP" : focus.title || "No active focus")}</strong>
          <em>${escapeHtml(idpInactive ? "Inactive from Squad Room" : focus.category || "Tactical")}</em>
        </span>
        <span class="idp-overview-coach" role="cell">
          <small>IDP Coach</small>
          <strong>${escapeHtml(formatStaffName(ownerId, options))}</strong>
        </span>
      </div>
    `;
  }).join("");
}

function buildSummary(state = {}) {
  const players = state.dashboardPlayers || [];
  const warningCount = players.filter((entry) => statusTone(entry.overallStatus) === "warning").length;
  const reviewCount = players.filter((entry) => String(entry.overallStatus || "").toLowerCase().includes("review")).length;
  const clipCount = players.reduce((total, entry) => total + Number(entry.newClipCount || 0), 0);
  return [
    { label: "Players", value: players.length },
    { label: "Needs attention", value: warningCount },
    { label: "Reviews", value: reviewCount },
    { label: "New clips", value: clipCount },
  ];
}

function renderSummary(state = {}) {
  return buildSummary(state).map((item) => `
    <div class="idp-summary-chip">
      <strong>${escapeHtml(String(item.value))}</strong>
      <span>${escapeHtml(item.label)}</span>
    </div>
  `).join("");
}

function renderTimeline(detail = {}) {
  const milestones = detail.milestones || [];
  if (!milestones.length) return `<div class="idp-muted">No milestones yet.</div>`;
  return milestones.slice(0, 8).map((milestone) => `
    <div class="idp-timeline-item">
      <span></span>
      <div>
        <strong>${escapeHtml(coachLabel(milestone.title || milestone.milestoneType))}</strong>
        <small>${escapeHtml(milestone.occurredOn || "")}</small>
      </div>
    </div>
  `).join("");
}

function renderClipBank(detail = {}, canEdit = false) {
  const clips = detail.clipBank || [];
  if (!clips.length) return `<div class="idp-muted">No clips waiting.</div>`;
  return clips.slice(0, 8).map((clip) => `
    <div class="idp-list-item">
      <div>
        <strong>${escapeHtml(coachLabel(clip.status))}</strong>
        <small>${escapeHtml(clip.sourceModule)} / ${escapeHtml(clip.clipInstanceId)}</small>
      </div>
      ${canEdit ? `<button type="button" data-idp-action="evidence">Log observation</button>` : ""}
    </div>
  `).join("");
}

function renderEvidence(detail = {}) {
  const evidence = detail.evidence || [];
  if (!evidence.length) return `<div class="idp-muted">No observations yet.</div>`;
  return evidence.slice(0, 8).map((item) => `
    <div class="idp-list-item">
      <div>
        <strong>${escapeHtml(coachLabel(item.evidenceType))}</strong>
        <small>${escapeHtml(item.note || item.sourceModule)}</small>
      </div>
      <time>${escapeHtml(item.createdAt ? item.createdAt.slice(0, 10) : "")}</time>
    </div>
  `).join("");
}

function latestItem(items = [], dateKey = "createdAt") {
  return [...items].filter(Boolean).sort((a, b) => String(b[dateKey] || "").localeCompare(String(a[dateKey] || "")))[0] || null;
}

function latestObservation(detail = {}, type = "") {
  const observations = detail.evidence || [];
  const matchType = normalizeText(type, "");
  const candidates = matchType ? observations.filter((item) => item.evidenceType === matchType) : observations;
  return latestItem(candidates);
}

function newestFirst(items = [], dateKeys = "createdAt") {
  const keys = [...new Set([...(Array.isArray(dateKeys) ? dateKeys : [dateKeys]), "createdAt"].filter(Boolean))];
  const itemDate = (item = {}) => keys.map((key) => item[key]).find(Boolean) || "";
  return [...(Array.isArray(items) ? items : [])]
    .filter(Boolean)
    .sort((a, b) => String(itemDate(b)).localeCompare(String(itemDate(a))));
}

function progressPulse(detail = {}, focus = null, idpInactive = false) {
  const observations = detail.evidence?.length || 0;
  const clips = detail.clipBank?.filter((clip) => !["Archived", "Hidden"].includes(clip.status))?.length || 0;
  const reviews = detail.reviews?.length || 0;
  const status = coachLabel(focus?.status || "");
  if (idpInactive) return { label: "Paused", tone: "warning", detail: "IDP inactive from Squad Room" };
  if (String(focus?.status || "").toLowerCase().includes("ready")) {
    return { label: "Ready for review", tone: "good", detail: `${observations} observations in the loop` };
  }
  if (clips > 0) return { label: "Video review needed", tone: "info", detail: `${clips} clips waiting for coach decision` };
  if (!observations) return { label: "Needs first signal", tone: "warning", detail: "Start with one match or training observation" };
  if (reviews > 0) return { label: "Review loop active", tone: "good", detail: `${reviews} review${reviews === 1 ? "" : "s"} completed` };
  if (observations >= 3) return { label: "Pattern emerging", tone: "good", detail: "Enough observations to discuss trend" };
  return { label: status || "On track", tone: "neutral", detail: `${observations} observations captured` };
}

function pulseLevel(detail = {}) {
  const score = (detail.evidence?.length || 0) * 22 + (detail.reviews?.length || 0) * 18;
  if (score >= 88) return 5;
  if (score >= 66) return 4;
  if (score >= 44) return 3;
  if (score >= 22) return 2;
  return 1;
}

function buildFocusAreaSummary(focus = null) {
  const summary = [
    focus?.description,
    focus?.focusAreas,
    focus?.focus_areas,
    focus?.focusArea,
    focus?.focus_area,
    focus?.objective,
  ].map((value) => normalizeText(value, "")).find(Boolean);
  if (!summary) return "No focus area set yet.";

  const title = normalizeText(focus?.title || focus?.primaryFocus, "");
  if (!title || !summary.toLowerCase().startsWith(title.toLowerCase())) return summary;

  const cleaned = summary.slice(title.length).replace(/^[\s,.:;-]+/, "");
  return cleaned || summary;
}

function hasSavedCurrentFocus(focus = null) {
  const id = normalizeText(focus?.id, "");
  const title = normalizeText(focus?.title, "");
  return Boolean(id && !id.startsWith("legacy-") && title && !/^create current focus$/i.test(title));
}

function buildCoachAssist(detail = {}, profile = {}, focus = null, idpInactive = false) {
  if (idpInactive) return { status: "IDP paused in Squad Room" };

  const openGoals = { label: "Open goals", profileView: "goals" };
  if (!hasSavedCurrentFocus(focus)) {
    return { status: "No focus set", action: { label: "Create focus", action: "focus" }, fallback: openGoals };
  }

  const { previous, observations } = reviewContext(detail, focus.id);
  const profileDate = !previous && detail.focuses?.length === 1 ? profile.nextReviewOn : "";
  const remaining = daysUntil(focus.reviewDate || profileDate);
  const due = remaining !== null && remaining <= 0 && activeFocusStatuses.includes(focus.status);
  const clips = detail.clipBank || [];
  const pendingClips = clips.filter((clip) => clip.status === "New").length;
  const reviewClips = { label: "Review clips", profileView: "clip-bank" };
  if (pendingClips && !due) {
    return { status: `${pendingClips} new ${pendingClips === 1 ? "clip" : "clips"}`, action: reviewClips };
  }

  if (!activeFocusStatuses.includes(focus.status)) {
    return { status: "No active focus selected", action: { label: "Open history", profileView: "history" } };
  }
  const addObservation = { label: "Add observation", action: "evidence" };
  const availableClips = clips.some((clip) => !["Archived", "Hidden"].includes(clip.status));
  const openClipBank = availableClips ? { label: "Open Clip Bank", profileView: "clip-bank" } : null;
  const review = upcomingReviewLabel(remaining);
  if (!observations.length && !due) {
    return { status: review || (previous ? "No new observations" : "No observations yet"), action: addObservation, fallback: openClipBank };
  }

  if (review || observations.length >= 3) {
    return {
      status: review || "Ready for review",
      action: { label: "Complete review", action: "review" },
      fallback: openClipBank,
    };
  }

  return {
    status: `${observations.length} ${observations.length === 1 ? "observation" : "observations"} ${previous ? "since review" : "recorded"}`,
    action: addObservation,
    fallback: openClipBank || openGoals,
  };
}

function renderAssistAction(action = null, status = "", canEdit = false) {
  if (!action || (!action.profileView && !canEdit)) return "";
  const target = action.profileView
    ? `data-idp-profile-view="${escapeHtml(action.profileView)}"${action.profileView === "clip-bank" ? " data-idp-clip-status" : ""}`
    : `data-idp-action="${escapeHtml(action.action)}"`;
  return `<button type="button" ${target} aria-labelledby="idp-coach-assist-label" aria-describedby="idp-coach-assist-status">
    <span>
      <strong id="idp-coach-assist-label">${escapeHtml(action.label)}</strong>
      <small id="idp-coach-assist-status">${escapeHtml(status)}</small>
    </span>
  </button>`;
}

function renderCoachAssist(detail = {}, profile = {}, focus = null, idpInactive = false, canEdit = false) {
  const assist = buildCoachAssist(detail, profile, focus, idpInactive);
  const button = renderAssistAction(assist.action, assist.status, canEdit) || renderAssistAction(assist.fallback, assist.status, canEdit);
  return `
    <details class="idp-coach-assist">
      <summary aria-label="Open Coach Assist">Coach Assist</summary>
      <div class="idp-coach-assist-popover" role="group" aria-label="Coach assistance">
        <div class="idp-coach-assist-card">
          ${button || `<strong>${escapeHtml(assist.status)}</strong>`}
        </div>
      </div>
    </details>
  `;
}

function goalRoleLabel(role = "supporting") {
  return {
    primary: "Primary",
    supporting: "Supporting",
    leadership: "Leadership",
  }[normalizeText(role, "supporting").toLowerCase()] || "Supporting";
}

function goalMetricLabel(type = "observation") {
  return normalizeText(type, "observation").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function activeGoals(detail = {}) {
  return (Array.isArray(detail.goals) ? detail.goals : [])
    .filter((goal) => goal && goal.status !== "archived")
    .sort((a, b) => {
      const roleOrder = { primary: 0, supporting: 1, leadership: 2 };
      const first = roleOrder[a.goalRole] ?? 3;
      const second = roleOrder[b.goalRole] ?? 3;
      return first - second || String(a.dueOn || a.updatedAt || "").localeCompare(String(b.dueOn || b.updatedAt || ""));
    });
}

function renderPlayerGoalAttempts(report) {
  if (!report) return "";
  const { weekStart, total, target, entries } = report;
  return `
    <section class="idp-goal-player-attempts" aria-label="Player-reported attempts">
      <div class="idp-goal-attempts-summary">
        <div>
          <small>Player-reported attempts</small>
          <strong>${escapeHtml(total)} of ${escapeHtml(target)} attempts</strong>
        </div>
        <span>Week of <time datetime="${escapeHtml(weekStart)}">${escapeHtml(formatGoalDate(weekStart))}</time></span>
      </div>
      ${entries.length ? `
        <details>
          <summary>Session history</summary>
          <ul>
            ${entries.map(({ sessionDate, attempts }) => `
              <li>
                <time datetime="${escapeHtml(sessionDate)}">${escapeHtml(formatGoalDate(sessionDate))}</time>
                <span>${escapeHtml(attempts)} ${attempts === 1 ? "attempt" : "attempts"}</span>
              </li>
            `).join("")}
          </ul>
        </details>
      ` : ""}
    </section>
  `;
}

function renderGoalActions(goal, options) {
  const id = escapeHtml(goal.id);
  return `
    <div class="idp-goal-actions" role="group" aria-label="Goal actions">
      ${canSharePlayerDevelopment(options) ? renderIdpPlayerSharingButton("goal", goal) : ""}
      <button type="button" data-idp-goal-checkin="${id}" aria-label="Check-in" title="Check-in">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M8 5H6a2 2 0 0 0-2 2v13h16V7a2 2 0 0 0-2-2h-2M8 13l2.5 2.5L16 10"/>
          <rect x="8" y="3" width="8" height="4" rx="1"/>
        </svg>
      </button>
      <button type="button" data-idp-edit-goal="${id}" aria-label="Edit" title="Edit">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20Zm9.5-14 4.5 4.5"/>
        </svg>
      </button>
      <button type="button" data-idp-archive-goal="${id}" aria-label="Archive" title="Archive">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect x="3" y="4" width="18" height="4" rx="1"/>
          <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-10 5h6"/>
        </svg>
      </button>
    </div>
  `;
}

function renderGoalCard(goal = {}, detail = {}, canEdit = false, options = {}) {
  const linkedFocus = (detail.focuses || []).find((focus) => focus.id === goal.focusId);
  const playerAttempts = detail.playerGoalAttempts?.find(({ goalId }) => goalId === goal.id);
  const isLeadership = goalSlotRole(goal) === "leadership";
  const label = isLeadership ? "Leadership" : `${goalRoleLabel(goal.goalRole)} / ${goal.category || "Tactical"}`;
  const status = normalizeText(goal.status) || "active";
  return `
    <article class="idp-goal-card${isLeadership ? " is-leadership" : ""}" data-idp-focus-target="goal:${escapeHtml(goal.id)}" tabindex="-1">
      <header>
        <div class="idp-goal-meta">
          <span>${escapeHtml(label)}</span>
          ${status.toLowerCase() === "active" ? "" : `<small class="idp-goal-status is-${escapeHtml(statusTone(status))}">${escapeHtml(status)}</small>`}
        </div>
        <strong>${escapeHtml(goal.title || "Development goal")}</strong>
        ${canEdit ? renderGoalActions(goal, options) : ""}
      </header>
      <small class="idp-goal-focus-label">Focus: ${escapeHtml(linkedFocus?.title || (goal.focusId ? "Archived focus" : "No focus"))}</small>
      ${renderGoalProgress(goal, goal.metricLabel || goalMetricLabel(goal.metricType))}
      ${goal.description || playerAttempts ? `<div class="idp-goal-details">
        ${goal.description ? `<p>${escapeHtml(goal.description)}</p>` : ""}
        ${renderPlayerGoalAttempts(playerAttempts)}
      </div>` : ""}
      <div class="idp-goal-footer">${renderCoachCheckins(goal, detail)}</div>
    </article>
  `;
}

function lensCounts(detail = {}, focus = null) {
  const counts = new Map([
    ["Technical", 0],
    ["Tactical", 0],
    ["Physical", 0],
    ["Psychological", 0],
    ["Social", 0],
  ]);
  const primary = focus?.category === "Leadership" ? "Social" : focus?.category || "Tactical";
  counts.set(primary, (counts.get(primary) || 0) + 2);
  for (const item of detail.evidence || []) {
    const type = item.evidenceType || "";
    if (/video|match|training/i.test(type)) counts.set("Tactical", counts.get("Tactical") + 1);
    if (/performance|medical|physical/i.test(type)) counts.set("Physical", counts.get("Physical") + 1);
    if (/reflection|review|coach note/i.test(type)) counts.set("Psychological", counts.get("Psychological") + 1);
    if (/leadership/i.test(type)) counts.set("Social", counts.get("Social") + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({
    label,
    value,
    active: label === primary,
  }));
}

function renderSuccessCriteria(criteria = []) {
  return `
    <div class="idp-success-list">
      ${criteria.map((item) => `
        <div class="idp-success-item is-${escapeHtml(item.state || "next")}">
          <span></span>
          <strong>${escapeHtml(item.label)}</strong>
        </div>
      `).join("")}
    </div>
  `;
}

function renderFourCornerLens(detail = {}, focus = null) {
  return `
    <article class="idp-panel idp-lens-panel">
      <div class="idp-panel-head"><p>Development Lens</p><span>4C</span></div>
      <div class="idp-lens-grid">
        ${lensCounts(detail, focus).map((item) => `
          <div class="idp-lens-cell${item.active ? " is-primary" : ""}">
            <strong>${escapeHtml(item.label)}</strong>
            <span>${escapeHtml(item.value ? `${item.value} signals` : "watch")}</span>
          </div>
        `).join("")}
      </div>
    </article>
  `;
}

function renderPlayerVoice(detail = {}, profile = {}) {
  const reflection = latestObservation(detail, "Player Reflection");
  const leadership = normalizeText(profile.leadershipProfile, "");
  return `
    <article class="idp-panel idp-voice-panel">
      <div class="idp-panel-head"><p>Player Voice</p><span>${reflection ? "1" : "0"}</span></div>
      <blockquote>${escapeHtml(reflection?.note || leadership || "No player reflection captured yet.")}</blockquote>
      <div class="idp-meta-line">${escapeHtml(reflection ? `Captured ${formatShortDate(reflection.createdAt)}` : "Use the next check-in to add the player's words.")}</div>
    </article>
  `;
}

function renderStageQuickActions(canEdit = false, focusId = "", idpInactive = false) {
  if (!canEdit || idpInactive) return "";
  const requiresFocus = !focusId;
  return `
    <details class="idp-stage-actions">
      <summary aria-label="Open quick actions"><span class="idp-stage-actions-icon" aria-hidden="true">+</span> Actions</summary>
      <div class="idp-stage-actions-menu" role="menu" aria-label="Quick actions">
        <button type="button" data-idp-action="ownership" role="menuitem">Assign Coach</button>
        <button type="button" data-idp-action="focus" role="menuitem">${requiresFocus ? "Create Focus" : "Update Focus"}</button>
        <button type="button" data-idp-action="goal" role="menuitem">New Goal</button>
        <button type="button" data-idp-action="leadership-goal" role="menuitem">Leadership Goal</button>
        <button type="button" data-idp-action="evidence" role="menuitem" ${requiresFocus ? "disabled aria-disabled=\"true\"" : ""}>Add Observation</button>
        <button type="button" data-idp-action="review" role="menuitem" ${focusId ? "" : "disabled aria-disabled=\"true\""}>Complete Review</button>
      </div>
    </details>
  `;
}

function normalizeProfileView(value = "") {
  if (value === "player-profile") return value;
  if (value === "clip-bank") return "clip-bank";
  if (value === "player-board") return "player-board";
  if (value === "goals") return "goals";
  if (value === "history") return "history";
  return "development";
}

function renderProfileMenu(profileView = "development") {
  const normalizedView = normalizeProfileView(profileView);
  const isDevelopment = normalizedView === "development";
  const isGoals = normalizedView === "goals";
  const isClipBank = normalizedView === "clip-bank";
  const isPlayerBoard = normalizedView === "player-board";
  const isHistory = normalizedView === "history";
  return `
    <div class="idp-profile-toolbar">
      <button type="button" class="idp-profile-back" data-idp-back-overview title="Back to squad">
        <span aria-hidden="true">←</span> Squad
      </button>
      <nav class="idp-profile-menu" aria-label="Player profile navigation">
        <button type="button" data-idp-profile-view="player-profile" aria-pressed="${normalizedView === "player-profile"}">Player Profile</button>
        <button type="button" data-idp-profile-view="development" aria-pressed="${isDevelopment}">IDP</button>
        <button type="button" data-idp-profile-view="goals" aria-pressed="${isGoals}">Goals</button>
        <button type="button" data-idp-profile-view="clip-bank" aria-pressed="${isClipBank}">Clip Bank</button>
        <button type="button" data-idp-profile-view="player-board" aria-pressed="${isPlayerBoard}">Player Board</button>
        <button type="button" data-idp-profile-view="history" aria-pressed="${isHistory}">History</button>
      </nav>
    </div>
  `;
}

function renderObservationButtons(item = {}, canEdit = false, canShare = false) {
  const share = canShare ? renderIdpPlayerSharingButton("observation", item) : "";
  const canManage = canEdit && item.id;
  if (!canManage && !share) return "";
  const id = escapeHtml(item.id);
  return `
    <div class="idp-stream-actions" role="group" aria-label="Observation actions">
      ${share}
      ${canManage ? `<button type="button" class="idp-card-action-button" data-idp-edit-evidence="${id}" aria-label="Edit observation" title="Edit observation">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20Z"></path>
          <path d="M13.5 6 18 10.5"></path>
        </svg>
      </button>
      <button type="button" class="idp-card-action-button" data-idp-delete-evidence="${id}" aria-label="Delete observation" title="Delete observation">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M5 7h14"></path>
          <path d="M10 11v6"></path>
          <path d="M14 11v6"></path>
          <path d="M8 7l1-3h6l1 3"></path>
          <path d="M7 7l1 13h8l1-13"></path>
        </svg>
      </button>` : ""}
    </div>
  `;
}

function renderFocusDialog(title, focus = null, detail = {}, initialLevel = "") {
  const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const nextLevel = focusId && activeFocusStatuses.includes(focus.status) ? focusLevel(focus) : "";
  return `
    <section class="idp-action-layer is-focus-editor" data-idp-action-layer role="presentation">
      <article class="idp-action-dialog idp-focus-dialog" data-idp-focus-dialog role="dialog" aria-modal="true" aria-labelledby="idp-focus-dialog-title">
        <header>
          <div>
            <h2 id="idp-focus-dialog-title" tabindex="-1">${escapeHtml(title)}</h2>
            <p>${escapeHtml(detail.profile?.playerName || "Player")}</p>
          </div>
          <button type="button" class="idp-dialog-close" data-idp-close-action aria-label="Close">&times;</button>
        </header>
        <form class="idp-action-form idp-focus-form" data-idp-create-focus>
          <input type="hidden" name="focusId" value="${escapeHtml(focusId)}">
          <input type="hidden" name="rowVersion" value="${escapeHtml(focus?.rowVersion || 1)}">
          <div class="idp-focus-form-body">
            <label class="idp-form-wide">
              <span>Focus</span>
              <input name="title" value="${escapeHtml(focus?.title || "")}" placeholder="What should the player work on?" required>
            </label>
            <label class="idp-form-wide">
              <span>Focus areas</span>
              <textarea name="description" rows="4" placeholder="Add the coaching details">${escapeHtml(focus?.description || "")}</textarea>
            </label>
            ${renderFocusLevelSelect(detail, focus, initialLevel)}
            <label>
              <span>Category</span>
              <select name="category">${optionList(idpDevelopmentCategories, focus?.category || "Tactical")}</select>
            </label>
            <label>
              <span>Status</span>
              <select name="status">${optionList(idpFocusStatuses, focus?.status || "Active", coachLabel)}</select>
            </label>
            <label>
              <span>Review date</span>
              <input name="reviewDate" type="date" value="${escapeHtml(focus?.reviewDate || "")}">
            </label>
            ${renderGameModelField(focus, detail.profile)}
            ${focusId ? `
              <details class="idp-form-wide idp-focus-management">
                <summary>More actions</summary>
                <div class="idp-focus-management-actions">
                  <button type="button" class="idp-danger-action" data-idp-delete-focus="${escapeHtml(focusId)}">Delete focus</button>
                </div>
              </details>
            ` : ""}
          </div>
          <footer class="idp-focus-form-footer">
            <p role="alert" tabindex="-1" data-idp-focus-save-error hidden></p>
            <div class="idp-focus-footer-actions">
              ${focusId && focus.status !== "Archived" ? `<button type="button" class="idp-secondary-action"
                data-idp-archive-focus="${escapeHtml(focusId)}" data-idp-archive-next-level="${escapeHtml(nextLevel)}">${nextLevel ? "Archive &amp; add new" : "Archive focus"}</button>` : ""}
              <div class="idp-focus-form-actions">
                <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
                <button type="submit">Save focus</button>
              </div>
            </div>
          </footer>
        </form>
      </article>
    </section>
  `;
}

function renderFormDialog({ title, playerName, form, className = "", playerMark = "", focusHeading = true }) {
  return `<dialog class="idp-form-dialog ${className}" data-idp-form-dialog aria-labelledby="idp-form-dialog-title">
    <header class="idp-form-dialog-header">
      ${playerMark}
      <div>
        <h2 id="idp-form-dialog-title" tabindex="-1"${focusHeading ? " autofocus" : ""}>${escapeHtml(title)}</h2>
        <p>${escapeHtml(playerName || "Player")}</p>
      </div>
      <button type="button" class="idp-dialog-close" data-idp-close-action aria-label="Close">&times;</button>
    </header>
    ${form}
  </dialog>`;
}

function renderFormDialogFooter(label, disabled = false, hint = "") {
  return `<footer class="idp-form-dialog-footer">
    <p class="idp-form-dialog-error" data-idp-form-dialog-error role="alert" tabindex="-1" hidden></p>
    <div class="idp-form-dialog-actions">
      ${hint}
      <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
      <button type="submit"${disabled ? " disabled" : ""}>${escapeHtml(label)}</button>
    </div>
  </footer>`;
}

function goalFormValue(value = "") {
  return value === null || value === undefined ? "" : String(value);
}

function renderGoalForm(detail = {}, focus = null, goal = null, mode = "goal", initialRole = "", canShare = false) {
  const goalId = goal?.id || "";
  const isEditing = mode === "edit-goal";
  const preferredRole = mode === "leadership-goal" ? "leadership" : initialRole;
  const selectedRole = goalSlotRole(goal || { goalRole: preferredRole });
  const isLeadership = selectedRole === "leadership";
  const category = goal?.category || focus?.category;
  const selectedCategory = goalCategories.includes(category) ? category : "Tactical";
  const defaultFocusId = !isLeadership && focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const focusId = goal ? goal.focusId || "" : defaultFocusId;
  const target = isEditing ? goal?.targetValue : isLeadership ? 2 : 3;
  const description = `
    <label class="idp-goal-description-field idp-form-wide">
      <span>Why it matters</span>
      <textarea name="description" rows="3" placeholder="What should change in the player's game?">${escapeHtml(goal?.description ?? "")}</textarea>
    </label>
  `;
  const goalContext = `
    <div class="idp-goal-context">
      <label class="idp-goal-role-field">
        <span>Goal type</span>
        <select name="goalRole">${optionList(idpGoalRoles, selectedRole, goalRoleLabel)}</select>
      </label>
      <label class="idp-goal-category-field">
        <span>Category</span>
        <select name="category">${optionList(goalCategories, selectedCategory)}</select>
      </label>
      ${renderFocusSelect(detail, focusId)}
    </div>
  `;
  return `
    <form class="idp-action-form idp-goal-form" data-idp-save-goal>
      <input type="hidden" name="goalId" value="${escapeHtml(goalId)}">
      <input type="hidden" name="rowVersion" value="${escapeHtml(goal?.rowVersion || 1)}">
      <div class="idp-form-dialog-body idp-goal-dialog-body">
        <label class="idp-goal-title-field">
          <span>Goal</span>
          <input name="title" value="${escapeHtml(goal?.title || (isLeadership ? "Own the next on-pitch action" : ""))}" placeholder="Measurable player goal" required>
        </label>
        ${isEditing ? description : ""}
        ${isEditing ? "" : goalContext}
        <section class="idp-goal-tracking" aria-labelledby="idp-goal-tracking-title">
          <h3 id="idp-goal-tracking-title">Tracking</h3>
          <div class="idp-goal-measures">
            <label>
              <span>Metric</span>
              <input name="metricLabel" value="${escapeHtml(goal?.metricLabel || (isLeadership ? "Leadership moments" : "Coach observations"))}" placeholder="Metric label">
            </label>
            <label><span>Target</span><input name="targetValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(target))}"></label>
            <label><span>Cadence</span><select name="cadence">${optionList(idpGoalCadences, goal?.cadence || "weekly", goalMetricLabel)}</select></label>
          </div>
          ${canShare ? renderGoalLogging(goal) : ""}
        </section>
        ${isEditing ? goalContext : ""}
        <details class="idp-goal-more">
          <summary>${isEditing ? "Advanced settings" : "More options"}</summary>
          <div class="idp-goal-extra-fields">
            ${isEditing ? "" : description}
            <label><span>Metric type</span><select name="metricType">${optionList(idpGoalMetricTypes, goal?.metricType || "observation", goalMetricLabel)}</select></label>
            <label><span>Unit</span><input name="unit" value="${escapeHtml(goal?.unit || "")}" placeholder="%, reps, /10"></label>
            <label><span>Baseline</span><input name="baselineValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal?.baselineValue))}"></label>
            <label><span>Current</span><input name="currentValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal?.currentValue))}"></label>
            <label><span>Due date</span><input name="dueOn" type="date" value="${escapeHtml(goal?.dueOn || "")}"></label>
            <label><span>Status</span><select name="status">${optionList(idpGoalStatuses, goal?.status || "active", goalMetricLabel)}</select></label>
          </div>
        </details>
      </div>
      ${renderFormDialogFooter("Save goal")}
    </form>
  `;
}

function renderGoalCheckinForm(goal = null) {
  if (!goal?.id) {
    return `<div class="idp-form-dialog-body">This goal is no longer available.</div>`;
  }
  const hasBaseline = goalFormValue(goal.baselineValue) !== "";
  const today = new Date();
  const checkinDate = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  return `
    <form class="idp-action-form idp-checkin-form" data-idp-add-goal-checkin>
      <input type="hidden" name="goalId" value="${escapeHtml(goal.id)}">
      <div class="idp-form-dialog-body">
        <section class="idp-checkin-goal" aria-labelledby="idp-checkin-goal-title">
          <h3 id="idp-checkin-goal-title">${escapeHtml(goal.title || "Development goal")}</h3>
          <p id="idp-checkin-metric">${escapeHtml(goal.metricLabel || goalMetricLabel(goal.metricType))}</p>
          <div class="idp-checkin-values${hasBaseline ? " has-baseline" : ""}">
            ${hasBaseline ? `<div class="idp-checkin-baseline">
              <span>Baseline</span>
              <strong>${escapeHtml(formatGoalValue(goal.baselineValue, goal.unit))}</strong>
            </div>` : ""}
            <label>
              <span>Current value${goal.unit ? ` (${escapeHtml(goal.unit)})` : ""}</span>
              <input name="value" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal.currentValue))}" aria-describedby="idp-checkin-metric">
            </label>
            <div class="idp-checkin-target">
              <span>Target</span>
              <strong>${escapeHtml(formatGoalValue(goal.targetValue, goal.unit))}</strong>
            </div>
          </div>
        </section>
        <label>
          <span>Note</span>
          <textarea name="note" rows="3" placeholder="What changed since the last check-in?"></textarea>
        </label>
        <div class="idp-checkin-details">
          <label>
            <span>Date</span>
            <input name="checkinOn" type="date" value="${checkinDate}">
          </label>
          <label>
            <span>Status</span>
            <select name="statusSnapshot">${optionList(idpGoalStatuses, goal.status || "active", goalMetricLabel)}</select>
          </label>
          <label>
            <span>Confidence (1–5)</span>
            <input name="confidence" type="number" min="1" max="5" step="1">
          </label>
        </div>
      </div>
      ${renderFormDialogFooter("Save check-in")}
    </form>
  `;
}

function renderOwnershipForm(detail = {}, focus = null, options = {}) {
  const profile = detail.profile || {};
  const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const selectedOwnerId = primaryOwnerId(profile, focus || {});
  return `
    <form class="idp-action-form" data-idp-assign-owner>
      <input type="hidden" name="focusId" value="${escapeHtml(focusId)}">
      <div class="idp-form-dialog-body">
        <label>
          <span>IDP Coach</span>
          <select name="ownerId"${focusId ? ' aria-describedby="idp-assignment-focus-note"' : ""}>${staffSelectOptions(options, selectedOwnerId)}</select>
        </label>
        ${focusId ? '<p class="idp-assignment-note" id="idp-assignment-focus-note">Saving also updates the coach for the selected focus.</p>' : ""}
      </div>
      ${renderFormDialogFooter("Save assignment")}
    </form>
  `;
}

function renderActionOverlay(state = {}, focus = null, canEdit = false, options = {}) {
  const mode = state.ui?.actionMode || "";
  if (!canEdit || !mode) return "";
  const profile = state.playerDetail?.profile || {};
  if (mode === "position-rating") {
    const role = state.ui.actionDefault;
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready" || !isPitchRole(role)) return "";
    return renderFormDialog(positionRatingDialog(profile, role, options.conversation.positionRatings, renderFormDialogFooter));
  }
  if (mode === "profile-meeting") {
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready") return "";
    return renderFormDialog({
      title: "Start conversation", playerName: profile.playerName, className: "idp-meeting-dialog",
      focusHeading: false, form: renderMeetingForm(options.conversation, profile.playerName?.trim().split(/\s+/)[0] || "Player"),
    });
  }
  if (mode === "conversation") {
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready") return "";
    return renderFormDialog({
      title: "Conversation notes", playerName: profile.playerName, className: "idp-conversation-dialog",
      focusHeading: false, form: renderConversationForm(options.conversation, renderFormDialogFooter),
    });
  }
  const editingEvidence = mode === "edit-evidence"
    ? (state.playerDetail?.evidence || []).find((item) => item.id === state.ui?.editEvidenceId) || null
    : null;
  const editingGoal = ["edit-goal", "goal-checkin"].includes(mode)
    ? (state.playerDetail?.goals || []).find((item) => item.id === state.ui?.editGoalId) || null
    : null;
  const hasSavedFocus = Boolean(focus?.id && !String(focus.id).startsWith("legacy-focus-"));
  const copy = {
    "new-focus": ["Add development focus"],
    ownership: ["Assign IDP Coach"],
    focus: [hasSavedFocus ? "Edit focus" : "Create focus"],
    goal: ["Create development goal"],
    "edit-goal": ["Edit development goal"],
    "goal-checkin": ["Goal check-in"],
    "leadership-goal": ["Create leadership goal"],
    evidence: ["Add observation"],
    "edit-evidence": ["Edit observation"],
    review: ["Complete review"],
  };
  const [title] = copy[mode] || copy.focus;
  if (mode === "new-focus") {
    const level = state.ui?.actionDefault;
    const levelLabel = Object.hasOwn(focusLevels, level) ? focusLevels[level] : "";
    return renderFocusDialog(levelLabel ? `Add ${levelLabel.toLowerCase()}` : title, null, state.playerDetail, level);
  }
  if (mode === "focus" || !copy[mode]) return renderFocusDialog(title, focus, state.playerDetail);
  if (mode === "ownership") {
    return renderFormDialog({
      title, playerName: profile.playerName, className: "idp-assign-coach-dialog",
      form: renderOwnershipForm(state.playerDetail, focus, options),
    });
  }
  if (["goal", "leadership-goal", "edit-goal"].includes(mode)) {
    const isEditing = mode === "edit-goal";
    return renderFormDialog({
      title, playerName: profile.playerName, className: `idp-goal-dialog${isEditing ? " idp-goal-edit-dialog" : ""}`,
      form: isEditing && !editingGoal?.id
        ? `<div class="idp-form-dialog-body">This goal is no longer available.</div>`
        : renderGoalForm(state.playerDetail, focus, editingGoal, mode, state.ui?.actionDefault, canSharePlayerDevelopment(options)),
    });
  }
  if (mode === "evidence" || mode === "edit-evidence") {
    const missing = mode === "edit-evidence" && !editingEvidence;
    const observationForm = missing
      ? `<div class="idp-form-dialog-body">Observation no longer available.</div>`
      : renderObservationForm(focus, editingEvidence, state.playerDetail, renderFormDialogFooter);
    return renderFormDialog({
      title, playerName: profile.playerName, form: observationForm, className: "idp-observation-dialog",
      playerMark: renderPlayerHeaderMark(profile), focusHeading: missing,
    });
  }
  if (mode === "review") {
    return renderFormDialog({
      title, playerName: profile.playerName, className: "idp-review-dialog",
      form: renderReviewForm(focus, state.playerDetail, renderFormDialogFooter, (id) => resolveStaffName(id, options)),
    });
  }
  return renderFormDialog({
    title, playerName: profile.playerName, className: "idp-checkin-dialog",
    form: renderGoalCheckinForm(editingGoal),
  });
}

function renderOverviewBoard(state = {}, ui = defaultUiState, options = {}) {
  const ownerItems = ownerFilterItems(options);
  const ownerValues = new Set(ownerItems.map((item) => item.value));
  const normalizedUi = {
    ...defaultUiState,
    ...ui,
    ownerFilter: ownerValues.has(ui.ownerFilter) ? ui.ownerFilter : "All",
  };
  const dashboard = filterDashboardRows({ ...state, ui: normalizedUi }, options);
  return `
    <section class="idp-overview-board">
      <div class="idp-overview-command">
        <div class="idp-toolbar">
          <select class="idp-filter-native-status" data-idp-filter="status" aria-label="Filter by status">
            ${optionList(["All", "On Track", "Needs Evidence", "Review Due", "No Active Focus", "No Active IDP", "New Clips To Review"], normalizedUi.statusFilter, coachLabel)}
          </select>
          <label class="idp-search-box">
            <span class="idp-search-icon" aria-hidden="true"></span>
            <input data-idp-search value="${escapeHtml(normalizedUi.searchQuery)}" placeholder="Player, focus or coach" aria-label="Search by player, focus or coach">
          </label>
          ${renderFilterDropdown({
            filter: "owner",
            selected: normalizedUi.ownerFilter,
            items: ownerItems,
            openFilterMenu: normalizedUi.openFilterMenu,
            ariaLabel: "Filter by IDP Coach",
          })}
        </div>
      </div>
      <div class="idp-overview-table" role="table" aria-label="Player development overview">
        <div class="idp-overview-row is-header" role="row">
          <span role="columnheader">Player</span>
          <span class="idp-overview-status-heading" role="columnheader">Status</span>
          <span role="columnheader">Current Focus</span>
          <span class="idp-overview-coach-heading" role="columnheader">IDP Coach</span>
        </div>
        <div class="idp-overview-rows" role="rowgroup">
          ${renderOverviewRows({ ...state, ui: normalizedUi }, dashboard, options)}
        </div>
      </div>
    </section>
  `;
}

function renderOwnershipPanel(detail = {}, focus = null, canEdit = false, options = {}) {
  const profile = detail.profile || {};
  const profileOwnerId = normalizeText(profile.ownerId, "");
  const focusOwnerId = normalizeText(focus?.ownerId, "");
  const supportOwners = (detail.ownership || [])
    .filter((item) => item && item.status !== "inactive" && item.status !== "archived")
    .filter((item) => ["support-staff", "review-owner", "evidence-contributor"].includes(item.ownership_type || item.ownershipType))
    .slice(0, 3);
  return `
    <article class="idp-panel">
      <div class="idp-panel-head"><p>Staff Ownership</p><span>${escapeHtml(String((detail.ownership || []).length))}</span></div>
      <div class="idp-owner-grid">
        <div class="idp-owner-row">
          <span>Primary IDP Coach</span>
          <strong>${escapeHtml(formatStaffName(profileOwnerId || focusOwnerId, options))}</strong>
        </div>
        <div class="idp-owner-row">
          <span>Current Focus Owner</span>
          <strong>${escapeHtml(formatStaffName(focusOwnerId || profileOwnerId, options))}</strong>
        </div>
        <div class="idp-owner-row">
          <span>Next Review</span>
          <strong>${escapeHtml(formatDate(profile.nextReviewOn || focus?.reviewDate, "No review date"))}</strong>
        </div>
        ${supportOwners.length ? supportOwners.map((owner) => `
          <div class="idp-owner-row">
            <span>${escapeHtml(owner.ownership_type || owner.ownershipType || "Support")}</span>
            <strong>${escapeHtml(formatStaffName(owner.owner_id || owner.ownerId, options))}</strong>
          </div>
        `).join("") : ""}
      </div>
      ${canEdit ? `<button type="button" class="idp-owner-action" data-idp-action="ownership">Assign coach</button>` : ""}
    </article>
  `;
}

function renderProfileClipBankPage(detail = {}, canEdit = false, ui = {}, canShare = false) {
  return `
    <section class="idp-profile-subpage idp-profile-clip-bank-page">
      ${renderClipBankOrganizer(detail, canEdit, ui, canShare)}
    </section>
  `;
}

function goalSlotRole(goal) {
  if (goal.category === "Leadership") return "leadership";
  return idpGoalRoles.includes(goal.goalRole) ? goal.goalRole : "supporting";
}

function renderGoalSlots(goals, detail, canEdit, options, preview = false) {
  const card = (goal) => renderGoalCard(goal, detail, canEdit, options);
  return idpGoalRoles.map((role) => {
    const label = `${goalRoleLabel(role)} goal`;
    const slotGoals = goals.filter((goal) => goalSlotRole(goal) === role);
    if (options.linkedGoalsOnly && !slotGoals.length) return "";
    const ordered = preview ? newestFirst(slotGoals, ["createdAt", "updatedAt"]) : slotGoals;
    const [first, ...remaining] = ordered;
    const more = preview
      ? renderWorkflowMore(remaining, card)
      : remaining.length ? `<div class="idp-goals-grid idp-goals-additional">${remaining.map(card).join("")}</div>` : "";
    const action = role === "leadership" ? "leadership-goal" : "goal";
    return `<section aria-label="${label}" data-idp-goal-slot="${role}">
      ${first ? `<div class="idp-goals-grid">${card(first)}${more}</div>`
        : renderEmptyDevelopmentSlot({ label, buttonLabel: "Add goal", action: canEdit ? action : "", defaultValue: role })}
    </section>`;
  }).join("");
}

function renderProfileGoalPanel(detail, canEdit, options) {
  return `<article class="idp-goals-board idp-profile-goal-panel" aria-label="Development goals">
    ${renderGoalSlots(activeGoals(detail), detail, canEdit, options, true)}
  </article>`;
}

function renderProfileGoalsPage(detail = {}, canEdit = false, options = {}) {
  const goals = activeGoals(detail);
  return `
    <section class="idp-profile-subpage idp-profile-goals-page">
      <div class="idp-goals-board">
        ${renderGoalSlots(goals, detail, canEdit, options)}
      </div>
    </section>
  `;
}

function renderWorkflowMore(items = [], renderItem = () => "") {
  if (!items.length) return "";
  return `
    <details class="idp-workflow-more">
      <summary>
        <span>Show more</span>
        <strong>${escapeHtml(String(items.length))}</strong>
      </summary>
      <div class="idp-workflow-more-list">
        ${items.map(renderItem).join("")}
      </div>
    </details>
  `;
}

function isObservationMilestone(milestone = {}) {
  const raw = `${milestone.title || ""} ${milestone.milestoneType || ""}`.toLowerCase();
  return /evidence added|observation added|first evidence added|first observation added/.test(raw);
}

function timelineObservationType(item = null) {
  const type = coachLabel(item?.evidenceType || "");
  if (!type) return "";
  if (/^video clip$/i.test(type)) return "Clip Observation";
  return type;
}

function sameCalendarDate(first = "", second = "") {
  const firstDate = normalizeText(first, "").slice(0, 10);
  const secondDate = normalizeText(second, "").slice(0, 10);
  return Boolean(firstDate && secondDate && firstDate === secondDate);
}

function timelineObservationForMilestone(milestone = {}, evidenceById = new Map(), observations = []) {
  const sourceId = normalizeText(milestone.sourceId || milestone.source_id, "");
  if (sourceId && evidenceById.has(sourceId)) return evidenceById.get(sourceId);
  const milestoneDate = milestone.occurredOn || milestone.createdAt || "";
  return newestFirst(observations, "createdAt").find((item) => (
    sameCalendarDate(item.createdAt, milestoneDate)
    && (!milestone.playerId || !item.playerId || item.playerId === milestone.playerId)
    && (!milestone.focusId || !item.focusId || item.focusId === milestone.focusId)
  )) || null;
}

function timelineFocusForMilestone(milestone = {}, focusById = new Map()) {
  const sourceId = normalizeText(milestone.sourceId || milestone.source_id, "");
  if (sourceId && focusById.has(sourceId)) return focusById.get(sourceId);
  const focusId = normalizeText(milestone.focusId || milestone.focus_id, "");
  if (focusId && focusById.has(focusId)) return focusById.get(focusId);
  return null;
}

function isFocusMilestone(milestone = {}) {
  const raw = `${milestone.title || ""} ${milestone.milestoneType || ""}`.toLowerCase();
  return /current focus created|focus created|current focus updated|focus updated/.test(raw);
}

function timelineSnippet(value = "", maxLength = 220) {
  const text = normalizeText(value, "");
  if (!text) return "";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trim()}…`;
}

function timelineObservationDetailLabel(observation = {}) {
  const type = timelineObservationType(observation);
  if (/reflection/i.test(type)) return "Reflection";
  if (/clip/i.test(type)) return "Clip note";
  return "Note";
}

function timelineMilestoneDetailRows(milestone = {}, lookups = {}) {
  if (milestone.review) return reviewHistoryRows(milestone.review, lookups.focusById.get(milestone.review.focusId));
  if (isObservationMilestone(milestone)) {
    const observation = timelineObservationForMilestone(milestone, lookups.evidenceById, lookups.observations);
    const note = timelineSnippet(observation?.note || "");
    return note ? [{ label: timelineObservationDetailLabel(observation), value: note }] : [];
  }
  if (isFocusMilestone(milestone)) {
    const focus = timelineFocusForMilestone(milestone, lookups.focusById);
    return [
      { label: "Focus", value: timelineSnippet(focus?.title || "") },
      { label: "Focus area", value: timelineSnippet(focus?.description || "") },
    ].filter((row) => row.value);
  }
  return [];
}

function renderTimelineDetailRows(rows = []) {
  if (!rows.length) return "";
  return `
        <dl class="idp-river-detail-list">
          ${rows.map((row) => `
            <div>
              <dt>${escapeHtml(row.label)}</dt>
              <dd>${escapeHtml(row.value)}</dd>
            </div>
          `).join("")}
        </dl>
  `;
}

function timelineMilestoneLabel(milestone = {}, lookups = {}) {
  if (isObservationMilestone(milestone)) {
    const observationType = timelineObservationType(timelineObservationForMilestone(milestone, lookups.evidenceById, lookups.observations));
    return observationType ? `${observationType} added` : "Observation added";
  }
  return coachLabel(milestone.title || milestone.milestoneType || "Timeline update");
}

function renderProfileObservationItem(item = {}, canEdit = false, focuses = [], canShare = false) {
  const linkedFocus = focuses.find((focus) => focus.id === item.focusId);
  return `
    <div class="idp-stream-item" data-idp-focus-target="observation:${escapeHtml(item.id)}" tabindex="-1">
      <div class="idp-stream-heading">
        <strong>${escapeHtml(coachLabel(item.evidenceType))}</strong>
        ${renderObservationDate(item.createdAt)}
        ${renderObservationButtons(item, canEdit, canShare)}
      </div>
      ${focuses.length > 1 && linkedFocus ? `<small>${escapeHtml(linkedFocus.title)}</small>` : ""}
      <span>${escapeHtml(item.note || item.sourceModule || "Observation logged")}</span>
      ${canShare ? `<small class="idp-player-seen" data-idp-player-seen data-idp-source-version="${escapeHtml(item.rowVersion || "")}" hidden></small>` : ""}
    </div>
  `;
}

function renderProfileSignalStream(detail, canEdit, canShare, filter, focusId) {
  const all = newestFirst(detail.evidence || []);
  const types = [...new Set(all.map((item) => item.evidenceType).filter(Boolean))];
  const selected = types.includes(filter) ? filter : "";
  const evidence = selected ? all.filter((item) => item.evidenceType === selected) : all;
  const visibleEvidence = evidence.slice(0, profileWorkflowPreviewLimit);
  const hiddenEvidence = evidence.slice(profileWorkflowPreviewLimit);
  return `
    <article class="idp-signal-stream-panel">
      <header class="idp-observations-head">
        <h3>Observations <span aria-live="polite" aria-label="${evidence.length} captured signals">${evidence.length}</span></h3>
        <div>
          ${types.length ? `<label class="idp-note-filter" title="Filter observations">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M6 12h12m-9 6h6"/></svg>
            ${selected ? `<span>${escapeHtml(coachLabel(selected))}</span>` : ""}
            <select aria-label="Filter observations" data-idp-note-filter>
              <option value="">All observations</option>${optionList(types, selected, coachLabel)}
            </select>
          </label>` : ""}
          ${canEdit && focusId ? `<button type="button" data-idp-action="evidence" data-focus-id="${escapeHtml(focusId)}" aria-label="Add observation" aria-haspopup="dialog"><span aria-hidden="true">+</span> Add</button>` : ""}
        </div>
      </header>
      <div class="idp-signal-stream">
        ${evidence.length
          ? `
            ${visibleEvidence.map((item) => renderProfileObservationItem(item, canEdit, detail.focuses || [], canShare)).join("")}
            ${renderWorkflowMore(hiddenEvidence, (item) => renderProfileObservationItem(item, canEdit, detail.focuses || [], canShare))}
          `
          : `<div class="idp-empty-signal">No observations yet.</div>`}
      </div>
    </article>
  `;
}

function renderPlayerReflection({ feedback: { createdAt, message } }) {
  return `<div class="idp-player-reflection">
    <div class="idp-stream-heading">
      <strong>FS Player</strong>
      <time datetime="${escapeHtml(createdAt)}" title="${formatPlayerReceiptTime(createdAt)}">${formatPlayerReceiptTime(createdAt, { compact: true })}</time>
    </div>
    <p>${escapeHtml(message)}</p>
  </div>`;
}

function renderPlayerReflections(feedback) {
  const rows = newestFirst(historyFeedbackRows(feedback.entries), "sortDate");
  const count = rows.length === 50 ? "50+" : rows.length;
  let notice = "";
  if (feedback.status === "loading") notice = "Loading reflections…";
  else if (feedback.status === "unavailable") notice = `Could not load reflections. <button type="button" data-idp-retry-reflections>Try again</button>`;
  else if (!rows.length) notice = "No reflections from FS Player yet.";
  return `<article class="idp-player-reflections" aria-label="Player reflections">
    <header class="idp-observations-head">
      <h3>Player reflections ${feedback.status === "ready" ? `<span>${count}</span>` : ""}</h3>
      ${renderStaffPlayerFeedbackButton()}
    </header>
    <div class="idp-signal-stream">
      ${notice ? `<div class="idp-empty-signal" role="status">${notice}</div>` : ""}
      ${rows.slice(0, profileWorkflowPreviewLimit).map(renderPlayerReflection).join("")}
      ${renderWorkflowMore(rows.slice(profileWorkflowPreviewLimit), renderPlayerReflection)}
    </div>
  </article>`;
}

const historyDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function renderHistoryDate(value = "", timestamp = "") {
  const original = normalizeText(value);
  const calendarDate = original.slice(0, 10);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(calendarDate)
    ? new Date(`${calendarDate}T00:00:00Z`)
    : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== calendarDate) {
    return `<span class="idp-history-date">${escapeHtml(original || "No date")}</span>`;
  }
  return `<time class="idp-history-date" datetime="${escapeHtml(timestamp || calendarDate)}">${historyDateFormatter.format(parsed)}</time>`;
}

function renderHistoryEntry({ label, date, timestamp, actorText, source, details }) {
  return `
    <li class="idp-river-item">
      ${renderHistoryDate(date, timestamp)}
      <div class="idp-history-entry">
        <div class="idp-history-entry-head">
          <h3>${escapeHtml(label)}</h3>
          <p>${escapeHtml(actorText)}${source ? ` <span>· ${escapeHtml(source)}</span>` : ""}</p>
        </div>
        ${details}
      </div>
    </li>
  `;
}

function renderTimelineRiverItem(milestone, options, lookups) {
  const actor = timelineActorLabel(milestone, options);
  return renderHistoryEntry({
    label: timelineMilestoneLabel(milestone, lookups),
    date: milestone.occurredOn || milestone.createdAt || "",
    actorText: actor === "Actor not captured" ? actor : `By ${actor}`,
    source: timelineSourceLabel(milestone.sourceModule),
    details: renderTimelineDetailRows(timelineMilestoneDetailRows(milestone, lookups)),
  });
}

function renderHistoryFeedback({ feedback, day }, playerName) {
  return renderHistoryEntry({
    label: "Player feedback",
    date: day,
    timestamp: feedback.createdAt,
    actorText: `By ${playerName || "Player"}`,
    source: "Player App",
    details: `<p class="idp-history-feedback-message">${escapeHtml(feedback.message)}</p>`,
  });
}

function renderProfileTimelineRiver(detail = {}, options = {}) {
  const observations = detail.evidence || [];
  const evidenceById = new Map(observations.map((item) => [item.id, item]).filter(([id]) => id));
  const focuses = detail.focuses || [];
  const focusById = new Map(focuses.map((item) => [item.id, item]).filter(([id]) => id));
  const lookups = { evidenceById, focusById, observations };
  const feedback = options.playerFeedback;
  const entries = newestFirst([
    ...reviewMilestones(detail.milestones, detail.reviews).map((milestone) => ({
      milestone, sortDate: milestone.occurredOn || milestone.createdAt || "",
    })),
    ...historyFeedbackRows(feedback?.entries),
  ], "sortDate");
  const visible = entries.slice(0, profileWorkflowPreviewLimit);
  const earlier = entries.slice(profileWorkflowPreviewLimit);
  const feedbackStatus = feedback?.status === "loading" ? "Loading player feedback…"
    : feedback?.status === "unavailable" ? "Could not load player feedback." : "";
  const updateLabel = (count, kind = "update") => `${count} ${kind}${count === 1 ? "" : "s"}`;
  const renderEntries = (items) => `<ol class="idp-history-list" role="list">
    ${items.map((item) => item.feedback
      ? renderHistoryFeedback(item, detail.profile?.playerName)
      : renderTimelineRiverItem(item.milestone, options, lookups)).join("")}
  </ol>`;
  return `
    <article class="idp-river-panel">
      <header class="idp-history-head">
        <h2>History</h2>
        ${entries.length ? `<span>${updateLabel(entries.length)}</span>` : ""}
      </header>
      <div class="idp-timeline-river">
        ${feedbackStatus ? `<p class="idp-history-empty" role="status">${feedbackStatus}</p>` : ""}
        ${visible.length ? renderEntries(visible) : feedbackStatus ? "" : `<p class="idp-history-empty">No history yet.</p>`}
        ${earlier.length ? `
          <details class="idp-history-more">
            <summary data-idp-timeline-more>
              <span class="idp-history-more-closed">Show ${updateLabel(earlier.length, "earlier update")}</span>
              <span class="idp-history-more-open">Hide earlier updates</span>
            </summary>
            ${renderEntries(earlier)}
          </details>` : ""}
      </div>
    </article>
  `;
}

function renderProfileHistoryPage(detail = {}, options = {}) {
  return `
    <section class="idp-profile-subpage idp-profile-history-page">
      ${renderProfileTimelineRiver(detail, options)}
    </section>
  `;
}

function renderLinkedPage(detail, ui, canEdit, canShare, options) {
  const focus = activeProfileFocuses(detail).find((item) => item.id === ui.linkedFocusId);
  const valid = focus && ui.selectedPlayerId === detail.profile.playerId;
  const links = valid ? linkedFocusItems(detail, focus.id) : null;
  const tab = ui.profileView;
  const label = { goals: "goals", "clip-bank": "clips", "player-board": "exercises" }[tab];
  const filter = `<div class="idp-linked-filter">
    <span>Focus <strong>${valid ? escapeHtml(focus.title) : "No longer active"}</strong></span>
    <button type="button" data-idp-profile-view="${escapeHtml(tab)}">Show all ${label} <span aria-hidden="true">×</span></button>
  </div>`;
  if (links && tab === "clip-bank" && links.clip.length) {
    return filter + renderProfileClipBankPage({ ...detail, clipBank: links.clip }, canEdit, ui, canShare);
  }
  if (links && tab === "goals" && links.goal.length) {
    return filter + renderProfileGoalsPage({ ...detail, goals: links.goal }, canEdit, { ...options, linkedGoalsOnly: true });
  }
  if (links && tab === "player-board") {
    const selected = links.exercise.some((item) => item.id === ui.idpPlayerBoardSelectedInterventionId);
    if (selected) return filter + renderIdpPlayerBoardPage({ ...detail, interventions: links.exercise }, canEdit, ui, { canShare });
    if (links.exercise.length) return filter + `<button class="idp-linked-reopen" type="button" data-idp-profile-linked="exercise" data-focus-id="${escapeHtml(focus.id)}">Open linked exercises (${links.exercise.length})</button>`;
  }
  return filter + `<div class="idp-empty-signal">No ${label} linked to this focus.</div>`;
}

function renderProfileDevelopment(detail, ui, options, focus, canEdit, canShare, inactive) {
  const main = !inactive && mainProfileFocus(detail);
  const links = main && linkedFocusItems(detail, main.id);
  const strengths = Array.isArray(detail.profile.strengths) ? detail.profile.strengths.slice(0, 3) : [];
  const noteFocuses = canEdit && ui.selectedPlayerId === detail.profile.playerId ? activeProfileFocuses(detail) : [];
  const noteFocus = noteFocuses.find((item) => item.id === focus?.id) || noteFocuses[0];
  return `
    <section class="idp-development-board is-focus-only">
      ${renderFocusOverview(detail, { selectedId: focus?.id, expandedId: ui.expandedFocusId, canEdit, canShare, inactive, summary: buildFocusAreaSummary, strengths, main, links })}
    </section>
    <section class="idp-workflow-board">
      ${renderProfileSignalStream(detail, canEdit, canShare, ui.observationType, noteFocus?.id)}
      ${canShare && options.playerFeedback ? renderPlayerReflections(options.playerFeedback) : ""}
      ${main ? "" : renderProfileGoalPanel(detail, canEdit, options)}
    </section>`;
}

function renderPlayerProfile(state = {}, canEdit = false, options = {}) {
  const detail = state.playerDetail;
  if (!detail?.profile?.playerId) {
    return `<section class="idp-player-profile"><div class="idp-muted">Loading player profile.</div></section>`;
  }
  const profile = detail.profile;
  const focus = activeFocus(detail, state.ui?.selectedFocusId);
  const idpInactive = isInactiveIdpProfile(profile);
  const ui = state.ui || {};
  const profileView = normalizeProfileView(state.ui?.profileView || "");
  const canShare = canEdit && !idpInactive && canSharePlayerDevelopment(options);
  return `
    <section class="idp-player-profile idp-profile-experience">
      ${idpInactive ? `<div class="idp-notice is-warning">IDP is inactive from Squad Room. Historical observations, clips and ownership remain visible here.</div>` : ""}
      ${renderProfileMenu(profileView)}
      ${profileView === "player-profile"
        ? renderPlayerBio(profile, options.squadFacts, options.conversation, ui.actionMode === "profile-meeting")
        : ui.linkedFocusId && ["clip-bank", "goals", "player-board"].includes(profileView)
        ? renderLinkedPage(detail, ui, canEdit && !idpInactive, canShare, options)
        : profileView === "clip-bank"
        ? renderProfileClipBankPage(detail, canEdit && !idpInactive, state.ui || {}, canShare)
        : profileView === "player-board"
          ? renderIdpPlayerBoardPage(detail, canEdit && !idpInactive, state.ui || {}, { canShare })
        : profileView === "goals"
          ? renderProfileGoalsPage(detail, canEdit && !idpInactive, options)
        : profileView === "history"
          ? renderProfileHistoryPage(detail, options)
          : renderProfileDevelopment(detail, ui, options, focus, canEdit && !idpInactive, canShare, idpInactive)}
      ${renderActionOverlay(state, focus, canEdit && !idpInactive, options)}
      ${renderIdpClipPreviewOverlay(detail, state.ui || {}, canShare, canEdit)}
    </section>
  `;
}

export function renderIdpWorkspace(state = {}, options = {}) {
  const canEdit = Boolean(options.canEdit);
  const ui = { ...defaultUiState, ...(state.ui || {}) };
  const hasSelectedPlayer = Boolean(ui.selectedPlayerId);
  return `
    <section class="idp-shell${hasSelectedPlayer ? " is-profile-mode" : " is-overview-mode"}">
      ${renderWorkspaceHeader(state, canEdit, options)}
      ${ui.loading ? `<div class="idp-notice is-loading platform-inline-toast" role="status" aria-live="polite">Loading player development plans.</div>` : ""}
      ${ui.error ? `<div class="idp-notice is-warning">${escapeHtml(ui.error)}</div>` : ""}
      ${ui.message ? `<div class="idp-notice platform-inline-toast is-success" role="status" aria-live="polite">${escapeHtml(ui.message)}</div>` : ""}
      ${hasSelectedPlayer ? renderPlayerProfile(state, canEdit, options) : renderOverviewBoard(state, ui, options)}
    </section>
  `;
}
