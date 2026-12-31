import { createMedicalDisplayHelpers } from "./medical-display-helpers.mjs";

export function renderPlayerCheckins() {
  return `
<div class="medical-reports-workspace medical-reports-v2">
  <section class="medical-checkins" data-medical-wellness-team="checkins" aria-label="Player check-ins" hidden></section>
  <div class="medical-inbox-placeholder medical-empty-inline" role="status">
    <span>Loading player check-ins...</span><span>Player check-ins unavailable.</span>
  </div>
</div>`;
}

export function createMedicalReportsRenderer({
  escapeHtml, formatMedicalDateLabel, getMedicalDailyStats,
  getMedicalMonthAverageStats, getMedicalWindowAverage, renderReportMetric,
  renderMedicalPlayerAvatar = createMedicalDisplayHelpers({ escapeHtml }).renderMedicalPlayerAvatar,
}) {
  const number = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const dateLabel = (value) => value ? escapeHtml(formatMedicalDateLabel(value)) : "Current date";
  const count = (label, value, detail = "") => `
    <div class="medical-report-count"><dt>${escapeHtml(label)}</dt>
    <dd>${number(value)}${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</dd></div>`;

  function renderAvailability(reportDate) {
    const stats = getMedicalDailyStats(reportDate);
    const full = number(stats.fullCount);
    const modified = number(stats.modifiedCount);
    const unavailable = number(stats.unavailableCount);
    const remaining = number(stats.unloggedCount);
    const recorded = full + modified + unavailable;
    const total = recorded + remaining;
    const share = (n) => total ? 100 * n / total : 0;
    return `
  <section class="medical-report-section medical-report-availability" aria-labelledby="medical-report-day-title">
    <header class="medical-report-section-heading">
      <div><span>Availability report</span><h3 id="medical-report-day-title">${dateLabel(reportDate)}</h3></div>
      <input class="medical-report-date" type="date" value="${escapeHtml(reportDate)}" data-medical-report-date-picker aria-label="Report date" />
    </header>
    <div class="medical-report-distribution">
      <div class="medical-report-ring" aria-hidden="true" style="--full:${share(full)}%;--modified:${share(full + modified)}%;--recorded:${share(recorded)}%">
        <div><strong>${total}</strong>${total === 1 ? "Player" : "Players"}</div>
      </div>
      <div class="medical-report-daily">
        <div class="medical-report-columns"><span>Recommendation</span><span>Load</span><span>Players</span></div>
        ${renderReportMetric("Full", String(full), "100%", "full")}
        ${renderReportMetric("Modified", String(modified), "10-75%", "modified")}
        ${renderReportMetric("Unavailable", String(unavailable), "0%", "unavailable")}
        ${renderReportMetric("Not set", String(remaining), "no entry")}
      </div>
    </div>
    <div class="medical-report-coverage">
      <div><strong>${recorded} of ${total} players</strong> with a recommendation
        <p class="medical-report-note">Not set is not an absence.</p>
      </div>
      ${remaining ? `<button type="button" data-medical-remaining="${escapeHtml(reportDate)}" aria-label="Review missing recommendations (${remaining})">Review missing (${remaining})</button>` : ""}
    </div>
  </section>`;
  }

  function renderPeriod(label, value, period, sample, meta = "") {
    const logged = value !== null && value !== undefined && Number.isFinite(value);
    return `
      <div class="medical-report-period">
        ${renderReportMetric(label, logged ? `${value}%` : "-", meta)}
        <div class="medical-report-track" aria-hidden="true">${logged ? `<span style="width:${Math.min(100, number(value))}%"></span>` : ""}</div>
        <span class="medical-report-period-label">${period}</span>
        <small>${logged ? sample : "No recorded participation"}</small>
      </div>`;
  }

  function renderParticipation(clinicalDate, reportDate) {
    const month = getMedicalMonthAverageStats();
    const monthLabel = clinicalDate ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(`${clinicalDate}T12:00:00Z`)) : "Current month";
    const monthPeriod = clinicalDate ? `${monthLabel} · through ${dateLabel(clinicalDate)}` : monthLabel;
    const sample = Number.isFinite(month.loggedCount) ? `${month.loggedCount} player-session entries` : "Recorded player-session entries";
    return `
  <section class="medical-report-section medical-report-actuals" aria-labelledby="medical-report-participation-title">
    <h3 id="medical-report-participation-title">Recorded participation</h3>
    <p class="medical-report-note">Only logged participation in planned sessions counts.</p>
    <div class="medical-report-participation">
      ${renderPeriod("Month average", month.averageParticipation, monthPeriod, sample)}
      ${renderPeriod("5-session average", getMedicalWindowAverage(reportDate), `Through ${dateLabel(reportDate)}`, "Up to 5 recent planned sessions", "planned sessions")}
    </div>
  </section>`;
  }

  function renderPlayers(players) {
    if (!players.length) return `<p class="medical-empty-inline">No medical plans in this period.</p>`;
    const maximum = Math.max(1, ...players.map(({ days }) => number(days)));
    return `<div class="medical-report-player-list">${players.map(({player, days}, index) => `
      <button type="button" class="medical-report-player" data-medical-select-player="${escapeHtml(player.id)}" aria-label="Open ${escapeHtml(player.name)} medical profile" aria-describedby="medical-report-days-${index}">
        ${renderMedicalPlayerAvatar(player, "medical-report-avatar")}
        <span class="medical-report-name"><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml(player.position || "Player")}</small></span>
        <span class="medical-report-track" aria-hidden="true"><span style="width:${100 * number(days) / maximum}%"></span></span>
        <span class="medical-report-days" id="medical-report-days-${index}"><strong>${number(days)}</strong> ${number(days) === 1 ? "day" : "days"}</span>
      </button>`).join("")}</div>`;
  }

  function renderPlans(season, clinicalDate) {
    return `
  <section class="medical-report-section medical-report-plans" aria-labelledby="medical-report-plans-title">
    <header class="medical-report-section-heading">
      <div><span>Season summary</span><h3 id="medical-report-plans-title">Medical plans</h3></div>
      <p>${clinicalDate ? `1 Jan ${escapeHtml(clinicalDate.slice(0, 4))} – ${dateLabel(clinicalDate)}` : "Year to date"}</p>
    </header>
    <dl class="medical-report-plan-counts">
      ${count("Total plans", season.plans.length)}
      ${count("Active now", season.activeCount)}
      ${count("Plan window ended", season.returnedCount, "Not a return-to-play clearance")}
    </dl>
    <div class="medical-report-player-days">
      <h4>Plan days by player</h4>
      <p class="medical-report-note">Calendar days since each plan started, not missed sessions. Up to five players.</p>
      ${renderPlayers(season.topPlayerDays)}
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
  </section>`;
  }

  return (summary, selectedDate = "") => {
    const clinicalDate = summary.clinicalDate || "";
    const reportDate = selectedDate || clinicalDate;
    return `
<div class="medical-reports-workspace medical-reports-v2" data-medical-reports-workspace>
  <div class="medical-report-squad">
    ${renderAvailability(reportDate)}
    ${renderParticipation(clinicalDate, reportDate)}
  </div>
  ${renderPlans(summary.season, clinicalDate)}
</div>`;
  };
}
