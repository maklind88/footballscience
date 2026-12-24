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

  function renderReview({ review, plan, player }) {
    const date = plan.reviewDate ? displayDate(plan.reviewDate) : "";
    const timing = review.key === "overdue" ? '<strong class="is-urgent">Review overdue</strong>'
      : review.key === "due" ? `<strong class="is-due">${review.daysUntil === 0 ? "Due today" : "Due within a week"}</strong>` : "";
    const label = date ? `Edit review date, ${date}` : "Set review date";
    return `<button type="button" class="medical-case-date${date ? "" : " is-missing"}"
      data-medical-edit-injury-plan="${text(plan.id)}" data-medical-rtp-focus="review-date"
      aria-label="${label} for ${text(player.name)}: ${text(plan.injuryType)}">${date || label}</button>${timing}`;
  }

  function renderNextStep({ plan, player }, action) {
    if (!action) return "";
    const labels = { hold: "Review hold", review: "Review case", exposure: "Decide next step",
      ready: "Review progression", setup: "Set review criteria" };
    const label = labels[action.key] || action.label;
    const focus = `data-medical-rtp-focus="${text(action.key)}"
      data-medical-rtp-focus-group="${text(action.focusGroupKey)}"
      data-medical-rtp-focus-index="${text(action.focusIndex)}"`;
    const detail = action.key === "hold" ? action.detail : "";
    return `<button type="button" class="medical-case-step${action.key === "hold" ? " is-urgent" : ""}"
      data-medical-edit-injury-plan="${text(plan.id)}" ${focus}
      aria-label="Next step: ${text(label)} for ${text(player.name)}: ${text(plan.injuryType)}">${text(label)}</button>
      ${detail ? `<small>${text(detail)}</small>` : ""}`;
  }

  function checklist(title, items, status) {
    return `<section><h4>${text(title)}</h4>
      <dl>${items.map(item => {
        const { label, key } = status(item.key);
        return `<div><dt>${text(item.label)}</dt><dd class="is-${text(key)}">${text(label)}</dd></div>`;
      }).join("")}</dl></section>`;
  }

  function clearanceMeter(label, count, items, status) {
    // Preserve the order of the expanded checks, including failures and monitoring.
    return `<span class="case-meter"><span>${label}</span><strong>${text(count)}/${items.length}</strong>
      <span aria-hidden="true">${items.map(({ key }) => `<i class="is-${text(status(key).key)}"></i>`).join("")}</span>
    </span>`;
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
      ${["exposure", "start"].includes(action.key) ? `<h4>${text(action.detail)}</h4>` : ""}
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

  function renderDetails({ player, plan, clearance, elapsedDays, daysRemaining, asOf }, action) {
    const signed = normalizeMedicalClearance(plan.clearance);
    const gates = normalizeMedicalLoadGates(plan.gates);
    const gateStatus = key => medicalGateOptions.find(option => option.key === gates[key])
      || { key: "pending", label: "Pending" };
    const roleStatus = key => signed[key]
      ? { key: "pass", label: "Signed" } : { key: "pending", label: "Pending" };
    return `<details class="medical-case-details">
      <summary>
        <span class="case-sr">Clearance &amp; return to play for ${text(player.name)}: ${text(plan.injuryType)}</span>
        ${clearanceMeter("Sign-offs", clearance.signOffCount, medicalClearanceRoles, roleStatus)}
        ${clearanceMeter("Checks passed", clearance.gatePassCount, medicalLoadGateOptions, gateStatus)}
        ${clearance.gateFailCount ? `<b class="is-urgent">${text(clearance.gateFailCount)} failed</b>` : ""}
      </summary>
      <div class="medical-case-expanded">
        <div class="medical-case-window">
          <strong>Clearance &amp; return to play</strong>
          <span>${asOf ? `${text(asOf)} &middot; ` : ""}Day ${text(elapsedDays)} &middot; ${daysRemaining === 1 ? "Last day" : `${text(daysRemaining)} days left`}</span>
          ${action?.tracker.total ? `<span>Tracker: ${text(action.tracker.completionLabel)}</span>` : ""}
        </div>
        <div class="medical-case-checks">
          ${checklist("Sign-offs", medicalClearanceRoles, roleStatus)}
          ${checklist("Return-to-play checks", medicalLoadGateOptions, gateStatus)}
        </div>
        ${renderProgram(plan, action)}
      </div>
    </details>`;
  }

  function renderCase(item) {
    const { player, plan, severity, action } = item;
    const injury = plan.injuryType || "Medical plan";
    return `<article class="medical-case-item" aria-label="${text(player.name)}: ${text(injury)}"
      data-rehab-number="${text(player.number ?? "")}" data-rehab-filters="${caseFilterKeys(item)}">
      <button type="button" class="medical-case-identity" data-medical-select-player="${text(player.id)}"
        aria-label="Open ${text(player.name)}: ${text(injury)}">
        <span class="medical-case-player-info">
          <span aria-hidden="true">${renderMedicalPlayerAvatar(player, "medical-case-photo")}</span>
          <span><strong>${text(player.name)}</strong><small>${player.number != null && player.number !== "" ? `#${text(player.number)} &middot; ` : ""}${text(player.position)}</small></span>
        </span>
        <span class="medical-case-injury"><strong>${text(injury)}</strong>
          <small>${text([plan.bodyArea, severity.label].filter(Boolean).join(" · "))}</small>
          <small>${programDates(plan) || "Dates not set"}</small></span>
      </button>
      <div class="medical-case-review">
        <span class="case-label">Follow-up</span>
        ${renderNextStep(item, action)}
        <div class="case-review-timing">${renderReview(item)}</div>
      </div>
      <div class="medical-case-training"><span class="case-label">Training</span><strong>${programTraining(plan)}</strong>
        <small>${text(getMedicalRtpPhaseOption(plan.rtpPhase).label)}</small></div>
      ${renderDetails(item, action)}
      <div class="medical-case-actions">
        <button type="button" data-medical-edit-injury-plan="${text(plan.id)}" aria-label="Medical plan for ${text(player.name)}" title="Medical plan"><span>Medical plan</span></button>
        <button type="button" data-medical-open-program-detail="${text(plan.id)}" aria-label="Rehab for ${text(player.name)}" title="Rehab program"><span>Rehab</span></button>
      </div>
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
            <span>Player<span class="case-joint-label"> &amp; injury</span></span><span>Injury &amp; dates</span>
            <span>Follow-up</span><span>Training</span><span>Clearance</span>
          </div>${rows.map(renderCase).join("")}`
        : '<div class="medical-empty-inline">No active clinical cases today.</div>'}
    </div>`;
  }

  return { hasRtpProgramStarter: hasMedicalRtpProgramStarter, renderRtpCaseProgramCards };
}
