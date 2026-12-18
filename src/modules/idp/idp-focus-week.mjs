import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { formatGoalDate, formatGoalValue, goalProgress, recentCoachCheckins } from "./idp-goal-progress.mjs";

// Staff's weekly report uses the team's calendar. Render its date-only bounds without a timezone shift.
const teamDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const goalsLink = '<button class="idp-week-goals" type="button" data-idp-profile-view="goals">View goals</button>';

function reportPeriod({ weekStart, weekEnd }, today) {
  const start = Date.parse(weekStart);
  const end = Date.parse(weekEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return "";
  const current = weekStart <= today && today <= weekEnd;
  const range = (current ? shortDate : fullDate).formatRange(start, end);
  return `<span class="idp-week-label">${current ? "This week" : "Weekly attempts"}</span><span>${range}</span>`;
}

function renderAttempts({ total, target }) {
  const value = Math.min(total, target);
  const unit = target === 1 ? "attempt" : "attempts";
  const bar = target <= 20
    ? Array.from({ length: target }, (_, index) => `<span${index < value ? ' class="is-filled"' : ""}></span>`).join("")
    : `<span style="--idp-week-percent:${100 * value / target}%"></span>`;
  return `<div>
    <div class="idp-week-row"><span>Player reported</span>
      <span class="idp-week-count"><strong>${total}</strong> / ${target} ${unit}</span>
    </div>
    <div class="idp-week-meter" role="meter" aria-label="Player-reported attempts" aria-valuemin="0"
      aria-valuenow="${value}" aria-valuemax="${target}" aria-valuetext="${total} of ${target} ${unit}">${bar}</div>
  </div>`;
}

function renderMetric(goal) {
  const progress = goalProgress(goal);
  const current = formatGoalValue(goal.currentValue, goal.unit);
  const target = formatGoalValue(goal.targetValue, goal.unit);
  return `<div>
    <div class="idp-week-row">
      <span>${escapeHtml(goal.metricLabel || "Progress")}</span>
      <span class="idp-week-count">Now <b>${escapeHtml(current)}</b>${target === "—" ? "" : ` · Target <b>${escapeHtml(target)}</b>`}</span>
    </div>
    ${progress === null ? "" : `<div class="idp-week-meter" role="meter" aria-label="Goal progress" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100"><span style="--idp-week-percent:${progress}%"></span></div>`}
  </div>`;
}

function renderCoach(goal, detail, canEdit, today, tracking) {
  const [last] = recentCoachCheckins(detail, goal.id);
  const date = last?.checkinOn || last?.createdAt?.slice(0, 10);
  const compact = date?.slice(0, 4) === today.slice(0, 4) && Number.isFinite(Date.parse(date));
  const when = compact ? shortDate.format(Date.parse(date)) : formatGoalDate(date);
  const unit = goal.unit || (tracking ? (last?.value === 1 ? "attempt" : "attempts") : "");
  const value = last ? formatGoalValue(last.value, unit) : "None yet";
  const row = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5H6a2 2 0 0 0-2 2v13h16V7a2 2 0 0 0-2-2h-2M8 13l2.5 2.5L16 10"/><rect x="8" y="3" width="8" height="4" rx="1"/></svg>
    <span>Coach check-in${when ? ` <time datetime="${escapeHtml(date)}">· ${escapeHtml(when)}</time>` : ""}</span>
    <strong>${escapeHtml(value)}</strong>`;
  return canEdit
    ? `<button type="button" class="idp-week-checkin" data-idp-goal-checkin="${escapeHtml(goal.id)}" aria-haspopup="dialog">${row}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`
    : `<div class="idp-week-checkin">${row}</div>`;
}

export function renderFocusWeek(goals, { canEdit = false, detail = {}, today = teamDay.format(new Date()) } = {}) {
  const reports = new Map((detail.playerGoalAttempts || []).filter((item) =>
    Number.isSafeInteger(item?.target) && item.target > 0 && Number.isSafeInteger(item.total) && item.total >= 0
  ).map((item) => [item.goalId, item]));
  const active = goals.filter((goal) => goal.id && ["active", "at_risk"].includes(goal.status || "active"));
  // Feature a real weekly report before a goal with no report. Break ties by goal role.
  const trackingRank = (goal) => reports.has(goal.id) ? 0 : goal.playerTracksAttempts ? 1 : 2;
  const roleRank = (goal) => goal.goalRole === "primary" ? 0 : goal.goalRole === "leadership" ? 2 : 1;
  const [goal] = active.sort((a, b) => trackingRank(a) - trackingRank(b) || roleRank(a) - roleRank(b));
  if (!goal) return `<div class="idp-focus-week is-empty">
    <span>No active goal linked to the main focus</span>${goalsLink}
  </div>`;
  const report = reports.get(goal.id);
  const heading = report && reportPeriod(report, today);
  const tracking = Boolean(report || goal.playerTracksAttempts);
  return `<div class="idp-focus-week">
    <div class="idp-week-heading">
      <div class="idp-week-row">${heading || `<span class="idp-week-label">Goal progress</span><span>${escapeHtml(goal.cadence || "")}</span>`}
        ${active.length > 1 ? '<button class="idp-week-goals" type="button" data-idp-profile-linked="goal">View linked goals</button>' : ""}
      </div>
      <h3>${escapeHtml(goal.title || "Development goal")}</h3>
    </div>
    ${report ? renderAttempts(report) : tracking ? "<span>Player report unavailable</span>" : renderMetric(goal)}
    ${renderCoach(goal, detail, canEdit, today, tracking)}
  </div>`;
}
