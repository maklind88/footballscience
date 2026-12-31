import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { medicalRtpExerciseBank } from "./medical-rtp-exercise-bank-data.mjs";
import { medicalRtpLibraryProfiles as defaultMedicalRtpLibraryProfiles } from "./medical-rtp-library-data.mjs";
import { createMedicalRtpLibraryRenderer } from "./medical-rtp-library-renderer.mjs";
import { createMedicalRtpProgramWorkspaceRenderer } from "./medical-rtp-program-workspace-renderer.mjs";
import { createMedicalRtpProgramRenderer } from "./medical-rtp-program-renderer.mjs";
import { createMedicalReportsRenderer, renderPlayerCheckins } from "./medical-reports-renderer.mjs";
import { createMedicalHistoryRenderer } from "./medical-history-renderer.mjs";

export function createMedicalOperationsRenderer({
  escapeHtml = defaultEscapeHtml,
  formatMedicalDateLabel,
  renderMedicalPlayerAvatar,
  normalizeMedicalClearance,
  normalizeMedicalLoadGates,
  medicalGateOptions,
  getMedicalCoachHandoverItems,
  getMedicalDailyStats,
  getMedicalMonthAverageStats = () => ({ averageParticipation: null }),
  getMedicalHistoryDateFilter = () => "all",
  getMedicalHistoryEvents,
  getMedicalHistoryPlayerFilter = () => "all",
  getMedicalHistorySearchQuery = () => "",
  getMedicalRtpLibraryProfiles = () => defaultMedicalRtpLibraryProfiles,
  getMedicalRtpPhaseOption,
  getMedicalWindowAverage = () => null,
  medicalClearanceRoles = [],
  medicalLoadGateOptions = [],
  getMedicalPlayerRtpCoachStatus = () => null,
  renderMedicalCoachHandoverPanel,
  renderMedicalDailyHuddle,
  renderMedicalMetric,
  getSelectedMedicalPlayer = () => null,
} = {}) {
  const renderOpsStat = (label, value, meta = "", tone = "") => `
<article class="medical-ops-stat${tone ? ` medical-ops-stat-${escapeHtml(tone)}` : ""}">
<span>${escapeHtml(label)}</span>
<strong>${escapeHtml(value)}</strong>
${meta ? `<small>${escapeHtml(meta)}</small>` : ""}
</article>
`;

  const renderReportMetric = (label, value, meta = "", tone = "") => {
    if (typeof renderMedicalMetric === "function") {
      return renderMedicalMetric(label, value, meta, tone);
    }
    const toneClass = tone ? ` medical-metric-card-${escapeHtml(tone)}` : "";
    const noMetaClass = meta ? "" : " medical-metric-card-no-meta";
    return `
<article class="medical-metric-card${toneClass}${noMetaClass}">
<span>${escapeHtml(label)}</span>
<strong>${escapeHtml(value)}</strong>
${meta ? `<small>${escapeHtml(meta)}</small>` : ""}
</article>
`;
  };

  const renderSignalDrivers = (signal, limit = 3) => {
    const drivers = signal.drivers.slice(0, limit);
    if (!drivers.length) {
      return `<span class="medical-ops-chip medical-ops-chip-clear">Clear</span>`;
    }
    return drivers
      .map((driver) => `<span class="medical-ops-chip medical-ops-chip-${driver.severity >= 3 ? "high" : driver.severity === 2 ? "medium" : "low"}">${escapeHtml(driver.label)}</span>`)
      .join("");
  };

  const renderTabs = (activeTab, tabOptions = [], extraClass = "", attentionCount = 0) => {
    const className = ["medical-ops-tabs", extraClass].filter(Boolean).join(" ");
    return `
<nav class="${escapeHtml(className)}" aria-label="Medical operations tabs">
${tabOptions
  .map(
    (tab) => `
<button
type="button"
class="${activeTab === tab.key ? "is-active" : ""}"
data-medical-ops-tab="${escapeHtml(tab.key)}"
${tab.key === "cases" && attentionCount > 0 ? `data-attention-count="${escapeHtml(attentionCount)}" aria-label="Cases, ${escapeHtml(attentionCount)} ${attentionCount === 1 ? "player needs" : "players need"} attention"` : ""}
aria-pressed="${activeTab === tab.key ? "true" : "false"}"
>${escapeHtml(tab.label)}</button>
`
  )
  .join("")}
</nav>
`;
  };

  const renderTopMenu = (activeTab, tabOptions = [], attentionCount = 0) => {
    const parent = { "rtp-library": "programs", recovery: "history" }[activeTab] || activeTab;
    const primary = ["availability", "signals", "cases", "programs", "season", "history"]
      .map(key => tabOptions.find(tab => tab.key === key)).filter(Boolean);
    return `
<section class="medical-ops-top-menu" data-medical-ops-top-menu aria-label="Medical operations menu">
${renderTabs(parent, primary, "medical-ops-tabs-top", attentionCount)}
</section>
`;

  };

  const rtpProgramRenderer = createMedicalRtpProgramRenderer({
    escapeHtml,
    formatMedicalDateLabel,
    renderMedicalPlayerAvatar,
    normalizeMedicalClearance,
    normalizeMedicalLoadGates,
    medicalGateOptions,
    getMedicalRtpPhaseOption,
    medicalClearanceRoles,
    medicalLoadGateOptions,
  });

  const rtpProgramWorkspaceRenderer = createMedicalRtpProgramWorkspaceRenderer({
    escapeHtml,
    formatMedicalDateLabel,
    renderMedicalPlayerAvatar,
    getMedicalRtpPhaseOption,
  });

  const renderPrograms = (summary) =>
    rtpProgramWorkspaceRenderer.renderRtpProgramsWorkspace(summary, medicalRtpExerciseBank.length);

  const rtpLibraryRenderer = createMedicalRtpLibraryRenderer({
    escapeHtml,
    getMedicalRtpLibraryProfiles,
  });

  const renderPlayerAvailability = (summary) => {
    const players = summary.signals;
    return `
<article class="medical-ops-card medical-ops-player-availability-card">
<div class="medical-command-head">
<span>Player Availability</span>
<strong>${players.length}</strong>
</div>
<div class="medical-ops-player-table">
<div class="medical-ops-player-table-head" aria-hidden="true">
<span>Player</span>
<span>Status</span>
<span>7 days</span>
</div>
<div class="medical-ops-player-table-body">
${
  players.length
    ? players
        .map((signal) => {
          const participationLabel = signal.record ? `${signal.record.participation}%` : "Not set";
          const trailingLabel = signal.trailing.average === null ? "-" : `${signal.trailing.average}%`;
          const trailingMeta = signal.trailing.records.length ? `${signal.trailing.records.length}/7 logged` : "No trend";
          return `
<button type="button" data-medical-select-player="${escapeHtml(signal.player.id)}" class="medical-ops-player-row medical-ops-tone-${escapeHtml(signal.tone)}">
<span>
<strong>${escapeHtml(signal.player.name)}</strong>
<small>${escapeHtml(signal.player.position || "Position")}</small>
</span>
<span>
<strong>${escapeHtml(signal.status.label)}</strong>
<small>${escapeHtml(participationLabel)}</small>
</span>
<span>
<strong>${escapeHtml(trailingLabel)}</strong>
<small>${escapeHtml(trailingMeta)}</small>
</span>
</button>
`;
        })
        .join("")
    : `<div class="medical-empty-inline">No players available in the medical roster.</div>`
}
</div>
</div>
</article>
`;
  };

  const renderOverview = (summary, selectedDate) => {
    const clinicalDate = summary.clinicalDate || selectedDate;
    const actionSignals = summary.actionSignals.slice(0, 5);
    const briefing = summary.actionRequired
      ? `${summary.actionRequired} player${summary.actionRequired === 1 ? "" : "s"} need medical action before the next football decision.`
      : summary.activeCases.length
        ? `${summary.activeCases.length} active case${summary.activeCases.length === 1 ? "" : "s"} under control.`
        : "No active medical blockers today.";
    return `
<div class="medical-ops-overview">
<article class="medical-ops-brief">
<span>Medical Briefing</span>
<strong>${escapeHtml(briefing)}</strong>
<small>${escapeHtml(formatMedicalDateLabel(clinicalDate, "long"))}</small>
</article>
<div class="medical-ops-stats">
${renderOpsStat("Action required", String(summary.actionRequired), "review / clearance / mismatch", summary.actionRequired ? "high" : "clear")}
${renderOpsStat("Active cases", String(summary.activeCases.length), "current plans", summary.activeCases.length ? "medium" : "clear")}
${renderOpsStat("Clearance blockers", String(summary.clearanceBlockers.length), "sign-off / gates", summary.clearanceBlockers.length ? "high" : "clear")}
${renderOpsStat("Actual missing", String(summary.actualMissing), "today's participation", summary.actualMissing ? "low" : "clear")}
${renderOpsStat("GPS / match load", "Pending", "Performance Room bridge", "neutral")}
</div>
<article class="medical-ops-card">
<div class="medical-command-head">
<span>Action Required</span>
<strong>${summary.actionRequired}</strong>
</div>
<div class="medical-ops-signal-list">
${actionSignals.length
  ? actionSignals
      .map(
        (signal) => `
<button type="button" data-medical-select-player="${escapeHtml(signal.player.id)}" class="medical-ops-signal-row medical-ops-tone-${escapeHtml(signal.actionTone)}">
<span>${escapeHtml(signal.player.name)}</span>
<strong>${escapeHtml(signal.actionLabel)}</strong>
<small>${escapeHtml(signal.primaryActionDriver)}</small>
</button>
`
      )
      .join("")
  : `<div class="medical-empty-inline">No medical actions required today.</div>`}
</div>
</article>
${renderMedicalDailyHuddle()}
${renderMedicalCoachHandoverPanel()}
${renderPlayerAvailability(summary)}
<article class="medical-ops-card">
<div class="medical-command-head">
<span>Active Case Board</span>
<strong>${summary.activeCases.length}</strong>
</div>
<div class="medical-ops-case-list">
${summary.activeCases.length
  ? summary.activeCases
      .slice(0, 6)
      .map(
        ({ player, plan, severity, daysRemaining, review, clearance }) => `
<button type="button" data-medical-edit-injury-plan="${escapeHtml(plan.id)}" class="medical-ops-case-row medical-ops-tone-${escapeHtml(severity.tone)}" aria-label="Edit ${escapeHtml(player.name)} medical plan">
<span class="medical-case-player">
<strong>${escapeHtml(player.name)}</strong>
<small>${escapeHtml(player.position || "Position")} / ${escapeHtml(severity.label)}</small>
</span>
<span class="medical-case-plan">
<strong>${escapeHtml(plan.injuryType)}</strong>
<small>${escapeHtml([plan.bodyArea, getMedicalRtpPhaseOption(plan.rtpPhase).label].filter(Boolean).join(" / "))}</small>
</span>
<span class="medical-case-metric">
<strong>${plan.participation}%</strong>
<small>recommended</small>
</span>
<span class="medical-case-metric">
<strong>${daysRemaining}</strong>
<small>days left</small>
</span>
<span class="medical-case-footer">
<small>${escapeHtml(review.label)}</small>
<small>${clearance.signOffCount}/${medicalClearanceRoles.length} sign-off / ${clearance.gatePassCount}/${medicalLoadGateOptions.length} gates</small>
<b>Edit plan</b>
</span>
</button>
`
      )
      .join("")
  : `<div class="medical-empty-inline">No active clinical cases today.</div>`}
</div>
</article>
</div>
`;
  };

  const renderCases = rtpProgramRenderer.renderRtpCaseProgramCards;

  const renderRtpLibrary = () => rtpLibraryRenderer.renderRtpLibrary();

  const renderSeason = createMedicalReportsRenderer({
    escapeHtml, formatMedicalDateLabel, getMedicalDailyStats,
    getMedicalMonthAverageStats, getMedicalWindowAverage, renderReportMetric, renderMedicalPlayerAvatar,
  });

  const renderHistory = createMedicalHistoryRenderer({
    escapeHtml, formatMedicalDateLabel, getMedicalHistoryEvents, getMedicalHistorySearchQuery,
    getMedicalHistoryDateFilter, getMedicalHistoryPlayerFilter, renderMedicalPlayerAvatar, renderSeason,
  });

  const renderCoachSafeSummary = (selectedDate) => {
    const items = getMedicalCoachHandoverItems(selectedDate);
    const stats = getMedicalDailyStats(selectedDate);
    return `
<section class="medical-operations-system is-coach-safe" data-medical-operations-system>
<header class="medical-ops-header">
<div>
<p class="placeholder-tag">Medical Operations</p>
<h2>Coach-Safe Summary</h2>
</div>
<span class="medical-ops-boundary">Approved share only</span>
</header>
<div class="medical-ops-stats">
${renderOpsStat("Full", String(stats.fullCount), "100%", "clear")}
${renderOpsStat("Modified", String(stats.modifiedCount), "10-75%", stats.modifiedCount ? "medium" : "clear")}
${renderOpsStat("Unavailable", String(stats.unavailableCount), "0%", stats.unavailableCount ? "high" : "clear")}
${renderOpsStat("Coach notes", String(items.length), "approved", items.length ? "low" : "clear")}
</div>
</section>
`;
  };

  const renderPrivateSystem = (summary, activeTab, selectedDate) => {
    const body =
      activeTab === "signals"
        ? `<div data-medical-wellness-team="inbox" hidden></div>
          <div class="medical-inbox-placeholder medical-empty-inline" role="status">
            <span>Loading player reports...</span><span>Player reports unavailable.</span>
          </div>`
        : activeTab === "cases"
          ? renderCases(summary)
          : activeTab === "programs"
            ? renderPrograms(summary)
            : activeTab === "history"
              ? renderHistory(summary, selectedDate)
              : activeTab === "rtp-library"
                ? renderRtpLibrary(summary)
                : activeTab === "season"
                  ? renderPlayerCheckins()
                : "";
    return `
<section class="medical-operations-system" data-medical-operations-system aria-label="${activeTab === "signals" ? "Inbox" : "Medical operations intelligence board"}">
${body}
</section>
`;
  };

  return {
    renderOpsStat,
    renderSignalDrivers,
    renderTabs,
    renderTopMenu,
    renderOverview,
    renderPlayerAvailability,
    renderCases,
    renderPrograms,
    renderRtpLibrary,
    renderHistory,
    renderSeason,
    renderCoachSafeSummary,
    renderPrivateSystem,
  };
}
