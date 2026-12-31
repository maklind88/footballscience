import {
  getMedicalRtpTrackerStatusOption,
  getMedicalRtpTrackerSummary,
  medicalRtpTrackerGroups,
  medicalRtpTrackerStatusOptions,
} from "./medical-rtp-tracker-helpers.mjs";

export function createMedicalPlanProgramRenderer({
  escapeHtml, getMedicalRtpExercisesForProfile, getMedicalRtpLibraryProfiles, getProgramText,
}) {
  const renderTrackerStatusOptions = (selectedStatus = "not-started") =>
    medicalRtpTrackerStatusOptions
      .map(
        (status) =>
          `<option value="${escapeHtml(status.key)}"${status.key === selectedStatus ? " selected" : ""}>${escapeHtml(status.label)}</option>`
      )
      .join("");

  const renderProgramField = (draft, canEdit, name, label, placeholder, rows = 3) => `
<label class="rtp-field">
<span>${escapeHtml(label)}</span>
<textarea name="${escapeHtml(name)}" rows="${rows}" placeholder="${escapeHtml(placeholder)}" ${canEdit ? "" : "disabled"}>${escapeHtml(getProgramText(draft[name]))}</textarea>
</label>`;


  const isRtpFocusForDraft = (draft = {}, focus = {}) =>
    Boolean(focus?.focusMedicalRtpPlan && (!focus.rtpFocusPlanId || String(focus.rtpFocusPlanId) === String(draft.planId || draft.id || "")));

  const getRtpFocusLabel = (focusKey = "", summary = {}) => {
    const labels = {
      hold: "Blocked by hold rule",
      ready: "Ready for Medical review",
      review: "Review due",
      exposure: "Needs next exposure decision",
      start: "Start RTP tracker",
      setup: "Set RTP tracker",
    };
    return labels[focusKey] || (summary.blocker ? summary.nextDecision : "RTP plan focus");
  };

  const headings = { gateCriteria: "Before progressing", nextSteps: "Next steps", holdRules: "Stop or review if" };

  const renderTrackerGroup = (group, items, canEdit, focus) => {
    if (!items.length) return "";
    return `
<section class="rtp-checks" data-rtp-group="${group.key}">
<h4>${headings[group.key]}</h4>
<div>${items.map(({ item, index, status }) => {
    const variant = getMedicalRtpTrackerStatusOption(status);
    const focused = focus.rtpFocusGroupKey === group.key && String(focus.rtpFocusIndex) === String(index);
    return `
<label class="medical-rtp-tracker-row medical-rtp-tracker-${variant.tone}${focused ? " is-rtp-focus" : ""}" ${focused ? 'data-medical-rtp-focus-row tabindex="-1"' : ""}>
<span data-rtp-item>${escapeHtml(item)}</span>
<select name="${group.formPrefix}${index}" data-medical-rtp-tracker-status ${canEdit ? "" : "disabled"}>
${renderTrackerStatusOptions(status)}
</select>
</label>`;
  }).join("")}</div>
</section>`;
  };


  const renderReview = (summary, canEdit, focus) => {
    if (!summary.total) return "";
    return `
<section class="rtp-review" aria-label="Progress review">
<header data-rtp-tone="${summary.tone}" ${focus ? 'data-medical-rtp-focus-target tabindex="-1"' : ""}>
  <div><h4 data-rtp-title>${focus ? escapeHtml(getRtpFocusLabel(focus.rtpFocusKey, summary)) : "Progress review"}</h4>
    <span data-rtp-decision>${escapeHtml(summary.nextDecision)}</span>
  </div>
  <div class="rtp-completion" aria-live="polite">
    <strong>${escapeHtml(summary.completionLabel)}</strong>
    <progress aria-label="Checks passed" max="${summary.total}" value="${summary.counts.passed}"></progress>
  </div>
</header>
${medicalRtpTrackerGroups.map(group => renderTrackerGroup(group,
    summary.items.filter(item => item.groupKey === group.key), canEdit, focus || {})).join("")}
</section>`;
  };


  const renderRtpGuideProgramLoader = (draft = {}, canEdit = true) => {
    const profiles = [...getMedicalRtpLibraryProfiles()].sort((first, second) => String(first.name || "").localeCompare(String(second.name || "")));
    const profile = profiles.find(item => item.id === draft.rtpLibraryProfileId);
    const exercises = profile ? getMedicalRtpExercisesForProfile(profile.id, { limit: 3 }) : [];
    return `
<section id="rtpGuidePicker" class="medical-rtp-program-guide-loader" aria-label="RTP Library guide" hidden>
<label>
<span>RTP Library guide</span>
<select data-medical-plan-rtp-guide ${canEdit ? "" : "disabled"}>
<option value="" disabled ${profile ? "" : "selected"}>Select a guide</option>
${profiles.map(item => `<option value="${escapeHtml(item.id)}"${item === profile ? " selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}
</select>
</label>
<button type="button" data-medical-plan-load-rtp-guide ${canEdit && profile ? "" : "disabled"}>Load guide into draft</button>
<div data-medical-rtp-guide-preview aria-live="polite">${renderPlanGuidePreview(profile, exercises, escapeHtml)}</div>
</section>
`;
  };

  const renderRtpProgram = (draft = {}, canEdit = true, options = {}) => {
    const summary = getMedicalRtpTrackerSummary(draft);
    const focus = isRtpFocusForDraft(draft, options) ? options : null;
    const field = (...args) => renderProgramField(draft, canEdit, ...args);
    const hasNotes = draft.rtpProgramRiskFactors?.length || draft.rtpProgramWarningPoints?.length;
    const source = "RTP Library starter: " + escapeHtml(draft.rtpLibraryProfileName || draft.rtpLibraryProfileId);
    return `
<section id="medicalPlanRtp" class="medical-plan-program-section" aria-label="RTP program">
<header class="rtp-heading">
  <div><h3>Return to play</h3><span>Medical only</span></div>
  <button type="button" aria-expanded="false" aria-controls="rtpGuidePicker" data-rtp-guide-toggle>Choose a rehab guide</button>
</header>
${renderRtpGuideProgramLoader(draft, canEdit)}
${!draft.rtpLibraryProfileId ? "" : !draft.rtpLibrarySummary && !draft.rtpLibraryEvidenceLevel
    ? `<p class="rtp-source">${source}</p>` : `
<details class="rtp-source">
  <summary>${source}</summary>
  ${draft.rtpLibrarySummary ? "<p>" + escapeHtml(draft.rtpLibrarySummary) + "</p>" : ""}
  ${draft.rtpLibraryEvidenceLevel ? "<small>" + escapeHtml(draft.rtpLibraryEvidenceLevel) + " evidence level</small>" : ""}
</details>`}
${renderReview(summary, canEdit, focus)}
${summary.total ? '<details class="rtp-extra"><summary>Edit progression criteria</summary>' : '<section class="rtp-criteria">'}
<div class="rtp-caption" ${focus && !summary.total ? 'data-medical-rtp-focus-target tabindex="-1"' : ""}>
  ${summary.total ? "" : `<h4>${focus ? escapeHtml(getRtpFocusLabel(focus.rtpFocusKey, summary)) : "Progression criteria"}</h4>`}
  <small>One item per line</small>
</div>
<div class="rtp-fields rtp-steps">
  ${field("rtpProgramGateCriteria", headings.gateCriteria, "Required checks")}
  ${field("rtpProgramNextSteps", headings.nextSteps, "Next activity or milestone")}
  ${field("rtpProgramHoldRules", headings.holdRules, "Reasons to pause or reassess")}
</div>
${summary.total ? "</details>" : "</section>"}
<div class="rtp-fields rtp-load">
  ${field("rtpProgramPhases", "RTP phases", "Phase and goal")}
  ${field("rtpProgramLoadText", "Training load", "Running, sprint, change of direction or GPS")}
</div>
<details class="rtp-extra" ${hasNotes && !summary.total ? "open" : ""}>
  <summary>Risk factors &amp; warning points</summary>
  <div class="rtp-fields">
    ${field("rtpProgramRiskFactors", "Risk factors", "Relevant history or demands")}
    ${field("rtpProgramWarningPoints", "Warning points", "Signs to monitor")}
  </div>
</details>
<details class="rtp-extra">
  <summary>Exercise reference notes</summary>
  ${field("rtpProgramExercises", "Medical notes", "Exercise, phase and load", 4)}
</details>
</section>`;
  };

  return { isRtpFocusForDraft, renderRtpProgram };
}

export function renderPlanGuidePreview(profile, exercises, text) {
  if (!profile) return "";
  const preview = [
    ["Phases", profile.phases?.[0]], ["Load focus", profile.loadText?.[0]],
    ["Exercise", exercises[0]?.name], ["Gate", profile.criteria?.[0]],
    ["Next exposure", profile.trainingChecklist?.[0]], ["Hold rule", profile.redFlags?.[0]],
  ];
  return `
<small>Loading the guide replaces the Medical Plan draft with starting values. Review before saving.</small>
<h4>Starter preview: ${text(profile.name)}</h4>
<ul>${preview.filter(([, value]) => value).map(([label, value]) =>
    `<li><b>${label}</b>${text(value)}</li>`).join("")}</ul>
${exercises.length ? `<details>
  <summary>Exercise Bank starters (${exercises.length})</summary>
  ${exercises.map(item => `<article>
    <strong>${text(item.name)}</strong>
    <span>${text([...(item.phases || []), ...(item.footballDemands || []), ...(item.tissueTypes || []), item.riskLevel].filter(Boolean).join(" / "))}</span>
    <p>${text(item.intent)}</p>
    ${item.evidenceLevel ? `<small>Evidence: ${text(item.evidenceLevel)}. ${text(item.evidenceSummary)}</small>` : ""}
    ${item.holdRules?.length ? `<small>Hold: ${text(item.holdRules[0])}</small>` : ""}
  </article>`).join("")}
</details>` : ""}`;
}

export function mountRtpProgram(form) {
  const program = form.querySelector("#medicalPlanRtp");
  if (!program) return;
  const toggle = program.querySelector("[data-rtp-guide-toggle]");
  const guide = program.querySelector("#rtpGuidePicker");
  const picker = guide.querySelector("select");
  toggle.addEventListener("click", () => {
    guide.hidden = !guide.hidden;
    toggle.setAttribute("aria-expanded", String(!guide.hidden));
    if (!guide.hidden && !picker.disabled) picker.focus({ preventScroll: true });
  });

  const review = program.querySelector(".rtp-review");
  if (!review) return;
  // Read the displayed checks, not any pending edits to the criteria below them.
  review.addEventListener("change", event => {
    if (!event.target.matches("[data-medical-rtp-tracker-status]")) return;
    const checks = {};
    for (const group of medicalRtpTrackerGroups) {
      const rows = review.querySelectorAll(`[data-rtp-group="${group.key}"] label`);
      checks[group.sourceField] = Array.from(rows, row => row.querySelector("[data-rtp-item]").textContent);
      for (const row of rows) {
        const status = row.querySelector("select");
        checks[status.name] = status.value;
      }
    }
    const summary = getMedicalRtpTrackerSummary(checks);
    review.querySelector("header").dataset.rtpTone = summary.tone;
    review.querySelector("[data-rtp-title]").textContent = "Progress review";
    review.querySelector("[data-rtp-decision]").textContent = summary.nextDecision;
    review.querySelector("progress").value = summary.counts.passed;
    review.querySelector(".rtp-completion strong").textContent = summary.completionLabel;
  });
}
