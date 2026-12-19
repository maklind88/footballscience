import {
  getMedicalRtpActionQueueItems,
  hasMedicalRtpProgramStarter,
} from "./medical-rtp-tracker-helpers.mjs";
import { caseFilterKeys, dateLabel, programDates, programTraining, renderRehabFilters } from "./medical-rtp-program-resources-renderer.mjs";

export function createMedicalRtpProgramRenderer({
  escapeHtml,
  formatMedicalDateLabel,
  renderMedicalPlayerAvatar = () => "",
  normalizeMedicalClearance = value => value || {},
  normalizeMedicalLoadGates = value => value || {},
  getMedicalRtpPhaseOption,
  medicalClearanceRoles = [],
  medicalLoadGateOptions = [],
  medicalGateOptions = [],
} = {}) {
  const text = escapeHtml;
  const displayDate = value => dateLabel(value) || "Not set";

  function renderReview({ review, plan }) {
    if (review.key === "overdue") {
      return `<strong class="is-urgent">Review overdue</strong><small>Due ${displayDate(plan.reviewDate)}</small>`;
    }
    if (plan.reviewDate) {
      return `<strong>${displayDate(plan.reviewDate)}</strong>${review.key === "due"
        ? `<small class="is-due">${review.daysUntil === 0 ? "Due today" : "Due within a week"}</small>` : ""}`;
    }
    return "<strong>Not scheduled</strong>";
  }

  function renderNextStep({ plan, player }, action) {
    const fallback = !plan.reviewDate ? "Set review date" : "Review medical plan";
    const labels = { hold: "Review hold", review: "Review case", exposure: "Decide next step", ready: "Review progression" };
    const label = labels[action?.key] || action?.label || fallback;
    const reviewFocus = plan.reviewDate ? "" : 'data-medical-rtp-focus="review-date"';
    const focus = action ? `data-medical-rtp-focus="${text(action.key)}"
      data-medical-rtp-focus-group="${text(action.focusGroupKey)}"
      data-medical-rtp-focus-index="${text(action.focusIndex)}"` : reviewFocus;
    const detail = action && ["hold", "exposure", "start"].includes(action.key) ? action.detail : "";
    return `<button type="button" class="medical-case-step${action?.key === "hold" ? " is-urgent" : ""}"
      data-medical-edit-injury-plan="${text(plan.id)}" ${focus}
      aria-label="${text(label)} for ${text(player.name)}: ${text(plan.injuryType)}">${text(label)}</button>
      ${detail ? `<small>${text(detail)}</small>` : ""}`;
  }

  function checklist(title, items, status) {
    return `<section><h4>${text(title)}</h4>
      <dl>${items.map(item => {
        const { label, key } = status(item.key);
        return `<div><dt>${text(item.label)}</dt><dd class="is-${text(key)}">${text(label)}</dd></div>`;
      }).join("")}</dl></section>`;
  }

  function references(title, values) {
    const entries = Array.isArray(values) ? values.filter(Boolean) : [];
    return entries.length ? `<section><h4>${text(title)}</h4>
      <ul>${entries.map(value => `<li>${text(value)}</li>`).join("")}</ul></section>` : "";
  }

  function renderProgram(plan, action) {
    if (!action) return "";
    const guide = [
      plan.rtpLibraryProfileName && `Guide: ${plan.rtpLibraryProfileName}`,
      plan.rtpLibraryEvidenceLevel && `Evidence: ${plan.rtpLibraryEvidenceLevel}`,
    ].filter(Boolean);
    return `<div class="medical-case-program">
      <h4>Return to play</h4>
      ${guide.length ? `<p>${text(guide.join(" / "))}</p>` : ""}
      <div class="medical-case-reference">
        ${references("Load focus", plan.rtpProgramLoadText)}
        ${references("Risk watch", plan.rtpProgramRiskFactors)}
        ${references("Warning points", plan.rtpProgramWarningPoints)}
        ${references("Hold rules", plan.rtpProgramHoldRules)}
        ${references("Next steps", plan.rtpProgramNextSteps)}
        ${references("Gate criteria", plan.rtpProgramGateCriteria)}
        ${references("Exercise starters", plan.rtpProgramExercises)}
      </div>
    </div>`;
  }

  function renderDetails({ plan, clearance, elapsedDays, daysRemaining, asOf }, action) {
    const signed = normalizeMedicalClearance(plan.clearance);
    const gates = normalizeMedicalLoadGates(plan.gates);
    const gateStatus = key => medicalGateOptions.find(option => option.key === gates[key])
      || { key: "pending", label: "Pending" };
    const roleStatus = key => signed[key]
      ? { key: "pass", label: "Signed" } : { key: "pending", label: "Pending" };
    return `<details class="medical-case-details">
      <summary>
        <strong>Clearance &amp; return to play</strong>
        ${asOf ? `<span>${text(asOf)}</span>` : ""}
        <span>${text(clearance.signOffCount)}/${medicalClearanceRoles.length} sign-offs</span>
        <span>${text(clearance.gatePassCount)}/${medicalLoadGateOptions.length} checks passed</span>
        ${clearance.gateFailCount ? `<b class="is-urgent">${text(clearance.gateFailCount)} failed</b>` : ""}
        ${action?.tracker.total ? `<span>Tracker: ${text(action.tracker.completionLabel)}</span>` : ""}
      </summary>
      <p class="medical-case-window">Day ${text(elapsedDays)} &middot; ${daysRemaining === 1 ? "Last day" : `${text(daysRemaining)} days left`}</p>
      <div class="medical-case-checks">
        ${checklist("Sign-offs", medicalClearanceRoles, roleStatus)}
        ${checklist("Return-to-play checks", medicalLoadGateOptions, gateStatus)}
      </div>
      ${renderProgram(plan, action)}
    </details>`;
  }

  function renderCase(item) {
    const { player, plan, severity, action } = item;
    const injury = plan.injuryType || "Medical plan";
    return `<article class="medical-case-item" aria-label="${text(player.name)}: ${text(injury)}"
      data-rehab-number="${text(player.number ?? "")}" data-rehab-filters="${caseFilterKeys(item)}">
      <div class="medical-case-row">
        <button type="button" class="medical-case-identity" data-medical-select-player="${text(player.id)}"
          aria-label="Open ${text(player.name)}: ${text(injury)}">
          <span aria-hidden="true">${renderMedicalPlayerAvatar(player, "medical-case-photo")}</span>
          <span><strong>${text(player.name)}</strong><small>${text(player.position)}</small></span>
          <span><strong>${text(injury)}</strong><small>${text([plan.bodyArea, severity.label].filter(Boolean).join(" / "))}</small>
            <small>${programDates(plan) || "Dates not set"}</small></span>
        </button>
        <div><span class="case-label">Training</span><strong>${programTraining(plan)}</strong>
          <small>${text(getMedicalRtpPhaseOption(plan.rtpPhase).label)}</small></div>
        <div><span class="case-label">Next review</span>${renderReview(item)}</div>
        <div><span class="case-label">Next step</span>${renderNextStep(item, action)}</div>
        <div class="medical-case-actions">
          <button type="button" data-medical-edit-injury-plan="${text(plan.id)}" aria-label="Medical plan for ${text(player.name)}">Medical plan</button>
          <button type="button" data-medical-open-program-detail="${text(plan.id)}" aria-label="Rehab for ${text(player.name)}">Rehab</button>
        </div>
      </div>
      ${renderDetails(item, action)}
    </article>`;
  }

  function renderRtpCaseProgramCards({ activeCases = [], clinicalDate } = {}) {
    // Keep the clinical case order and match each action to its plan, not just the player.
    const actions = getMedicalRtpActionQueueItems(activeCases, { limit: activeCases.length });
    const byPlan = new Map(actions.map(action => [action.planId, action]));
    const asOf = clinicalDate ? `As of ${formatMedicalDateLabel(clinicalDate)}` : "";
    const rows = activeCases.map(item => {
      const action = byPlan.get(item.plan.id);
      return { ...item, action, tracker: action?.tracker, asOf: activeCases.length === 1 ? asOf : "" };
    });
    return `<div class="medical-rtp-case-layout medical-ops-cases-table" role="region" aria-label="Active Cases">
      ${rows.length > 1 ? `<div class="rehab-list-tools">
        ${renderRehabFilters(rows, true)}
        ${asOf ? `<small>${text(asOf)}</small>` : ""}
      </div>` : ""}
      ${rows.length
        ? `<div class="medical-case-columns" aria-hidden="true">
            <span>Player</span><span>Injury &amp; dates</span><span>Training</span><span>Next review</span><span>Next step</span>
          </div>${rows.map(renderCase).join("")}`
        : '<div class="medical-empty-inline">No active clinical cases today.</div>'}
    </div>`;
  }

  return { hasRtpProgramStarter: hasMedicalRtpProgramStarter, renderRtpCaseProgramCards };
}
