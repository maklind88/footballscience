import {
  escapeHtml,
  normalizeText,
  initialsFromName,
  defaultUiState,
  activeFocus,
  isInactiveIdpProfile,
  primaryOwnerId,
  profilePositionLabel,
  formatStaffName,
  renderPlayerHeaderMark,
  renderPlayerStatusBadge,
  playerSquadNumber,
  renderOverviewPlayerAvatar,
  daysUntil,
  upcomingReviewLabel,
  ownerFilterItems,
  optionList,
} from "./idp-view-helpers.mjs";
import { coachLabel, statusTone } from "./idp-status-presentation.mjs";
import { reviewContext } from "./idp-review.mjs";
import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { leadershipSelected, renderLeadershipBoard, renderLeadershipSwitch } from "./idp-leadership.mjs";

function renderFilterDropdown({
  filter = "",
  selected = "All",
  items = [],
  openFilterMenu = "",
  ariaLabel = "Filter",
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
        <div class="idp-filter-menu" role="listbox" aria-label="${escapeHtml(ariaLabel)}">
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

export function renderWorkspaceHeader(state = {}, canEdit = false, options = {}, view = null) {
  const ui = { ...defaultUiState, ...(state.ui || {}) };
  const hasSelectedPlayer = Boolean(ui.selectedPlayerId);
  const detail = state.playerDetail || {};
  const profile = detail.profile || {};
  const focus = view?.selected || activeFocus(detail, state.ui?.selectedFocusId);
  if (hasSelectedPlayer && profile.playerId === ui.selectedPlayerId) {
    const idpInactive = isInactiveIdpProfile(profile);
    const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
    const playerSummary = state.dashboardPlayers?.find((entry) => entry.profile?.playerId === profile.playerId);
    const ownerId = detail.pending
      ? primaryOwnerId(playerSummary?.profile || profile, playerSummary?.focus || {})
      : primaryOwnerId(profile, focus || {});
    const status = idpInactive ? "No Active IDP"
      : playerSummary?.overallStatus || activeFocus(detail)?.status || "No Active Focus";
    const position = profilePositionLabel(profile);
    const ownerLabel = formatStaffName(ownerId, options);
    const headerActions = detail.pending ? "" : [
      renderCoachAssist(detail, profile, focus, idpInactive, canEdit, view),
      renderStageQuickActions(canEdit, focusId, idpInactive),
    ].filter(Boolean).join("");
    return `
      <header class="idp-header is-player-context workspace-top-card">
        <div class="idp-title-lockup workspace-top-card__identity">
          ${renderPlayerHeaderMark(profile)}
          <div class="workspace-top-card__copy">
            <div class="idp-profile-header-name">
              <h1 class="workspace-top-card__title">${escapeHtml(profile.playerName || "Player")}</h1>
              ${ui.loading ? "" : renderPlayerStatusBadge(status, profile.playerName || "Player", { inProfile: true })}
            </div>
            <div class="idp-profile-header-meta">
              <span>${escapeHtml(position)}</span>
              ${detail.pending && !ownerId ? "" : `<span class="idp-profile-header-coach"><small>IDP Coach</small> <strong>${escapeHtml(ownerLabel)}</strong></span>`}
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
      ${renderLeadershipSwitch(state, options)}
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

function trainingLink(rows, playerId) {
  const relevant = (rows || []).filter(row => row.playerId === playerId && row.status !== "removed");
  const row = relevant.find(r => r.status === "pending" && r.available) || relevant[0];
  if (!row) return "";
  const label = { pending: row.available ? "New IDP exercise" : "Check availability", changed: "Review exercise",
    approved: "IDP planned", completed: "IDP completed", missed: "IDP not completed" }[row.status];
  if (!label) return "";
  return `<button type="button" data-idp-training-link class="idp-training-link" title="Open Player Board · ${escapeHtml(row.date)}">${label} ↗</button>`;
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
      <div class="idp-overview-row is-${escapeHtml(tone)}${active ? " is-active" : ""}" role="row" data-idp-player="${escapeHtml(profile.playerId)}" data-idp-assigned="${Boolean(profile.ownerId && String(profile.ownerId).toLowerCase() === String(options.currentUser?.id || "").toLowerCase())}">
        <span class="idp-overview-player" role="cell">
          <button type="button" class="idp-overview-player-button" aria-label="${escapeHtml(playerName)}">
            ${renderOverviewPlayerAvatar(profile)}
            <strong>${escapeHtml(playerName)}</strong>
          </button>
        </span>
        <span class="idp-overview-status" role="cell">
          ${renderPlayerStatusBadge(entry.overallStatus, playerName)}
          ${idpInactive ? "" : trainingLink(state.trainingRows, profile.playerId)}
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

export function buildFocusAreaSummary(focus = null) {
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

function renderAssistAction(action, status, canEdit, scopedId) {
  if (!action || (!action.profileView && !canEdit)) return "";
  const kind = { goals: "goal", "clip-bank": "clip" }[action.profileView];
  const target = scopedId && kind
    ? `data-idp-profile-linked="${kind}" data-focus-id="${escapeHtml(scopedId)}"`
    : action.profileView
    ? `data-idp-profile-view="${escapeHtml(action.profileView)}"${action.profileView === "clip-bank" ? " data-idp-clip-status" : ""}`
    : `data-idp-action="${escapeHtml(action.action)}"`;
  return `<button type="button" ${target} aria-labelledby="idp-coach-assist-label" aria-describedby="idp-coach-assist-status">
    <span>
      <strong id="idp-coach-assist-label">${escapeHtml(action.label)}</strong>
      <small id="idp-coach-assist-status">${escapeHtml(status)}</small>
    </span>
  </button>`;
}

function renderCoachAssist(detail, profile, focus, idpInactive, canEdit, view) {
  const scopedId = view?.selected?.id;
  const scope = scopedId ? { ...view.observations, clipBank: view.links.get(scopedId).clip } : detail;
  const assist = buildCoachAssist(scope, profile, focus, idpInactive);
  const button = renderAssistAction(assist.action, assist.status, canEdit, scopedId) || renderAssistAction(assist.fallback, assist.status, canEdit, scopedId);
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

export function renderOverviewBoard(state = {}, ui = defaultUiState, options = {}) {
  if (leadershipSelected(state, options)) return renderLeadershipBoard(state, ui);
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
