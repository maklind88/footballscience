import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";
import { dateLabel } from "./medical-rtp-program-resources-renderer.mjs";
import { renderPlayerHistory } from "./medical-player-history.mjs";
import { renderSavedPlan } from "./medical-saved-plans.mjs";

export function createMedicalRecommendationRenderer({
  escapeHtml = defaultEscapeHtml,
  canEditMedicalTeam,
  formatMedicalDateLabel,
  getMedicalPlayerInjuryPlans,
  getMedicalPlayerRestrictedLogRecords,
  getMedicalRecordStatus,
  getMedicalRtpPhaseOption,
  getMedicalStatusForParticipation,
  getMedicalStatusOption,
  getSelectedDate,
  getMedicalClinicalDateValue = getSelectedDate,
  isMedicalInjuryPlanActive,
  isMedicalItemArchived,
  isMedicalPlanCleared,
  medicalActualParticipationFallback = "not-logged",
  medicalInjuryPlanStatusOptions = [],
  medicalParticipationOptions = [],
  normalizeMedicalActualParticipation,
} = {}) {
  const renderLog = (player, { preview = false } = {}) => {
    const all = player ? getMedicalPlayerRestrictedLogRecords(player.id) : [];
    const records = preview ? all.slice(0, 3) : all;
    if (!records.length) {
      return `<div class="medical-log-empty">No restricted recommendations yet.</div>`;
    }
    return records
      .map((record, index) => {
        const status = getMedicalRecordStatus(record);
        const actualText =
          record.actualParticipation === medicalActualParticipationFallback
            ? "Actual not logged"
            : `Actual ${record.actualParticipation}%`;
        const archive = canEditMedicalTeam()
          ? `<button type="button" class="medical-log-delete" data-medical-delete-record="${escapeHtml(record.id)}" aria-label="Archive log entry">Archive</button>` : "";
        if (preview) {
          return `<details class="profile-log-entry"${index === 0 ? " open" : ""}>
            <summary>
              <time datetime="${escapeHtml(record.date)}">${dateLabel(record.date)}</time>
              <b data-profile-tone="${escapeHtml(status.tone)}">${escapeHtml(status.label)}</b>
              <small>${escapeHtml(record.participation)}% recommended &middot; ${escapeHtml(actualText)}</small>
            </summary>
            <div><p>${escapeHtml(record.comment || "No medical note")}</p>${archive}</div>
          </details>`;
        }
        return `
<article class="medical-log-item">
<div class="medical-log-main">
<span class="medical-status-chip medical-tone-${escapeHtml(status.tone)}">${escapeHtml(status.label)}</span>
<strong>${escapeHtml(formatMedicalDateLabel(record.date, "long"))}</strong>
<small>${record.participation}% recommended / ${escapeHtml(actualText)}</small>
${record.comment ? `<p>${escapeHtml(record.comment)}</p>` : ""}
</div>
${archive}
</article>
`;
      })
      .join("");
  };

  const renderRecommendationPresets = (selectedParticipation, canEdit = canEditMedicalTeam()) => {
    const labels = {
      0: "Out",
      10: "Warm Up",
      25: "Rehab",
      50: "Controlled",
      75: "Modified",
      100: "Full",
    };
    return `
<div class="medical-preset-grid" role="group" aria-label="Recommended participation">
${medicalParticipationOptions
  .map((participation) => {
    const statusKey = getMedicalStatusForParticipation(participation);
    return `
<button
type="button"
class="medical-preset-button${participation === selectedParticipation ? " is-selected" : ""}"
data-medical-recommendation-preset
data-medical-participation="${participation}"
data-medical-status="${escapeHtml(statusKey)}"
${canEdit ? "" : "disabled"}
>
<strong>${participation}%</strong>
<span>${escapeHtml(labels[participation] ?? getMedicalStatusOption(statusKey).label)}</span>
</button>
`;
  })
  .join("")}
</div>
`;
  };

  const renderActualPresets = (selectedValue, canEdit = canEditMedicalTeam()) => {
    const normalizedValue = normalizeMedicalActualParticipation(selectedValue);
    const values = [medicalActualParticipationFallback, ...medicalParticipationOptions];
    return `
<div class="medical-actual-grid" role="group" aria-label="Actual participation">
${values
  .map((value) => {
    const isFallback = value === medicalActualParticipationFallback;
    const isSelected = normalizedValue === value;
    return `
<button
type="button"
class="medical-actual-button${isSelected ? " is-selected" : ""}"
data-medical-actual-value="${escapeHtml(value)}"
${canEdit ? "" : "disabled"}
>
${isFallback ? "Not logged" : `${value}%`}
</button>
`;
  })
  .join("")}
</div>
`;
  };

  const renderInjuryPlanStatusOptions = (selectedStatus = "unavailable") => {
    const currentStatus = medicalInjuryPlanStatusOptions.some((status) => status.key === selectedStatus)
      ? selectedStatus
      : "unavailable";
    return medicalInjuryPlanStatusOptions
      .map(
        (status) =>
          `<option value="${escapeHtml(status.key)}"${status.key === currentStatus ? " selected" : ""}>${escapeHtml(status.label)}</option>`
      )
      .join("");
  };

  const getRtpProgramItems = (items = [], limit = 2) => (Array.isArray(items) ? items.filter(Boolean).slice(0, limit) : []);

  const hasRtpProgram = (plan = {}) =>
    Boolean(
      plan.rtpLibraryProfileName ||
        getRtpProgramItems(plan.rtpProgramPhases, 1).length ||
        getRtpProgramItems(plan.rtpProgramLoadText, 1).length ||
        getRtpProgramItems(plan.rtpProgramRiskFactors, 1).length ||
        getRtpProgramItems(plan.rtpProgramWarningPoints, 1).length ||
        getRtpProgramItems(plan.rtpProgramGateCriteria, 1).length ||
        getRtpProgramItems(plan.rtpProgramExercises, 1).length ||
        getRtpProgramItems(plan.rtpProgramNextSteps, 1).length ||
        getRtpProgramItems(plan.rtpProgramHoldRules, 1).length
    );

  const getPlayerRtpProgramPlan = (player) => {
    const plans = player ? getMedicalPlayerInjuryPlans(player.id) : [];
    const clinicalDate = getMedicalClinicalDateValue();
    return plans.find((plan) => hasRtpProgram(plan) && isMedicalInjuryPlanActive(plan, clinicalDate)) || plans.find(hasRtpProgram) || null;
  };


  const renderRtpProgramSummarySection = (title, items = []) => `
<section>
<h4>${escapeHtml(title)}</h4>
${
  items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<p>Not set yet</p>`
}
</section>
`;

  const renderRtpProgramSummaryCard = (player, plan = getPlayerRtpProgramPlan(player)) => {
    if (plan && !hasRtpProgram(plan)) return "";
    const trackerSummary = plan ? getMedicalRtpTrackerSummary(plan) : null;
    return `
