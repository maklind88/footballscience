import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { medicalPlanEndDate } from "./medical-plan-window.mjs";
import { renderInjuryShortcut } from "./medical-injury-shortcut.mjs";
import { createMedicalPlanProgramRenderer } from "./medical-plan-program-renderer.mjs";
import { getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";
import { getMedicalRtpExercisesForProfile as getDefaultMedicalRtpExercisesForProfile } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalRtpLibraryProfiles as getDefaultMedicalRtpLibraryProfiles } from "./medical-rtp-library-data.mjs";

export function createMedicalPlanFormRenderer({
  escapeHtml = defaultEscapeHtml,
  getActiveMedicalInjuryPlan,
  getMedicalInjuryPlanDraft,
  getMedicalPlayerInjuryPlans,
  getMedicalRtpExercisesForProfile = getDefaultMedicalRtpExercisesForProfile,
  getMedicalRtpLibraryProfiles = getDefaultMedicalRtpLibraryProfiles,
  getSelectedDate,
  getMedicalClinicalDateValue = getSelectedDate,
  isMedicalPlanCleared,
  medicalClearanceRoles = [],
  medicalInjuryDurationPresets = [],
  medicalLoadGateOptions = [],
  normalizeMedicalClearance,
  normalizeMedicalLoadGates,
  renderMedicalDurationUnitOptions,
  renderMedicalGateOptions,
  renderMedicalInjuryPlanStatusOptions,
  renderMedicalParticipationOptions,
  renderMedicalRtpPhaseOptions,
} = {}) {
  const getProgramText = (value = []) => (Array.isArray(value) ? value.join("\n") : String(value ?? ""));

  const {
    isRtpFocusForDraft, renderRtpProgramFocus, renderRtpProgramTracker, renderRtpProgramBuilder,
  } = createMedicalPlanProgramRenderer({
    escapeHtml, getMedicalRtpExercisesForProfile, getMedicalRtpLibraryProfiles, getProgramText,
  });

  const renderInjuryPlanForm = (player, canEdit, options = {}) => {
    const draft = getMedicalInjuryPlanDraft(player.id);
    const isEditing = Boolean(draft.planId);
    const hasRtpLibraryStarter = Boolean(draft.rtpLibraryProfileId);
    const trackerSummary = getMedicalRtpTrackerSummary(draft);
    const focusReviewDate = options.rtpFocusKey === "review-date" && isRtpFocusForDraft(draft, options);
    const shouldOpenRtpProgram = hasRtpLibraryStarter || (!focusReviewDate && isRtpFocusForDraft(draft, options));
    return `
<article id="medicalPlanEditor" class="medical-modal-main-card medical-injury-plan-card">
<form id="medicalInjuryPlanForm" class="medical-profile-form" aria-label="${isEditing ? "Edit Medical Plan" : "New Medical Plan"}">
<input type="hidden" name="planId" value="${escapeHtml(draft.planId)}" />
<input type="hidden" name="playerId" value="${escapeHtml(player.id)}" />
<input type="hidden" name="rtpLibraryProfileId" value="${escapeHtml(draft.rtpLibraryProfileId)}" />
<input type="hidden" name="rtpLibraryProfileName" value="${escapeHtml(draft.rtpLibraryProfileName)}" />
<input type="hidden" name="rtpLibraryEvidenceLevel" value="${escapeHtml(draft.rtpLibraryEvidenceLevel)}" />
<input type="hidden" name="rtpLibrarySummary" value="${escapeHtml(draft.rtpLibrarySummary)}" />
<section id="medicalPlanInjury" class="medical-plan-case-section" aria-label="Injury and dates">
${!isEditing && canEdit ? renderInjuryShortcut(player, getMedicalPlayerInjuryPlans(player.id), getMedicalClinicalDateValue(), escapeHtml) : ""}
<h3>Injury &amp; dates <small>${isEditing ? "Editing plan" : "New plan"}</small></h3>
<div class="medical-form-grid medical-plan-form-grid">
<label>
<span>Injury / reason</span>
<input name="injuryType" list="medicalInjuryTypes" value="${escapeHtml(draft.injuryType)}" placeholder="Select or enter a reason" required pattern=".*\\S.*" ${canEdit ? "" : "disabled"} />
</label>
<label>
<span>Body area</span>
<input name="bodyArea" value="${escapeHtml(draft.bodyArea)}" placeholder="Optional" ${canEdit ? "" : "disabled"} />
</label>
</div>
<div class="medical-plan-window">
<div class="medical-plan-period">
<h4>Plan period</h4>
<output data-plan-days for="medicalPlanDuration"></output>
</div>
<label>
<span>Start date</span>
<input name="startDate" type="date" value="${escapeHtml(draft.startDate)}" required ${canEdit ? "" : "disabled"} />
</label>
<label>
<span>End date</span>
<input name="endDate" type="date" min="${escapeHtml(draft.startDate)}"
  value="${medicalPlanEndDate(draft.startDate, draft.duration, draft.durationUnit)}" required ${canEdit ? "" : "disabled"} />
</label>
<div class="medical-plan-length">
<label for="medicalPlanDuration"><span>Duration</span></label>
<div class="medical-duration-fields">
<input id="medicalPlanDuration" name="duration" type="number" min="1" required value="${escapeHtml(draft.duration)}" ${canEdit ? "" : "disabled"} />
<select name="durationUnit" aria-label="Duration unit" ${canEdit ? "" : "disabled"}>
${renderMedicalDurationUnitOptions(draft.durationUnit)}
</select>
</div>
</div>
<div class="medical-plan-shortcuts">
<span>Quick duration</span>
<div class="medical-duration-presets" aria-label="Duration presets">
${medicalInjuryDurationPresets
  .map(
    (preset) => `
<button
type="button"
data-medical-duration-preset
data-medical-duration="${preset.duration}"
data-medical-duration-unit="${escapeHtml(preset.unit)}"
class="${draft.duration === preset.duration && draft.durationUnit === preset.unit ? "is-selected" : ""}"
${canEdit ? "" : "disabled"}
>${escapeHtml(preset.label)}</button>
`
  )
  .join("")}
</div>
</div>
</div>
</section>
<section id="medicalPlanAvailability" class="medical-plan-case-section" aria-label="Availability and review">
<h3>Availability &amp; review <small data-plan-context></small></h3>
<div class="medical-form-grid medical-plan-form-grid">
<label>
<span>Return-to-play phase</span>
<select name="rtpPhase" data-medical-plan-rtp-phase ${canEdit ? "" : "disabled"}>
${renderMedicalRtpPhaseOptions(draft.rtpPhase)}
</select>
</label>
<label>
<span>Review date</span>
<input name="reviewDate" type="date" value="${escapeHtml(draft.reviewDate)}" ${focusReviewDate ? "data-medical-rtp-focus-target" : ""} ${canEdit ? "" : "disabled"} />
</label>
<label>
<span>Status</span>
<select name="status" ${canEdit ? "" : "disabled"}>
${renderMedicalInjuryPlanStatusOptions(draft.status)}
</select>
</label>
<label>
<span>Recommended participation</span>
<select name="participation" data-medical-plan-participation ${canEdit ? "" : "disabled"}>
${renderMedicalParticipationOptions(draft.participation)}
</select>
</label>
</div>
</section>
<section id="medicalPlanNotes" class="medical-plan-notes" aria-label="Medical notes and sharing">
<div>
<h3>Private medical notes</h3>
<label>
<span>Treatment note</span>
<input name="phase" value="${escapeHtml(draft.phase)}" ${canEdit ? "" : "disabled"} />
</label>
<label>
<span>Clinical note</span>
<textarea name="comment" rows="3" ${canEdit ? "" : "disabled"}>${escapeHtml(draft.comment)}</textarea>
</label>
</div>
<div>
<h3>Coach sharing</h3>
<label>
<span>Note for coaches</span>
<textarea name="coachNote" rows="2" ${canEdit ? "" : "disabled"}>${escapeHtml(draft.coachNote)}</textarea>
</label>
<label class="medical-inline-check">
<input type="checkbox" name="shareWithCoach" ${draft.shareWithCoach ? "checked" : ""} ${canEdit ? "" : "disabled"} />
<span>Share with coaching staff</span>
</label>
</div>
</section>
<details id="medicalPlanRtp" class="medical-plan-program-section" ${shouldOpenRtpProgram ? "open" : ""}>
<summary>
<span>
<strong>RTP program</strong>
<small>${trackerSummary.total ? escapeHtml(trackerSummary.nextDecision) : "Progress checks, exercises and hold rules"}</small>
</span>
<b>${trackerSummary.total ? escapeHtml(trackerSummary.completionLabel) : hasRtpLibraryStarter ? "Configured" : "Optional"}</b>
</summary>
<div class="medical-plan-program-content">
${hasRtpLibraryStarter ? `
<section class="medical-rtp-plan-starter">
<div>
<span>RTP Library starter</span>
<strong>${escapeHtml(draft.rtpLibraryProfileName)}</strong>
<small>${escapeHtml(draft.rtpLibraryEvidenceLevel)} evidence level</small>
</div>
<p>${escapeHtml(draft.rtpLibrarySummary)}</p>
</section>
` : ""}
${focusReviewDate ? "" : renderRtpProgramFocus(draft, trackerSummary, options)}
${renderRtpProgramTracker(draft, canEdit, options)}
${renderRtpProgramBuilder(draft, canEdit)}
</div>
</details>
<section id="medicalPlanReview" class="medical-plan-case-section" aria-label="Review plan">
<h3>Review plan <small>${isEditing ? "Editing plan" : "New plan"}</small></h3>
<div class="medical-plan-summary">
${[
  ["medicalPlanInjury", "Injury &amp; dates"],
  ["medicalPlanAvailability", "Availability"],
  ["medicalPlanNotes", "Notes &amp; sharing"],
  ["medicalPlanRtp", "RTP program"],
].map(([id, label]) => `<button type="button" data-medical-plan-jump aria-controls="${id}">
<span>${label}</span><strong data-plan-value="${id}"></strong></button>`).join("")}
</div>
</section>
<div class="medical-form-actions">
<span data-plan-step></span>
${isEditing ? `<button type="button" class="secondary medical-secondary-button" data-medical-cancel-injury-plan-edit ${canEdit ? "" : "disabled"}>Cancel edit</button>` : ""}
<button type="button" class="secondary medical-secondary-button" data-plan-back>Back</button>
<button type="button" data-plan-next>Next: Availability</button>
<button type="submit" disabled hidden>${isEditing ? "Update plan" : "Create plan"}</button>
</div>
</form>
<datalist id="medicalInjuryTypes">
<option value="ACL injury"></option>
<option value="Hamstring injury"></option>
<option value="Adductor injury"></option>
<option value="Ankle sprain"></option>
<option value="Concussion protocol"></option>
<option value="Illness"></option>
<option value="Load management"></option>
</datalist>
</article>
`;
  };

  function getSavedPlan(player) {
    const planId = getMedicalInjuryPlanDraft?.(player.id)?.planId;
    // Never substitute another case for a plan that was archived during editing.
    if (planId) return getMedicalPlayerInjuryPlans(player.id).find(plan => plan.id === planId) ?? null;
    return getActiveMedicalInjuryPlan(player.id, getMedicalClinicalDateValue()) ?? getMedicalPlayerInjuryPlans(player.id)[0] ?? null;
  }

  const renderClearanceChecklist = (player, canEdit) => {
    const plan = getSavedPlan(player);
    if (!plan) {
      return `
<article id="medicalPlanClearance" class="medical-side-card medical-clearance-card">
<div class="medical-card-headline">
<h2>Clearance Checklist</h2>
<span>No plan</span>
</div>
<div class="medical-empty-inline">No saved plan selected for clearance.</div>
</article>
`;
    }
    const clearance = normalizeMedicalClearance(plan.clearance);
    const gates = normalizeMedicalLoadGates(plan.gates);
    const cleared = isMedicalPlanCleared(plan);
    return `
<article id="medicalPlanClearance" class="medical-side-card medical-clearance-card">
<div class="medical-card-headline">
<h2>Clearance Checklist</h2>
<span class="${cleared ? "is-cleared" : "is-pending"}">${cleared ? "Cleared" : "Pending"}</span>
</div>
<p class="medical-clearance-context">${escapeHtml(plan.injuryType || "Medical plan")}<small>${escapeHtml([plan.bodyArea, plan.startDate].filter(Boolean).join(" / "))}</small></p>
<form id="medicalClearanceForm" class="medical-profile-form">
<input type="hidden" name="planId" value="${escapeHtml(plan.id)}" />
<label>
<span>RTP phase at clearance</span>
<select name="rtpPhase" ${canEdit ? "" : "disabled"}>
${renderMedicalRtpPhaseOptions(plan.rtpPhase)}
</select>
</label>
<h3>Sign-offs</h3>
<div class="medical-check-grid">
${medicalClearanceRoles
  .map(
    (role) => `
<label class="medical-check-row">
<input type="checkbox" name="clearance.${escapeHtml(role.key)}" ${clearance[role.key] ? "checked" : ""} ${canEdit ? "" : "disabled"} />
<span>${escapeHtml(role.label)}</span>
</label>
`
  )
  .join("")}
</div>
<h3>Return-to-play checks</h3>
<div class="medical-gate-grid">
${medicalLoadGateOptions
  .map(
    (gate) => `
<label>
<span>${escapeHtml(gate.label)}</span>
<select name="gates.${escapeHtml(gate.key)}" ${canEdit ? "" : "disabled"}>
${renderMedicalGateOptions(gates[gate.key])}
</select>
</label>
`
  )
  .join("")}
</div>
<div class="medical-form-actions">
<button type="submit" ${canEdit ? "" : "disabled"}>Save clearance</button>
</div>
</form>
</article>
`;
  };

  return {
    getSavedPlan,
    renderClearanceChecklist,
    renderInjuryPlanForm,
  };
}
