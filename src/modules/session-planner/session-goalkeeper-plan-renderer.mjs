import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { goalkeeperFocusFields, goalkeeperPlanLimits, normalizeGoalkeeperPlan } from "./session-goalkeeper-plan.mjs";
import { goalkeeperPitches, renderGoalkeeperPitch } from "./session-goalkeeper-pitch.mjs";
import { getTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";

const minuteNumber = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const formatMinutes = (minutes) => `${minuteNumber.format(minutes)} min`;
const formatGoalkeeperBlockLabel = (index) => `GK Block ${index + 1}`;

function getTeamTimeline(blocks = [], goalkeeperAvailability) {
  const requirements = getTeamGoalkeeperRequirements(blocks, goalkeeperAvailability);
  let start = 0;
  return blocks.map((block, index) => {
    const minutes = Number(block.minutes);
    const label = block.label || `Block ${index + 1}`;
    const title = block.title || label;
    const end = start + (Number.isFinite(minutes) ? Math.max(0, minutes) : 0);
    const goalkeeperRequirement = requirements.get(block.id);
    const requested = goalkeeperRequirement?.count ?? 0;
    const { available, unconfirmed } = goalkeeperAvailability?.get(block.id) ?? {};
    // Requests are per-block totals. A later override can return keepers after the handover.
    const withCoach = Number.isInteger(available) ? Math.max(0, available - requested) : null;
    const shortfall = Number.isInteger(available) ? Math.max(0, requested - available) : 0;
    const row = {
      id: block.id, label, title, start, end, goalkeeperRequirement,
      available, unconfirmed, requested, withCoach, shortfall,
    };
    start = end;
    return row;
  });
}

export function getGoalkeeperPlanView({
  session = {},
  date = session.date || "",
  selectedBlockId = "",
  editable = false,
  goalkeeperAvailability,
} = {}) {
  const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
  const teamTimeline = getTeamTimeline(session.blocks, goalkeeperAvailability);
  const handover = teamTimeline.find(({ goalkeeperRequirement, available }) =>
    available > 0 && goalkeeperRequirement?.count >= available
  );
  const totalMinutes = plan.blocks.reduce((sum, block) => sum + block.minutes, 0);
  return {
    plan,
    date,
    editable,
    handover,
    teamTimeline,
    totalMinutes,
    blockLimit: goalkeeperPlanLimits.blocks,
    selectedBlock: plan.blocks.find((block) => block.id === selectedBlockId) || plan.blocks[0],
  };
}

export function renderSessionPlannerModeSwitch(mode) {
  return `
    <div class="session-training-mode-switch" role="group" aria-label="Training mode">
      <button type="button" data-session-training-mode="team" aria-pressed="${mode === "team"}">Team mode</button>
      <button type="button" data-session-training-mode="gk" aria-pressed="${mode === "gk"}">GK mode</button>
    </div>
  `;
}

export function renderGoalkeeperExerciseList(view) {
  const { plan, selectedBlock } = view;
  return `
    <section class="session-exercise-list" aria-labelledby="sessionGoalkeeperExerciseListTitle">
      <h3 id="sessionGoalkeeperExerciseListTitle">GK exercises</h3>
      <div class="session-block-list">
        ${plan.blocks.map((block, index) => {
          const selected = selectedBlock?.id === block.id;
          return `
            <div class="session-gk-block-row">
              <button type="button" class="session-block-button session-gk-block${selected ? " is-active" : ""}"
                data-session-gk-block="${escapeHtml(block.id)}" aria-pressed="${selected}">
                <span>${formatGoalkeeperBlockLabel(index)}</span>
                <strong data-session-gk-drill-title>${escapeHtml(block.title)}</strong>
                <small data-session-gk-drill-minutes>${formatMinutes(block.minutes)}</small>
              </button>
              ${view.editable && selected && plan.blocks.length > 1 ? `
                <div class="session-gk-block-order" role="group" aria-label="Reorder goalkeeper exercise">
                  <button type="button" class="session-builder-action-button"
                    data-session-gk-move="${escapeHtml(block.id)}" data-session-gk-direction="-1"
                    aria-label="Move GK exercise up"${index === 0 ? " disabled" : ""}><span aria-hidden="true">↑</span></button>
                  <button type="button" class="session-builder-action-button"
                    data-session-gk-move="${escapeHtml(block.id)}" data-session-gk-direction="1"
                    aria-label="Move GK exercise down"${index === plan.blocks.length - 1 ? " disabled" : ""}><span aria-hidden="true">↓</span></button>
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
      </div>
    </section>
  `;
}

function renderEditableExercise(view) {
  const { selectedBlock: block, plan, date } = view;
  return `
    <form class="session-gk-exercise-form" data-session-gk-form
      data-session-gk-date="${escapeHtml(date)}" data-session-gk-id="${escapeHtml(block.id)}">
      <header class="session-builder-head">
        <div class="session-builder-toolbar">
          <span class="session-builder-block-label">${formatGoalkeeperBlockLabel(plan.blocks.indexOf(block))}</span>
          <div class="session-builder-side-actions">
            <div class="session-builder-metrics">
              <label class="session-builder-field">
                <span>Minutes</span>
                <input type="number" name="minutes" data-session-gk-field="minutes"
                  min="0" max="${goalkeeperPlanLimits.minutes}" step="1" value="${block.minutes}" required>
              </label>
            </div>
            <div class="session-builder-action-row">
              <button type="submit" class="session-builder-action-button session-builder-action-button-save"
                title="Save to GK Library">Save to GK Library</button>
              <button type="button" class="session-builder-action-button session-builder-action-button-danger session-builder-action-icon"
                data-session-gk-remove="${escapeHtml(block.id)}" aria-label="Delete GK exercise" title="Delete GK exercise">
                ${renderSetPieceToolIcon("trash")}
              </button>
            </div>
          </div>
        </div>
        <div class="session-builder-identity">
          <textarea class="session-builder-header-field session-builder-title-input" name="title" data-session-gk-field="title"
            rows="1" maxlength="${goalkeeperPlanLimits.title}" aria-label="Name" placeholder="New GK exercise" required>${escapeHtml(block.title)}</textarea>
        </div>
      </header>
      <div class="session-builder-fields">
        <label class="session-builder-field session-builder-field-long">
          <span>Objective</span>
          <textarea rows="3" name="objective" data-session-gk-field="objective"
            maxlength="${goalkeeperPlanLimits.text}">
${escapeHtml(block.objective ?? "")}</textarea>
        </label>
        <label class="session-builder-field session-builder-field-long">
          <span>Set-up</span>
          <textarea rows="4" name="setup" data-session-gk-field="setup"
            maxlength="${goalkeeperPlanLimits.text}">${escapeHtml(block.setup)}</textarea>
        </label>
        <label class="session-builder-field session-builder-field-long">
          <span>Equipment</span>
          <textarea rows="2" name="equipment" data-session-gk-field="equipment"
            maxlength="${goalkeeperPlanLimits.text}">${escapeHtml(block.equipment)}</textarea>
        </label>
      </div>
    </form>
  `;
}

export function renderGoalkeeperFocusChips(plan) {
  const chips = goalkeeperFocusFields.filter(({ key }) => plan[key]).map(({ key, label }) =>
    `<span title="${escapeHtml(label)}">${escapeHtml(plan[key])}</span>`
  );
  if (chips.length) return chips.join("");
  return plan.principles?.trim() ? "<small>Principles &amp; Coaching Points</small>" : "";
}

function renderFocus({ plan, date, editable }) {
  const fields = goalkeeperFocusFields.map(({ key, label, choices }) => {
    if (!editable) return plan[key]
      ? `<div class="session-field-readonly"><span>${label}</span><p>${escapeHtml(plan[key])}</p></div>` : "";
    return `<label class="session-builder-field">
      <span>${label}</span>
      <select data-session-gk-plan-field="${key}" data-session-gk-date="${escapeHtml(date)}">
        <option value="">Select ${label.toLowerCase()}</option>
        ${choices.map((choice) => `<option${plan[key] === choice ? " selected" : ""}>${escapeHtml(choice)}</option>`).join("")}
      </select>
    </label>`;
  }).join("");
  const principles = editable ? `
    <label class="session-builder-field session-builder-field-long">
      <span>Principles &amp; Coaching Points</span>
      <textarea rows="2" data-session-gk-plan-field="principles" data-session-gk-date="${escapeHtml(date)}"
        maxlength="${goalkeeperPlanLimits.text}" placeholder="Key cues for this session">
${escapeHtml(plan.principles || "")}</textarea>
    </label>` : plan.principles ? `
    <div class="session-field-readonly session-field-long">
      <span>Principles &amp; Coaching Points</span><p>${escapeHtml(plan.principles)}</p>
    </div>` : "";
  return fields || principles ? `
    <details class="session-detail-card session-post-notes-card session-gk-focus" data-gk-panel-date="${escapeHtml(date)}">
      <summary>
        <span class="session-post-notes-summary-copy">
          <b>Session focus</b>
          <span class="session-gk-focus-chips">${renderGoalkeeperFocusChips(plan)}</span>
        </span>
        <svg class="session-post-notes-chevron" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </summary>
      <div class="session-builder-fields">${fields}${principles}</div>
    </details>` : "";
}

function renderReflections({ plan, date, editable }) {
  const notes = plan.postSessionNotes || "";
  if (!editable && !notes) return "";
  return `
    <details class="session-detail-card session-post-notes-card session-gk-notes" data-gk-panel-date="${escapeHtml(date)}">
      <summary>
        <span class="session-post-notes-summary-copy">
          <b>Post-Session Notes</b>
          <small data-session-gk-note-status>${notes.trim() ? "View session reflections" : "Reflect on the goalkeeper session"}</small>
        </span>
        <svg class="session-post-notes-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </summary>
      <div class="session-post-notes-body">
        ${editable ? `<label class="session-post-notes-field">
          <span>Session reflections</span>
          <textarea rows="5" data-session-gk-plan-field="postSessionNotes" data-session-gk-date="${escapeHtml(date)}"
            maxlength="${goalkeeperPlanLimits.text}" placeholder="What worked? What should we revisit next time?">
${escapeHtml(notes)}</textarea>
        </label>` : `<p>${escapeHtml(notes)}</p>`}
      </div>
    </details>`;
}

export function renderGoalkeeperExerciseEditor(view) {
  return renderFocus(view) + renderExercise(view) + renderReflections(view);
}

function renderExercise(view) {
  const block = view.selectedBlock;
  if (!block) {
    const detail = view.editable
      ? "Add a block to start building this session."
      : "No goalkeeper exercises have been planned for this day.";
    return `<p class="session-empty-state">${detail}</p>`;
  }
  if (view.editable) return renderEditableExercise(view);
  return `
    <div class="session-builder-identity"><h2>${escapeHtml(block.title)}</h2></div>
    <dl class="session-gk-exercise-details">
      <div><dt>Minutes</dt><dd>${formatMinutes(block.minutes)}</dd></div>
      ${block.objective ? `<div><dt>Objective</dt><dd>${escapeHtml(block.objective)}</dd></div>` : ""}
      ${block.setup ? `<div><dt>Set-up</dt><dd>${escapeHtml(block.setup)}</dd></div>` : ""}
      ${block.equipment ? `<div><dt>Equipment</dt><dd>${escapeHtml(block.equipment)}</dd></div>` : ""}
    </dl>
  `;
}

export { formatGoalkeeperBlockLabel, formatMinutes as formatGoalkeeperMinutes };

export function formatGoalkeeperHandoverTime(handover) {
  return handover ? formatMinutes(handover.start) : "—";
}

function renderTimingSummary({ handover, teamTimeline, totalMinutes }) {
  const remaining = handover ? handover.start - totalMinutes : 0;
  const headline = !teamTimeline.length ? "No team exercises are planned for this day."
    : !handover ? "The handover is set when a Team block requests all available goalkeepers."
    : remaining < 0 ? `GK plan runs ${formatMinutes(-remaining)} past the handover.`
    : remaining > 0 ? `${formatMinutes(remaining)} available before joining.`
    : "GK plan fits the time before joining.";
  return `
    <dl class="session-gk-timing-metrics">
      <div><dt>GK planned</dt><dd>${formatMinutes(totalMinutes)}</dd></div>
      <div><dt>Join the team</dt><dd>${formatGoalkeeperHandoverTime(handover)}</dd></div>
    </dl>
    <p class="session-gk-timing-message${remaining < 0 ? " is-warning" : ""}">${escapeHtml(headline)}</p>
  `;
}

export function formatGoalkeeperInterval({ start, end }) {
  return end > start ? `${minuteNumber.format(start)}–${formatMinutes(end)}` : formatMinutes(start);
}

function renderTimelineRow(row, isHandover) {
  const { requested, withCoach, shortfall, title, label, id } = row;
  return `
    <tr data-session-gk-team-row="${escapeHtml(id)}"${isHandover ? ' aria-current="true"' : ""}>
      <th scope="row">
        <strong>${escapeHtml(title)}</strong>
        <small>
          <span class="session-gk-team-offset">${formatGoalkeeperInterval(row)}</span>${label === title ? "" : ` · ${escapeHtml(label)}`}
          ${isHandover ? '<b data-session-gk-team-join-marker>Join</b>' : ""}
        </small>
      </th>
      <td>
        <span data-session-gk-team-required>${requested}</span>
        ${shortfall > 0 ? `<small class="session-gk-shortfall">${shortfall} short</small>` : ""}
      </td>
      <td><strong data-session-gk-with-coach>${withCoach ?? "—"}</strong></td>
    </tr>`;
}

function renderTeamTimeline({ teamTimeline, handover }) {
  if (!teamTimeline.length) return "";
  const pending = teamTimeline[0].unconfirmed;
  return `
    <section class="session-gk-team-timeline" aria-labelledby="sessionGoalkeeperTimelineTitle">
      <table>
        <thead><tr>
          <th scope="col"><h2 id="sessionGoalkeeperTimelineTitle">Team timeline</h2></th>
          <th scope="col" title="Goalkeepers requested by the team">Team</th>
          <th scope="col" title="Goalkeepers remaining with the goalkeeper coach">GK coach</th>
        </tr></thead>
        <tbody>${teamTimeline.map((row) => renderTimelineRow(row, row.id === handover?.id)).join("")}</tbody>
      </table>
      ${pending > 0 ? `<p>${pending} unconfirmed ${pending === 1 ? "goalkeeper" : "goalkeepers"} excluded.</p>` : ""}
    </section>`;
}

function renderDiagram({ selectedBlock: block, date, editable }, renderActionIcon) {
  if (!block || (!editable && !block.diagram)) return "";
  const diagram = block.diagram || { pitch: "box", marks: [] };
  const pitch = goalkeeperPitches.find(({ id }) => id === diagram.pitch);
  return `
    <section class="session-gk-visual" aria-label="Exercise diagram">
      ${renderGoalkeeperPitch(diagram)}
      <div class="session-media-toolbar">
        <strong>${pitch.label}</strong>
        <div class="session-media-actions" role="group" aria-label="Exercise visual actions">
          <button type="button" data-session-gk-preview="${escapeHtml(block.id)}" data-session-gk-date="${escapeHtml(date)}"
            aria-label="Preview diagram" title="Preview diagram" aria-haspopup="dialog">
            ${renderActionIcon?.("eye") || "View"}
          </button>
          ${editable ? `
            <button type="button" data-session-gk-design="${escapeHtml(block.id)}" data-session-gk-date="${escapeHtml(date)}"
              aria-label="Edit diagram" title="Edit diagram" aria-haspopup="dialog">
              ${renderActionIcon?.("pencil") || "Edit"}
            </button>` : ""}
        </div>
      </div>
    </section>`;
}

export function renderGoalkeeperTimingPanel(view, reviewLocalSaves = "", renderActionIcon) {
  return `
    <aside class="session-card session-tools-card session-gk-timing-card" aria-label="Goalkeeper timing and diagram">
      ${renderDiagram(view, renderActionIcon)}
      <div data-session-gk-timing-summary aria-live="polite" aria-atomic="true">
        ${renderTimingSummary(view)}
      </div>
      ${renderTeamTimeline(view)}
      ${reviewLocalSaves}
    </aside>
  `;
}

export function refreshGoalkeeperEditorOverview(workspace, session, goalkeeperAvailability) {
  const summary = workspace?.querySelector("[data-session-gk-timing-summary]");
  if (!summary) return;
  const view = getGoalkeeperPlanView({ session, goalkeeperAvailability });
  const blocksById = new Map(view.plan.blocks.map((block) => [block.id, block]));
  for (const button of workspace.querySelectorAll("[data-session-gk-block]")) {
    const block = blocksById.get(button.dataset.sessionGkBlock);
    if (!block) continue;
    button.querySelector("[data-session-gk-drill-title]").textContent = block.title;
    button.querySelector("[data-session-gk-drill-minutes]").textContent = formatMinutes(block.minutes);
  }
  const handoverTime = workspace.querySelector("[data-session-gk-handover-time]");
  const nextHandoverTime = formatGoalkeeperHandoverTime(view.handover);
  if (handoverTime && handoverTime.textContent !== nextHandoverTime) {
    handoverTime.textContent = nextHandoverTime;
  }
  const nextSummary = renderTimingSummary(view);
  if (summary.innerHTML.trim() !== nextSummary.trim()) summary.innerHTML = nextSummary;
  const timeline = workspace.querySelector(".session-gk-team-timeline");
  if (timeline) timeline.outerHTML = renderTeamTimeline(view);
}
