import { portraitSource } from "./src/core/player-portrait.mjs";
import { getTransferRoomTargetStageGateIssues, transferRoomApprovalRoles } from "./transfer-room-state.js";
import { renderWorkspaceTopCardIdentity } from "./src/modules/platform/workspace-top-card.mjs";

let activeContext = null;

const transferRoomTargetStageOptions = Object.freeze([
  { value: "monitoring", label: "Monitoring" },
  { value: "shortlist", label: "Shortlist" },
  { value: "internal-approved", label: "Internal approved" },
  { value: "contact", label: "Contact" },
  { value: "negotiation", label: "Negotiation" },
  { value: "medical-admin", label: "Medical/Admin" },
  { value: "approved", label: "Approved" },
  { value: "signed", label: "Signed" },
  { value: "lost", label: "Lost" },
  { value: "paused", label: "Paused" },
]);
const transferRoomTargetRiskOptions = Object.freeze([
  { value: "unknown", label: "Unknown" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]);
const transferRoomTargetConfidenceOptions = Object.freeze([
  { value: "unknown", label: "Unknown" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]);
const transferRoomTargetDealTypeOptions = Object.freeze([
  { value: "transfer", label: "Transfer" },
  { value: "loan", label: "Loan" },
  { value: "free-agent", label: "Free agent" },
  { value: "trade", label: "Trade" },
  { value: "extension", label: "Extension" },
  { value: "unknown", label: "Unknown" },
]);
const transferRoomTargetPipelineStages = Object.freeze([
  { id: "monitoring", label: "Monitoring", stages: ["monitoring"], summary: "Long-list watch" },
  { id: "shortlist", label: "Shortlist", stages: ["shortlist"], summary: "Build the case" },
  { id: "internal-approved", label: "Internal approved", stages: ["internal-approved"], summary: "Club aligned" },
  { id: "contact", label: "Contact", stages: ["contact"], summary: "Club/agent touchpoint" },
  { id: "negotiation", label: "Negotiation", stages: ["negotiation"], summary: "Terms and cap" },
  { id: "medical-admin", label: "Medical/Admin", stages: ["medical-admin"], summary: "Checks and documents" },
  { id: "approved-signed", label: "Approved / Signed", stages: ["approved", "signed"], summary: "Ready to execute" },
  { id: "paused-lost", label: "Paused / Lost", stages: ["paused", "lost"], summary: "Archive or revisit" },
]);
const transferRoomTabs = new Set(["overview", "squad", "targets", "scenarios", "rules"]);
const transferRoomBudgetActiveStages = new Set(["shortlist", "internal-approved", "contact", "negotiation", "medical-admin", "approved", "signed"]);
const transferRoomOutgoingStatuses = new Set(["sell", "loan", "release"]);
const transferRoomBudgetPreviewSettings = new Set(["salaryCap", "capBuffer"]);
const transferRoomBudgetPreviewSquadFields = new Set(["salary", "estimatedValue", "status"]);
const transferRoomBudgetPreviewTargetFields = new Set(["fee", "wage", "wagePeriod"]);
const auditTimelinePageSize = 10;
const auditTimelineUiState = new Map();
let squadPlanFocus = null;

function setContext(context = {}) {
  activeContext = context;
}

function escapeHtml(value) {
  if (typeof activeContext?.escapeHtml === "function") {
    return activeContext.escapeHtml(value);
  }
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getState() {
  return activeContext?.state || {};
}

function getActiveTransferRoomTab() {
  const tab = getState().activeTab || "overview";
  return transferRoomTabs.has(tab) ? tab : "overview";
}

function getCanEdit() {
  return activeContext?.canEdit?.() === true;
}

function getCurrency() {
  return getState().settings?.currency || "USD";
}

function getWagePeriod() {
  return getState().settings?.wagePeriod || "year";
}

function getWageMultiplier(period = getWagePeriod()) {
  const option = (activeContext?.wagePeriodOptions || []).find((item) => item.value === period);
  return Number(option?.multiplier) || 1;
}

function toNumber(value) {
  const numericValue = Number(String(value ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(numericValue) ? numericValue : 0;
}

function toAnnual(value, period = getWagePeriod()) {
  return toNumber(value) * getWageMultiplier(period);
}

function formatMoney(value, currency = getCurrency()) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "-";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(numericValue);
}

function formatSignedMoney(value, currency = getCurrency()) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue === 0) {
    return formatMoney(0, currency);
  }
  const formatted = formatMoney(Math.abs(numericValue), currency);
  return `${numericValue > 0 ? "+" : "-"}${formatted}`;
}

function formatPercent(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? `${Math.round(numericValue)}%` : "0%";
}

function getLeagueProfile() {
  return getLeagueProfileForSettings(getState().settings || {}, getState());
}

function getLeagueProfileForSettings(settings = {}, sourceState = getState()) {
  const state = sourceState || getState();
  const profileId = settings.leagueProfileId || state.settings?.leagueProfileId || "nwsl-2026";
  return state.leagueProfiles?.[profileId] || state.leagueProfiles?.["nwsl-2026"] || {};
}

function getSquadPlansFromState(sourceState = getState()) {
  return Object.values(sourceState?.squadPlans || {}).filter((plan) => plan?.playerId);
}

function getSquadPlans() {
  return getSquadPlansFromState(getState());
}

function getTargetPlansFromState(sourceState = getState()) {
  return Object.values(sourceState?.targetPlans || {}).filter((plan) => plan?.recordId);
}

function getTargetPlans() {
  return getTargetPlansFromState(getState());
}

function getTargetSnapshot(recordId) {
  return getState().targetSnapshots?.[recordId] || {};
}

function isTargetBudgetActive(plan = {}) {
  return transferRoomBudgetActiveStages.has(plan.stage || "monitoring");
}

function getTargetStageLabel(stage = "") {
  return transferRoomTargetStageOptions.find((option) => option.value === stage)?.label || "Monitoring";
}

function getRiskLabel(risk = "") {
  return transferRoomTargetRiskOptions.find((option) => option.value === risk)?.label || "Unknown";
}

function getDealTypeLabel(dealType = "") {
  return transferRoomTargetDealTypeOptions.find((option) => option.value === dealType)?.label || "Transfer";
}

function getPipelineStageForTarget(plan = {}) {
  const stage = plan.stage || "monitoring";
  return transferRoomTargetPipelineStages.find((group) => group.stages.includes(stage)) || transferRoomTargetPipelineStages[0];
}

function getTargetPipelineLanes(targetPlans = getTargetPlans()) {
  return transferRoomTargetPipelineStages.map((stageGroup) => {
    const plans = targetPlans.filter((plan) => stageGroup.stages.includes(plan.stage || "monitoring"));
    const activePlans = plans.filter(isTargetBudgetActive);
    const capImpact = activePlans.reduce((sum, plan) => sum + toAnnual(plan.wage, plan.wagePeriod), 0);
    const gateBlockers = plans.reduce((sum, plan) => sum + getTargetGateIssues(plan).length, 0);
    const missingWages = activePlans.filter((plan) => !toNumber(plan.wage)).length;
    return {
      ...stageGroup,
      plans,
      activePlans,
      capImpact,
      gateBlockers,
      missingWages,
    };
  });
}

function getTargetGateIssues(plan = {}) {
  return getTransferRoomTargetStageGateIssues(plan, getState()).filter((issue) => issue?.severity === "blocker");
}

function getRuleStatusLabel(status = "clear") {
  if (status === "blocker") {
    return "Blocked";
  }
  if (status === "warning") {
    return "Needs attention";
  }
  return "Clear";
}

function getTargetDisplayName(plan = {}, snapshot = {}) {
  return plan.name || snapshot.name || `Incomplete snapshot ${String(plan.recordId || snapshot.recordId || "").slice(0, 10)}`;
}

function getTargetSnapshotHealth(plan = {}, snapshot = {}) {
  const checks = [
    plan.name || snapshot.name,
    plan.position || snapshot.position,
    plan.club || snapshot.club,
    snapshot.league,
    snapshot.summary,
    Array.isArray(snapshot.metrics) && snapshot.metrics.length,
  ];
  const completeCount = checks.filter(Boolean).length;
  const score = Math.round((completeCount / checks.length) * 100);
  return {
    score,
    tone: score >= 84 ? "ready" : score >= 50 ? "watch" : "blocked",
    label: score >= 84 ? "Snapshot strong" : score >= 50 ? "Snapshot partial" : "Snapshot weak",
  };
}

function getTargetReadiness(plan = {}) {
  const snapshot = getTargetSnapshot(plan.recordId);
  const snapshotHealth = getTargetSnapshotHealth(plan, snapshot);
  const gateIssues = getTargetGateIssues(plan);
  const approvalSummary = getTargetApprovalSummary(plan);
  const hasDealData = Boolean(toNumber(plan.wage) && (["free-agent", "loan", "trade"].includes(plan.dealType) || toNumber(plan.fee)));
  const hasOwner = Boolean(plan.decisionOwner && plan.nextAction);
  const approvalsScore = Math.round((approvalSummary.approvedCount / Math.max(1, approvalSummary.total)) * 100);
  const dataScore = (snapshotHealth.score * 0.35) + (hasDealData ? 25 : 0) + (hasOwner ? 20 : 0) + (approvalsScore * 0.2);
  const score = Math.max(0, Math.min(100, Math.round(dataScore - gateIssues.length * 18 - approvalSummary.rejectedCount * 30)));
  return {
    score,
    snapshotHealth,
    gateIssues,
    approvalSummary,
    tone: gateIssues.length || approvalSummary.rejectedCount ? "blocked" : score >= 76 ? "ready" : score >= 48 ? "watch" : "blocked",
    label: gateIssues.length ? `${gateIssues.length} blocker${gateIssues.length === 1 ? "" : "s"}` : score >= 76 ? "Decision ready" : score >= 48 ? "Build case" : "Needs data",
  };
}

function getTargetApprovalSummary(plan = {}) {
  const approvals = plan.approvals || {};
  const approvedCount = transferRoomApprovalRoles.filter((role) => approvals[role.id]?.status === "approved").length;
  const rejectedCount = transferRoomApprovalRoles.filter((role) => approvals[role.id]?.status === "rejected").length;
  return {
    approvedCount,
    rejectedCount,
    total: transferRoomApprovalRoles.length,
    label: rejectedCount ? `${rejectedCount} rejected` : `${approvedCount}/${transferRoomApprovalRoles.length} approvals`,
  };
}

function getDealSummary(plan = {}) {
  const stage = plan.stage || "monitoring";
  const stageLabel = getTargetStageLabel(stage);
  const dealTypeLabel = getDealTypeLabel(plan.dealType);
  const budget = calculateBudget();
  const gateIssues = getTargetGateIssues(plan);
  const approvalSummary = getTargetApprovalSummary(plan);
  const fee = toNumber(plan.fee);
  const annualWage = toAnnual(plan.wage, plan.wagePeriod);
  const isFinalStage = stage === "approved" || stage === "signed";
  const hasFullApprovals = approvalSummary.approvedCount === approvalSummary.total;
  const hasRejectedApproval = approvalSummary.rejectedCount > 0;
  const isBlocked = gateIssues.length > 0 || hasRejectedApproval || budget.capSpace < 0;
  const tone = isBlocked ? "blocked" : hasFullApprovals || isFinalStage ? "ready" : "watch";
  const statusLabel = isBlocked
    ? "Blocked"
    : hasFullApprovals
      ? "Ready"
      : isFinalStage
        ? "Needs approval"
        : "Needs decision";
  const statusDetail = hasRejectedApproval
    ? "An approval has been rejected."
    : gateIssues[0]?.message || (budget.capSpace < 0 ? "Projected cap space is negative." : "");
  const nextStep = statusDetail || (hasFullApprovals ? "Approval workflow is complete for the current plan." : "Needs the decision group before final approval.");
  return {
    tone,
    statusLabel,
    statusMeta: `${stageLabel} / ${dealTypeLabel}`,
    nextStep,
    metrics: [
      {
        label: "Total exposure",
        value: fee || annualWage ? formatMoney(fee + annualWage) : "Not set",
        meta: `${formatMoney(fee)} fee + ${formatMoney(annualWage)} annual wage`,
      },
      {
        label: "Cap impact",
        value: isTargetBudgetActive(plan) ? formatMoney(annualWage) : "Not active",
        meta: `Projected space ${formatMoney(budget.capSpace)}`,
      },
      {
        label: "Approvals",
        value: approvalSummary.label,
        meta: hasRejectedApproval ? "Decision conflict" : hasFullApprovals ? "All roles approved" : "Sporting, scouting, coaching",
      },
      {
        label: "Next action",
        value: plan.nextAction || "Set next action",
        meta: plan.nextActionDate || plan.decisionOwner || "Owner/date missing",
      },
      {
        label: "Risk",
        value: getRiskLabel(plan.riskLevel),
        meta: `Confidence ${getRiskLabel(plan.valuationConfidence)}`,
      },
    ],
  };
}

function renderSelectOptions(options = [], selectedValue = "") {
  return options
    .map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === selectedValue ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
    .join("");
}

function calculateBudget(sourceState = getState()) {
  const state = sourceState || getState();
  const profile = getLeagueProfileForSettings(state.settings || {}, state);
  const cap = toNumber(state.settings?.salaryCap || profile.salaryCap || 0);
  const buffer = toNumber(state.settings?.capBuffer || 0);
  const squadPlans = getSquadPlansFromState(state);
  const targetPlans = getTargetPlansFromState(state);
  const currentCommitment = squadPlans.reduce((sum, plan) => sum + toAnnual(plan.salary, plan.wagePeriod), 0);
  const outgoingRelief = squadPlans
    .filter((plan) => transferRoomOutgoingStatuses.has(plan.status))
    .reduce((sum, plan) => sum + toAnnual(plan.salary, plan.wagePeriod), 0);
  const activeTargets = targetPlans.filter(isTargetBudgetActive);
  const incomingWages = targetPlans
    .filter(isTargetBudgetActive)
    .reduce((sum, plan) => sum + toAnnual(plan.wage, plan.wagePeriod), 0);
  const incomingFees = targetPlans
    .filter(isTargetBudgetActive)
    .reduce((sum, plan) => sum + toNumber(plan.fee), 0);
  const currentCapSpace = cap - buffer - currentCommitment;
  const currentUtilization = cap > 0 ? Math.min(120, Math.max(0, (currentCommitment / cap) * 100)) : 0;
  const projectedCommitment = Math.max(0, currentCommitment - outgoingRelief + incomingWages);
  const capSpace = cap - buffer - projectedCommitment;
  const utilization = cap > 0 ? Math.min(120, Math.max(0, (projectedCommitment / cap) * 100)) : 0;
  return {
    cap,
    buffer,
    currentCommitment,
    currentCapSpace,
    currentUtilization,
    outgoingRelief,
    incomingWages,
    incomingFees,
    projectedCommitment,
    capSpace,
    utilization,
    targetCount: targetPlans.length,
    activeTargetCount: activeTargets.length,
  };
}

function calculateScenarioPlanner(sourceState = getState()) {
  const state = sourceState || getState();
  const budget = calculateBudget(state);
  const squadPlans = getSquadPlansFromState(state);
  const targetPlans = getTargetPlansFromState(state);
  const outgoingPlans = squadPlans.filter((plan) => transferRoomOutgoingStatuses.has(plan.status));
  const activeTargets = targetPlans.filter(isTargetBudgetActive);
  const outgoingValue = outgoingPlans
    .filter((plan) => plan.status !== "loan")
    .reduce((sum, plan) => sum + toNumber(plan.estimatedValue), 0);
  const netWageChange = budget.incomingWages - budget.outgoingRelief;
  const netFeeExposure = budget.incomingFees - outgoingValue;
  const missingWageCount = activeTargets.filter((plan) => !toNumber(plan.wage)).length;
  const missingFeeCount = activeTargets.filter((plan) => !toNumber(plan.fee) && !["free-agent", "loan", "trade"].includes(plan.dealType)).length;
  const highRiskCount = activeTargets.filter((plan) => plan.riskLevel === "high").length;
  const missingNextActionCount = activeTargets.filter((plan) => !plan.nextAction).length;
  const stageCounts = transferRoomTargetStageOptions.map((stage) => ({
    ...stage,
    count: targetPlans.filter((plan) => (plan.stage || "monitoring") === stage.value).length,
  }));
  const warnings = [
    budget.capSpace < 0 ? `Projected cap is over by ${formatMoney(Math.abs(budget.capSpace))}` : "",
    budget.capSpace >= 0 && budget.cap > 0 && budget.capSpace < budget.cap * 0.08 ? `Cap buffer is thin at ${formatMoney(budget.capSpace)}` : "",
    missingWageCount ? `${missingWageCount} active target${missingWageCount === 1 ? "" : "s"} missing wage` : "",
    missingFeeCount ? `${missingFeeCount} active target${missingFeeCount === 1 ? "" : "s"} missing fee` : "",
    highRiskCount ? `${highRiskCount} high-risk active deal${highRiskCount === 1 ? "" : "s"}` : "",
    missingNextActionCount ? `${missingNextActionCount} active target${missingNextActionCount === 1 ? "" : "s"} missing next action` : "",
  ].filter(Boolean);
  return {
    ...budget,
    activeTargets,
    outgoingPlans,
    outgoingValue,
    netWageChange,
    netFeeExposure,
    warnings,
    stageCounts,
  };
}

function getSelectedScenario(sourceState = getState()) {
  const state = sourceState || getState();
  const scenarios = Array.isArray(state.scenarios) ? state.scenarios : [];
  const activeScenarioId = state.activeScenarioId || "";
  return scenarios.find((scenario) => scenario.id === activeScenarioId) || null;
}

function getCapDealImpactItems(sourceState = getState()) {
  const state = sourceState || getState();
  const targetItems = getTargetPlansFromState(state).map((plan) => {
    const isActive = isTargetBudgetActive(plan);
    const capImpact = isActive ? toAnnual(plan.wage, plan.wagePeriod || state.settings?.wagePeriod) : 0;
    const cashImpact = isActive ? toNumber(plan.fee) : 0;
    return {
      id: `target-${plan.recordId}`,
      label: plan.name || "Transfer target",
      context: `${getTargetStageLabel(plan.stage)} / ${getDealTypeLabel(plan.dealType)}`,
      capLabel: isActive ? (capImpact ? formatSignedMoney(capImpact, state.settings?.currency || getCurrency()) : "Wage missing") : "Not in cap plan",
      cashLabel: isActive && cashImpact ? `${formatSignedMoney(cashImpact, state.settings?.currency || getCurrency())} cash` : "No cash impact",
      tone: isActive && capImpact ? "cost" : isActive ? "watch" : "neutral",
    };
  });
  const outgoingItems = getSquadPlansFromState(state)
    .filter((plan) => transferRoomOutgoingStatuses.has(plan.status))
    .map((plan) => {
      const capRelief = toAnnual(plan.salary, plan.wagePeriod || state.settings?.wagePeriod);
      const cashOffset = plan.status !== "loan" ? toNumber(plan.estimatedValue) : 0;
      return {
        id: `outgoing-${plan.playerId}`,
        label: plan.name || "Outgoing player",
        context: `${String(plan.status || "outgoing").replace(/-/g, " ")} / squad plan`,
        capLabel: capRelief ? formatSignedMoney(-capRelief, state.settings?.currency || getCurrency()) : "No salary set",
        cashLabel: cashOffset ? `${formatSignedMoney(cashOffset, state.settings?.currency || getCurrency())} cash offset` : "No cash offset",
        tone: capRelief ? "relief" : "watch",
      };
    });
  return [...targetItems, ...outgoingItems].slice(0, 8);
}

function calculateCapLogic(sourceState = getState()) {
  const state = sourceState || getState();
  const budget = calculateBudget(state);
  const scenario = calculateScenarioPlanner(state);
  const selectedScenario = getSelectedScenario(state);
  const selectedScenarioSummary = selectedScenario
    ? calculateScenarioSnapshot(selectedScenario, state)
    : calculateScenarioSnapshot(null, state);
  const currency = state.settings?.currency || getCurrency();
  const capEntries = [
    { label: "Current squad wages", value: formatMoney(budget.currentCommitment, currency), meta: "Counts now" },
    { label: "Outgoing relief", value: formatSignedMoney(-budget.outgoingRelief, currency), meta: "Sell, loan, release" },
    { label: "Incoming wages", value: formatSignedMoney(budget.incomingWages, currency), meta: `${budget.activeTargetCount} budget-active targets` },
    budget.buffer ? { label: "Internal buffer", value: formatSignedMoney(-budget.buffer, currency), meta: "Reserved cap room" } : null,
  ].filter(Boolean);
  const cashEntries = [
    { label: "Transfer fees", value: formatMoney(budget.incomingFees, currency), meta: "Cash exposure, not cap" },
    { label: "Outgoing values", value: formatMoney(scenario.outgoingValue, currency), meta: "Budget offset, not cap" },
    { label: "Net cash exposure", value: formatSignedMoney(scenario.netFeeExposure, currency), meta: "Fees minus outgoing value" },
  ];
  return {
    budget,
    scenario,
    selectedScenario,
    selectedScenarioSummary,
    currency,
    cards: [
      {
        key: "currentCap",
        label: "Current cap",
        value: formatMoney(budget.currentCapSpace, currency),
        meta: `${formatPercent(budget.currentUtilization)} used before moves`,
        tone: budget.currentCapSpace < 0 ? "danger" : budget.currentCapSpace < budget.cap * 0.08 ? "warn" : "good",
      },
      {
        key: "projectedCap",
        label: "Projected cap",
        value: formatMoney(budget.capSpace, currency),
        meta: `${formatSignedMoney(scenario.netWageChange, currency)} net wage change`,
        tone: budget.capSpace < 0 ? "danger" : budget.capSpace < budget.cap * 0.08 ? "warn" : "good",
      },
      {
        key: "selectedScenarioCap",
        label: "Selected scenario cap",
        value: formatMoney(selectedScenarioSummary.capSpace, currency),
        meta: selectedScenario ? selectedScenario.name || "Selected scenario" : "Current plan",
        tone: selectedScenarioSummary.capSpace < 0 ? "danger" : selectedScenarioSummary.capSpace < selectedScenarioSummary.cap * 0.08 ? "warn" : "good",
      },
      {
        key: "cashBudget",
        label: "Cash / budget",
        value: formatSignedMoney(scenario.netFeeExposure, currency),
        meta: "Fees and outgoing values",
        tone: scenario.netFeeExposure > 0 ? "watch" : "good",
      },
    ],
    capEntries,
    cashEntries,
    dealImpacts: getCapDealImpactItems(state),
  };
}

function getScenarioPlanMap(plans = [], idField = "id") {
  return plans.reduce((map, plan) => {
    const id = plan?.[idField];
    if (id) {
      map[id] = plan;
    }
    return map;
  }, {});
}

function calculateScenarioSnapshot(scenario = null, sourceState = getState()) {
  const state = sourceState || getState();
  const settings = scenario?.settings || state.settings || {};
  const profile = getLeagueProfileForSettings(settings, state);
  const squadPlans = Object.values(scenario?.squadPlans || state.squadPlans || {}).filter((plan) => plan?.playerId);
  const targetPlans = Object.values(scenario?.targetPlans || state.targetPlans || {}).filter((plan) => plan?.recordId);
  const cap = toNumber(settings.salaryCap || profile.salaryCap || 0);
  const buffer = toNumber(settings.capBuffer || 0);
  const currentCommitment = squadPlans.reduce((sum, plan) => sum + toAnnual(plan.salary, plan.wagePeriod || settings.wagePeriod), 0);
  const outgoingPlans = squadPlans.filter((plan) => transferRoomOutgoingStatuses.has(plan.status));
  const outgoingRelief = outgoingPlans.reduce((sum, plan) => sum + toAnnual(plan.salary, plan.wagePeriod || settings.wagePeriod), 0);
  const outgoingValue = outgoingPlans
    .filter((plan) => plan.status !== "loan")
    .reduce((sum, plan) => sum + toNumber(plan.estimatedValue), 0);
  const activeTargets = targetPlans.filter(isTargetBudgetActive);
  const incomingWages = activeTargets.reduce((sum, plan) => sum + toAnnual(plan.wage, plan.wagePeriod || settings.wagePeriod), 0);
  const incomingFees = activeTargets.reduce((sum, plan) => sum + toNumber(plan.fee), 0);
  const projectedCommitment = Math.max(0, currentCommitment - outgoingRelief + incomingWages);
  const capSpace = cap - buffer - projectedCommitment;
  const targetState = {
    ...state,
    settings: {
      ...(state.settings || {}),
      ...settings,
    },
    squadPlans: getScenarioPlanMap(squadPlans, "playerId"),
    targetPlans: getScenarioPlanMap(targetPlans, "recordId"),
  };
  const blockerCount = targetPlans.reduce(
    (sum, plan) => sum + getTransferRoomTargetStageGateIssues(plan, targetState).filter((issue) => issue?.severity === "blocker").length,
    0
  );
  return {
    cap,
    capSpace,
    currency: settings.currency || getCurrency(),
    activeTargetCount: activeTargets.length,
    targetCount: targetPlans.length,
    outgoingCount: outgoingPlans.length,
    incomingFees,
    incomingWages,
    netWageChange: incomingWages - outgoingRelief,
    netFeeExposure: incomingFees - outgoingValue,
    blockerCount,
  };
}

function calculateRuleCheck() {
  const scenario = calculateScenarioPlanner();
  const targetPlans = getTargetPlans();
  const activeTargets = scenario.activeTargets || [];
  const gateEntries = targetPlans.flatMap((plan) => getTargetGateIssues(plan).map((issue) => ({ ...issue, plan })));
  const missingDataCount = activeTargets.filter((plan) => {
    const missingFee = !toNumber(plan.fee) && ["transfer", "extension", "unknown"].includes(plan.dealType || "transfer");
    return missingFee || !toNumber(plan.wage) || !plan.nextAction;
  }).length;
  const approvalMissingCount = activeTargets.filter((plan) => getTargetApprovalSummary(plan).approvedCount < transferRoomApprovalRoles.length).length;
  const tradeCount = activeTargets.filter((plan) => plan.dealType === "trade").length;
  const releaseCount = getSquadPlans().filter((plan) => plan.status === "release").length;
  const capStatus = scenario.capSpace < 0 ? "blocker" : scenario.cap > 0 && scenario.capSpace < scenario.cap * 0.08 ? "warning" : "clear";
  const checks = [
    {
      id: "salary-cap",
      status: capStatus,
      title: "Salary cap",
      value: formatMoney(scenario.capSpace),
      detail: capStatus === "blocker" ? "Projected cap space is negative." : capStatus === "warning" ? "Cap buffer is thin for the planned window." : "Projected commitment is inside the league profile.",
    },
    {
      id: "stage-gates",
      status: gateEntries.length ? "blocker" : "clear",
      title: "Stage gates",
      value: gateEntries.length ? `${gateEntries.length} blocker${gateEntries.length === 1 ? "" : "s"}` : "Ready",
      detail: gateEntries.length
        ? `${gateEntries[0].plan.name || "Target"}: ${gateEntries[0].label} missing.`
        : "Active pipeline stages have their required fields.",
    },
    {
      id: "data-quality",
      status: missingDataCount ? "warning" : "clear",
      title: "Deal data",
      value: missingDataCount ? `${missingDataCount} target${missingDataCount === 1 ? "" : "s"}` : "Complete",
      detail: missingDataCount ? "Some active targets need fee, wage or next action before decisions." : "Active targets have the core planning fields.",
    },
    {
      id: "approval-workflow",
      status: approvalMissingCount ? "warning" : "clear",
      title: "Approvals",
      value: approvalMissingCount ? `${approvalMissingCount} pending` : "Complete",
      detail: approvalMissingCount ? "Active targets still need sporting, scouting or coaching approval." : "Active targets have all required approval slots.",
    },
    {
      id: "nwsl-movement",
      status: tradeCount || releaseCount ? "warning" : "clear",
      title: "NWSL movement rules",
      value: tradeCount || releaseCount ? `${tradeCount + releaseCount} check${tradeCount + releaseCount === 1 ? "" : "s"}` : "Clear",
      detail: tradeCount
        ? "Trade targets need player-consent review."
        : releaseCount
          ? "Release decisions need guaranteed-contract review."
          : "No trade or release warnings in the current plan.",
    },
  ];
  return {
    checks,
    gateEntries,
    blockerCount: checks.filter((check) => check.status === "blocker").length,
    warningCount: checks.filter((check) => check.status === "warning").length,
  };
}

function renderOptionList(options = [], selectedValue = "") {
  return options
    .map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === selectedValue ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
    .join("");
}

function renderTabButton(tabId, label) {
  const activeTab = getActiveTransferRoomTab();
  return `<button type="button" class="${activeTab === tabId ? "is-active" : ""}" data-transfer-room-tab="${escapeHtml(tabId)}">${escapeHtml(label)}</button>`;
}

function renderStatusOption(value, label, selectedValue) {
  return `<option value="${escapeHtml(value)}" ${value === selectedValue ? "selected" : ""}>${escapeHtml(label)}</option>`;
}

function renderBudgetBoard() {
  const team = activeContext?.team || {};
  const budget = calculateBudget();
  const capTone = budget.capSpace < 0 ? "is-danger" : budget.capSpace < budget.cap * 0.08 ? "is-warn" : "is-good";
  return `
    <div class="transfer-room-cap-board ${capTone}">
      <span class="transfer-room-hero-label">Confidential</span>
      <span>Projected cap space${team.name ? ` · ${escapeHtml(team.name)}` : ""}</span>
      <strong data-transfer-budget-value="capSpace">${formatMoney(budget.capSpace)}</strong>
      <div class="transfer-room-cap-track" aria-label="Salary cap usage">
        <i data-transfer-budget-bar style="width:${Math.min(100, budget.utilization).toFixed(1)}%"></i>
      </div>
      <small data-transfer-budget-value="capUsage">${formatPercent(budget.utilization)} of ${formatMoney(budget.cap)} cap</small>
    </div>
  `;
}

function renderKpiGrid() {
  const budget = calculateBudget();
  const items = [
    { key: "cap", label: "Salary cap", value: formatMoney(budget.cap), meta: "NWSL active cap" },
    { key: "currentCommitment", label: "Current wages", value: formatMoney(budget.currentCommitment), meta: "Squad annualized" },
    { key: "outgoingRelief", label: "Outgoing relief", value: formatMoney(budget.outgoingRelief), meta: "Sell, loan, release" },
    { key: "incomingWages", label: "Incoming wages", value: formatMoney(budget.incomingWages), meta: `${budget.activeTargetCount} active targets` },
    { key: "incomingFees", label: "Transfer fees", value: formatMoney(budget.incomingFees), meta: "Cash exposure, not salary cap" },
  ];
  return `
    <section class="transfer-room-kpis">
      ${items
        .map(
          (item) => `
            <article data-transfer-kpi="${escapeHtml(item.key)}">
              <span>${escapeHtml(item.label)}</span>
              <strong data-transfer-kpi-value>${escapeHtml(item.value)}</strong>
              <small data-transfer-kpi-meta>${escapeHtml(item.meta)}</small>
            </article>
          `
        )
        .join("")}
    </section>
  `;
}

function renderCapLogicCard(card = {}) {
  return `
    <article class="is-${escapeHtml(card.tone || "good")}" data-transfer-cap-card="${escapeHtml(card.key)}">
      <span>${escapeHtml(card.label)}</span>
      <strong data-transfer-cap-card-value>${escapeHtml(card.value)}</strong>
      <small data-transfer-cap-card-meta>${escapeHtml(card.meta)}</small>
    </article>
  `;
}

function renderCapLogicLine(item = {}) {
  return `
    <li>
      <span>${escapeHtml(item.label)}</span>
      <strong>${escapeHtml(item.value)}</strong>
      <small>${escapeHtml(item.meta)}</small>
    </li>
  `;
}

function renderCapDealImpactLine(item = {}) {
  return `
    <li class="is-${escapeHtml(item.tone || "neutral")}">
      <div>
        <span>${escapeHtml(item.context)}</span>
        <strong>${escapeHtml(item.label)}</strong>
      </div>
      <em>${escapeHtml(item.capLabel)}</em>
      <small>${escapeHtml(item.cashLabel)}</small>
    </li>
  `;
}

function renderCapLogicPanel() {
  const capLogic = calculateCapLogic();
  return `
    <section class="transfer-room-cap-logic" data-transfer-cap-logic>
      <div class="transfer-room-section-head">
        <div>
          <p>Cap logic</p>
          <h2>Current, projected and scenario cap</h2>
        </div>
        <span>${escapeHtml(capLogic.selectedScenario ? "Scenario selected" : "Live plan")}</span>
      </div>
      <div class="transfer-room-cap-logic-grid">
        ${capLogic.cards.map(renderCapLogicCard).join("")}
      </div>
      <div class="transfer-room-cap-ledger-grid">
        <article>
          <span>Counts against cap</span>
          <ul data-transfer-cap-ledger="cap">
            ${capLogic.capEntries.map(renderCapLogicLine).join("")}
          </ul>
        </article>
        <article>
          <span>Cash / budget only</span>
          <ul data-transfer-cap-ledger="cash">
            ${capLogic.cashEntries.map(renderCapLogicLine).join("")}
          </ul>
        </article>
        <article>
          <span>Cap impact per deal</span>
          <ul data-transfer-cap-ledger="deals">
            ${
              capLogic.dealImpacts.length
                ? capLogic.dealImpacts.map(renderCapDealImpactLine).join("")
                : `<li><span>No active deal impacts</span><strong>${escapeHtml(formatMoney(0))}</strong><small>Monitoring and empty boards do not hit cap.</small></li>`
            }
          </ul>
        </article>
      </div>
    </section>
  `;
}

function clonePreviewPlans(plans = {}) {
  return Object.fromEntries(Object.entries(plans || {}).map(([id, plan]) => [id, { ...(plan || {}) }]));
}

function getBudgetPreviewState(target) {
  if (!target || !getCanEdit()) {
    return null;
  }
  const state = getState();
  const previewState = {
    ...state,
    settings: { ...(state.settings || {}) },
    squadPlans: clonePreviewPlans(state.squadPlans || {}),
    targetPlans: clonePreviewPlans(state.targetPlans || {}),
  };
  const setting = target.closest("[data-transfer-setting]");
  if (setting && transferRoomBudgetPreviewSettings.has(setting.dataset.transferSetting)) {
    previewState.settings[setting.dataset.transferSetting] = setting.value;
    return previewState;
  }
  const squadField = target.closest("[data-transfer-squad-field]");
  if (squadField && transferRoomBudgetPreviewSquadFields.has(squadField.dataset.transferSquadField)) {
    const playerId = squadField.dataset.transferPlayerId;
    if (!playerId) {
      return null;
    }
    previewState.squadPlans[playerId] = {
      ...(previewState.squadPlans[playerId] || {}),
      playerId,
      [squadField.dataset.transferSquadField]: squadField.value,
    };
    return previewState;
  }
  const targetField = target.closest("[data-transfer-target-field]");
  if (targetField && transferRoomBudgetPreviewTargetFields.has(targetField.dataset.transferTargetField)) {
    const recordId = targetField.dataset.transferRecordId;
    if (!recordId || !previewState.targetPlans[recordId]) {
      return null;
    }
    previewState.targetPlans[recordId] = {
      ...(previewState.targetPlans[recordId] || {}),
      recordId,
      [targetField.dataset.transferTargetField]: targetField.value,
    };
    return previewState;
  }
  return null;
}

function setPreviewTone(element, tone) {
  if (!element) {
    return;
  }
  element.classList.remove("is-danger", "is-warn", "is-watch", "is-good", "danger", "warn", "watch", "good");
  if (tone) {
    element.classList.add(tone.startsWith("is-") ? tone : `is-${tone}`);
  }
}

function updatePreviewKpi(root, key, value, meta) {
  const card = root?.querySelector(`[data-transfer-kpi="${key}"]`);
  if (!card) {
    return;
  }
  const valueNode = card.querySelector("[data-transfer-kpi-value]");
  const metaNode = card.querySelector("[data-transfer-kpi-meta]");
  if (valueNode) {
    valueNode.textContent = value;
  }
  if (metaNode) {
    metaNode.textContent = meta;
  }
}

function updatePreviewScenarioCard(root, key, value, meta, tone = "") {
  const card = root?.querySelector(`[data-transfer-scenario-card="${key}"]`);
  if (!card) {
    return;
  }
  card.classList.remove("is-danger", "is-warn", "is-good");
  if (tone) {
    card.classList.add(`is-${tone}`);
  }
  const valueNode = card.querySelector("[data-transfer-scenario-value]");
  const metaNode = card.querySelector("[data-transfer-scenario-meta]");
  if (valueNode) {
    valueNode.textContent = value;
  }
  if (metaNode) {
    metaNode.textContent = meta;
  }
}

function updatePreviewCapLogic(root, capLogic) {
  if (!root || !capLogic) {
    return;
  }
  root.querySelectorAll("[data-transfer-cap-logic]").forEach((panel) => {
    capLogic.cards.forEach((cardData) => {
      const card = panel.querySelector(`[data-transfer-cap-card="${cardData.key}"]`);
      if (!card) {
        return;
      }
      setPreviewTone(card, cardData.tone);
      const valueNode = card.querySelector("[data-transfer-cap-card-value]");
      const metaNode = card.querySelector("[data-transfer-cap-card-meta]");
      if (valueNode) {
        valueNode.textContent = cardData.value;
      }
      if (metaNode) {
        metaNode.textContent = cardData.meta;
      }
    });
    const capLedger = panel.querySelector('[data-transfer-cap-ledger="cap"]');
    const cashLedger = panel.querySelector('[data-transfer-cap-ledger="cash"]');
    const dealsLedger = panel.querySelector('[data-transfer-cap-ledger="deals"]');
    if (capLedger) {
      capLedger.innerHTML = capLogic.capEntries.map(renderCapLogicLine).join("");
    }
    if (cashLedger) {
      cashLedger.innerHTML = capLogic.cashEntries.map(renderCapLogicLine).join("");
    }
    if (dealsLedger) {
      dealsLedger.innerHTML = capLogic.dealImpacts.length
        ? capLogic.dealImpacts.map(renderCapDealImpactLine).join("")
        : `<li><span>No active deal impacts</span><strong>${escapeHtml(formatMoney(0))}</strong><small>Monitoring and empty boards do not hit cap.</small></li>`;
    }
  });
}

function applyBudgetPreview(previewState) {
  const root = activeContext?.ui?.transferRoomWorkspace;
  if (!root || !previewState) {
    return;
  }
  const budget = calculateBudget(previewState);
  const scenario = calculateScenarioPlanner(previewState);
  const capLogic = calculateCapLogic(previewState);
  const capTone = budget.capSpace < 0 ? "is-danger" : budget.capSpace < budget.cap * 0.08 ? "is-warn" : "is-good";
  const scenarioTone = scenario.capSpace < 0 ? "danger" : scenario.warnings.length ? "warn" : "good";
  root.querySelectorAll(".transfer-room-cap-board").forEach((board) => {
    setPreviewTone(board, capTone);
    const capSpaceNode = board.querySelector('[data-transfer-budget-value="capSpace"]');
    const capUsageNode = board.querySelector('[data-transfer-budget-value="capUsage"]');
    const bar = board.querySelector("[data-transfer-budget-bar]");
    if (capSpaceNode) {
      capSpaceNode.textContent = formatMoney(budget.capSpace);
    }
    if (capUsageNode) {
      capUsageNode.textContent = `${formatPercent(budget.utilization)} of ${formatMoney(budget.cap)} cap`;
    }
    if (bar) {
      bar.style.width = `${Math.min(100, budget.utilization).toFixed(1)}%`;
    }
  });
  updatePreviewKpi(root, "cap", formatMoney(budget.cap), "NWSL active cap");
  updatePreviewKpi(root, "currentCommitment", formatMoney(budget.currentCommitment), "Squad annualized");
  updatePreviewKpi(root, "outgoingRelief", formatMoney(budget.outgoingRelief), "Sell, loan, release");
  updatePreviewKpi(root, "incomingWages", formatMoney(budget.incomingWages), `${budget.activeTargetCount} active targets`);
  updatePreviewKpi(root, "incomingFees", formatMoney(budget.incomingFees), "Cash exposure, not salary cap");
  updatePreviewScenarioCard(root, "capSpace", formatMoney(scenario.capSpace), `${formatPercent(scenario.utilization)} cap usage`, scenarioTone);
  updatePreviewScenarioCard(root, "netWageChange", formatMoney(scenario.netWageChange), "Incoming minus outgoing relief");
  updatePreviewScenarioCard(root, "netFeeExposure", formatMoney(scenario.netFeeExposure), "Cash budget, not salary cap");
  updatePreviewScenarioCard(root, "activeDeals", `${scenario.activeTargets.length}/${scenario.targetCount}`, "Budget-active pipeline");
  updatePreviewCapLogic(root, capLogic);
}

function renderScenarioCard(label, value, meta, tone = "", key = "") {
  return `
    <article class="${tone ? `is-${escapeHtml(tone)}` : ""}" ${key ? `data-transfer-scenario-card="${escapeHtml(key)}"` : ""}>
      <span>${escapeHtml(label)}</span>
      <strong data-transfer-scenario-value>${escapeHtml(value)}</strong>
      <small data-transfer-scenario-meta>${escapeHtml(meta)}</small>
    </article>
  `;
}

function renderScenarioLine(plan = {}, type = "target") {
  const isTarget = type === "target";
  const name = plan.name || "Player";
  const meta = isTarget
    ? [getTargetStageLabel(plan.stage), plan.nextAction || getRiskLabel(plan.riskLevel)].filter(Boolean).join(" / ")
    : [plan.status || "review", plan.position].filter(Boolean).join(" / ");
  const value = isTarget
    ? `${formatOptionalMoney(plan.fee)} fee`
    : `${formatOptionalMoney(plan.estimatedValue)} value`;
  if (isTarget && plan.recordId) {
    return `
      <li class="is-action">
        <button type="button" data-transfer-open-target-profile="${escapeHtml(plan.recordId)}">
          <div>
            <strong>${escapeHtml(name)}</strong>
            <span>${escapeHtml(meta)}</span>
          </div>
          <em>${escapeHtml(value)}</em>
        </button>
      </li>
    `;
  }
  if (!isTarget && plan.playerId) {
    const focusField = plan.estimatedValue === "" || plan.estimatedValue === null || plan.estimatedValue === undefined ? "estimatedValue" : "status";
    return `
      <li class="is-action">
        <button type="button" data-transfer-open-squad-plan-player="${escapeHtml(plan.playerId)}" data-transfer-open-squad-plan-field="${escapeHtml(focusField)}">
          <div>
            <strong>${escapeHtml(name)}</strong>
            <span>${escapeHtml(meta)}</span>
          </div>
          <em>${escapeHtml(value)}</em>
        </button>
      </li>
    `;
  }
  return `
    <li>
      <div>
        <strong>${escapeHtml(name)}</strong>
        <span>${escapeHtml(meta)}</span>
      </div>
      <em>${escapeHtml(value)}</em>
    </li>
  `;
}

function focusSquadPlanField() {
  const focus = squadPlanFocus;
  const root = activeContext?.ui?.transferRoomWorkspace;
  if (!focus || !root) {
    return;
  }
  const row = Array.from(root.querySelectorAll("[data-transfer-squad-player-row]")).find(
    (candidate) => candidate.dataset.transferSquadPlayerRow === focus.playerId
  );
  if (!row) {
    return;
  }
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  const field =
    Array.from(row.querySelectorAll("[data-transfer-squad-field]")).find(
      (candidate) => candidate.dataset.transferSquadField === focus.field
    ) || row.querySelector("[data-transfer-squad-field]");
  if (field) {
    field.focus({ preventScroll: true });
    if (typeof field.select === "function" && field.tagName !== "SELECT") {
      field.select();
    }
  }
}

function renderScenarioPlanner() {
  const scenario = calculateScenarioPlanner();
  const capTone = scenario.capSpace < 0 ? "danger" : scenario.warnings.length ? "warn" : "good";
  const targetPreview = scenario.activeTargets.slice(0, 5);
  const outgoingPreview = scenario.outgoingPlans.slice(0, 5);
  return `
    <section class="transfer-room-scenario">
      <div class="transfer-room-section-head">
        <div>
          <p>Window impact</p>
          <h2>Scenario planner</h2>
        </div>
        <span>${escapeHtml(scenario.warnings.length ? `${scenario.warnings.length} checks` : "Aligned")}</span>
      </div>
      <div class="transfer-room-scenario-grid">
        ${renderScenarioCard("Projected cap space", formatMoney(scenario.capSpace), `${formatPercent(scenario.utilization)} cap usage`, capTone, "capSpace")}
        ${renderScenarioCard("Net wage change", formatMoney(scenario.netWageChange), "Incoming minus outgoing relief", "", "netWageChange")}
        ${renderScenarioCard("Net fee exposure", formatMoney(scenario.netFeeExposure), "Cash budget, not salary cap", "", "netFeeExposure")}
        ${renderScenarioCard("Active deals", `${scenario.activeTargets.length}/${scenario.targetCount}`, "Budget-active pipeline", "", "activeDeals")}
      </div>
      <div class="transfer-room-scenario-lanes">
        <article>
          <span>Outgoing decisions</span>
          <ul>${outgoingPreview.length ? outgoingPreview.map((plan) => renderScenarioLine(plan, "outgoing")).join("") : `<li><div><strong>No outgoing plan</strong><span>Squad plan is stable</span></div><em>${escapeHtml(formatMoney(0))}</em></li>`}</ul>
        </article>
        <article>
          <span>Incoming targets</span>
          <ul>${targetPreview.length ? targetPreview.map((plan) => renderScenarioLine(plan, "target")).join("") : `<li><div><strong>No active targets</strong><span>Monitoring does not hit budget</span></div><em>${escapeHtml(formatMoney(0))}</em></li>`}</ul>
        </article>
        <article class="${scenario.warnings.length ? "is-warn" : "is-clear"}">
          <span>Rule watch</span>
          <ul>${scenario.warnings.length ? scenario.warnings.map((warning) => `<li><div><strong>${escapeHtml(warning)}</strong><span>${escapeHtml(getLeagueProfile().label || "League profile")}</span></div></li>`).join("") : `<li><div><strong>No active blockers</strong><span>${escapeHtml(getLeagueProfile().label || "League profile")}</span></div></li>`}</ul>
        </article>
      </div>
    </section>
  `;
}

function renderDealPipeline() {
  const scenario = calculateScenarioPlanner();
  const lanes = getTargetPipelineLanes();
  return `
    <section class="transfer-room-pipeline">
      <div class="transfer-room-section-head">
        <div>
          <p>Deal desk</p>
          <h2>Pipeline</h2>
        </div>
        <span>${escapeHtml(`${scenario.activeTargetCount}/${scenario.targetCount} budget-active`)}</span>
      </div>
      <div class="transfer-room-pipeline-grid">
        ${lanes
          .map(
            (lane) => `
              <article class="${lane.plans.length ? "has-count" : ""}" data-transfer-pipeline-stage="${escapeHtml(lane.id)}">
                <strong>${escapeHtml(String(lane.plans.length))}</strong>
                <span>${escapeHtml(lane.label)}</span>
                <small>${escapeHtml(lane.gateBlockers ? `${lane.gateBlockers} blockers` : lane.summary)}</small>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderNotice() {
  const notice = getState().lastNotice;
  if (!notice?.message) {
    return "";
  }
  return `
    <section class="transfer-room-notice is-${escapeHtml(notice.type || "info")}">
      <div>
        <strong>${escapeHtml(notice.message)}</strong>
        ${notice.detail ? `<span>${escapeHtml(notice.detail)}</span>` : ""}
      </div>
    </section>
  `;
}

function renderRuleCheckItem(check = {}) {
  return `
    <article class="is-${escapeHtml(check.status || "clear")}">
      <div>
        <span>${escapeHtml(getRuleStatusLabel(check.status))}</span>
        <strong>${escapeHtml(check.title)}</strong>
      </div>
      <em>${escapeHtml(check.value)}</em>
      <p>${escapeHtml(check.detail)}</p>
    </article>
  `;
}

function renderRuleCheckPanel() {
  const ruleCheck = calculateRuleCheck();
  const statusText = ruleCheck.blockerCount
    ? `${ruleCheck.blockerCount} blocked`
    : ruleCheck.warningCount
      ? `${ruleCheck.warningCount} warnings`
      : "All clear";
  return `
    <section class="transfer-room-rule-check">
      <div class="transfer-room-section-head">
        <div>
          <p>${escapeHtml(getLeagueProfile().label || "League profile")}</p>
          <h2>Rule check</h2>
        </div>
        <span>${escapeHtml(statusText)}</span>
      </div>
      <div class="transfer-room-rule-check-grid">
        ${ruleCheck.checks.map(renderRuleCheckItem).join("")}
      </div>
    </section>
  `;
}

function formatAuditTime(value = "") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Just now";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getAuditTimestamp(event = {}) {
  const timestamp = new Date(event.createdAt).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function getAuditEvents(recordId = "") {
  const events = Array.isArray(getState().auditEvents) ? getState().auditEvents : [];
  return events
    .filter((event) => !recordId || event.targetRecordId === recordId)
    .slice()
    .sort((a, b) => getAuditTimestamp(b) - getAuditTimestamp(a));
}

function getAuditTimelineKey(recordId = "", title = "Latest activity") {
  return recordId ? `target:${recordId}` : `room:${title}`;
}

function getAuditTimelineState(key) {
  if (!auditTimelineUiState.has(key)) {
    auditTimelineUiState.set(key, { isExpanded: false, page: 0 });
  }
  return auditTimelineUiState.get(key);
}

function renderAuditEvent(event = {}) {
  return `
    <article>
      <time>${escapeHtml(formatAuditTime(event.createdAt))}</time>
      <div>
        <strong>${escapeHtml(event.message)}</strong>
        <span>${escapeHtml([event.actorName, event.actorRole].filter(Boolean).join(" / ") || "Transfer Room user")}</span>
        ${event.detail ? `<p>${escapeHtml(event.detail)}</p>` : ""}
      </div>
    </article>
  `;
}

function renderAuditTimeline(recordId = "", title = "Latest activity") {
  const events = getAuditEvents(recordId);
  const timelineKey = getAuditTimelineKey(recordId, title);
  const uiState = getAuditTimelineState(timelineKey);
  const totalPages = Math.max(1, Math.ceil(events.length / auditTimelinePageSize));
  const page = Math.min(Math.max(Number(uiState.page) || 0, 0), totalPages - 1);
  uiState.page = page;
  const pageStart = page * auditTimelinePageSize;
  const pageEvents = events.slice(pageStart, pageStart + auditTimelinePageSize);
  return `
    <section class="transfer-room-audit ${uiState.isExpanded ? "is-expanded" : "is-collapsed"}">
      <div class="transfer-room-section-head">
        <div>
          <p>Audit trail</p>
          <h2>${escapeHtml(title)}</h2>
        </div>
        <div class="transfer-room-audit-actions">
          <span>${escapeHtml(String(events.length))} events</span>
          <button type="button" data-transfer-audit-toggle="${escapeHtml(timelineKey)}" aria-expanded="${uiState.isExpanded ? "true" : "false"}">
            ${uiState.isExpanded ? "Hide" : "Show"}
          </button>
        </div>
      </div>
      ${
        uiState.isExpanded
          ? `
            <div class="transfer-room-audit-list">
              ${
                pageEvents.length
                  ? pageEvents.map(renderAuditEvent).join("")
                  : `<article><time>Now</time><div><strong>No audited changes yet</strong><span>Transfer Room will log edits here.</span></div></article>`
              }
            </div>
            ${
              events.length > auditTimelinePageSize
                ? `
                  <div class="transfer-room-audit-pagination">
                    <span>${pageStart + 1}-${Math.min(pageStart + auditTimelinePageSize, events.length)} of ${events.length}</span>
                    <div>
                      <button type="button" data-transfer-audit-page="${escapeHtml(timelineKey)}" data-transfer-audit-page-direction="-1" ${page <= 0 ? "disabled" : ""}>Previous</button>
                      <button type="button" data-transfer-audit-page="${escapeHtml(timelineKey)}" data-transfer-audit-page-direction="1" ${page >= totalPages - 1 ? "disabled" : ""}>Next</button>
                    </div>
                  </div>
                `
                : ""
            }
          `
          : ""
      }
    </section>
  `;
}

function getScenarioSummary(scenario = {}) {
  const targetCount = Object.values(scenario.targetPlans || {}).filter((plan) => plan?.recordId).length;
  const activeCount = Object.values(scenario.targetPlans || {}).filter((plan) => plan?.recordId && isTargetBudgetActive(plan)).length;
  const outgoingCount = Object.values(scenario.squadPlans || {}).filter((plan) => transferRoomOutgoingStatuses.has(plan?.status)).length;
  return `${activeCount}/${targetCount} active targets, ${outgoingCount} outgoing`;
}

function renderScenarioVersionCard(scenario = {}) {
  const isActive = scenario.id && scenario.id === getState().activeScenarioId;
  return `
    <article class="${isActive ? "is-active" : ""}">
      <div>
        <span>${escapeHtml(isActive ? "Active scenario" : formatAuditTime(scenario.createdAt))}</span>
        <strong>${escapeHtml(scenario.name || "Transfer scenario")}</strong>
        <p>${escapeHtml(scenario.notes || getScenarioSummary(scenario))}</p>
      </div>
      <small>${escapeHtml(getScenarioSummary(scenario))}</small>
      <div class="transfer-room-scenario-actions">
        <button type="button" data-transfer-activate-scenario="${escapeHtml(scenario.id)}">Activate</button>
        <button type="button" class="transfer-room-danger" data-transfer-remove-scenario="${escapeHtml(scenario.id)}">Remove</button>
      </div>
    </article>
  `;
}

function getScenarioComparisonTone(summary = {}) {
  if (summary.blockerCount || summary.capSpace < 0) {
    return "blocked";
  }
  if (summary.cap > 0 && summary.capSpace < summary.cap * 0.08) {
    return "watch";
  }
  return "ready";
}

function renderScenarioComparisonRow(item = {}) {
  const summary = item.summary || {};
  const tone = getScenarioComparisonTone(summary);
  return `
    <article class="is-${escapeHtml(tone)} ${item.isCurrent ? "is-current" : ""}">
      <div>
        <span>${escapeHtml(item.isCurrent ? "Live state" : item.meta)}</span>
        <strong>${escapeHtml(item.name)}</strong>
      </div>
      <em>${escapeHtml(formatMoney(summary.capSpace, summary.currency))}</em>
      <em>${escapeHtml(formatMoney(summary.netWageChange, summary.currency))}</em>
      <em>${escapeHtml(formatMoney(summary.netFeeExposure, summary.currency))}</em>
      <em>${escapeHtml(`${summary.activeTargetCount || 0}/${summary.targetCount || 0}`)}</em>
      <em>${escapeHtml(summary.blockerCount ? `${summary.blockerCount} blockers` : "Clear")}</em>
    </article>
  `;
}

function renderScenarioComparison(scenarios = []) {
  const rows = [
    {
      id: "current",
      name: "Current plan",
      meta: "Live state",
      isCurrent: true,
      summary: calculateScenarioSnapshot(),
    },
    ...scenarios.slice(0, 4).map((scenario) => ({
      id: scenario.id,
      name: scenario.name || "Transfer scenario",
      meta: formatAuditTime(scenario.createdAt),
      summary: calculateScenarioSnapshot(scenario),
    })),
  ];
  return `
    <div class="transfer-room-scenario-compare">
      <div class="transfer-room-scenario-compare-head">
        <div>
          <span>Scenario comparison</span>
          <strong>Cap, wages and blockers</strong>
        </div>
        <small>${escapeHtml(String(rows.length))} plan${rows.length === 1 ? "" : "s"}</small>
      </div>
      <div class="transfer-room-scenario-compare-grid">
        <div class="is-head">
          <span>Scenario</span>
          <span>Cap space</span>
          <span>Net wages</span>
          <span>Net fees</span>
          <span>Deals</span>
          <span>Gate</span>
        </div>
        ${rows.map(renderScenarioComparisonRow).join("")}
      </div>
    </div>
  `;
}

function renderScenarioVersions() {
  const state = getState();
  const canEdit = getCanEdit();
  const draft = state.scenarioDraft || {};
  const scenarios = Array.isArray(state.scenarios) ? state.scenarios.slice().reverse() : [];
  return `
    <section class="transfer-room-scenarios">
      <div class="transfer-room-section-head">
        <div>
          <p>Window planning</p>
          <h2>Scenario versions</h2>
        </div>
        <span>${escapeHtml(String(scenarios.length))} saved</span>
      </div>
      <form class="transfer-room-scenario-form" data-transfer-scenario-form>
        <label>
          <span>Name</span>
          <input type="text" value="${escapeHtml(draft.name || "")}" data-transfer-scenario-field="name" ${canEdit ? "" : "disabled"} />
        </label>
        <label>
          <span>Notes</span>
          <input type="text" value="${escapeHtml(draft.notes || "")}" data-transfer-scenario-field="notes" ${canEdit ? "" : "disabled"} />
        </label>
        <button type="button" data-transfer-save-scenario ${canEdit ? "" : "disabled"}>Save Current</button>
      </form>
      ${renderScenarioComparison(scenarios)}
      <div class="transfer-room-scenario-version-grid">
        ${scenarios.length ? scenarios.map(renderScenarioVersionCard).join("") : `<article class="transfer-room-empty">No saved scenarios yet.</article>`}
      </div>
    </section>
  `;
}

function renderOverview() {
  return `
    ${renderKpiGrid()}
    ${renderCapLogicPanel()}
    ${renderScenarioPlanner()}
    ${renderRuleCheckPanel()}
    ${renderAuditTimeline("", "Latest activity")}
  `;
}

function renderSquadPlan() {
  const canEdit = getCanEdit();
  const squadPlayers = activeContext?.squadPlayers || [];
  const state = getState();
  return `
    <section class="transfer-room-table-shell">
      <div class="transfer-room-section-head">
        <div>
          <p>Own squad</p>
          <h2>Squad plan</h2>
        </div>
        <span>${escapeHtml(String(squadPlayers.length))} players from Squad Room</span>
      </div>
      <div class="transfer-room-squad-table">
        <div class="transfer-room-squad-row is-head">
          <span>Player</span><span>Decision</span><span>Salary</span><span>Value</span><span>Contract</span><span>Notes</span>
        </div>
        ${squadPlayers
          .map((player) => renderSquadRow(player, state.squadPlans?.[player.id] || {}, canEdit))
          .join("")}
      </div>
    </section>
  `;
}

function renderSquadRow(player, plan, canEdit) {
  const isFocused = squadPlanFocus?.playerId === player.id;
  return `
    <article class="transfer-room-squad-row ${isFocused ? "is-focused" : ""}" data-transfer-squad-player-row="${escapeHtml(player.id)}">
      <div class="transfer-room-player-cell">
        <strong>${escapeHtml(player.name)}</strong>
        <span>${escapeHtml([player.number && `#${player.number}`, player.position].filter(Boolean).join(" / ") || "Squad player")}</span>
      </div>
      <label>
        <select data-transfer-squad-field="status" data-transfer-player-id="${escapeHtml(player.id)}" ${canEdit ? "" : "disabled"}>
          ${renderStatusOption("keep", "Keep", plan.status)}
          ${renderStatusOption("review", "Review", plan.status)}
          ${renderStatusOption("renew", "Renew", plan.status)}
          ${renderStatusOption("sell", "Sell", plan.status)}
          ${renderStatusOption("loan", "Loan", plan.status)}
          ${renderStatusOption("release", "Release", plan.status)}
        </select>
      </label>
      <label>
        <input type="number" min="0" step="1000" value="${escapeHtml(plan.salary || "")}" data-transfer-squad-field="salary" data-transfer-player-id="${escapeHtml(player.id)}" ${canEdit ? "" : "disabled"} />
      </label>
      <label>
        <input type="number" min="0" step="1000" value="${escapeHtml(plan.estimatedValue || "")}" data-transfer-squad-field="estimatedValue" data-transfer-player-id="${escapeHtml(player.id)}" ${canEdit ? "" : "disabled"} />
      </label>
      <label>
        <input type="date" value="${escapeHtml(plan.contractEnd || "")}" data-transfer-squad-field="contractEnd" data-transfer-player-id="${escapeHtml(player.id)}" ${canEdit ? "" : "disabled"} />
      </label>
      <label>
        <input type="text" value="${escapeHtml(plan.notes || "")}" data-transfer-squad-field="notes" data-transfer-player-id="${escapeHtml(player.id)}" ${canEdit ? "" : "disabled"} />
      </label>
    </article>
  `;
}

function renderTargets() {
  const targets = getTargetPlans();
  const lanes = getTargetPipelineLanes(targets);
  return `
    <section class="transfer-room-targets">
      <div class="transfer-room-section-head">
        <div>
          <p>Scouted and Shadow XI</p>
          <h2>Target board</h2>
        </div>
        <button type="button" data-transfer-open-workspace="scouting">Open Scouting</button>
      </div>
      ${renderDealPipeline()}
      ${renderCapLogicPanel()}
      ${targets.length ? "" : `<p class="transfer-room-target-board-status">No scouting targets have been sent or placed in Shadow XI yet.</p>`}
      <div class="transfer-room-target-grid transfer-room-target-board" aria-label="Transfer target deal pipeline">
        ${lanes.map(renderTargetPipelineLane).join("")}
      </div>
    </section>
  `;
}

function renderTargetPipelineLane(lane = {}) {
  const countLabel = `${lane.plans.length} deal${lane.plans.length === 1 ? "" : "s"}`;
  const statusLabel = lane.gateBlockers
    ? `${lane.gateBlockers} blocker${lane.gateBlockers === 1 ? "" : "s"}`
    : lane.missingWages
      ? `${lane.missingWages} wage missing`
      : lane.capImpact
        ? `${formatMoney(lane.capImpact)} cap`
        : lane.summary;
  return `
    <section class="transfer-room-target-lane ${lane.plans.length ? "has-targets" : "is-empty"}" data-transfer-target-lane="${escapeHtml(lane.id)}">
      <header>
        <div>
          <span>${escapeHtml(lane.label)}</span>
          <strong>${escapeHtml(countLabel)}</strong>
        </div>
        <em>${escapeHtml(statusLabel)}</em>
      </header>
      <div class="transfer-room-target-lane-list">
        ${lane.plans.length ? lane.plans.map(renderTargetCard).join("") : `<article class="transfer-room-target-lane-empty">No deals in this lane.</article>`}
      </div>
    </section>
  `;
}

function renderTargetCard(plan) {
  const snapshot = getTargetSnapshot(plan.recordId);
  const canEdit = getCanEdit();
  const gateIssues = getTargetGateIssues(plan);
  const readiness = getTargetReadiness(plan);
  const approvalSummary = getTargetApprovalSummary(plan);
  const annualWage = toAnnual(plan.wage, plan.wagePeriod);
  const isBudgetActive = isTargetBudgetActive(plan);
  const capImpactLabel = isBudgetActive
    ? annualWage > 0
      ? `${formatMoney(annualWage)} cap impact`
      : "Wage missing"
    : "Not in cap plan";
  const capImpactClass = isBudgetActive && annualWage > 0 ? "is-clear" : "is-blocked";
  const pipelineStage = getPipelineStageForTarget(plan);
  const squadOptions = (activeContext?.squadPlayers || [])
    .map((player) => `<option value="${escapeHtml(player.id)}" ${plan.replacementFor === player.id ? "selected" : ""}>${escapeHtml(player.name)}</option>`)
    .join("");
  return `
    <article class="transfer-room-target-card is-${escapeHtml(readiness.tone)}" data-transfer-target-card="${escapeHtml(plan.recordId)}" data-transfer-target-stage="${escapeHtml(pipelineStage.id)}">
      <div class="transfer-room-target-card-head">
        <div class="transfer-room-target-avatar">${portraitSource(snapshot.imageUrl) ? `<img src="${escapeHtml(snapshot.imageUrl)}" alt="" />` : escapeHtml((plan.name || snapshot.name || "T").slice(0, 1))}</div>
        <div>
          <strong>${escapeHtml(getTargetDisplayName(plan, snapshot))}</strong>
          <span>${escapeHtml([plan.position || snapshot.position, plan.club || snapshot.club].filter(Boolean).join(" / ") || "Scouted player")}</span>
        </div>
        <em class="transfer-room-target-readiness is-${escapeHtml(readiness.tone)}">${escapeHtml(`${readiness.score}% / ${readiness.label}`)}</em>
        <button type="button" data-transfer-open-target-profile="${escapeHtml(plan.recordId)}" aria-label="Open saved transfer target profile">Open</button>
      </div>
      <div class="transfer-room-target-meta">
        <span>${escapeHtml(getTargetStageLabel(plan.stage))}</span>
        <span>${escapeHtml(getDealTypeLabel(plan.dealType))}</span>
        <span>${escapeHtml(`${getRiskLabel(plan.riskLevel)} risk`)}</span>
        <span class="${approvalSummary.rejectedCount ? "is-blocked" : approvalSummary.approvedCount === approvalSummary.total ? "is-clear" : ""}">${escapeHtml(approvalSummary.label)}</span>
        <span class="${gateIssues.length ? "is-blocked" : "is-clear"}">${escapeHtml(gateIssues.length ? `${gateIssues.length} gate blockers` : "Gate clear")}</span>
        <span class="${readiness.snapshotHealth.tone === "ready" ? "is-clear" : readiness.snapshotHealth.tone === "blocked" ? "is-blocked" : ""}">${escapeHtml(readiness.snapshotHealth.label)}</span>
        <span class="${capImpactClass}">${escapeHtml(capImpactLabel)}</span>
        <span>${escapeHtml(snapshot.league || "League unknown")}</span>
        <span>${escapeHtml(snapshot.fit || "Fit pending")}</span>
        <span>${escapeHtml(plan.nextAction || snapshot.signalLabel || "Next action pending")}</span>
      </div>
      <div class="transfer-room-target-deal-strip">
        <div>
          <span>Fee</span>
          <strong>${escapeHtml(formatOptionalMoney(plan.fee))}</strong>
        </div>
        <div>
          <span>Wage</span>
          <strong>${escapeHtml(formatOptionalMoney(plan.wage))}</strong>
        </div>
        <div>
          <span>Owner</span>
          <strong>${escapeHtml(plan.decisionOwner || "Unassigned")}</strong>
        </div>
      </div>
      <div class="transfer-room-target-fields">
        <label>
          <span>Stage</span>
          <select data-transfer-target-field="stage" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>
            ${renderSelectOptions(transferRoomTargetStageOptions, plan.stage || "monitoring")}
          </select>
        </label>
        <label>
          <span>Deal</span>
          <select data-transfer-target-field="dealType" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>
            ${renderSelectOptions(transferRoomTargetDealTypeOptions, plan.dealType || "transfer")}
          </select>
        </label>
        <label>
          <span>Fee</span>
          <input type="number" min="0" step="1000" value="${escapeHtml(plan.fee || "")}" data-transfer-target-field="fee" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"} />
        </label>
        <label>
          <span>Wage</span>
          <input type="number" min="0" step="1000" value="${escapeHtml(plan.wage || "")}" data-transfer-target-field="wage" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"} />
        </label>
        <label>
          <span>Risk</span>
          <select data-transfer-target-field="riskLevel" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>
            ${renderSelectOptions(transferRoomTargetRiskOptions, plan.riskLevel || "unknown")}
          </select>
        </label>
        <label>
          <span>Next action</span>
          <input type="text" value="${escapeHtml(plan.nextAction || "")}" data-transfer-target-field="nextAction" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"} />
        </label>
        <label>
          <span>Replacement</span>
          <select data-transfer-target-field="replacementFor" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>
            <option value="">Unassigned</option>
            ${squadOptions}
          </select>
        </label>
      </div>
      <textarea rows="3" placeholder="Decision notes" data-transfer-target-field="notes" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>${escapeHtml(plan.notes || "")}</textarea>
      <button type="button" class="transfer-room-danger" data-transfer-remove-target="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>Remove</button>
    </article>
  `;
}

function renderTargetGatePanel(plan = {}) {
  const gateIssues = getTargetGateIssues(plan);
  return `
    <section class="transfer-room-stage-gate ${gateIssues.length ? "is-blocked" : "is-clear"}">
      <div class="transfer-room-target-profile-section-head">
        <span>Stage gate</span>
        <strong>${escapeHtml(gateIssues.length ? `${gateIssues.length} blockers` : "Ready")}</strong>
      </div>
      <ul>
        ${gateIssues.length
          ? gateIssues.map((issue) => `<li><strong>${escapeHtml(issue.label)}</strong><span>${escapeHtml(issue.message)}</span></li>`).join("")
          : `<li><strong>${escapeHtml(getTargetStageLabel(plan.stage))}</strong><span>Required fields are complete for this stage.</span></li>`}
      </ul>
    </section>
  `;
}

function renderApprovalPanel(plan = {}) {
  const canEdit = getCanEdit();
  const summary = getTargetApprovalSummary(plan);
  return `
    <section class="transfer-room-approval-panel">
      <div class="transfer-room-target-profile-section-head">
        <span>Approvals</span>
        <strong>${escapeHtml(summary.label)}</strong>
      </div>
      <div class="transfer-room-approval-grid">
        ${transferRoomApprovalRoles
          .map((role) => {
            const approval = plan.approvals?.[role.id] || {};
            const status = approval.status || "pending";
            return `
              <article class="is-${escapeHtml(status)}">
                <div>
                  <span>${escapeHtml(status)}</span>
                  <strong>${escapeHtml(role.label)}</strong>
                  <small>${escapeHtml(approval.actorName || "No decision yet")}</small>
                </div>
                <div class="transfer-room-approval-actions">
                  <button type="button" data-transfer-approval-action="approved" data-transfer-approval-role="${escapeHtml(role.id)}" data-transfer-approval-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>Approve</button>
                  <button type="button" data-transfer-approval-action="rejected" data-transfer-approval-role="${escapeHtml(role.id)}" data-transfer-approval-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>Reject</button>
                  <button type="button" data-transfer-approval-action="pending" data-transfer-approval-role="${escapeHtml(role.id)}" data-transfer-approval-record-id="${escapeHtml(plan.recordId)}" ${canEdit ? "" : "disabled"}>Reset</button>
                </div>
              </article>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}

function getTargetProfileInitials(name = "") {
  const parts = String(name || "T")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.slice(0, 1).toUpperCase());
  return (parts.length > 1 ? `${parts[0]}${parts[1]}` : parts[0] || "T").slice(0, 2);
}

function formatOptionalMoney(value) {
  if (value === "" || value === null || value === undefined) {
    return "Not set";
  }
  return formatMoney(toNumber(value));
}

function formatTargetMetricPercentile(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    return "";
  }
  return text.toLowerCase().startsWith("p") ? text.toUpperCase() : `P${text}`;
}

function getTargetProfileFacts(plan = {}, snapshot = {}) {
  const nationality = [snapshot.nationalityCode, snapshot.nationalityLabel].filter(Boolean).join(" / ") || snapshot.passportCountry || snapshot.birthCountry;
  const coreFacts = [
    { label: "Club", value: plan.club || snapshot.club },
    { label: "Position", value: plan.position || snapshot.position },
    { label: "Age", value: snapshot.age },
    { label: "Nationality", value: nationality },
    { label: "League", value: [snapshot.league, snapshot.season].filter(Boolean).join(" / ") },
    { label: "Minutes", value: snapshot.minutes },
    { label: "Best role", value: snapshot.bestRole },
    { label: "Role fit", value: snapshot.fit },
    { label: "Date of birth", value: snapshot.dateOfBirth },
    { label: "Height", value: snapshot.height },
    { label: "Weight", value: snapshot.weight },
    { label: "Source", value: plan.source || snapshot.source },
  ];
  const seenLabels = new Set();
  return [...coreFacts, ...(Array.isArray(snapshot.facts) ? snapshot.facts : [])]
    .map((fact) => ({
      label: String(fact.label || "").trim(),
      value: String(fact.value || "").trim(),
    }))
    .filter((fact) => fact.label && fact.value)
    .filter((fact) => {
      const key = fact.label.toLowerCase();
      // A legacy snapshot may supply both a raw age and a formatted "0 yrs" fact.
      if (key === "age" && Number.parseFloat(fact.value) === 0) return false;
      if (seenLabels.has(key)) {
        return false;
      }
      seenLabels.add(key);
      return true;
    })
    .slice(0, 14);
}

function renderTargetProfileFact(fact) {
  return `
    <div>
      <span>${escapeHtml(fact.label)}</span>
      <strong>${escapeHtml(fact.value)}</strong>
    </div>
  `;
}

function renderTargetProfileMetric(metric = {}) {
  const percentile = formatTargetMetricPercentile(metric.percentile);
  return `
    <article class="transfer-room-target-profile-metric">
      <div>
        <span>${escapeHtml(metric.group || metric.quality || "Scouting metric")}</span>
        <strong>${escapeHtml(metric.label || "Metric")}</strong>
      </div>
      <div>
        ${metric.value ? `<small>${escapeHtml(metric.value)}</small>` : ""}
        ${percentile ? `<em>${escapeHtml(percentile)}</em>` : ""}
      </div>
    </article>
  `;
}

function renderDealSummary(plan = {}) {
  const summary = getDealSummary(plan);
  return `
    <section class="transfer-room-deal-summary is-${escapeHtml(summary.tone)}">
      <div class="transfer-room-deal-summary-status">
        <div>
          <span>Deal Summary</span>
          <strong>${escapeHtml(summary.statusLabel)}</strong>
          <small>${escapeHtml(summary.statusMeta)}</small>
        </div>
        <p>${escapeHtml(summary.nextStep)}</p>
      </div>
      <div class="transfer-room-deal-summary-grid">
        ${summary.metrics
          .map(
            (item) => `
              <article>
                <span>${escapeHtml(item.label)}</span>
                <strong>${escapeHtml(item.value)}</strong>
                <small>${escapeHtml(item.meta)}</small>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderTargetProfileDealDesk(plan = {}, canEdit = false) {
  const squadOptions = (activeContext?.squadPlayers || [])
    .map((player) => `<option value="${escapeHtml(player.id)}" ${plan.replacementFor === player.id ? "selected" : ""}>${escapeHtml(player.name)}</option>`)
    .join("");
  const disabled = canEdit ? "" : "disabled";
  return `
    <section class="transfer-room-target-profile-deal-grid">
      <label>
        <span>Stage</span>
        <select data-transfer-target-field="stage" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          ${renderSelectOptions(transferRoomTargetStageOptions, plan.stage || "monitoring")}
        </select>
      </label>
      <label>
        <span>Deal</span>
        <select data-transfer-target-field="dealType" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          ${renderSelectOptions(transferRoomTargetDealTypeOptions, plan.dealType || "transfer")}
        </select>
      </label>
      <label>
        <span>Fee</span>
        <input type="number" min="0" step="1000" value="${escapeHtml(plan.fee || "")}" data-transfer-target-field="fee" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Wage</span>
        <input type="number" min="0" step="1000" value="${escapeHtml(plan.wage || "")}" data-transfer-target-field="wage" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Wage period</span>
        <select data-transfer-target-field="wagePeriod" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          ${renderSelectOptions(activeContext?.wagePeriodOptions || [], plan.wagePeriod || getWagePeriod())}
        </select>
      </label>
      <label>
        <span>Replacement</span>
        <select data-transfer-target-field="replacementFor" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          <option value="">Unassigned</option>
          ${squadOptions}
        </select>
      </label>
      <label>
        <span>Contract</span>
        <input type="text" value="${escapeHtml(plan.contractStatus || "")}" data-transfer-target-field="contractStatus" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Agent</span>
        <input type="text" value="${escapeHtml(plan.agent || "")}" data-transfer-target-field="agent" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Risk</span>
        <select data-transfer-target-field="riskLevel" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          ${renderSelectOptions(transferRoomTargetRiskOptions, plan.riskLevel || "unknown")}
        </select>
      </label>
      <label>
        <span>Confidence</span>
        <select data-transfer-target-field="valuationConfidence" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>
          ${renderSelectOptions(transferRoomTargetConfidenceOptions, plan.valuationConfidence || "unknown")}
        </select>
      </label>
      <label>
        <span>Owner</span>
        <input type="text" value="${escapeHtml(plan.decisionOwner || "")}" data-transfer-target-field="decisionOwner" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Window</span>
        <input type="text" value="${escapeHtml(plan.plannedWindow || "")}" data-transfer-target-field="plannedWindow" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Next action</span>
        <input type="text" value="${escapeHtml(plan.nextAction || "")}" data-transfer-target-field="nextAction" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label>
        <span>Action date</span>
        <input type="date" value="${escapeHtml(plan.nextActionDate || "")}" data-transfer-target-field="nextActionDate" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled} />
      </label>
      <label class="is-wide">
        <span>Why this player</span>
        <textarea rows="3" data-transfer-target-field="whyThisPlayer" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>${escapeHtml(plan.whyThisPlayer || "")}</textarea>
      </label>
      <label class="is-wide">
        <span>Decision notes</span>
        <textarea rows="3" data-transfer-target-field="notes" data-transfer-record-id="${escapeHtml(plan.recordId)}" ${disabled}>${escapeHtml(plan.notes || "")}</textarea>
      </label>
    </section>
  `;
}

function renderTargetProfileModal() {
  const state = getState();
  const recordId = state.activeTargetProfileRecordId;
  const plan = recordId ? state.targetPlans?.[recordId] : null;
  if (!recordId || !plan) {
    return "";
  }
  const snapshot = getTargetSnapshot(recordId);
  const name = plan.name || snapshot.name || "Saved target";
  const subtitle = [plan.position || snapshot.position, plan.club || snapshot.club].filter(Boolean).join(" / ") || "Saved Transfer Room target";
  const facts = getTargetProfileFacts(plan, snapshot);
  const metrics = Array.isArray(snapshot.metrics) ? snapshot.metrics : [];
  return `
    <div class="transfer-room-target-profile-overlay" data-transfer-target-profile-overlay>
      <article class="transfer-room-target-profile-dialog" role="dialog" aria-modal="true" aria-label="${escapeHtml(`${name} transfer target profile`)}">
        <header class="transfer-room-target-profile-head">
          <div class="transfer-room-target-profile-avatar">
            ${portraitSource(snapshot.imageUrl) ? `<img src="${escapeHtml(snapshot.imageUrl)}" alt="" />` : escapeHtml(getTargetProfileInitials(name))}
          </div>
          <div>
            <p>Saved target snapshot</p>
            <h2>${escapeHtml(name)}</h2>
            <span>${escapeHtml(subtitle)}</span>
          </div>
          <button type="button" data-transfer-close-target-profile aria-label="Close transfer target profile">Close</button>
        </header>
        ${snapshot.summary ? `<p class="transfer-room-target-profile-summary">${escapeHtml(snapshot.summary)}</p>` : ""}
        ${renderDealSummary(plan)}
        <div class="transfer-room-target-profile-layout">
          <section>
            <div class="transfer-room-target-profile-section-head">
              <span>Player profile</span>
              <strong>${escapeHtml(snapshot.updatedAt ? "Snapshot saved" : "Local snapshot")}</strong>
            </div>
            <div class="transfer-room-target-profile-facts">
              ${facts.length ? facts.map(renderTargetProfileFact).join("") : `<div><span>Profile</span><strong>Identity saved in Transfer Room</strong></div>`}
            </div>
          </section>
          <section>
            <div class="transfer-room-target-profile-section-head">
              <span>Transfer plan</span>
              <strong>${escapeHtml(getCurrency())}</strong>
            </div>
            ${renderTargetProfileDealDesk(plan, getCanEdit())}
            ${renderApprovalPanel(plan)}
            ${renderTargetGatePanel(plan)}
          </section>
        </div>
        <section>
          <div class="transfer-room-target-profile-section-head">
            <span>Scouting signals</span>
            <strong>${escapeHtml(snapshot.signalLabel || snapshot.bestRole || "Saved read")}</strong>
          </div>
          <div class="transfer-room-target-profile-metrics">
            ${metrics.length ? metrics.map(renderTargetProfileMetric).join("") : `<article class="transfer-room-target-profile-metric"><div><span>Snapshot</span><strong>No metric detail saved yet</strong></div><div><em>${escapeHtml(snapshot.fit || "Pending")}</em></div></article>`}
          </div>
        </section>
        ${renderAuditTimeline(recordId, "Target activity")}
      </article>
    </div>
  `;
}

function renderRules() {
  const state = getState();
  const profile = getLeagueProfile();
  const canEdit = getCanEdit();
  return `
    ${renderKpiGrid()}
    ${renderCapLogicPanel()}
    ${renderRuleCheckPanel()}
    <section class="transfer-room-rules-layout">
      <form class="transfer-room-settings" data-transfer-settings-form>
        <div class="transfer-room-section-head">
          <div>
            <p>${escapeHtml(profile.country || "Country")} / ${escapeHtml(profile.league || "League")}</p>
            <h2>${escapeHtml(profile.label || "Rule profile")}</h2>
          </div>
        </div>
        <label>
          <span>Currency</span>
          <select data-transfer-setting="currency" ${canEdit ? "" : "disabled"}>
            ${renderOptionList(activeContext?.currencyOptions || [], state.settings?.currency || "USD")}
          </select>
        </label>
        <label>
          <span>Wage period</span>
          <select data-transfer-setting="wagePeriod" ${canEdit ? "" : "disabled"}>
            ${renderOptionList(activeContext?.wagePeriodOptions || [], state.settings?.wagePeriod || "year")}
          </select>
        </label>
        <label>
          <span>Salary cap</span>
          <input type="number" min="0" step="1000" value="${escapeHtml(state.settings?.salaryCap || "")}" data-transfer-setting="salaryCap" ${canEdit ? "" : "disabled"} />
        </label>
        <label>
          <span>Internal buffer</span>
          <input type="number" min="0" step="1000" value="${escapeHtml(state.settings?.capBuffer || "")}" data-transfer-setting="capBuffer" ${canEdit ? "" : "disabled"} />
        </label>
      </form>
      <section class="transfer-room-rule-list is-large">
        ${(profile.rules || []).map(renderRuleCard).join("")}
      </section>
    </section>
  `;
}

function renderRuleCard(rule = {}) {
  const value = rule.type === "money" ? formatMoney(rule.amount || 0) : "Required";
  return `
    <article>
      <span>${escapeHtml(rule.severity || "rule")}</span>
      <strong>${escapeHtml(rule.label || "Rule")}</strong>
      <em>${escapeHtml(value)}</em>
    </article>
  `;
}

function renderBody() {
  const tab = getActiveTransferRoomTab();
  if (tab === "squad") {
    return `
      ${renderCapLogicPanel()}
      ${renderSquadPlan()}
    `;
  }
  if (tab === "targets") {
    return renderTargets();
  }
  if (tab === "rules") {
    return renderRules();
  }
  if (tab === "scenarios") {
    return renderScenarioVersions();
  }
  return renderOverview();
}

export function render(context = {}) {
  setContext(context);
  const root = context.ui?.transferRoomWorkspace;
  if (!root) {
    return;
  }
  root.innerHTML = `
    <section class="transfer-room-shell">
      <header class="transfer-room-hero workspace-top-card">
        ${renderWorkspaceTopCardIdentity({ title: "Transfer Room" })}
        <nav class="transfer-room-tabs workspace-top-card__actions" aria-label="Transfer Room sections">
          ${renderTabButton("overview", "Overview")}
          ${renderTabButton("squad", "Squad Plan")}
          ${renderTabButton("targets", "Targets")}
          ${renderTabButton("scenarios", "Scenarios")}
          ${renderTabButton("rules", "Rules")}
        </nav>
      </header>
      ${renderBudgetBoard()}
      ${renderNotice()}
      ${renderBody()}
      ${renderTargetProfileModal()}
    </section>
  `;
}

export function handleClick(event, context = activeContext) {
  setContext(context);
  const tabTrigger = event.target.closest("[data-transfer-room-tab]");
  if (tabTrigger) {
    event.preventDefault();
    activeContext?.setActiveTab?.(tabTrigger.dataset.transferRoomTab);
    return;
  }

  const auditToggle = event.target.closest("[data-transfer-audit-toggle]");
  if (auditToggle) {
    event.preventDefault();
    const auditState = getAuditTimelineState(auditToggle.dataset.transferAuditToggle);
    auditState.isExpanded = !auditState.isExpanded;
    if (auditState.isExpanded) {
      auditState.page = 0;
    }
    render(activeContext);
    return;
  }

  const auditPageTrigger = event.target.closest("[data-transfer-audit-page]");
  if (auditPageTrigger) {
    event.preventDefault();
    const auditState = getAuditTimelineState(auditPageTrigger.dataset.transferAuditPage);
    auditState.page = Math.max(0, (Number(auditState.page) || 0) + (Number(auditPageTrigger.dataset.transferAuditPageDirection) || 0));
    auditState.isExpanded = true;
    render(activeContext);
    return;
  }

  const squadPlanTrigger = event.target.closest("[data-transfer-open-squad-plan-player]");
  if (squadPlanTrigger) {
    event.preventDefault();
    squadPlanFocus = {
      playerId: squadPlanTrigger.dataset.transferOpenSquadPlanPlayer || "",
      field: squadPlanTrigger.dataset.transferOpenSquadPlanField || "status",
    };
    activeContext?.setActiveTab?.("squad");
    window.requestAnimationFrame(focusSquadPlanField);
    return;
  }

  const openWorkspaceTrigger = event.target.closest("[data-transfer-open-workspace]");
  if (openWorkspaceTrigger) {
    event.preventDefault();
    activeContext?.openWorkspace?.(openWorkspaceTrigger.dataset.transferOpenWorkspace);
    return;
  }

  const closeTargetProfileTrigger = event.target.closest("[data-transfer-close-target-profile]");
  if (closeTargetProfileTrigger || event.target.matches("[data-transfer-target-profile-overlay]")) {
    event.preventDefault();
    activeContext?.closeTargetProfile?.();
    return;
  }

  const openTargetProfileTrigger = event.target.closest("[data-transfer-open-target-profile]");
  if (openTargetProfileTrigger) {
    event.preventDefault();
    activeContext?.openTargetProfile?.(openTargetProfileTrigger.dataset.transferOpenTargetProfile);
    return;
  }

  const openScoutingTrigger = event.target.closest("[data-transfer-open-scouting]");
  if (openScoutingTrigger) {
    event.preventDefault();
    activeContext?.openScoutingRecord?.(openScoutingTrigger.dataset.transferOpenScouting);
    return;
  }

  const removeTargetTrigger = event.target.closest("[data-transfer-remove-target]");
  if (removeTargetTrigger) {
    event.preventDefault();
    activeContext?.removeTarget?.(removeTargetTrigger.dataset.transferRemoveTarget);
    return;
  }

  const approvalTrigger = event.target.closest("[data-transfer-approval-action]");
  if (approvalTrigger) {
    event.preventDefault();
    activeContext?.setTargetApproval?.(
      approvalTrigger.dataset.transferApprovalRecordId,
      approvalTrigger.dataset.transferApprovalRole,
      approvalTrigger.dataset.transferApprovalAction
    );
    return;
  }

  const saveScenarioTrigger = event.target.closest("[data-transfer-save-scenario]");
  if (saveScenarioTrigger) {
    event.preventDefault();
    const form = saveScenarioTrigger.closest("[data-transfer-scenario-form]");
    activeContext?.saveScenario?.({
      name: form?.querySelector('[data-transfer-scenario-field="name"]')?.value || "",
      notes: form?.querySelector('[data-transfer-scenario-field="notes"]')?.value || "",
    });
    return;
  }

  const activateScenarioTrigger = event.target.closest("[data-transfer-activate-scenario]");
  if (activateScenarioTrigger) {
    event.preventDefault();
    activeContext?.activateScenario?.(activateScenarioTrigger.dataset.transferActivateScenario);
    return;
  }

  const removeScenarioTrigger = event.target.closest("[data-transfer-remove-scenario]");
  if (removeScenarioTrigger) {
    event.preventDefault();
    activeContext?.removeScenario?.(removeScenarioTrigger.dataset.transferRemoveScenario);
  }
}

export function handleInput(event, context = activeContext) {
  setContext(context);
  applyBudgetPreview(getBudgetPreviewState(event.target));
}

export function handleChange(event, context = activeContext) {
  setContext(context);
  const setting = event.target.closest("[data-transfer-setting]");
  if (setting) {
    activeContext?.updateSettings?.({
      [setting.dataset.transferSetting]: setting.value,
    });
    return;
  }

  const squadField = event.target.closest("[data-transfer-squad-field]");
  if (squadField) {
    activeContext?.updateSquadPlan?.(squadField.dataset.transferPlayerId, {
      [squadField.dataset.transferSquadField]: squadField.value,
    });
    return;
  }

  const targetField = event.target.closest("[data-transfer-target-field]");
  if (targetField) {
    activeContext?.updateTargetPlan?.(targetField.dataset.transferRecordId, {
      [targetField.dataset.transferTargetField]: targetField.value,
    });
    return;
  }

  const scenarioField = event.target.closest("[data-transfer-scenario-field]");
  if (scenarioField) {
    activeContext?.updateScenarioDraft?.({
      [scenarioField.dataset.transferScenarioField]: scenarioField.value,
    });
    return;
  }

}

export function handleSubmit(event) {
  event.preventDefault();
}
