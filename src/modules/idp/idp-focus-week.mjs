import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { formatGoalDate, formatGoalValue, goalProgress, recentCoachCheckins } from "./idp-goal-progress.mjs";

// Staff's weekly report uses the team's calendar. Render its date-only bounds without a timezone shift.
const teamDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function reportPeriod({ weekStart, weekEnd }, today) {
  const start = Date.parse(weekStart);
  const end = Date.parse(weekEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return "";
  const current = weekStart <= today && today <= weekEnd;
  const range = (current ? shortDate : fullDate).formatRange(start, end);
  return `<span class="idp-week-label">${current ? "This week" : "Weekly attempts"}</span><span>${range}</span>`;
}

function renderAttempts({ total, target }, period) {
  const value = Math.min(total, target);
  const unit = target === 1 ? "attempt" : "attempts";
  const bar = target <= 20
    ? Array.from({ length: target }, (_, index) => `<span${index < value ? ' class="is-filled"' : ""}></span>`).join("")
    : `<span style="--idp-week-percent:${100 * value / target}%"></span>`;
  return `<div class="idp-week-report">
    <div class="idp-week-row${period ? "" : " idp-week-compact"}"><span>Player reported</span>${period}</div>
    <div class="idp-week-attempts">
      <div class="idp-week-meter" role="meter" aria-label="Player-reported attempts" aria-valuemin="0"
        aria-valuenow="${value}" aria-valuemax="${target}" aria-valuetext="${total} of ${target} ${unit}">${bar}</div>
      <span class="idp-week-count"><strong>${total}</strong> / ${target} ${unit}</span>
    </div>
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
  const countUnit = last?.value === 1 ? "attempt" : "attempts";
  const unit = tracking && (!goal.unit || /^attempts?$/i.test(goal.unit)) ? countUnit : goal.unit;
  const value = last ? formatGoalValue(last.value, unit) : "None yet";
  const label = `Coach check-in for ${goal.title || "Development goal"} · ${value}${when ? ` · ${when}` : ""}`;
  const row = `<span class="idp-week-compact">Last coach check-in</span>
    <strong>${escapeHtml(value)}</strong>
    ${when ? `<time datetime="${escapeHtml(date)}">· ${escapeHtml(when)}</time>` : ""}`;
  return canEdit
    ? `<button type="button" class="idp-week-checkin" data-idp-goal-checkin="${escapeHtml(goal.id)}" aria-label="${escapeHtml(label)}" aria-haspopup="dialog">${row}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`
    : `<div class="idp-week-checkin">${row}</div>`;
}

function renderWeekGoal({ goal, report, period }, { detail, canEdit, today, commonPeriod }) {
  const focus = detail.focuses?.find((item) => item.id === (goal.focusId || goal.focus_id));
  const title = escapeHtml(goal.title || "Development goal");
  const tracking = Boolean(report || goal.playerTracksAttempts);
  const progress = report ? renderAttempts(report, commonPeriod ? "" : period)
    : tracking ? "<span>Player report unavailable</span>" : renderMetric(goal);
  return `<div class="idp-week-goal" role="group" aria-label="${title}">
    <div class="idp-week-heading">
      <div class="idp-week-row">
        ${focus ? `<span class="idp-week-label">${escapeHtml(focus.title || "Untitled focus")}</span>` : ""}
        ${!report && goal.cadence ? `<span class="idp-week-cadence">${escapeHtml(goal.cadence)}</span>` : ""}
      </div>
      <h3>${focus ? `<button type="button" data-idp-profile-linked="goal" data-focus-id="${escapeHtml(focus.id)}">${title}</button>` : title}</h3>
    </div>
    ${progress}
    ${renderCoach(goal, detail, canEdit, today, tracking)}
  </div>`;
}

export function renderFocusWeek(goals, { canEdit = false, detail = {}, today = teamDay.format(new Date()) } = {}) {
  const active = goals.filter((goal) => goal.id && ["active", "at_risk"].includes(goal.status || "active"));
  if (!active.length) return "";
  const reports = new Map((detail.playerGoalAttempts || []).filter((item) =>
    Number.isSafeInteger(item?.target) && item.target > 0 && Number.isSafeInteger(item.total) && item.total >= 0
  ).map((item) => [item.goalId, item]));
  const rows = active.map((goal) => {
    const report = reports.get(goal.id);
    const period = report && reportPeriod(report, today);
    return { goal, report: period ? report : null, period };
  });
  // A shared date and source are accurate only when every goal has the same report window.
  const first = rows[0].report;
  const commonPeriod = first && rows.every(({ report }) =>
    report?.weekStart === first.weekStart && report.weekEnd === first.weekEnd
  ) ? rows[0].period : "";
  return `<div class="idp-focus-week">
    <div class="idp-week-head">
      <div class="idp-week-row">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h1m3 0h1M7 17h2m3 0h1"/></svg>
        ${commonPeriod || "Active goals"}
      </div>
      <div class="idp-week-row">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
        ${commonPeriod ? "Player reported" : "Progress"}
      </div>
      <div class="idp-week-row">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5H6a2 2 0 0 0-2 2v13h16V7a2 2 0 0 0-2-2h-2M8 13l2.5 2.5L16 10"/><rect x="8" y="3" width="8" height="4" rx="1"/></svg>
        Last coach check-in
      </div>
    </div>
    ${rows.map((row) => renderWeekGoal(row, { detail, canEdit, today, commonPeriod })).join("")}
  </div>`;
}
