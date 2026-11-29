import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { gameModelPositions, gameModelTechnicalSkills } from "./catalog.mjs";

const groupName = (core) => core ? "Core Skills" : "Position Priorities";

function renderSkillGroup(core, positionId) {
  const title = groupName(core);
  const skills = gameModelTechnicalSkills.filter((skill) => skill.core === core
    && (!positionId || (core && !skill.positionIds.length) || skill.positionIds.includes(positionId)));
  return `<section class="gm-skill-group" aria-label="${title}">
    <h3>${title}</h3>
    ${skills.length ? `<ul class="gm-skill-list">${skills.map((skill) => {
      const positions = gameModelPositions.filter((position) => skill.positionIds.includes(position.id));
      return `<li>
        ${renderSkillDetail(skill, positions)}
      </li>`;
    }).join("")}</ul>` : '<p class="gm-empty">No technical skills for this position.</p>'}
  </section>`;
}

function renderSkillDetail(skill, positions = []) {
  return `<details class="gm-skill-detail">
    <summary>${escapeHtml(skill.title)}${positions.length ? ` <span class="gm-skill-positions">${positions.map(({ label }) => escapeHtml(label)).join(", ")}</span>` : ""}</summary>
    <dl>
      <dt>Coaching points</dt><dd>${escapeHtml(skill.coachingPoints)}</dd>
      <dt>What good looks like</dt><dd>${escapeHtml(skill.whatGoodLooksLike)}</dd>
      ${skill.existingPractice ? `<dt>Practice</dt><dd>${escapeHtml(skill.existingPractice)}</dd>` : ""}
    </dl>
  </details>`;
}

export function renderTechnicalSkills(positionId, positionFilter) {
  return `<section class="gm-technical-skills" aria-label="Technical Skills">
    <div class="gm-skill-header">
      <h2 data-gm-heading tabindex="-1">Technical Skills</h2>
      ${positionFilter}
    </div>
    <div class="gm-skill-groups">
      ${renderSkillGroup(true, positionId)}
      ${renderSkillGroup(false, positionId)}
    </div>
  </section>`;
}

export function renderActionSkills(ids = []) {
  const skills = gameModelTechnicalSkills.filter((skill) => ids.includes(skill.id));
  return skills.length ? `<div class="gm-action-skills">
    <p>Technical Skills</p>
    <ul>${skills.map((skill) => `<li>${renderSkillDetail(skill)}</li>`).join("")}</ul>
  </div>` : "";
}

export function renderTechnicalSkillFields(ids = []) {
  return `<details class="gm-skill-picker">
    <summary>Technical skills (optional)</summary>
    ${[true, false].map((core) => `<fieldset class="gm-skill-fields">
      <legend>${groupName(core)}</legend>
      <div>${gameModelTechnicalSkills.filter((skill) => skill.core === core).map(({ id, title }) => `<label>
        <input type="checkbox" name="technicalSkillIds" value="${escapeHtml(id)}"${ids.includes(id) ? " checked" : ""}>
        <span>${escapeHtml(title)}</span>
      </label>`).join("")}</div>
    </fieldset>`).join("")}
  </details>`;
}
