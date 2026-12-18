export function createMedicalReportsRenderer({
  escapeHtml, formatMedicalDateLabel, getMedicalDailyStats,
  getMedicalMonthAverageStats, getMedicalWindowAverage, renderReportMetric,
}) {
  const number = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const percent = (value) => value === null || value === undefined ? "-" : `${value}%`;
  const count = (label, value, detail) => `
    <div class="medical-report-count"><dt>${escapeHtml(label)}</dt>
    <dd>${escapeHtml(value)}</dd><small>${escapeHtml(detail)}</small></div>`;

  return (summary, selectedDate = "") => {
    const season = summary.season;
    const reportDate = selectedDate || summary.selectedDate || summary.clinicalDate || "";
    const clinicalDate = summary.clinicalDate || "";
    const stats = getMedicalDailyStats(reportDate);
    const month = getMedicalMonthAverageStats();
    const recent = getMedicalWindowAverage();
    const total = [stats.fullCount, stats.modifiedCount, stats.unavailableCount, stats.unloggedCount].reduce((sum, value) => sum + number(value), 0);
    const recorded = total - number(stats.unloggedCount);
    const dateLabel = (value) => value ? formatMedicalDateLabel(value) : "Current date";
    const monthLabel = clinicalDate ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${clinicalDate}T12:00:00Z`)) : "Current month";
    return `
<div class="medical-reports-workspace medical-reports-v2" data-medical-reports-workspace>
  <header class="medical-report-title"><div><h2>Reports</h2><p>Availability, participation and medical plans</p></div></header>
  <section class="medical-report-section" aria-labelledby="medical-report-day-title">
    <header class="medical-report-section-heading">
      <div><span>Availability report</span><h3 id="medical-report-day-title">${escapeHtml(dateLabel(reportDate))}</h3></div>
      <label class="medical-report-date">Report date<input type="date" value="${escapeHtml(reportDate)}" data-medical-date-picker aria-label="Report date" /></label>
    </header>
    <div class="medical-report-coverage"><strong>${recorded} of ${total} players</strong><span>with a recommendation</span>
      ${stats.unloggedCount > 0 ? `<button type="button" data-medical-remaining>${number(stats.unloggedCount)} not set</button>` : ""}
    </div>
    <div class="medical-metrics-grid medical-report-daily" aria-label="Medical availability summary">
      ${renderReportMetric("Full", String(stats.fullCount), "100%", "full")}
      ${renderReportMetric("Modified", String(stats.modifiedCount), "10-75%", "modified")}
      ${renderReportMetric("Unavailable", String(stats.unavailableCount), "0%", "unavailable")}
      ${renderReportMetric("Not set", String(stats.unloggedCount), "no entry")}
    </div>
    <p class="medical-report-note">Recommendations for this date. Not set is not an absence.</p>
  </section>
  <section class="medical-report-section" aria-labelledby="medical-report-participation-title">
    <header class="medical-report-section-heading"><div><span>Through ${escapeHtml(dateLabel(clinicalDate))}</span><h3 id="medical-report-participation-title">Recorded participation</h3><p>Planned sessions only. Unrecorded participation is excluded.</p></div></header>
    <div class="medical-report-participation">
      <div class="medical-report-period">
        <span class="medical-report-period-label">${escapeHtml(monthLabel)}${clinicalDate ? ` · through ${escapeHtml(dateLabel(clinicalDate))}` : " · month to date"}</span>
        ${renderReportMetric("Month average", percent(month.averageParticipation))}
        <small>${Number.isFinite(month.loggedCount) ? `${month.loggedCount} player-session entries` : "Recorded player-session entries"}</small>
      </div>
      <div class="medical-report-period">
        <span class="medical-report-period-label">Through ${escapeHtml(dateLabel(reportDate))}</span>
        ${renderReportMetric("5-session average", percent(recent), "planned sessions")}
        <small>${recent === null ? "No recorded participation" : "Up to 5 recent planned sessions"}</small>
      </div>
    </div>
  </section>
  <section class="medical-report-section" aria-labelledby="medical-report-plans-title">
    <header class="medical-report-section-heading"><div><span>Season summary</span><h3 id="medical-report-plans-title">Medical plans</h3></div><p>${clinicalDate ? `1 Jan ${escapeHtml(clinicalDate.slice(0, 4))} – ${escapeHtml(dateLabel(clinicalDate))}` : "Year to date"}</p></header>
    <dl class="medical-report-plan-counts">
      ${count("Total plans", season.plans.length, "Overlapping this year")}
      ${count("Active now", season.activeCount, "Current plan window")}
      ${count("Plan window ended", season.returnedCount, "Not a return-to-play clearance")}
    </dl>
    <div class="medical-report-player-days">
      <h4>Plan days by player</h4><p class="medical-report-note">Up to five highest totals. Elapsed calendar days, summed across plans. Not missed training sessions.</p>
      ${season.topPlayerDays.length ? `<div class="medical-report-player-list">${season.topPlayerDays.map(({player, days}) => `
        <button type="button" class="medical-report-player" data-medical-select-player="${escapeHtml(player.id)}" aria-label="Open ${escapeHtml(player.name)} medical profile">
          <span><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml(player.position || "Player")}</small></span><span class="medical-report-days"><strong>${number(days)}</strong> days<span aria-hidden="true">›</span></span>
        </button>`).join("")}</div>` : `<p class="medical-empty-inline">No medical plans in this period.</p>`}
    </div>
    <details class="medical-report-details"><summary>Plan totals and classification</summary>
      <dl class="medical-report-plan-counts">
        ${count("Elapsed plan days", season.managedDays, "Sum across all plans")}
        ${count("Days in 0% plans", season.unavailableDays, "Included in elapsed plan days")}
      </dl>
      <h4>Plan classification</h4><p class="medical-report-note">Based on plan duration and restriction, not a clinical diagnosis of severity.</p>
      <dl class="medical-report-classification">
        ${count("Major", season.major, "0% for 28+ days")}
        ${count("Moderate", season.moderate, "Other 0% plans or 14+ days")}
        ${count("Minor", season.minor, "Other restricted plans or 7+ days")}
        ${count("Light", season.light, "Remaining plans")}
      </dl>
    </details>
  </section>
</div>`;
  };
}
