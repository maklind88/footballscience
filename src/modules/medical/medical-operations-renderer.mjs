import { medicalRtpExerciseBank } from "./medical-rtp-exercise-bank-data.mjs";
import { medicalRtpLibraryProfiles as defaultMedicalRtpLibraryProfiles } from "./medical-rtp-library-data.mjs";
import { createMedicalRtpLibraryRenderer } from "./medical-rtp-library-renderer.mjs";
import { createMedicalRtpProgramWorkspaceRenderer } from "./medical-rtp-program-workspace-renderer.mjs";
import { createMedicalRtpProgramRenderer } from "./medical-rtp-program-renderer.mjs";
import { createMedicalReportsRenderer } from "./medical-reports-renderer.mjs";
import { createMedicalHistoryRenderer } from "./medical-history-renderer.mjs";

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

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

  const renderTabs = (activeTab, tabOptions = [], extraClass = "") => {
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
aria-pressed="${activeTab === tab.key ? "true" : "false"}"
>${escapeHtml(tab.label)}</button>
`
  )
  .join("")}
</nav>
`;
  };

  const renderTopMenu = (activeTab, tabOptions = []) => {
    const parent = { "rtp-library": "programs", history: "season", recovery: "season" }[activeTab] || activeTab;
    const primary = tabOptions.filter(tab => ["availability", "signals", "cases", "programs", "season"].includes(tab.key));
    return `
<section class="medical-ops-top-menu" data-medical-ops-top-menu aria-label="Medical operations menu">
${renderTabs(parent, primary, "medical-ops-tabs-top")}
</section>
`;

  };

  const renderSubmenu = activeTab => {
    const items = activeTab === "rtp-library"
      ? [["programs", "Player programs"], ["rtp-library", "RTP Library"]]
      : ["season", "history", "recovery"].includes(activeTab)
        ? [["season", "Summary"], ["history", "History"], ["recovery", "Recovery"]]
        : [];
    if (!items.length) return "";
    const menu = `<nav class="medical-submenu" aria-label="Medical sections">${items.map(([key, label]) =>
      `<button type="button" data-medical-subtab="${key}" aria-pressed="${activeTab === key}">${label}</button>`
    ).join("")}</nav>`;
    return activeTab === "rtp-library" ? menu : `<div class="medical-reports-toolbar"><h2>Reports</h2>${menu}</div>`;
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

  const renderSignals = (summary) => {
    const signals = Array.isArray(summary.actionSignals) ? summary.actionSignals : [];
    return `
<div class="medical-ops-table medical-ops-signals-table">
<div class="medical-ops-table-head" aria-hidden="true">
<span>Player</span>
<span>Availability</span>
<span>Case / RTP</span>
<span>Signals</span>
<span>Action</span>
</div>
${signals.length
  ? signals.map((signal) => {
    const planLabel = signal.activePlan
      ? `${signal.activePlan.injuryType} / ${getMedicalRtpPhaseOption(signal.activePlan.rtpPhase).label}`
      : "No active case";
    return `
<button type="button" data-medical-select-player="${escapeHtml(signal.player.id)}" class="medical-ops-table-row medical-ops-tone-${escapeHtml(signal.tone)}">
<span data-label="Player">${escapeHtml(signal.player.name)}<small>${escapeHtml(signal.player.position || "Position")}</small></span>
<strong data-label="Availability">${signal.record ? `${signal.record.participation}%` : "Not set"}<small>${escapeHtml(signal.status.label)}</small></strong>
<span data-label="Case / RTP">${escapeHtml(planLabel)}<small>${signal.trailing.average === null ? "No 7-day trend" : `${signal.trailing.average}% trailing average`}</small></span>
<span data-label="Signals" class="medical-ops-driver-cell">${renderSignalDrivers(signal, 4)}</span>
<strong data-label="Next action">${escapeHtml(signal.actionSeverity ? signal.actionLabel : signal.label)}<small>${escapeHtml(signal.actionSeverity ? signal.primaryActionDriver : "No action")}</small></strong>
</button>
`;
  }).join("")
  : `<div class="medical-empty-inline">No open squad flags.</div>`}
</div>
`;
  };

  const renderCases = rtpProgramRenderer.renderRtpCaseProgramCards;

  const renderRtpLibrary = () => rtpLibraryRenderer.renderRtpLibrary();

  const renderHistory = createMedicalHistoryRenderer({
    escapeHtml, formatMedicalDateLabel, getMedicalHistoryEvents, getMedicalHistorySearchQuery,
    getMedicalHistoryDateFilter, getMedicalHistoryPlayerFilter, renderMedicalPlayerAvatar,
  });

  const renderSeason = createMedicalReportsRenderer({
    escapeHtml, formatMedicalDateLabel, getMedicalDailyStats,
    getMedicalMonthAverageStats, getMedicalWindowAverage, renderReportMetric, renderMedicalPlayerAvatar,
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
    const title = activeTab === "signals" ? "Inbox" : "";
    const body =
      activeTab === "signals"
        ? '<div data-medical-wellness-team="inbox" hidden></div><h3 class="medical-signal-title">Squad review</h3>' + renderSignals(summary)
        : activeTab === "cases"
          ? renderCases(summary)
          : activeTab === "programs"
            ? renderPrograms(summary)
            : activeTab === "history"
              ? renderHistory(summary)
              : activeTab === "rtp-library"
                ? renderRtpLibrary(summary)
                : activeTab === "season"
                  ? renderSeason(summary, selectedDate)
                : renderSignals(summary);
    return `
<section class="medical-operations-system" data-medical-operations-system aria-label="Medical operations intelligence board">
${title ? `<header class="medical-view-heading"><h2>${title}</h2></header>` : ""}
${body}
</section>
`;
  };

  return {
    renderOpsStat,
    renderSignalDrivers,
    renderTabs,
    renderTopMenu,
    renderSubmenu,
    renderOverview,
    renderPlayerAvailability,
    renderSignals,
    renderCases,
    renderPrograms,
    renderRtpLibrary,
    renderHistory,
    renderSeason,
    renderCoachSafeSummary,
    renderPrivateSystem,
  };
}
