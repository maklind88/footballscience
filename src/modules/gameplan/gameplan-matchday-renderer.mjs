import { gameplanObservationStatusOptions, gameplanScenarioStatusOptions } from "../../../gameplan-state.js";

function renderFields(values, escapeHtml) {
  const setValues = values.filter(([, value]) => value);
  if (!setValues.length) return "";
  return `<dl class="gp-matchday-fields">${setValues.map(([label, value]) => `
    <div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
  ).join("")}</dl>`;
}

function renderSection(title, content) {
  return content ? `<section class="gp-matchday-section"><h2>${title}</h2>${content}</section>` : "";
}

function renderDetails(title, content) {
  return content ? `<details class="gp-matchday-section"><summary><h2>${title}</h2></summary>${content}</details>` : "";
}

function getStatusLabel(options, value) {
  return options.find((option) => option.value === value)?.label || "";
}

function renderHalftime(halftime, escapeHtml) {
  const message = halftime.keyMessage ? `<p class="gp-matchday-message">${escapeHtml(halftime.keyMessage)}</p>` : "";
  const fields = renderFields([["Adjustments", halftime.adjustments], ["Risks", halftime.risks]], escapeHtml);
  return renderSection("Halftime", message + fields);
}

function renderTriggers(items, escapeHtml, getUserName) {
  const triggers = items.filter((item) => item.trigger || item.staffAction || item.playerMessage ||
    (item.title && item.title !== "New scenario"));
  const markup = triggers.map((item) => `
    <li>
      <div class="gp-matchday-row-head">
        <h3>${escapeHtml(item.title && item.title !== "New scenario" ? item.title : "Decision trigger")}</h3>
        <small>${escapeHtml(getStatusLabel(gameplanScenarioStatusOptions, item.status))}</small>
      </div>
      ${renderFields([["If", item.trigger], ["Then", item.staffAction], ["Player message", item.playerMessage]], escapeHtml)}
      ${item.ownerUserId ? `<small>${escapeHtml(getUserName(item.ownerUserId))}</small>` : ""}
    </li>`).join("");
  return renderSection("Decision triggers", markup ? `<ul class="gp-matchday-list">${markup}</ul>` : "");
}

function renderChecklist(items, escapeHtml, getUserName) {
  const checklist = items.filter((item) => item.title);
  if (!checklist.length) return "";
  return `<section class="gp-matchday-section">
    <div class="gp-matchday-row-head">
      <h2>Matchday checklist</h2>
      <small>${checklist.filter((item) => item.done).length}/${checklist.length} complete</small>
    </div>
    <ul class="gp-matchday-list">${checklist.map((item) => {
      const meta = [item.stage, getUserName(item.ownerUserId), item.due].filter(Boolean).join(" · ");
      return `<li class="gp-matchday-row-head">
        <div><h3>${escapeHtml(item.title)}</h3>${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</div>
        <small class="${item.done ? "is-complete" : ""}">${item.done ? "Done" : "Open"}</small>
      </li>`;
    }).join("")}</ul>
  </section>`;
}

function renderObservations(items, escapeHtml, getUserName) {
  if (!items.length) return "";
  const markup = items.map((item) => {
    const meta = [item.minute && `Minute ${item.minute}`, item.phase, getUserName(item.ownerUserId)].filter(Boolean).join(" · ");
    return `<li>
      <div class="gp-matchday-row-head">
        ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}
        <small>${escapeHtml(getStatusLabel(gameplanObservationStatusOptions, item.status))}</small>
      </div>
      ${renderFields([["Observation", item.observation], ["Action / message", item.action]], escapeHtml)}
    </li>`;
  }).join("");
  return renderDetails("Observations", `<ul class="gp-matchday-list">${markup}</ul>`);
}

export function renderGameplanMatchdayBriefing(plan, { escapeHtml, getUserName }) {
  const live = plan.live || {};
  const review = plan.review || {};
  const halftime = renderHalftime(live.halftime || {}, escapeHtml);
  const triggers = renderTriggers((plan.scenarioCards || []).slice(0, 3), escapeHtml, getUserName);
  const checklist = renderChecklist(plan.checklist || [], escapeHtml, getUserName);
  const observations = renderObservations(live.observations || [], escapeHtml, getUserName);
  const afterAction = renderDetails("After action", renderFields([
    ["Outcome", review.outcome], ["Lessons", review.lessons], ["Training carryover", review.trainingCarryover],
  ], escapeHtml));
  if (!halftime && !triggers && !checklist && !observations && !afterAction) {
    return `<section class="gp-matchday-briefing" aria-label="Matchday briefing"><p class="gp-command-muted">Nothing planned for matchday yet.</p></section>`;
  }
  return `<section class="gp-matchday-briefing" aria-label="Matchday briefing">
    ${halftime || triggers ? `<div class="gp-matchday-priorities${halftime && triggers ? " has-two" : ""}">${halftime}${triggers}</div>` : ""}
    ${checklist}
    ${observations || afterAction ? `<div class="gp-matchday-follow-up">${observations}${afterAction}</div>` : ""}
  </section>`;
}
