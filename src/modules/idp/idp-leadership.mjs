import { escapeHtml, isInactiveIdpProfile, renderOverviewPlayerAvatar } from "./idp-view-helpers.mjs";

export function leadershipAccess(payload) {
  if (payload?.canManageLeadership !== true) return null;
  const coach = payload.leadershipCoach;
  return { name: coach?.name || "", role: coach?.role || "Head of Leadership" };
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

function progress(profile, goal) {
  if (isInactiveIdpProfile(profile)) return ["IDP paused", "muted", 6];
  if (!goal) return ["Not assigned", "muted", 5];
  const reflection = goal.latestReflection;
  if (reflection?.id && !reflection.hasCoachReply) {
    if (!reflection.staffSeenAt) return ["New reflection", "new", 0];
    return ["Ready for reply", "new", 1];
  }
  if (!goal.shared) return ["Not shared", "draft", 2];
  if (!reflection?.id) return ["Awaiting reflection", "waiting", 3];
  return ["Replied", "done", 4];
}

function row({ profile, goal, status }) {
  const [label, tone] = status;
  const player = profile.playerName || "Player";
  const id = goal?.id || "";
  const thread = goal?.latestReflection;
  const button = (action, title) => `<button type="button" data-idp-leadership-action="${action}" aria-label="${title} · ${escapeHtml(player)}${goal ? " · " + escapeHtml(goal.title) : ""}">${title}</button>`;
  return `<tr data-idp-leader-player="${escapeHtml(profile.playerId)}" data-idp-leader-goal="${escapeHtml(id)}">
    <th scope="row"><span class="idp-leader-profile">${renderOverviewPlayerAvatar(profile)}<strong>${escapeHtml(player)}</strong></span></th>
    <td class="idp-leader-title">${escapeHtml(goal?.title || "—")}</td>
    <td><span class="idp-leader-status is-${tone}">${label}</span></td>
    <td><div class="idp-leader-tools">${isInactiveIdpProfile(profile) ? "" : [
      button("edit", !goal ? "Assign focus" : goal.shared ? "Edit" : "Review & share"),
      thread?.id ? button("thread", thread.hasCoachReply ? "View reply" : "Reply") : "",
    ].join("")}</div></td>
  </tr>`;
}

export function renderLeadershipBoard(state, ui) {
  const coach = state.leadership;
  const query = String(ui.searchQuery || "").trim().toLowerCase();
  const rows = state.dashboardPlayers.flatMap(({ profile, leadershipGoals }) => {
    const goals = leadershipGoals?.filter(goal => goal?.id);
    return (goals?.length ? goals : [null]).map(goal => ({ profile, goal, status: progress(profile, goal) }));
  }).filter(({ profile, goal, status }) =>
    [profile.playerName, profile.squadNumber, goal?.title, status[0]].join(" ").toLowerCase().includes(query)
  ).sort((a, b) => a.status[2] - b.status[2]);
  return `<section class="idp-overview-board idp-leader-board" aria-label="Leadership">
    <div class="idp-leader-header">
      <div><h2>Leadership</h2>
        <span>${coach.name ? escapeHtml(coach.name + " · " + coach.role) : "Leadership coach unavailable"}</span>
      </div>
      <label class="idp-search-box">
        <span class="idp-search-icon" aria-hidden="true"></span>
        <input data-idp-search value="${escapeHtml(ui.searchQuery)}" placeholder="Player, focus or status" aria-label="Search by player, leadership focus or status">
      </label>
      <button type="button" data-idp-leadership-action="refresh">Refresh</button>
    </div>
    <table aria-label="Leadership assignments">
      <thead><tr><th>Player</th><th>Leadership focus</th><th>Status</th><th>Next step</th></tr></thead>
      <tbody>${rows.map(row).join("")}</tbody>
    </table>
    ${rows.length ? "" : '<p class="idp-empty-row">No players match this search.</p>'}
  </section>`;
}
