import { getMedicalRtpExercisesForProfile as getDefaultMedicalRtpExercisesForProfile } from "./medical-rtp-exercise-bank-data.mjs";
import { queryWorkspace, queryWorkspaceAll, escapeHtml } from "./medical-binding-helpers.mjs";

export function createMedicalProfileDialogs({ actions, win, workspaceElement, session, renderWorkspace }) {
  const closeMedicalRtpProfileModal = ({ restoreFocus = true } = {}) => {
    queryWorkspaceAll(workspaceElement, "[data-medical-rtp-profile-modal]").forEach((modal) => {
      modal.hidden = true;
      modal.setAttribute?.("aria-hidden", "true");
    });
    if (restoreFocus) {
      session.lastRtpProfileTrigger?.focus?.();
    }
  };

  const switchMedicalRtpGuideGroup = (trigger) => {
    const groupKey = String(trigger?.dataset?.medicalRtpGuideGroup || "").trim();
    const content = trigger?.closest?.("[data-medical-rtp-profile-dialog-content]");
    if (!groupKey || !content) return false;
    content.querySelectorAll?.("[data-medical-rtp-guide-group]")?.forEach?.((button) => {
      button.setAttribute?.("aria-pressed", button.dataset?.medicalRtpGuideGroup === groupKey ? "true" : "false");
    });
    content.querySelectorAll?.("[data-medical-rtp-guide-group-panel]")?.forEach?.((panel) => {
      panel.hidden = panel.dataset?.medicalRtpGuideGroupPanel !== groupKey;
    });
    const body = content.querySelector?.(".medical-rtp-profile-dialog-body");
    body?.scrollTo?.({ top: 0, behavior: "smooth" });
    return true;
  };

  const jumpToMedicalRtpProfileSection = (trigger) => {
    const targetId = String(trigger?.dataset?.medicalRtpProfileJump || trigger?.getAttribute?.("href")?.replace(/^#/, "") || "");
    if (!targetId) return;
    const dialogBody = trigger.closest?.(".medical-rtp-profile-dialog-body");
    const content = trigger.closest?.("[data-medical-rtp-profile-dialog-content]");
    const targetRoot = dialogBody || content || queryWorkspace(workspaceElement, "[data-medical-rtp-profile-dialog-content]");
    const target = Array.from(targetRoot?.querySelectorAll?.("[id]") ?? []).find((candidate) => candidate.id === targetId);
    if (!target) return;
    if (dialogBody?.scrollTo && target.getBoundingClientRect && dialogBody.getBoundingClientRect) {
      const targetTop = target.getBoundingClientRect().top - dialogBody.getBoundingClientRect().top + (dialogBody.scrollTop || 0) - 8;
      dialogBody.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      return;
    }
    target.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const getRtpProfileAnchorId = (profileId = "", suffix = "") =>
    `medical-rtp-${String(profileId || "guide").replace(/[^a-z0-9_-]/gi, "-").toLowerCase()}-${suffix}`;

  const getFirstRtpGuideItem = (items = [], fallback = "Review and individualize in the Medical Plan.") =>
    (Array.isArray(items) && items.find(Boolean)) || fallback;

  const renderRtpGuideList = (title, items = [], anchorId = "") => `
<section${anchorId ? ` id="${escapeHtml(anchorId)}"` : ""}>
<h4>${escapeHtml(title)}</h4>
${items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "<p>Not set yet.</p>"}
</section>
`;

  const renderRtpGuideTags = (items = [], limit = 5) =>
    items
      .slice(0, limit)
      .map((item) => `<span class="medical-ops-chip medical-ops-chip-low">${escapeHtml(item)}</span>`)
      .join("");

  const getRtpProfileExercises = (profile = {}, limit = 6) => {
    const fromRuntime = actions.getMedicalRtpExercisesForProfile?.(profile.id, { limit });
    return Array.isArray(fromRuntime) && fromRuntime.length
      ? fromRuntime
      : getDefaultMedicalRtpExercisesForProfile(profile.id, { limit });
  };

  const renderRtpExerciseCards = (profile = {}, limit = 6) => {
    const exercises = getRtpProfileExercises(profile, limit);
    if (!exercises.length) {
      return `<div class="medical-rtp-exercise-empty">No Exercise Bank starters mapped yet.</div>`;
    }
    return `
<div class="medical-rtp-exercise-grid">
${exercises
  .map(
    (item) => `
<article class="medical-rtp-exercise-card medical-rtp-exercise-${escapeHtml(item.riskLevel)}">
<header>
<span>${escapeHtml(item.phases.slice(0, 2).join(" / ") || "phase")}</span>
<strong>${escapeHtml(item.name)}</strong>
</header>
<p>${escapeHtml(item.intent)}</p>
<div class="medical-rtp-exercise-meta">
<span>${escapeHtml(item.tissueTypes.slice(0, 2).join(" / ") || "tissue")}</span>
<span>${escapeHtml(item.footballDemands.slice(0, 2).join(" / ") || "football demand")}</span>
<span>${escapeHtml(item.riskLevel)}</span>
</div>
<small><strong>Evidence:</strong> ${escapeHtml(item.evidenceLevel)}. ${escapeHtml(item.evidenceSummary)}</small>
<small><strong>Hold:</strong> ${escapeHtml(item.holdRules[0] || "Medical review if symptoms increase.")}</small>
</article>
`
  )
  .join("")}
</div>
`;
  };

  const renderRtpProfileHeaderMeta = (profile = {}) => `
<div class="medical-rtp-profile-header-meta" aria-label="RTP guide metadata">
<span>${escapeHtml(profile.system || "System")}</span>
<span>${escapeHtml(profile.bodyArea || "Body area")}</span>
<span>${escapeHtml(profile.evidenceLevel || "Evidence level not set")}</span>
<small>Reviewed ${escapeHtml(profile.researchAuditReviewedAt || "date not set")}</small>
</div>
`;

  const rtpGuideGroups = Object.freeze([
    { key: "decision", label: "Overview", indexes: [] },
    { key: "clinical", label: "The injury", indexes: [0, 1, 2, 3, 4, 5, 6, 7] },
    { key: "rehabilitation", label: "Rehab", indexes: [8, 9, 19, 20] },
    { key: "field", label: "On the pitch", indexes: [10, 11, 12, 13, 18, 27, 32] },
    { key: "return", label: "Return to play", indexes: [14, 15, 16, 29, 30, 31, 34, 35, 36] },
    { key: "evidence", label: "Evidence & notes", indexes: [17, 21, 22, 23, 24, 25, 26, 28, 33] },
  ]);

  const renderRtpProfileQuickNav = () => `
<nav class="medical-rtp-profile-quick-nav" aria-label="RTP guide work areas">
${rtpGuideGroups
  .map(
    ({ key, label }, index) => `
<button
type="button"
data-medical-rtp-guide-group="${escapeHtml(key)}"
aria-pressed="${index === 0 ? "true" : "false"}"
>${escapeHtml(label)}</button>
`
  )
  .join("")}
</nav>
`;

  const renderRtpProfileDecisionStrip = (profile = {}) => `
<section class="medical-rtp-profile-decision-strip" aria-label="RTP guide decision support">
<div>
<span>Before progressing</span>
<strong>${escapeHtml(getFirstRtpGuideItem(profile.criteria, "Set player-specific gate criteria."))}</strong>
</div>
<div>
<span>Next training step</span>
<strong>${escapeHtml(getFirstRtpGuideItem(profile.trainingChecklist, "Set the next tolerated field exposure."))}</strong>
</div>
<div>
<span>When to stop</span>
<strong>${escapeHtml(getFirstRtpGuideItem(profile.redFlags, "Hold if symptoms or risk signals increase."))}</strong>
</div>
</section>
`;

  const renderRtpGoldStandardSections = (sections = [], indexes = []) => {
    const selectedSections = indexes
      .map((sectionIndex) => ({ section: sections[sectionIndex], sectionIndex }))
      .filter(({ section }) => section);
    return `
<section class="medical-rtp-gold-standard-sections" aria-label="Gold Standard RTP profile sections">
${selectedSections
  .map(
    ({ section, sectionIndex }, index) => `
<details${index === 0 ? " open" : ""}>
<summary><span>${sectionIndex + 1}</span>${escapeHtml(section.title)}</summary>
<p>${escapeHtml(section.content)}</p>
${Array.isArray(section.items) && section.items.length ? `<ul>${section.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}
</details>
`
  )
  .join("")}
</section>
`;
  };

  const renderRtpDecisionGroup = (profile = {}) => `
<section class="medical-rtp-guide-group-panel" data-medical-rtp-guide-group-panel="decision">
<section class="medical-rtp-profile-summary" aria-label="At a glance" id="${escapeHtml(getRtpProfileAnchorId(profile.id, "summary"))}">
<div>
<p>${escapeHtml(profile.summary)}</p>
</div>
<details>
<summary>Evidence &amp; experience</summary>
<p><strong>Evidence:</strong> ${escapeHtml(profile.evidence)}</p>
<p><strong>Experience / consensus:</strong> ${escapeHtml(profile.experience)}</p>
</details>
</section>
<div class="medical-rtp-profile-tags">
${renderRtpGuideTags(profile.riskTags || [], 5)}
</div>
${renderRtpProfileDecisionStrip(profile)}
<div class="medical-rtp-profile-sections">
${renderRtpGuideList("Red flags", profile.redFlags || [], getRtpProfileAnchorId(profile.id, "red-flags"))}
${renderRtpGuideList("Progression criteria", profile.criteria || [], getRtpProfileAnchorId(profile.id, "criteria"))}
<details class="rehab-guide-starters" id="${escapeHtml(getRtpProfileAnchorId(profile.id, "exercises"))}">
<summary>Exercise starters</summary>
<small>Mapped from the professional Exercise Bank</small>
${renderRtpExerciseCards(profile, 6)}
</details>
${renderRtpGuideList("Return-to-training checklist", profile.trainingChecklist || [], getRtpProfileAnchorId(profile.id, "training"))}
${renderRtpGuideList("Return-to-match checklist", profile.matchChecklist || [], getRtpProfileAnchorId(profile.id, "match"))}
</div>
</section>
`;

  const renderRtpSectionGroups = (profile = {}) =>
    rtpGuideGroups
      .filter(({ key }) => key !== "decision")
      .map(
        ({ key, label, indexes }) => `
<section
class="medical-rtp-guide-group-panel"
data-medical-rtp-guide-group-panel="${escapeHtml(key)}"
aria-label="${escapeHtml(label)}"
aria-description="${indexes.length} of 37 sections"
hidden
>
${renderRtpGoldStandardSections(profile.goldStandardSections || [], indexes)}
</section>
`
      )
      .join("");

  const renderRtpProfileDialogContent = (profile = {}) => {
    return `
<header>
<div>
<h3 id="medical-rtp-profile-title">${escapeHtml(profile.name || "RTP injury guide")}</h3>
${renderRtpProfileHeaderMeta(profile)}
</div>
<div class="medical-rtp-profile-header-actions">
<button
type="button"
class="medical-rtp-profile-start-plan"
data-medical-start-from-rtp-guide="${escapeHtml(profile.id)}"
data-medical-start-from-rtp-guide-name="${escapeHtml(profile.name || "RTP guide")}"
>Choose active case</button>
<button type="button" class="medical-rtp-profile-modal-close" data-medical-close-rtp-profile aria-label="Close ${escapeHtml(profile.name || "RTP")} guide" title="Close guide"><span class="medical-close-symbol" aria-hidden="true"></span></button>
</div>
</header>
<div class="medical-rtp-profile-dialog-body">
<div class="medical-rtp-profile-layout">
${renderRtpProfileQuickNav()}
<div class="medical-rtp-profile-body" id="${escapeHtml(getRtpProfileAnchorId(profile.id, "full-guide"))}">
${renderRtpDecisionGroup(profile)}
${renderRtpSectionGroups(profile)}
<div class="medical-rtp-profile-actions medical-rtp-profile-actions-info">
<div>
<strong>To build a player program</strong>
<small>Select the guide in a player's Medical Plan. Review the exercises and dose before saving.</small>
</div>
<b>Knowledge only. No player data is stored or selected inside the Library.</b>
</div>
</div>
</div>
</div>
`;
  };

  const renderPlanGuidePreviewContent = (profile = {}) => {
    const previewItems = [
      ["Phases", profile.phases?.[0] || "No phase starter set"],
      ["Load focus", profile.loadText?.[0] || "No load starter set"],
      ["Gate", profile.criteria?.[0] || "No gate criterion set"],
      ["Exercise", getRtpProfileExercises(profile, 1)[0]?.name || "No exercise starter mapped"],
      ["Next exposure", profile.trainingChecklist?.[0] || "No next exposure set"],
      ["Hold rule", profile.redFlags?.[0] || "No hold rule set"],
    ];
    return `
<span>Starter preview</span>
<strong>${escapeHtml(profile.name || "RTP guide")} -> Medical Plan draft</strong>
<ul>
${previewItems.map(([label, value]) => `<li><b>${escapeHtml(label)}</b><span>${escapeHtml(value)}</span></li>`).join("")}
</ul>
<div class="medical-rtp-exercise-preview">
<span>Exercise Bank starters</span>
${renderRtpExerciseCards(profile, 3)}
</div>
<small>Loading the guide does not save automatically. Medical must individualize and save the player-specific plan.</small>
`;
  };

  const updateMedicalPlanGuidePreview = (guideSelect) => {
    const form = guideSelect?.closest?.("#medicalInjuryPlanForm");
    const preview = form?.querySelector?.("[data-medical-rtp-guide-preview]");
    const profile = actions.getMedicalRtpLibraryProfile?.(guideSelect?.value);
    if (!preview || !profile) return;
    preview.innerHTML = renderPlanGuidePreviewContent(profile);
  };

  const closeMedicalRtpGuideDraftModal = () => {
    queryWorkspaceAll(workspaceElement, "[data-medical-rtp-guide-draft-modal]").forEach((modal) => {
      modal.hidden = true;
      modal.setAttribute?.("aria-hidden", "true");
    });
  };

  const openMedicalRtpProfileModal = (profileId) => {
    const targetProfileId = String(profileId || "");
    const modal =
      queryWorkspaceAll(workspaceElement, "[data-medical-rtp-profile-modal]").find(
        (candidate) => candidate.dataset?.medicalRtpProfileModal === targetProfileId
      ) ?? queryWorkspace(workspaceElement, "[data-medical-rtp-profile-modal]");
    if (!modal) return;
    const profile = actions.getMedicalRtpLibraryProfile?.(targetProfileId);
    const content = modal.querySelector?.("[data-medical-rtp-profile-dialog-content]");
    if (profile && content) {
      content.innerHTML = renderRtpProfileDialogContent(profile);
    }
    closeMedicalRtpProfileModal({ restoreFocus: false });
    modal.hidden = false;
    modal.removeAttribute?.("aria-hidden");
    modal.querySelector?.("[role='dialog']")?.focus?.();
  };

  const openMedicalRtpGuideDraftModal = () => {
    const modal = queryWorkspace(workspaceElement, "[data-medical-rtp-guide-draft-modal]");
    if (!modal) return;
    closeMedicalRtpProfileModal({ restoreFocus: false });
    modal.hidden = false;
    modal.removeAttribute?.("aria-hidden");
    modal.querySelector?.("[role='dialog']")?.focus?.();
  };

  const getMedicalRtpGuideTemplateText = () => [
    "RTP Injury Guide Draft",
    "",
    "Metadata",
    "- Injury name:",
    "- System / body area:",
    "- Movement plane:",
    "- Symptoms / risk tags:",
    "- Evidence level:",
    "",
    "1. Overview",
    "2. Mechanism of Injury",
    "3. Risk Factors",
    "4. Clinical Presentation",
    "5. Assessment Protocols",
    "6. Differential Diagnosis",
    "7. Red Flags",
    "8. Imaging Considerations",
    "9. Rehabilitation Principles",
    "10. Exercise Bank",
    "11. Running Progression",
    "12. Sprint Progression",
    "13. Change of Direction Progression",
    "14. Football Integration",
    "15. Return to Running Criteria",
    "16. Return to Training Criteria",
    "17. Return to Performance Criteria",
    "18. Monitoring Metrics",
    "19. GPS Benchmarks",
    "20. Strength Benchmarks",
    "21. Common Mistakes",
    "22. Case Study Example",
    "23. Research Summary",
    "24. Evidence Level",
    "25. Coach Summary",
    "26. Medical Notes",
    "27. Performance Notes",
    "28. Position-Specific Football Demands",
    "29. Women's Football Considerations",
    "30. RTP Decision Tree",
    "31. Objective RTP Testing Battery",
    "32. Match Return Strategy",
    "33. Worst Case Scenario Analysis",
    "34. NWSL / Elite Women's Football Context",
    "35. RTP Risk Score",
    "36. RTP Meeting Summary",
    "37. Return-to-Performance Analytics",
  ].join("\n");

  const copyMedicalRtpGuideTemplate = () => {
    const writeText = win.navigator?.clipboard?.writeText;
    if (typeof writeText === "function") {
      void writeText.call(win.navigator.clipboard, getMedicalRtpGuideTemplateText())
        .then(() => renderWorkspace("RTP injury guide template copied."))
        .catch(() => renderWorkspace("RTP injury guide template could not be copied."));
      return;
    }
    renderWorkspace("RTP injury guide template is ready once clipboard access is available.");
  };

  return {
    closeMedicalRtpProfileModal, switchMedicalRtpGuideGroup, jumpToMedicalRtpProfileSection,
    updateMedicalPlanGuidePreview, closeMedicalRtpGuideDraftModal, openMedicalRtpProfileModal,
    openMedicalRtpGuideDraftModal, copyMedicalRtpGuideTemplate,
  };
}