<article class="medical-side-card medical-rtp-program-summary-card">
<div class="medical-card-headline">
<h2>Medical RTP Program</h2>
<span>Medical-only plan</span>
</div>
${
  plan
    ? `
<div class="medical-rtp-program-summary-meta">
<div><span>Case</span><strong>${escapeHtml(plan.injuryType || "Medical plan")}</strong></div>
<div><span>Source</span><strong>${escapeHtml(plan.rtpLibraryProfileName || "Manual Medical plan")}</strong></div>
<div><span>Evidence</span><strong>${escapeHtml(plan.rtpLibraryEvidenceLevel || "Not set")}</strong></div>
<div><span>Review</span><strong>${escapeHtml(plan.reviewDate ? formatMedicalDateLabel(plan.reviewDate) : "Not set")}</strong></div>
<div><span>Tracker</span><strong>${escapeHtml(trackerSummary?.completionLabel || "No tracker")}</strong></div>
</div>
${trackerSummary?.total ? `<div class="medical-rtp-program-summary-tracker medical-rtp-tracker-${escapeHtml(trackerSummary.tone)}"><strong>${escapeHtml(trackerSummary.nextDecision)}</strong><span>${trackerSummary.counts.hold} hold / ${trackerSummary.counts["in-progress"]} active / ${trackerSummary.counts.passed} passed</span></div>` : ""}
<div class="medical-rtp-program-summary-grid">
${renderRtpProgramSummarySection("Next step", getRtpProgramItems(plan.rtpProgramNextSteps, 3))}
${renderRtpProgramSummarySection("Gate criteria", getRtpProgramItems(plan.rtpProgramGateCriteria, 3))}
${renderRtpProgramSummarySection("Exercise starters", getRtpProgramItems(plan.rtpProgramExercises, 3))}
${renderRtpProgramSummarySection("Hold rules", getRtpProgramItems(plan.rtpProgramHoldRules, 2))}
${renderRtpProgramSummarySection("Load focus", getRtpProgramItems(plan.rtpProgramLoadText, 2))}
</div>
${
  canEditMedicalTeam()
    ? `<button type="button" class="medical-plan-edit medical-rtp-program-open" data-medical-edit-injury-plan="${escapeHtml(plan.id)}">Open Medical Plan</button>`
    : ""
}
<small class="medical-rtp-program-privacy-note">Private Medical program. Share only coach-safe status separately.</small>
`
    : `<div class="medical-empty-inline">No RTP program attached.</div>`
}
</article>
`;
  };

  const renderInjuryPlanList = (player, plans = player ? getMedicalPlayerInjuryPlans(player.id) : []) => {
    if (!plans.length) return '<p class="saved-empty">No saved plans for this player.</p>';
    const context = {
      today: getMedicalClinicalDateValue(),
      canEdit: canEditMedicalTeam(),
      isActive: isMedicalInjuryPlanActive,
      cleared: isMedicalPlanCleared,
      status: getMedicalStatusOption,
      phase: getMedicalRtpPhaseOption,
      hasProgram: hasRtpProgram,
    };
    return plans.map(plan => renderSavedPlan(plan, context)).join("");
  };

  const renderPlanListCard = (player, caseResult) => {
    const plans = getMedicalPlayerInjuryPlans(player.id);
    const archived = getMedicalPlayerInjuryPlans(player.id, { includeArchived: true }).filter(isMedicalItemArchived).length;
    return `<section id="medicalSavedPlans" class="medical-plan-list-card" aria-label="Saved plans">
      <header class="saved-heading">
        <h2>Medical Plans <span>${plans.length}${archived ? ` / ${archived} archived` : ""}</span></h2>
        <button type="button" class="medical-plan-return" data-medical-plan-jump aria-controls="medicalPlanInjury">Back to plan</button>
      </header>
      ${caseResult ? `<div class="medical-case-result" role="${caseResult.ok ? "status" : "alert"}">${escapeHtml(caseResult.message)}</div>` : ""}
      ${renderInjuryPlanList(player, plans)}
    </section>`;
  };

  const renderLogCard = (player, { standalone = false, preview = false } = {}) => {
    const records = getMedicalPlayerRestrictedLogRecords(player.id);
    const activeCount = records.length;
    const archivedCount = getMedicalPlayerRestrictedLogRecords(player.id, { includeArchived: true }).filter(isMedicalItemArchived).length;
    if (standalone) return renderPlayerHistory(player, records, archivedCount, {
      escapeHtml, canArchive: canEditMedicalTeam(), getMedicalRecordStatus, getMedicalRtpPhaseOption, medicalActualParticipationFallback,
    });
    const archived = archivedCount ? ` / ${archivedCount} archived` : "";
    return `
<article class="medical-side-card medical-log-card" aria-label="Medical Log">
<div class="medical-card-headline"><h2>Medical Log</h2><span>${activeCount}${preview ? "" : archived}</span>
       ${preview && (activeCount || archivedCount) ? '<button type="button" class="profile-link" data-medical-profile-go="history">Full history</button>' : ""}
       </div>
<div class="medical-log-list">${renderLog(player, { preview })}</div>
</article>
`;
  };

  return {
    renderActualPresets,
    renderInjuryPlanList,
    renderInjuryPlanStatusOptions,
    renderLog,
    renderLogCard,
    renderPlanListCard,
    renderRtpProgramSummaryCard,
    renderRecommendationPresets,
  };
}
