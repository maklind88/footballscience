import { renderRecruitmentTools, renderReportLibrary, renderTargetPicker } from "./scouting-report-library.mjs";
import { reportFormComparison, reportFormSummary } from "./scouting-report-builder.mjs";
import { clearReportSession, ownsReportForm, printSavedReport, revisionSeed } from "./scouting-report-session.mjs";
import { listIcon } from "./scouting-list-icons.mjs";

export function renderScoutingReportsWorkspace(deps = {}) {
  const state = deps.ensureState();
  if (deps.expandedPanels.has("targets")) {
    return `<div class="scouting-reports-shell">
      <button type="button" class="scouting-reports-back" data-collapse-scouting-reports-panel="targets">
        ${listIcon("chevron-right")}Saved reports
      </button>
      ${renderTargetPicker(state, deps)}
      ${deps.renderTargetsPanel()}
      ${deps.renderBudgetBoard(state)}
    </div>`;
  }
  return `<div class="scouting-reports-shell">
    <div class="scouting-report-library">
      ${renderReportLibrary(state, deps)}
      <aside class="scouting-reports-tools">${renderRecruitmentTools(state, deps)}</aside>
    </div>
  </div>`;
}

export function handleScoutingReportsClick(event, deps = {}) {
  const print = event.target.closest("[data-print-saved-report]");
  if (print) {
    printSavedReport(print.closest(".scouting-target-card"));
    return true;
  }
  const revise = event.target.closest("[data-revise-scouting-report]");
  if (revise) {
    if (!deps.canEdit()) return true;
    const report = deps.ensureState().reports.find((item) => item.id === revise.dataset.reviseScoutingReport);
    if (report) deps.openReportBuilder(revisionSeed(report));
    return true;
  }
  const reopen = event.target.closest("[data-reopen-comparison]");
  if (reopen) {
    if (!deps.canEdit()) return true;
    const comparison = deps.ensureState().reports.find((item) => item.id === reopen.dataset.reopenComparison)?.comparison;
    if (comparison) {
      deps.setComparisonLab({
        playerIds: comparison.players.map((item) => item.id),
        metricIds: comparison.factsOnly ? [] : comparison.metrics.map((metric) => metric.id),
      });
      deps.openComparison();
    }
    return true;
  }
  const target = event.target;
  const deleteContactTrigger = target.closest("[data-delete-scouting-contact]");
  if (deleteContactTrigger) {
    event.stopPropagation();
    deps.deleteContactLogEntry(deleteContactTrigger.dataset.deleteScoutingContact);
    return true;
  }
  const printProfileReportTrigger = target.closest("[data-print-scouting-profile-report]");
  if (printProfileReportTrigger) {
    deps.printProfileReport(printProfileReportTrigger.dataset.printScoutingProfileReport);
    return true;
  }
  const saveTargetTrigger = target.closest("[data-save-scouting-target]");
  if (saveTargetTrigger) {
    deps.saveTarget(saveTargetTrigger.dataset.saveScoutingTarget, {
      status: saveTargetTrigger.dataset.scoutingTargetStatus,
      priority: saveTargetTrigger.dataset.scoutingTargetPriority,
    });
    return true;
  }
  const removeTargetTrigger = target.closest("[data-remove-scouting-target]");
  if (removeTargetTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.removeTarget(removeTargetTrigger.dataset.removeScoutingTarget);
    return true;
  }
  const deleteReportTrigger = target.closest("[data-delete-scouting-report]");
  if (deleteReportTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.deleteReport(deleteReportTrigger.dataset.deleteScoutingReport);
    return true;
  }
  const openBuilderTrigger = target.closest("[data-open-scouting-report-builder]");
  if (openBuilderTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openReportBuilder({
      recordId: openBuilderTrigger.dataset.openScoutingReportBuilder,
      title: openBuilderTrigger.dataset.reportName,
    });
    return true;
  }
  const closeBuilderTrigger = target.closest("[data-close-scouting-report-builder]");
  if (closeBuilderTrigger) {
    event.preventDefault();
    event.stopPropagation();
    closeBuilderTrigger.closest("dialog")?.close();
    return true;
  }
  if (target.closest("[data-report-shadow]")) {
    deps.setActiveTab("shadow-xi");
    return true;
  }
  const expandPanelTrigger = target.closest("[data-expand-scouting-reports-panel]");
  if (expandPanelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.expandReportsPanel(expandPanelTrigger.dataset.expandScoutingReportsPanel);
    deps.getWorkspaceRoot()?.querySelector("[data-collapse-scouting-reports-panel]")?.focus();
    return true;
  }
  const collapsePanelTrigger = target.closest("[data-collapse-scouting-reports-panel]");
  if (collapsePanelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.collapseReportsPanel(collapsePanelTrigger.dataset.collapseScoutingReportsPanel);
    deps.getWorkspaceRoot()?.querySelector("[data-expand-scouting-reports-panel]")?.focus();
    return true;
  }
  const createOppositionReportTrigger = target.closest("[data-create-scouting-opposition-report]");
  if (createOppositionReportTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    const snapshot = deps.getOppositionLatestSnapshot() || deps.getOppositionContext();
    const title = `Opposition memo: ${snapshot.team || "Scouting analysis"}`;
    const summary =
      deps.getOppositionLatestSnapshot()?.memo ||
      deps.getOppositionReportText() ||
      `Opposition memo generated from current analysis (${snapshot.team || "all teams"}, ${snapshot.season === "all" ? "All seasons" : snapshot.season}).`;
    deps.createReportFromForm(title, "opposition", "", summary);
    return true;
  }
  const createProfileReportTrigger = target.closest("[data-create-scouting-profile-report]");
  if (createProfileReportTrigger) {
    deps.createReportForRecord(createProfileReportTrigger.dataset.createScoutingProfileReport);
    return true;
  }
  return false;
}

