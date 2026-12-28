import { normalizeText, escapeHtml, newestFirst, renderWorkflowMore } from "./idp-view-helpers.mjs";
import { formatGoalDate, renderGoalProgress, renderCoachCheckins } from "./idp-goal-progress.mjs";
import { canSharePlayerDevelopment, renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import { statusTone } from "./idp-status-presentation.mjs";
import { idpGoalRoles } from "./constants/idp-options.mjs";
import { renderEmptyDevelopmentSlot } from "./idp-development-slot.mjs";

export function goalRoleLabel(role = "supporting") {
  return {
    primary: "Primary",
    supporting: "Supporting",
    leadership: "Leadership",
  }[normalizeText(role, "supporting").toLowerCase()] || "Supporting";
}

export function goalMetricLabel(type = "observation") {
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

export function goalSlotRole(goal) {
  if (goal.category === "Leadership") return "leadership";
  return idpGoalRoles.includes(goal.goalRole) ? goal.goalRole : "supporting";
}

function renderGoalSlots(goals, detail, canEdit, options, preview = false) {
  const card = (goal) => renderGoalCard(goal, detail, canEdit, options);
  return idpGoalRoles.map((role) => {
    const label = `${goalRoleLabel(role)} goal`;
    const slotGoals = goals.filter((goal) => goalSlotRole(goal) === role);
    if ((preview || options.linkedGoalsOnly) && !slotGoals.length) return "";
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

export function renderProfileGoalPanel(detail, canEdit, options) {
  const goals = activeGoals(detail);
  if (!goals.length) return "";
  return `<article class="idp-goals-board idp-profile-goal-panel" aria-label="Development goals">
    ${renderGoalSlots(goals, detail, canEdit, options, true)}
  </article>`;
}

export function renderProfileGoalsPage(detail = {}, canEdit = false, options = {}) {
  const goals = activeGoals(detail);
  return `
    <section class="idp-profile-subpage idp-profile-goals-page">
      <div class="idp-goals-board">
        ${renderGoalSlots(goals, detail, canEdit, options)}
      </div>
    </section>
  `;
}
