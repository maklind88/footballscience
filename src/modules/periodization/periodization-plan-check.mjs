import { getSchedulePlannerTone } from "../schedule/events.mjs";
import { plannedSessionBlocks } from "./periodization-day-details.mjs";

// Sessions are keyed by date, not by Schedule event. Never infer an end from the next activity.
export function trainingSlot(time) {
  const range = /^(\d{1,2}):([0-5]\d)\s*[-\u2013\u2014]\s*(\d{1,2}):([0-5]\d)$/.exec(String(time ?? "").trim());
  if (!range) return null;
  const [, startHour, startMinute, endHour, endMinute] = range.map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  if (startHour > 23 || endHour > 23 || end <= start) return null;
  return { start, end, minutes: end - start };
}

export function isTeamTraining(event) {
  if (event?.type !== "training" || getSchedulePlannerTone(event) !== "training") return false;
  const title = String(event.title || "").trim();
  return !/^(lift|gym|idp)\b/i.test(title) || /\btraining\b/i.test(title);
}

export function checkWeekPlan(days, sessions) {
  const issues = [];
  const unchecked = [];
  let trainingDays = 0;
  for (const { date, dateValue, day, isOffDay, isMatchDay, events } of days) {
    if (isOffDay || isMatchDay || events.some(event => event.type === "match")) continue;
    const training = events.filter(isTeamTraining);
    const planned = /^training\b/i.test(day.daySchedule || day.sessionType || "");
    if (!training.length && (!planned || events.some(event => event.type === "training"))) continue;
    if (/^(off|recovery|travel day|match)$/i.test(day.daySchedule || "")) continue;

    trainingDays++;
    const label = date.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });
    const report = (icon, title, detail) => issues.push({ dateValue, label, icon, title, detail });
    const slot = training.length === 1 ? trainingSlot(training[0].time)?.minutes : 0;
    const session = sessions[dateValue];
    const blocks = plannedSessionBlocks(session);
    if (session && (!Array.isArray(session.blocks) || (session.date && session.date !== dateValue))) {
      unchecked.push(label);
    } else if (!blocks.length) {
      report("session-planner", "No blocks", slot ? `${slot} min scheduled · No session blocks` : "No exercises planned in Session Planner");
    } else if (!slot || blocks.some(block => !Number.isSafeInteger(Number(block.minutes)) || Number(block.minutes) <= 0)) {
      unchecked.push(label);
    } else {
      const minutes = blocks.reduce((total, block) => total + Number(block.minutes), 0);
      if (minutes > slot) report("clock", `${minutes - slot} min over`, `${minutes} min planned · ${slot} min scheduled`);
    }
    if (!String(day.physicalLoad || "").trim()) report("performance-room", "No load", "Physical load not set in Periodization");
  }
  return { trainingDays, issues, unchecked };
}

export function renderPlanCheck(days, sessions, escape, renderIcon = () => "") {
  if (!sessions) return null;
  const { trainingDays, issues, unchecked } = checkWeekPlan(days, sessions);
  if (!trainingDays) return null;
  const id = "periodization-check-" + escape(days[0].dateValue);
  const badge = issues.length ? `<b class="periodization-check-count">${issues.length}</b>` : "";
  const label = issues.length ? `Plan Check: ${issues.length} ${issues.length === 1 ? "item" : "items"} to review` : "Plan Check";
  const button = `<button type="button" data-periodization-check aria-controls="${id}" aria-expanded="false"
    aria-label="${label}" title="Plan Check">
    <svg class="lucide lucide-list-checks" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>
    </svg>${badge}
  </button>`;
  const rows = issues.map(({ dateValue, label, icon, title, detail }) => `
    <button type="button" data-periodization-check-date="${escape(dateValue)}" id="${id}-${escape(dateValue)}-${icon}">
      <span class="periodization-check-icon" aria-hidden="true">${renderIcon(icon)}</span>
      <strong>${escape(label)} · ${escape(title)}</strong>
      <small>${escape(detail)}</small>
    </button>`).join("");
  const note = unchecked.length ? `<p>Time not compared: ${escape(unchecked.join(" · "))}</p>` : "";
  const empty = unchecked.length ? "No other issues found." : "No planning issues found.";
  const panel = `<div class="periodization-plan-check" id="${id}" hidden>
    ${rows || `<p>${empty}</p>`}${note}
  </div>`;
  const missingLoad = new Set(issues.filter(issue => issue.icon === "performance-room").map(issue => issue.dateValue));
  return { button, panel, missingLoad };
}