export function handleScoutingReportsChange(event, deps = {}) {
  const target = event.target;
  const targetStatusTrigger = target.closest("[data-scouting-target-status]");
  if (targetStatusTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.updateTarget(targetStatusTrigger.dataset.scoutingTargetStatus, {
      status: deps.normalizeTargetStatus(targetStatusTrigger.value),
    });
    return true;
  }
  const targetPriorityTrigger = target.closest("[data-scouting-target-priority]");
  if (targetPriorityTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.updateTarget(targetPriorityTrigger.dataset.scoutingTargetPriority, {
      priority: deps.normalizeTargetPriority(targetPriorityTrigger.value),
    });
    return true;
  }
  const profileRoleTemplateTrigger = target.closest("[data-scouting-profile-role-template]");
  if (profileRoleTemplateTrigger) {
    deps.setProfileRoleProfile(profileRoleTemplateTrigger.value);
    return true;
  }
  const profileSpiderSeasonTrigger = target.closest("[data-scouting-profile-spider-season]");
  if (profileSpiderSeasonTrigger) {
    deps.setProfileSpiderSeason(profileSpiderSeasonTrigger.value);
    return true;
  }
  const oppositionForm = target.closest("[data-scouting-opposition-form]");
  if (oppositionForm) {
    const formData = new FormData(oppositionForm);
    deps.setOppositionFilters({
      team: formData.get("team"),
      season: formData.get("season"),
      minMinutes: formData.get("minMinutes"),
    });
    return true;
  }
  return false;
}

