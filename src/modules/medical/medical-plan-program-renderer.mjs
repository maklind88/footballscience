import {
  getMedicalRtpTrackerStatusOption,
  getMedicalRtpTrackerSummary,
  medicalRtpTrackerGroups,
  medicalRtpTrackerStatusOptions,
  normalizeMedicalRtpProgramTracker,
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

  const renderProgramField = ({ name, label, items = [], placeholder = "", rows = 3, isWide = false, canEdit = true }) => `
<label class="medical-rtp-program-field${isWide ? " is-wide" : ""}">
<span>${escapeHtml(label)}</span>
<textarea name="${escapeHtml(name)}" rows="${rows}" placeholder="${escapeHtml(placeholder)}" ${canEdit ? "" : "disabled"}>${escapeHtml(getProgramText(items))}</textarea>
</label>
`;

  const renderExerciseStarterCards = (profile = null, limit = 4) => {
    const exercises = profile ? getMedicalRtpExercisesForProfile(profile.id, { limit }) : [];
    if (!exercises.length) {
      return `<div class="medical-rtp-exercise-empty">No Exercise Bank starters mapped yet.</div>`;
    }
    return `
<div class="medical-rtp-exercise-grid medical-rtp-exercise-grid-compact">
${exercises
  .map(
    (item) => `
<article class="medical-rtp-exercise-card medical-rtp-exercise-${escapeHtml(item.riskLevel)}">
<header>
<span>${escapeHtml(item.phases.slice(0, 2).join(" / ") || "phase")}</span>
<strong>${escapeHtml(item.name)}</strong>
</header>
<p>${escapeHtml(item.intent)}</p>
<small>${escapeHtml(item.footballDemands.slice(0, 3).join(" / "))}</small>
</article>
`
  )
  .join("")}
</div>
`;
  };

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

  const getRtpFocusDetail = (focusKey = "", summary = {}) => {
    if (focusKey === "ready") return "All tracked RTP items passed";
    return summary.nextDecision;
  };

  const renderRtpProgramFocus = (draft = {}, summary = {}, focus = {}) => {
    if (!isRtpFocusForDraft(draft, focus)) {
      return "";
    }
    return `
<section class="medical-rtp-plan-focus medical-rtp-action-${escapeHtml(summary.tone)}" data-medical-rtp-focus-target tabindex="-1" aria-label="RTP plan focus">
<header>
<div>
<span>RTP Focus</span>
<strong>${escapeHtml(getRtpFocusLabel(focus.rtpFocusKey, summary))}</strong>
<small>${escapeHtml(getRtpFocusDetail(focus.rtpFocusKey, summary))}</small>
</div>
<b>${escapeHtml(summary.completionLabel)}</b>
</header>
<div class="medical-rtp-plan-focus-grid">
<span><strong>Current blocker</strong>${escapeHtml(summary.blocker ? summary.nextDecision : "No active tracker blocker")}</span>
<span><strong>Review</strong>${escapeHtml(draft.reviewDate || "No review date")}</span>
<span><strong>Source</strong>${escapeHtml(draft.rtpLibraryProfileName || "Medical Plan")}</span>
</div>
</section>
`;
  };

  const renderTrackerGroup = (group, draft = {}, tracker = {}, canEdit = true, focus = {}) => {
    const items = Array.isArray(draft[group.sourceField]) ? draft[group.sourceField] : [];
    const hasFocus = isRtpFocusForDraft(draft, focus);
    return `
<section class="medical-rtp-tracker-group">
<header>
<h4>${escapeHtml(group.key === "gateCriteria" ? "Before progressing" : group.key === "holdRules" ? "Stop or review if" : group.label)}</h4>
<span>${items.length} item${items.length === 1 ? "" : "s"}</span>
</header>
${items.length
  ? `<div class="medical-rtp-tracker-rows">
${items
  .map((item, index) => {
    const status = getMedicalRtpTrackerStatusOption(tracker[group.key]?.[index]);
    const isFocusedRow = hasFocus && focus.rtpFocusGroupKey === group.key && String(focus.rtpFocusIndex) === String(index);
    return `
<label class="medical-rtp-tracker-row medical-rtp-tracker-${escapeHtml(status.tone)}${isFocusedRow ? " is-rtp-focus" : ""}" ${isFocusedRow ? "data-medical-rtp-focus-row tabindex=\"-1\"" : ""}>
<span>
<strong>${escapeHtml(group.shortLabel)} ${index + 1}</strong>
<small>${escapeHtml(item)}</small>
</span>
<select name="${escapeHtml(group.formPrefix)}${index}" data-medical-rtp-tracker-status ${canEdit ? "" : "disabled"}>
${renderTrackerStatusOptions(status.key)}
</select>
</label>
`;
  })
  .join("")}
</div>`
  : `<div class="medical-empty-inline">Add ${escapeHtml(group.label.toLowerCase())} above to track progression.</div>`}
</section>
`;
  };

  const renderRtpGuideStarterPreview = (profile = null) => {
    if (!profile) {
      return `<div class="medical-rtp-guide-preview" data-medical-rtp-guide-preview><span>Starter preview</span><strong>Select a guide to preview the Medical Plan starter.</strong></div>`;
    }
    const previewItems = [
      ["Phases", profile.phases?.[0] || "No phase starter set"],
      ["Load focus", profile.loadText?.[0] || "No load starter set"],
      ["Gate", profile.criteria?.[0] || "No gate criterion set"],
      ["Exercise", getMedicalRtpExercisesForProfile(profile.id, { limit: 1 })[0]?.name || "No exercise starter mapped"],
      ["Next exposure", profile.trainingChecklist?.[0] || "No next exposure set"],
      ["Hold rule", profile.redFlags?.[0] || "No hold rule set"],
    ];
    return `
<div class="medical-rtp-guide-preview" data-medical-rtp-guide-preview aria-label="RTP guide starter preview">
<span>Starter preview</span>
<strong>${escapeHtml(profile.name)} -> Medical Plan draft</strong>
<ul>
${previewItems.map(([label, value]) => `<li><b>${escapeHtml(label)}</b><span>${escapeHtml(value)}</span></li>`).join("")}
</ul>
<div class="medical-rtp-exercise-preview">
<span>Exercise Bank starters</span>
${renderExerciseStarterCards(profile, 3)}
</div>
<small>Loading the guide does not save automatically. Medical must individualize and save the player-specific plan.</small>
</div>
`;
  };

  const renderRtpProgramTracker = (draft = {}, canEdit = true, focus = {}) => {
    const tracker = normalizeMedicalRtpProgramTracker(draft.rtpProgramTracker || draft, draft);
    const summary = getMedicalRtpTrackerSummary({ ...draft, rtpProgramTracker: tracker });
    return `
<section class="medical-rtp-program-blueprint medical-rtp-program-tracker" aria-label="Medical RTP program tracker">
<header>
<div>
<span>Progress review</span>
<strong>${escapeHtml(summary.completionLabel)}</strong>
<small>${escapeHtml(summary.nextDecision)}</small>
</div>
<b class="medical-rtp-tracker-summary medical-rtp-tracker-${escapeHtml(summary.tone)}">${summary.total ? `${summary.counts.hold} hold / ${summary.counts["in-progress"]} active` : "No tracker"}</b>
</header>
<div class="medical-rtp-tracker-grid">
${medicalRtpTrackerGroups.map((group) => renderTrackerGroup(group, draft, tracker, canEdit, focus)).join("")}
</div>
</section>
`;
  };

  const renderRtpGuideProgramLoader = (draft = {}, canEdit = true) => {
    const profiles = [...getMedicalRtpLibraryProfiles()].sort((first, second) => String(first.name || "").localeCompare(String(second.name || "")));
    const selectedProfileId = draft.rtpLibraryProfileId || profiles[0]?.id || "";
    const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId) || profiles[0] || null;
    return `
<section class="medical-rtp-program-guide-loader" aria-label="Use RTP Library guide in Medical Plan">
<div>
<span>RTP Library guide</span>
<strong>${draft.rtpLibraryProfileName ? escapeHtml(draft.rtpLibraryProfileName) : "Choose a guide to build the Medical Plan"}</strong>
</div>
<label>
<span>Guide</span>
<select data-medical-plan-rtp-guide ${canEdit ? "" : "disabled"}>
${profiles.map((profile) => `<option value="${escapeHtml(profile.id)}"${profile.id === selectedProfileId ? " selected" : ""}>${escapeHtml(profile.name)}</option>`).join("")}
</select>
</label>
<button type="button" data-medical-plan-load-rtp-guide ${canEdit ? "" : "disabled"}>Load guide into draft</button>
${renderRtpGuideStarterPreview(selectedProfile)}
</section>
`;
  };

  const renderRtpProgramBuilder = (draft = {}, canEdit = true) => {
    const hasProgram = [
      draft.rtpProgramPhases,
      draft.rtpProgramLoadText,
      draft.rtpProgramGateCriteria,
      draft.rtpProgramExercises,
      draft.rtpProgramNextSteps,
      draft.rtpProgramHoldRules,
    ].some((items) => Array.isArray(items) && items.length);
    return `
<section class="medical-rtp-program-blueprint medical-rtp-program-editor" aria-label="Medical RTP program builder">
<header>
<div>
<strong>${hasProgram ? "Program settings" : "Build the rehab plan"}</strong>
</div>
<small>Private medical plan</small>
</header>
<details class="medical-rtp-template-tools">
<summary>Choose a rehab guide</summary>
${renderRtpGuideProgramLoader(draft, canEdit)}
</details>
<details class="medical-rtp-template-tools" ${hasProgram ? "" : "open"}>
<summary>Goals, loading and progression</summary>
<small>One item per line. Medical-only unless separately summarized as coach-safe.</small>
<div class="medical-rtp-program-editor-grid">
${renderProgramField({
  name: "rtpProgramPhases",
  label: "RTP phases",
  items: draft.rtpProgramPhases,
  placeholder: "Rehab: restore pain-free range...\nModified: controlled football exposure...\nFull: complete position-specific actions...",
  rows: 5,
  isWide: true,
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramLoadText",
  label: "Running / sprint / COD / GPS",
  items: draft.rtpProgramLoadText,
  placeholder: "Running: progress tempo volume...\nSprint: expose 90-100 percent before match...\nGPS: compare to positional baseline...",
  rows: 5,
  isWide: true,
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramRiskFactors",
  label: "Risk factors",
  items: draft.rtpProgramRiskFactors,
  placeholder: "Previous injury\nFixture congestion\nSprint exposure gap",
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramWarningPoints",
  label: "Warning points",
  items: draft.rtpProgramWarningPoints,
  placeholder: "Pain during acceleration\nNext-day symptom increase",
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramGateCriteria",
  label: "Before progressing",
  items: draft.rtpProgramGateCriteria,
  placeholder: "Pain-free maximal contraction\nRepeated sprint exposure completed",
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramExercises",
  label: "Exercise reference notes",
  items: draft.rtpProgramExercises,
  placeholder: "Nordic hamstring progression | phase: full | demand: max velocity | hold: sharp pain\nTempo run exposure | phase: modified | demand: running volume",
  rows: 5,
  isWide: true,
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramNextSteps",
  label: "Next step",
  items: draft.rtpProgramNextSteps,
  placeholder: "Controlled acceleration session\nPosition-specific sprint exposure",
  canEdit,
  })}
${renderProgramField({
  name: "rtpProgramHoldRules",
  label: "Stop or review if",
  items: draft.rtpProgramHoldRules,
  placeholder: "Hold if pain increases\nHold if next-day response is worse",
  canEdit,
  })}
</div>
</details>
</section>
`;
  };

  return {
    isRtpFocusForDraft, renderRtpProgramFocus, renderRtpProgramTracker, renderRtpProgramBuilder,
  };
}
