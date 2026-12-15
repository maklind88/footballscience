import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

function numericGoalValue(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function formatGoalValue(value, unit = "") {
  const number = numericGoalValue(value);
  if (number === null) return "—";
  if (!unit) return String(number);
  return /^[%/]/.test(unit) ? `${number}${unit}` : `${number} ${unit}`;
}

export function goalProgress(goal = {}) {
  if (goal.status === "achieved") return 100;
  const baseline = numericGoalValue(goal.baselineValue);
  const current = numericGoalValue(goal.currentValue);
  const target = numericGoalValue(goal.targetValue);
  if (current === null || target === null) return null;
  if (current === target) return 100;

  // Without a baseline only a share of a positive target can be shown.
  if (baseline === target || (baseline === null && target <= 0)) return null;
  const start = baseline ?? 0;
  const fraction = (current - start) / (target - start);
  return fraction >= 1 ? 100 : Math.max(0, Math.min(99, Math.round(fraction * 100)));
}

export function recentCoachCheckins(detail, goalId) {
  if (!goalId || !Array.isArray(detail.goalCheckins)) return [];
  const day = (entry) => entry.checkinOn || entry.createdAt?.slice(0, 10) || "";
  return detail.goalCheckins
    .filter((entry) => entry?.goalId === goalId && entry.entrySource !== "player_attempts")
    .sort((a, b) => day(b).localeCompare(day(a)) || (b.createdAt || "").localeCompare(a.createdAt || ""))
    .slice(0, 5);
}

function renderMeter(goal) {
  const percent = goalProgress(goal);
  if (percent === null) {
    const message = numericGoalValue(goal.targetValue) === null ? "No numeric target"
      : numericGoalValue(goal.currentValue) === null ? "Awaiting a value" : "No measurable range";
    return `<small>${message}</small>`;
  }
  const shareOfTarget = numericGoalValue(goal.baselineValue) === null && goal.status !== "achieved" && goal.targetValue > 0;
  const label = `${percent}% ${shareOfTarget ? "of target" : "progress"}`;
  return `<div class="idp-goal-meter" role="meter" aria-label="Goal progress"
    aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${label}">
      <span style="width:${percent}%"></span>
    </div><b aria-hidden="true">${label}</b>`;
}

export function renderGoalProgress(goal, metricLabel) {
  const values = [["Baseline", goal.baselineValue], ["Now", goal.currentValue], ["Target", goal.targetValue]];
  const hasValues = values.some(([, value]) => numericGoalValue(value) !== null);
  return `<div class="idp-goal-progress">${renderMeter(goal)}</div>
    <div class="idp-goal-metrics">
      <span><small>Metric · ${escapeHtml(goal.cadence || "weekly")}</small><strong>${escapeHtml(metricLabel)}</strong></span>
      ${hasValues ? values.map(([label, value]) =>
        `<span><small>${label}</small><strong>${escapeHtml(formatGoalValue(value, goal.unit))}</strong></span>`
      ).join("") : ""}
    </div>`;
}

const goalDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function formatGoalDate(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? goalDate.format(time) : value;
}

function checkinDate(entry) {
  const date = entry.checkinOn || entry.createdAt?.slice(0, 10);
  if (!date) return "";
  return `<time datetime="${escapeHtml(date)}">${escapeHtml(formatGoalDate(date))}</time>`;
}

function checkinNote(entry) {
  const confidence = numericGoalValue(entry.confidence);
  const context = [entry.statusSnapshot?.replaceAll("_", " "), confidence ? `Confidence ${confidence}/5` : ""].filter(Boolean);
  return `${entry.note ? `<small>${escapeHtml(entry.note)}</small>` : ""}
    ${context.length ? `<small class="idp-goal-checkin-context">${escapeHtml(context.join(" · "))}</small>` : ""}`;
}

export function renderCoachCheckins(goal, detail) {
  const [latest, ...earlier] = recentCoachCheckins(detail, goal.id);
  if (!latest) return `<small>${goal.dueOn ? `Due ${escapeHtml(formatGoalDate(goal.dueOn))}` : "No check-in yet"}</small>`;

  const date = checkinDate(latest);
  const previous = earlier.find((entry) => numericGoalValue(entry.value) !== null);
  const trend = numericGoalValue(latest.value) === null ? "" : [previous, latest]
    .filter(Boolean).map((entry) => formatGoalValue(entry.value, goal.unit)).join(" → ");
  return `<div class="idp-goal-checkin-line">
      <small>Coach check-in${date ? ` · ${date}` : ""}</small>
      ${trend ? `<strong>${escapeHtml(trend)}</strong>` : ""}
    </div>
    ${checkinNote(latest)}
    ${earlier.length ? `<details class="idp-goal-history">
      <summary>Previous check-ins</summary>
      <ol>${earlier.map((entry) => `<li>
        <div class="idp-goal-checkin-line">
          ${checkinDate(entry)}
          ${numericGoalValue(entry.value) === null ? "" : `<strong>${escapeHtml(formatGoalValue(entry.value, goal.unit))}</strong>`}
        </div>
        ${checkinNote(entry)}
      </li>`).join("")}</ol>
    </details>` : ""}`;
}