export function handleScoutingReportsSubmit(event, deps = {}) {
  const target = event.target;
  const picker = target.closest("[data-report-add-target]");
  if (picker) {
    event.preventDefault();
    const recordId = picker.elements.recordId.value;
    const state = deps.ensureState();
    const saved = state.favoriteRecordIds?.includes(recordId) || state.lists?.some((list) => list.recordIds?.includes(recordId));
    if (deps.canEdit() && recordId && saved && !state.targets?.some((entry) => entry.recordId === recordId)) {
      deps.saveTarget(recordId, { status: "new", priority: "normal" });
    }
    return true;
  }
  const contactForm = target.closest("[data-scouting-contact-form]");
  if (contactForm) {
    if (!deps.canEdit()) {
      return true;
    }
    event.preventDefault();
    const formData = new FormData(contactForm);
    deps.createContactLogEntry(contactForm.dataset.scoutingContactForm, {
      date: formData.get("date"),
      type: formData.get("type"),
      contact: formData.get("contact"),
      outcome: formData.get("outcome"),
      nextStep: formData.get("nextStep"),
      notes: formData.get("notes"),
    });
    contactForm.reset();
    return true;
  }
  const marketForm = target.closest("[data-scouting-market-form]");
  if (marketForm) {
    if (!deps.canEdit()) {
      return true;
    }
    event.preventDefault();
    const formData = new FormData(marketForm);
    deps.saveMarketInfo(marketForm.dataset.scoutingMarketForm, {
      contractStatus: formData.get("contractStatus"),
      contractEnd: formData.get("contractEnd"),
      optionYears: formData.get("optionYears"),
      agent: formData.get("agent"),
      wageBand: formData.get("wageBand"),
      estimatedFee: formData.get("estimatedFee"),
      salaryRange: formData.get("salaryRange"),
      dealProbability: formData.get("dealProbability"),
      budgetImpact: formData.get("budgetImpact"),
      transferStatus: formData.get("transferStatus"),
      medicalLoad: formData.get("medicalLoad"),
      roleTranslation: formData.get("roleTranslation"),
      notes: formData.get("notes"),
    });
    return true;
  }
  const targetForm = target.closest("[data-scouting-target-form]");
  if (targetForm) {
    if (!deps.canEdit()) {
      return true;
    }
    event.preventDefault();
    const formData = new FormData(targetForm);
    deps.saveTarget(targetForm.dataset.scoutingTargetForm, {
      status: formData.get("status"),
      priority: formData.get("priority"),
      slotId: formData.get("slotId"),
      notes: formData.get("notes"),
      owner: formData.get("owner"),
      nextAction: formData.get("nextAction"),
      nextActionDate: formData.get("nextActionDate"),
      lastContact: formData.get("lastContact"),
      decisionDeadline: formData.get("decisionDeadline"),
    });
    return true;
  }
  const reportForm = target.closest("[data-scouting-report-form]");
  if (reportForm) {
    event.preventDefault();
    if (!deps.canEdit()) return true;
    if (!ownsReportForm(reportForm, deps.ensureState(), deps.getReportScope())) return true;
    const summary = reportFormSummary(reportForm);
    if (summary === null) return true;
    const formData = new FormData(reportForm);
    const saved = deps.createReport({
      title: formData.get("title"),
      revisionOf: formData.get("revisionOf"),
      type: formData.get("type"),
      targetId: formData.get("targetId"),
      recordId: formData.get("recordId"),
      comparison: reportFormComparison(reportForm),
      summary,
      recommendation: formData.get("recommendation"),
      confidence: formData.get("confidence"),
      technical: formData.get("technical"),
      tactical: formData.get("tactical"),
      physical: formData.get("physical"),
      psychological: formData.get("psychological"),
      scoutType: formData.get("scoutType"),
    });
    if (saved?.changed) clearReportSession(reportForm);
    deps.getWorkspaceRoot()?.querySelector("[data-open-scouting-report-builder]")?.focus({ preventScroll: true });
    return true;
  }
  const oppositionForm = target.closest("[data-scouting-opposition-form]");
  if (oppositionForm) {
    event.preventDefault();
    const formData = new FormData(oppositionForm);
    deps.setOppositionFilters({
      team: formData.get("team"),
      season: formData.get("season"),
      minMinutes: formData.get("minMinutes"),
    });
    return true;
  }
  return false;
}
