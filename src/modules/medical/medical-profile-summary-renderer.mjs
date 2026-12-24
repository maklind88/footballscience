import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { dateLabel, programDates } from "./medical-rtp-program-resources-renderer.mjs";

export function createMedicalProfileSummaryRenderer(options = {}) {
  const text = options.escapeHtml ?? defaultEscapeHtml;
  const date = options.formatMedicalDateLabel ?? dateLabel;
  const { clearanceRoleCount = 0, loadGateCount = 0 } = options;

  function renderToday({ currentRecord: record, dateValue, status, phaseLabel, coachNote }) {
    const squad = record?.source === "squad-availability";
    const source = squad ? "Squad Room" : record?.source === "injury-plan" ? "Medical plan" : "Daily recommendation";
    return `<section class="medical-profile-summary-grid">
      <header><h3>Today</h3><time datetime="${text(dateValue)}">${dateLabel(dateValue)}</time></header>
      <p class="profile-availability" data-profile-tone="${text(status?.tone || "unset")}">${record
        ? `${text(record.participation)}% · ${text(status?.label)}` : "No recommendation"}</p>
      ${record ? `<p>${source}${phaseLabel && phaseLabel !== "Not set" ? ` &middot; ${text(phaseLabel)}` : ""}</p>` : ""}
      ${coachNote ? `<p class="profile-shared-note"><b>${squad ? "Squad status" : "Shared with coach"}</b>${text(coachNote)}</p>` : ""}
    </section>`;
  }

  function renderPlan(summary) {
    const plan = summary.activePlan;
    const area = plan?.bodyArea;
    const title = area && plan?.injuryType?.toLowerCase().includes(area.toLowerCase())
      ? plan.injuryType : [plan?.injuryType, area].filter(Boolean).join(" / ");
    const review = plan?.reviewDate;
    const overdue = summary.review?.key === "overdue";
    const exercises = plan?.medicalBoard?.exercises?.length || 0;
    return `<section class="profile-active-plan">
      <header>
        <h3>Medical plan</h3>
        <button type="button" class="profile-link" data-medical-profile-go="plan">${plan ? "Open plan" : "Manage plans"}</button>
      </header>
      ${plan ? `
        <h4>${text(title || "Active plan")}</h4>
        <p>${[programDates(plan), summary.activeDays && `${text(summary.activeDays)} ${summary.activeDays === 1 ? "day" : "days"} managed`].filter(Boolean).join(" &middot; ")}</p>
        <dl>
          <div><dt>Next review</dt><dd${overdue ? ' class="profile-overdue"' : ""}>${review
            ? `${text(date(review))} ${text(review.slice(0, 4))}${overdue ? " &middot; Overdue" : ""}` : "Not scheduled"}</dd></div>
          <div><dt>Sign-offs</dt><dd>${text(summary.signOffCount)}/${clearanceRoleCount}</dd></div>
          <div><dt>Checks passed</dt><dd>${text(summary.gatePassCount)}/${loadGateCount}</dd></div>
        </dl>
        <button type="button" class="profile-link" data-medical-profile-go="rehab">View rehab${exercises ? ` &middot; ${exercises} ${exercises === 1 ? "exercise" : "exercises"}` : ""}</button>
      ` : "<p>No active plan</p>"}
    </section>`;
  }

  function renderParticipation({ windowAverage, loggedSessions = [] }) {
    const count = loggedSessions.length;
    return `<section class="profile-participation">
      <header><h3>Actual participation</h3><small>Last 7 days</small></header>
      ${count ? `<p><b>${text(windowAverage)}% average</b> &middot; ${count} logged ${count === 1 ? "session" : "sessions"}</p>
        <ol>${loggedSessions.map(({ date: day, actual }) => `<li>
          <time datetime="${text(day)}">${text(date(day))}</time>
          <b>${text(actual)}%</b>
          <progress aria-hidden="true" value="${text(actual)}" max="100"></progress>
        </li>`).join("")}</ol>` : "<p>No participation logged</p>"}
    </section>`;
  }

  function render(summary = {}) {
    return `<article class="medical-side-card medical-profile-summary-card" aria-label="Medical Profile">
      ${renderToday(summary)}
      ${renderPlan(summary)}
      ${renderParticipation(summary)}
    </article>`;
  }

  return { render };
}
