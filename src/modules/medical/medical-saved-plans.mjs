import { defaultEscapeHtml as text } from "../../core/default-escape-html.mjs";
import { medicalPlanDays } from "./medical-plan-window.mjs";
import { dateLabel, programDates } from "./medical-rtp-program-resources-renderer.mjs";
import { getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";

function timeline(plan, today, active) {
  const total = medicalPlanDays(plan.startDate, plan.endDate);
  const current = medicalPlanDays(plan.startDate, today);
  if (!Number.isInteger(total) || total <= 0) return "";
  const inRange = active && current >= 1 && current <= total;
  const label = inRange ? `Day ${current} of ${total}` : `${total} calendar day${total === 1 ? "" : "s"}`;
  return `<section class="saved-window" aria-label="Plan dates">
    <div><span>Start date</span><time datetime="${text(plan.startDate)}">${dateLabel(plan.startDate)}</time></div>
    <strong>${label}</strong>
    <div><span>End date</span><time datetime="${text(plan.endDate)}">${dateLabel(plan.endDate)}</time></div>
    ${inRange ? `<div class="saved-track" aria-hidden="true"><i style="width:${100 * current / total}%"></i></div>` : ""}
  </section>`;
}

function programDetails(plan) {
  const tracker = getMedicalRtpTrackerSummary(plan);
  const groups = [
    ["Next step", plan.rtpProgramNextSteps], ["Hold rules", plan.rtpProgramHoldRules],
    ["Gate criteria", plan.rtpProgramGateCriteria], ["Exercise starters", plan.rtpProgramExercises],
    ["Load focus", plan.rtpProgramLoadText], ["Phases", plan.rtpProgramPhases],
    ["Risk factors", plan.rtpProgramRiskFactors], ["Warning points", plan.rtpProgramWarningPoints],
  ];
  return `<details class="saved-rtp">
    <summary>RTP program${tracker.total ? `<span>${text(tracker.completionLabel)}</span>` : ""}</summary>
    <dl>
      <div><dt>RTP Library source</dt><dd>${text(plan.rtpLibraryProfileName || "Medical starter")}</dd></div>
      ${plan.rtpLibraryEvidenceLevel ? `<div><dt>Evidence</dt><dd>${text(plan.rtpLibraryEvidenceLevel)}</dd></div>` : ""}
      ${tracker.total ? `<div><dt>Tracker</dt><dd>${text(tracker.nextDecision)}
        <br>${tracker.counts.hold} hold / ${tracker.counts["in-progress"]} active / ${tracker.counts.passed} passed</dd></div>` : ""}
      ${groups.map(([label, values]) => {
        const items = Array.isArray(values) ? values.filter(Boolean) : [];
        return items.length ? `<div><dt>${label}</dt>${items.map(item => `<dd>${text(item)}</dd>`).join("")}</div>` : "";
      }).join("")}
    </dl>
    <small>Private Medical program. Share only coach-safe status separately.</small>
  </details>`;
}

function actions(plan) {
  const id = text(plan.id);
  return `<div class="saved-actions">
    <button type="button" data-medical-edit-injury-plan="${id}" aria-label="Edit availability plan">Edit</button>
    <button type="button" data-medical-delete-injury-plan="${id}" aria-label="Archive injury plan">Archive</button>
  </div>`;
}

function facts(plan, { today, phase, cleared, status, canEdit }, active) {
  const review = dateLabel(plan.reviewDate);
  const overdue = active && review && plan.reviewDate < today;
  const dueToday = active && review && plan.reviewDate === today;
  const reviewLabel = overdue ? "Review overdue" : dueToday ? "Review today" : active ? "Next review" : "Review date";
  const reviewAction = active && canEdit
    ? `<button type="button" data-medical-edit-injury-plan="${text(plan.id)}" data-medical-rtp-focus="review-date"
         aria-label="${review ? "Edit review date, " + review : "Set review date"} for ${text(plan.injuryType)}"
         title="${review ? "Edit review date" : "Set review date"}">${review || "Set review date"}</button>`
    : review || "Not scheduled";
  return `<dl class="saved-facts">
    <div><dt>Participation</dt><dd>${text(plan.participation)}% <span>${text(status(plan.status).label)}</span></dd></div>
    <div><dt>RTP phase</dt><dd>${text(phase(plan.rtpPhase).label)}</dd></div>
    <div${overdue ? ' class="saved-overdue"' : ""}><dt>${reviewLabel}</dt><dd>${reviewAction}</dd></div>
    <div><dt>Clearance</dt><dd>${cleared(plan) ? "Checks passed" : "Pending"}</dd></div>
  </dl>`;
}

export function renderSavedPlan(plan, context) {
  const { today, isActive, canEdit, hasProgram } = context;
  const active = isActive(plan, today);
  const name = text(plan.injuryType || "Medical plan");
  const period = active ? "Active" : plan.startDate > today ? "Upcoming" : plan.endDate < today ? "Period ended" : "Saved";
  const badge = `<span class="saved-period">${period}</span>`;
  const body = `${timeline(plan, today, active)}
    ${facts(plan, context, active)}
    ${plan.comment ? `<section class="saved-note"><h4>Private medical note</h4><p>${text(plan.comment)}</p></section>` : ""}
    ${hasProgram(plan) ? programDetails(plan) : ""}`;
  const title = `<div class="saved-identity"><h3>${name}</h3>${badge}
    ${plan.bodyArea ? `<span>${text(plan.bodyArea)}</span>` : ""}</div>`;
  return `<article class="saved-entry${active ? " is-current" : ""}" aria-label="${name}">
    <header>${title}${canEdit ? actions(plan) : ""}</header>
    ${active ? body : `<details class="saved-previous">
      <summary>${programDates(plan) || "Plan details"}<span>${text(plan.participation)}%</span></summary>
      ${body}</details>`}
  </article>`;
}
