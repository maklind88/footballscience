import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { goalkeeperPlanLimits, normalizeGoalkeeperPlan } from "./session-goalkeeper-plan.mjs";

const minuteNumber = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const formatMinutes = (minutes) => `${minuteNumber.format(minutes)} min`;
const formatGoalkeeperBlockLabel = (index) => `GK Block ${index + 1}`;

function getTeamTimeline(blocks = [], goalkeeperRequirements) {
  let start = 0;
  return blocks.map((block, index) => {
    const minutes = Number(block.minutes);
    const label = block.label || `Block ${index + 1}`;
    const title = block.title || label;
    const row = {
      id: block.id, label, title, start,
      name: title === label ? label : `${label} · ${title}`,
      goalkeeperRequirement: goalkeeperRequirements?.get(block.id),
    };
    start += Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
    return row;
  });
}

export function getGoalkeeperPlanView({
  session = {},
  date = session.date || "",
  selectedBlockId = "",
  editable = false,
  goalkeeperRequirements,
  availableGoalkeepers,
  unconfirmedGoalkeepers,
} = {}) {
  const plan = normalizeGoalkeeperPlan(session.goalkeeperPlan);
  const teamTimeline = getTeamTimeline(session.blocks, goalkeeperRequirements);
  const handover = teamTimeline.find((row) => row.id === plan.joinBlockId);
  const totalMinutes = plan.blocks.reduce((sum, block) => sum + block.minutes, 0);
  return {
    plan,
    date,
    editable,
    handover,
    teamTimeline,
    availableGoalkeepers,
    unconfirmedGoalkeepers,
    totalMinutes,
    blockLimit: goalkeeperPlanLimits.blocks,
    staleLink: Boolean(plan.joinBlockId && !handover),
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
              <button type="submit" class="session-builder-action-button session-builder-action-button-save">Save</button>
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

export function renderGoalkeeperExerciseEditor(view) {
  const block = view.selectedBlock;
  if (!block) {
    const detail = view.editable
      ? "Use the plus button to add the first goalkeeper exercise."
      : "No goalkeeper exercises have been planned for this day.";
    return `
      <div class="session-builder-identity"><h2>Goalkeeper plan</h2></div>
      <p class="session-empty-state">${detail}</p>
    `;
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

function renderHandoverControl({ date, plan, editable, teamTimeline, handover, staleLink }) {
  if (!editable) {
    const name = handover?.name || (staleLink ? "Linked team block removed" : "No team block selected");
    return `<div class="session-gk-join-field"><span>Join at team block</span><strong>${escapeHtml(name)}</strong></div>`;
  }
  return `
    <label class="session-builder-field session-gk-join-field">
      <span>Join at team block</span>
      <select data-session-gk-join data-session-gk-date="${escapeHtml(date)}"${!teamTimeline.length && !staleLink ? " disabled" : ""}>
        <option value="">No team block selected</option>
        ${staleLink ? `<option value="${escapeHtml(plan.joinBlockId)}" selected disabled>Linked team block removed</option>` : ""}
        ${teamTimeline.map((row) => `
          <option value="${escapeHtml(row.id)}"${row.id === plan.joinBlockId ? " selected" : ""}>
            ${escapeHtml(row.name)}
          </option>
        `).join("")}
      </select>
    </label>
  `;
}

export function formatGoalkeeperHandoverTime(handover) {
  return handover ? formatMinutes(handover.start) : "—";
}

function renderTimingSummary({ handover, staleLink, teamTimeline, totalMinutes, editable }) {
  const remaining = handover ? handover.start - totalMinutes : 0;
  const headline = staleLink
    ? (editable ? "The linked team block was removed. Choose a new block." : "The linked team block was removed.")
    : !teamTimeline.length ? "No team exercises are planned for this day."
    : !handover ? (editable ? "Choose where the goalkeepers join the team." : "A team handover has not been set.")
    : remaining < 0 ? `GK plan runs ${formatMinutes(-remaining)} past the handover.`
    : remaining > 0 ? `${formatMinutes(remaining)} available before joining.`
    : "GK plan fits the time before joining.";
  return `
    <dl class="session-gk-timing-metrics">
      <div><dt>GK planned</dt><dd>${formatMinutes(totalMinutes)}</dd></div>
      <div><dt>Time before joining</dt><dd>${formatGoalkeeperHandoverTime(handover)}</dd></div>
    </dl>
    <p class="session-gk-timing-message${staleLink || remaining < 0 ? " is-warning" : ""}">${escapeHtml(headline)}</p>
  `;
}

function renderTeamTimeline(view) {
  if (!view.teamTimeline.length) return "";
  return `
    <section class="session-gk-team-timeline" aria-labelledby="sessionGoalkeeperTimelineTitle">
      <h3 id="sessionGoalkeeperTimelineTitle">Team timeline</h3>
      <ol>
        ${view.teamTimeline.map((row) => {
          const isHandover = row.id === view.handover?.id;
          const requirement = row.goalkeeperRequirement;
          const { availableGoalkeepers, unconfirmedGoalkeepers } = view;
          const hasShortfall = requirement && Number.isInteger(availableGoalkeepers) && requirement.count > availableGoalkeepers;
          const detail = requirement ? [
            `${requirement.count} requested`,
            Number.isInteger(availableGoalkeepers) ? `Planning limit ${availableGoalkeepers}` : "",
            unconfirmedGoalkeepers > 0
              ? `${unconfirmedGoalkeepers} medical ${unconfirmedGoalkeepers === 1 ? "status" : "statuses"} not set`
              : "",
          ].filter(Boolean).join(" · ") : "";
          return `
            <li data-session-gk-team-row="${escapeHtml(row.id)}"${isHandover ? ' aria-current="true"' : ""}>
              <span class="session-gk-team-offset">${formatMinutes(row.start)}</span>
              <div><strong>${escapeHtml(row.title)}</strong>${row.label === row.title ? "" : `<small>${escapeHtml(row.label)}</small>`}</div>
              <div class="session-gk-team-markers">
                ${requirement ? `<span class="session-gk-team-required${hasShortfall ? " is-over-available" : ""}" data-session-gk-team-required
                  title="${escapeHtml(detail)}">${requirement.count} GK</span>` : ""}
                <b data-session-gk-team-join-marker${isHandover ? "" : " hidden"}>Join</b>
              </div>
            </li>
          `;
        }).join("")}
      </ol>
    </section>
  `;
}

export function renderGoalkeeperTimingPanel(view) {
  return `
    <aside class="session-card session-tools-card session-gk-timing-card" aria-labelledby="sessionGoalkeeperTimingTitle">
      <h2 id="sessionGoalkeeperTimingTitle">Join the team</h2>
      ${renderHandoverControl(view)}
      <div data-session-gk-timing-summary data-session-gk-editable="${view.editable}" aria-live="polite" aria-atomic="true">
        ${renderTimingSummary(view)}
      </div>
      ${renderTeamTimeline(view)}
    </aside>
  `;
}

export function refreshGoalkeeperEditorOverview(workspace, session) {
  const summary = workspace?.querySelector("[data-session-gk-timing-summary]");
  if (!summary) return;
  const view = getGoalkeeperPlanView({ session, editable: summary.dataset.sessionGkEditable === "true" });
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
  for (const row of workspace.querySelectorAll("[data-session-gk-team-row]")) {
    const isHandover = row.dataset.sessionGkTeamRow === view.handover?.id;
    if (isHandover) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
    row.querySelector("[data-session-gk-team-join-marker]").hidden = !isHandover;
  }
}
