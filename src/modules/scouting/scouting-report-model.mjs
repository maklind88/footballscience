import { normalizeScoutingText } from "./scouting-text-helpers.mjs";
import { normalizeComparison } from "./scouting-comparison-evidence.mjs";

export function getScoutingReportRecommendationOptions() {
  return [
    { value: "monitor", label: "Monitor" },
    { value: "sign", label: "Sign" },
    { value: "shortlist", label: "Shortlist" },
    { value: "reject", label: "Reject" },
    { value: "revisit", label: "Revisit" },
    { value: "pending", label: "Not assessed" },
  ];
}

export function normalizeScoutingReportRecommendation(value = "") {
  const normalized = normalizeScoutingText(value, 40) || "monitor";
  return getScoutingReportRecommendationOptions().some((option) => option.value === normalized) ? normalized : "monitor";
}

export function normalizeScoutingReportScore(value, fallback = 3) {
  if (value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(1, Math.min(5, Math.round(number))) : fallback;
}

export function normalizeScoutingReport(report = {}) {
  const now = new Date().toISOString();
  return {
    id: normalizeScoutingText(report.id, 120) || `scouting-report-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: normalizeScoutingText(report.title, 160),
    type: report.type === "opposition" ? "opposition" : "player",
    targetId: report.type === "opposition" ? "" : normalizeScoutingText(report.targetId, 120),
    recordId: report.type === "opposition" ? "" : normalizeScoutingText(report.recordId, 160),
    comparison: report.type === "opposition" ? null : normalizeComparison(report.comparison),
    revisionOf: normalizeScoutingText(report.revisionOf, 120),
    summary: normalizeScoutingText(report.summary, 1200),
    recommendation: normalizeScoutingReportRecommendation(report.recommendation),
    confidence: normalizeScoutingReportScore(report.confidence, 3),
    technical: normalizeScoutingReportScore(report.technical, 3),
    tactical: normalizeScoutingReportScore(report.tactical, 3),
    physical: normalizeScoutingReportScore(report.physical, 3),
    psychological: normalizeScoutingReportScore(report.psychological, 3),
    scoutType: normalizeScoutingText(report.scoutType, 80) || "Video/live",
    createdAt: normalizeScoutingText(report.createdAt, 40) || now,
  };
}
