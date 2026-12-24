import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { formatGoalkeeperBlockLabel, formatGoalkeeperInterval, formatGoalkeeperMinutes } from "./session-goalkeeper-plan-renderer.mjs";
import { goalkeeperFocusFields } from "./session-goalkeeper-plan.mjs";
import { goalkeeperExerciseFields } from "./session-goalkeeper-exercise-fields.mjs";
import { renderGoalkeeperPitch } from "./session-goalkeeper-pitch.mjs";

const minuteMark = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function renderExercise(block, index) {
  const fields = goalkeeperExerciseFields.map(({ key, label }) => [
    label, Array.isArray(block[key]) ? block[key].join(", ") : block[key],
  ]).filter(([, value]) => value?.trim());
  const text = fields.map(([, value]) => value).join("\n");
  const long = text.length > 1000 || text.split("\n").length > 24;
  const paired = block.phase?.length || block.subPhase?.length || fields.length > 3;
  const compact = !long && (!block.diagram || paired) && fields.every(([, value]) => value.length < 120);
  return `
    <section class="session-gk-print-block${long ? " is-long" : ""}">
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
        <dl class="session-gk-print-fields${compact ? " is-compact" : ""}${compact && paired ? " is-paired" : ""}">
          ${fields.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
        </dl>
      ` : ""}
      </div>
    </section>
  `;
}

function renderInterval(row, duration) {
  if (!(duration > 0)) return formatGoalkeeperInterval(row);
  const start = 100 * row.start / duration;
  const width = 100 * (row.end - row.start) / duration;
  return `<div class="session-gk-print-interval">
    <span>${formatGoalkeeperInterval(row)}</span>
    <span class="session-gk-print-track" aria-hidden="true">
      <span class="session-gk-print-span" style="left:${start}%;width:${width}%"></span>
    </span>
  </div>`;
}

function renderTeamRow(row, handover, duration) {
  const joins = row.id === handover?.id;
  const shortage = row.shortfall ? ` <span class="session-gk-print-short">${row.shortfall} short</span>` : "";
  return `
    <tr${joins ? ' class="is-handover"' : ""}>
      <td>${renderInterval(row, duration)}</td>
      <td>${escapeHtml(row.title)}${joins ? ' <span class="session-gk-print-join">· Join the team</span>' : ""}</td>
      <td><div class="session-gk-print-count"><span>${row.requested}</span>${shortage}</div></td>
      <td><b>${row.withCoach ?? "—"}</b></td>
    </tr>
  `;
}

function renderTeamTimeline(timeline, handover) {
  if (!timeline.length) return "";
  const duration = timeline.at(-1).end;
  const scale = duration > 0 ? `<span class="session-gk-print-scale" aria-hidden="true">
    <span>0′</span><span>${minuteMark.format(duration / 2)}′</span><span>${minuteMark.format(duration)}′</span>
  </span>` : "";
  const pending = timeline[0].unconfirmed;
  return `
    <section class="session-gk-print-requests">
      <header>
        <h2>Team timeline</h2>
        <strong>${formatGoalkeeperMinutes(duration)}</strong>
      </header>
      <table>
        <thead><tr>
          <th scope="col"><div class="session-gk-print-interval">Time${scale}</div></th>
          <th scope="col">Team exercise</th>
          <th scope="col">Team request</th>
          <th scope="col">With GK coach</th>
        </tr></thead>
        <tbody>${timeline.map((row) => renderTeamRow(row, handover, duration)).join("")}</tbody>
      </table>
      ${pending > 0 ? `<p>${pending} unconfirmed ${pending === 1 ? "goalkeeper" : "goalkeepers"} excluded from availability.</p>` : ""}
    </section>
  `;
}

export function renderGoalkeeperPrintDocument(view, { paper, paperKey, dateLabel, matchDayLabel }) {
  const { plan, handover, teamTimeline, totalMinutes } = view;
  const context = [dateLabel, matchDayLabel].filter(Boolean).join(" · ");
  const focus = goalkeeperFocusFields.filter(({ key }) => plan[key]);
  return `
    <div class="session-print-document session-gk-print-document" data-session-print-document
      data-session-print-paper="${escapeHtml(paperKey)}" style="--session-print-width: ${escapeHtml(paper.width)}; --session-print-height: ${escapeHtml(paper.height)};">
      <article class="session-gk-print-sheet${plan.blocks.length <= 1 && !plan.blocks[0]?.diagram && teamTimeline.length <= 6 ? " is-spacious" : ""}">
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
        ${plan.principles?.trim() ? `<dl class="session-gk-print-fields session-gk-print-principles">
          <dt>Principles &amp; Coaching Points</dt><dd>${escapeHtml(plan.principles)}</dd>
        </dl>` : ""}
        ${plan.blocks.length ? plan.blocks.map(renderExercise).join("") : "<p>No goalkeeper exercises planned.</p>"}
        ${renderTeamTimeline(teamTimeline, handover)}
      </article>
    </div>
  `;
}
