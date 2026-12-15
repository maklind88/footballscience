import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { formatGoalkeeperBlockLabel, formatGoalkeeperInterval, formatGoalkeeperMinutes } from "./session-goalkeeper-plan-renderer.mjs";
import { goalkeeperFocusFields } from "./session-goalkeeper-plan.mjs";
import { renderGoalkeeperPitch } from "./session-goalkeeper-pitch.mjs";

function renderExercise(block, index) {
  const fields = [
    ["Objective", block.objective],
    ["Set-up", block.setup],
    ["Equipment", block.equipment],
  ].filter(([, value]) => value?.trim());
  return `
    <section class="session-gk-print-block${fields.some(([, text]) => text.length > 1000 || text.split("\n").length > 24) ? " is-long" : ""}">
      <header class="session-gk-print-block-head">
        <div>
          <small>${formatGoalkeeperBlockLabel(index)}</small>
          <h2>${escapeHtml(block.title.trim() || "Goalkeeper exercise")}</h2>
        </div>
        <strong>${formatGoalkeeperMinutes(block.minutes)}</strong>
      </header>
      <div class="session-gk-print-content">
      ${block.diagram ? renderGoalkeeperPitch(block.diagram) : ""}
      ${fields.length ? `
        <dl class="session-gk-print-fields${!block.diagram && fields.every(([, text]) => text.length < 120) ? " is-compact" : ""}">
          ${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
        </dl>
      ` : ""}
      </div>
    </section>
  `;
}

function renderTeamTimeline(timeline, handover) {
  if (!timeline.length) return "";
  return `
    <section class="session-gk-print-requests">
      <h2>Team timeline</h2>
      <table>
        <thead><tr><th scope="col">Time</th><th scope="col">Team exercise</th><th scope="col">Team request</th><th scope="col">With GK coach</th></tr></thead>
        <tbody>
          ${timeline.map((row) => `
            <tr${row.id === handover?.id ? ' class="is-handover"' : ""}>
              <td>${formatGoalkeeperInterval(row)}</td>
              <td>${escapeHtml(row.title)}${row.id === handover?.id ? " · Join the team" : ""}</td>
              <td>${row.requested}${row.shortfall ? ` (${row.shortfall} short)` : ""}</td>
              <td>${row.withCoach ?? "—"}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </section>
  `;
}

export function renderGoalkeeperPrintDocument(view, { paper, paperKey, dateLabel, matchDayLabel }) {
  const { plan, handover, teamTimeline, totalMinutes } = view;
  const context = [dateLabel, matchDayLabel].filter(Boolean).join(" · ");
  const focus = goalkeeperFocusFields.filter(({ key }) => plan[key]);
  return `
    <div class="session-print-document session-gk-print-document" data-session-print-document
      data-session-print-paper="${escapeHtml(paperKey)}" style="--session-print-width: ${escapeHtml(paper.width)};">
      <article class="session-gk-print-sheet">
        <div class="session-gk-print-overview">
          <header class="session-gk-print-heading">
            <h1>Goalkeeper plan</h1>
            <p>${escapeHtml(context)}</p>
          </header>
          <dl class="session-gk-print-summary">
            <div><dt>GK planned</dt><dd>${formatGoalkeeperMinutes(totalMinutes)}</dd></div>
            <div><dt>Join the team</dt><dd>${handover ? `${formatGoalkeeperMinutes(handover.start)} · ${escapeHtml(handover.title)}` : "Not scheduled"}</dd></div>
          </dl>
        </div>
        ${focus.length ? `<dl class="session-gk-print-focus">
          ${focus.map(({ key, label }) => `<div><dt>${label}</dt><dd>${escapeHtml(plan[key])}</dd></div>`).join("")}
        </dl>` : ""}
        ${plan.principles?.trim() ? `<dl class="session-gk-print-fields">
          <dt>Principles &amp; Coaching Points</dt><dd>${escapeHtml(plan.principles)}</dd>
        </dl>` : ""}
        ${plan.blocks.length ? plan.blocks.map(renderExercise).join("") : "<p>No goalkeeper exercises planned.</p>"}
        ${renderTeamTimeline(teamTimeline, handover)}
      </article>
    </div>
  `;
}
