import { escapeHtml, isInactiveIdpProfile, renderOverviewPlayerAvatar } from "./idp-view-helpers.mjs";

export function leadershipAccess(payload) {
  if (payload?.canManageLeadership !== true) return null;
  const coach = payload.leadershipCoach;
  return { name: coach?.name || "", role: coach?.role || "Leadership coach" };
}

export function leadershipSelected(state, options) {
  return Boolean(state.leadership && (state.ui?.overviewMode === "leadership"
    || (!state.ui?.overviewMode && options.currentUser?.role === "performance")));
}

export function renderLeadershipSwitch(state, options) {
  if (!state.leadership) return "";
  const selected = leadershipSelected(state, options);
  return `<nav class="idp-leadership-switch" aria-label="Development overview">
    <button type="button" data-idp-overview-mode="plans" aria-pressed="${!selected}">IDP</button>
    <button type="button" data-idp-overview-mode="leadership" aria-pressed="${selected}">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8" aria-hidden="true">
        <circle cx="12" cy="7" r="3.5"/><path d="M5 20v-1a7 6 0 0 1 14 0v1M4 6a3 3 0 0 0 0 6m-3 6a5 5 0 0 1 3-4M20 6a3 3 0 0 1 0 6m3 6a5 5 0 0 0-3-4"/>
      </svg>Leadership
    </button>
  </nav>`;
}

export function waitingReplies(goal) {
  if (!goal?.shared || goal.completed) return 0;
  return goal.needsReplyCount ?? Number(Boolean(goal.latestReflection?.id && !goal.latestReflection.hasCoachReply));
}

export function playerChallenges(entry) {
  return (entry.leadershipGoals || []).filter(goal => goal?.id).sort((a, b) =>
    Number(!!a.completed) - Number(!!b.completed) ||
    Number(!!waitingReplies(b)) - Number(!!waitingReplies(a)) ||
    Number(!!b.isMain) - Number(!!a.isMain) || Number(b.shared) - Number(a.shared));
}

function progress(profile, active, pending) {
  if (isInactiveIdpProfile(profile)) return ["IDP paused", "muted", 5];
  if (pending) return ["Needs reply", "new", 0];
  if (!active) return ["Assign", "assign", 4];
  if (!active.shared) return ["Draft", "draft", 1];
  if (!active.latestReflection?.id) return ["Awaiting player", "waiting", 2];
  return ["Replied", "done", 3];
}

export function leadershipRows(state) {
  return state.dashboardPlayers.map(entry => {
    const { profile } = entry;
    const goals = playerChallenges(entry);
    const active = goals.find(goal => !goal.completed);
    const pending = isInactiveIdpProfile(profile) ? 0 : goals.reduce((count, goal) => count + waitingReplies(goal), 0);
    return { profile, goals, active, pending, status: progress(profile, active, pending) };
  }).sort((a, b) => a.status[2] - b.status[2]);
}

function row({ profile, goals, active, pending, status }, ui, index) {
  const [label, tone] = status;
  const paused = isInactiveIdpProfile(profile);
  const open = !paused && profile.playerId === ui.leaderPlayer;
  const goal = (open && goals.find(item => item.id === ui.leaderGoal)) || active;
  const title = active?.title || (goals.length ? "No active challenge" : "No challenge yet");
  const panelId = `idp-leader-panel-${index}`;
  const attrs = paused ? "" : `type="button" data-idp-leadership-action="toggle" aria-expanded="${open}"${open ? ` aria-controls="${panelId}"` : ""}`;
  const tag = paused ? "div" : "button";
  return `<div data-idp-leader-player="${escapeHtml(profile.playerId)}" data-idp-leader-goal="${escapeHtml(goal?.id)}">
    <${tag} class="idp-leader-row" ${attrs}>
      ${renderOverviewPlayerAvatar(profile)}
      <span class="idp-leader-person"><strong>${escapeHtml(profile.playerName || "Player")}</strong>
        <span>${escapeHtml(title)}</span></span>
      <span class="idp-leader-status is-${tone}">${pending > 1 ? pending + " replies needed" : label}</span>
      ${paused ? "" : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'}
    </${tag}>
    ${open ? `<div class="idp-leader-panel" id="${panelId}" role="region" aria-label="Challenge for ${escapeHtml(profile.playerName)}"></div>` : ""}
  </div>`;
}

export function renderLeadershipBoard(state, ui) {
  const coach = state.leadership;
  const query = String(ui.searchQuery || "").trim().toLowerCase();
  const players = leadershipRows(state);
  const count = players.filter(player => player.pending).length;
  const needs = !!(ui.leaderNeeds && count);
  const rows = players.filter(({ profile, goals, pending, status }) =>
    (!needs || pending) && [profile.playerName, profile.squadNumber, status[0], ...goals.map(goal => goal.title)]
      .join(" ").toLowerCase().includes(query));
  return `<section class="idp-overview-board idp-leader-board" aria-label="Leadership">
    <div class="idp-leader-header">
      <div><h2>Leadership</h2>
        <span>${coach.name ? escapeHtml(coach.name + " · " + coach.role) : "Leadership coach unavailable"}</span>
      </div>
      <div class="idp-leader-filters" role="group" aria-label="Leadership players">
        <button type="button" data-idp-leadership-action="needs" aria-pressed="${needs}" ${count ? "" : "disabled"}>Needs reply · ${count}</button>
        <button type="button" data-idp-leadership-action="all" aria-pressed="${!needs}">All players</button>
      </div>
      <label class="idp-search-box">
        <span class="idp-search-icon" aria-hidden="true"></span>
        <input data-idp-search value="${escapeHtml(ui.searchQuery)}" placeholder="Player, focus or status" aria-label="Search by player, leadership focus or status">
      </label>
      <button type="button" data-idp-leadership-action="refresh" aria-label="Refresh Leadership" title="Refresh Leadership">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M3 11a9 9 0 0 1 15-6l3 3M21 3v5h-5M21 13a9 9 0 0 1-15 6l-3-3M3 21v-5h5"/></svg>
      </button>
    </div>
    <div class="idp-leader-list">${rows.map((item, index) => row(item, ui, index)).join("")}</div>
    ${rows.length ? "" : '<p class="idp-empty-row">No players match this search.</p>'}
  </section>`;
}
