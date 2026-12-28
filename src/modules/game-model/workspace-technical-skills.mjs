import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { gameModelPositions, gameModelSubPhases } from "./catalog.mjs";
import { goalkeeperPosition } from "./goalkeeper-actions.mjs";
import { skillCategories, skillQualities, skillVariations } from "./technical-skills.mjs";

const esc = (value) => escapeHtml(value ?? "");
const positionChoices = [...gameModelPositions, goalkeeperPosition];
const positionLabel = (id) => positionChoices.find((position) => position.id === id)?.label || id;
const phaseLabel = (item) => gameModelSubPhases.find(({ id }) => id === item.subPhaseId)?.label;
const categories = (skill) => skill.categories?.length ? skill.categories : [skill.category];
const labelList = (choices, ids) => choices.filter(({ id }) => ids?.includes(id)).map(({ title }) => title);
const enabled = (condition) => condition ? " checked" : "";
const groupName = (core) => core ? "Core Skills" : "Position Priorities";
const normalise = (value) => value.toLowerCase().replace(/[’']/g, "").replace(/[–-]/g, " ").trim();

export function matchesSkill(skill, filters) {
  const { query = "", positionId, category } = filters;
  if (category && !categories(skill).includes(category)) return false;
  if (positionId && !(skill.core && !skill.positionIds.length) && !skill.positionIds.some((id) =>
    positionId === "CMF" ? id.startsWith("CMF-") : id === positionId)) return false;
  if (!query) return true;
  const text = normalise([skill.title, ...skill.aliases, ...categories(skill), skill.definition,
    ...labelList(skillQualities, skill.qualityIds), ...labelList(skillVariations, skill.variationIds)].join(" "));
  return normalise(query).split(/\s+/).every((word) => text.includes(word));
}

function renderOptions(options, current) {
  return options.map(({ id, label }) =>
    `<option value="${esc(id)}"${id === current ? " selected" : ""}>${esc(label)}</option>`).join("");
}

function categoryOptions(value) {
  return renderOptions(skillCategories.map((id) => ({ id, label: id })), value);
}

function renderFilters({ query, positionId, category } = {}, picker = false) {
  const positions = positionChoices.flatMap((choice) =>
    choice.id === "CMF-6" ? [{ id: "CMF", label: "CMF (all roles)" }, choice] : [choice]);
  return `<div class="gm-skill-filters">
    <label>Search skills
      <input type="search" autocomplete="off" data-gm-skill-filter="query" value="${esc(query)}" placeholder="Skill, variation or quality">
    </label>
    <label>Category
      <select data-gm-skill-filter="category">
        <option value="">All categories</option>${categoryOptions(category)}
      </select>
    </label>
    <label>${picker ? "Position priority" : "Position"}
      <select data-gm-skill-filter="positionId"${picker ? "" : " data-gm-position-filter"}>
        <option value="">All positions</option>${renderOptions(positions, positionId)}
      </select>
    </label>
    <button type="button" class="gm-quiet" data-gm-clear-skills>Clear filters</button>
  </div>`;
}

function definition(label, value) {
  return value ? `<dt>${label}</dt><dd>${esc(value)}</dd>` : "";
}

export function renderSkillInfo(skill, full = false) {
  return `<dl>
    ${full ? definition("Category", categories(skill).join(", ")) : ""}
    ${full ? definition("Priorities", skill.core ? "All positions" : skill.positionIds.map(positionLabel).join(", ")) : ""}
    ${definition("Definition", skill.definition)}
    ${definition("Coaching points", skill.coachingPoints)}
    ${definition("What good looks like", skill.whatGoodLooksLike)}
    ${definition("Technical qualities", labelList(skillQualities, skill.qualityIds).join(", "))}
    ${definition("Variations", labelList(skillVariations, skill.variationIds).join(", "))}
    ${definition("Practice", skill.existingPractice)}
    ${full ? definition("Also known as", skill.aliases?.filter((name) => name !== skill.title).join(", ")) : ""}
  </dl>`;
}

function renderItemLink(item, note = "") {
  const text = `${esc(item.title)}${note ? ` <small>${esc(note)}</small>` : ""}`;
  return `<li>${item.kind && item.subPhaseId
    ? `<button type="button" data-gm-linked-item="${esc(item.id)}">${text}</button>`
    : `<span>${text} <small>GK session</small></span>`}</li>`;
}

function renderLinks(label, links) {
  return links.length ? `<details class="gm-skill-links">
    <summary>${label} (${links.length})</summary>
    <ul>${links.join("")}</ul>
  </details>` : "";
}

export function renderLibraryDetail(skill, model) {
  const { actions = [], principles = [] } = model.skillIndex.bySkill.get(skill.id) || {};
  return `<div>
    ${model.editable ? `<button type="button" class="gm-skill-edit" data-gm-edit-skill="${esc(skill.id)}" aria-label="Edit ${esc(skill.title)}">Edit skill</button>` : ""}
    ${renderSkillInfo(skill, true)}
    ${renderLinks("Player actions", actions.map((action) => {
      const conditional = model.skillIndex.byAction.get(action.id)?.conditional.some(({ id }) => id === skill.id);
      const note = [phaseLabel(action), action.positionIds?.map(positionLabel).join(", "), conditional ? "If needed" : ""];
      return renderItemLink(action, note.filter(Boolean).join(" / "));
    }))}
    ${renderLinks("MG Principles", principles.map((item) => renderItemLink(item, phaseLabel(item))))}
    ${!actions.length && !principles.length ? '<p class="gm-skill-note">No linked actions or MG Principles.</p>' : ""}
  </div>`;
}

function renderSkillGroup(skills, core, model) {
  if (!skills.length) return "";
  const title = groupName(core);
  const filters = model.skillFilters;
  const filtered = filters.query || filters.category || filters.positionId;
  const list = (entries) => `<ul class="gm-skill-list">${entries.map((skill) => `<li>
    <details class="gm-skill-detail" data-gm-skill="${esc(skill.id)}">
      <summary><span>${esc(skill.title)}</span></summary>
    </details>
  </li>`).join("")}</ul>`;
  return `<section class="gm-skill-group" aria-label="${title}">
    <h3>${title}<span>${skills.length}</span></h3>
    ${core ? list(skills) : `<div class="gm-skill-categories">${skillCategories.map((category) => {
      const group = skills.filter((s) => (filters.category || s.category) === category);
      return group.length ? `<details class="gm-skill-category"${filtered ? " open" : ""}>
        <summary>${esc(category)} <span>${group.length}</span></summary>
        ${list(group)}
      </details>` : "";
    }).join("")}</div>`}
  </section>`;
}

export function renderSkillGroups(model) {
  const visible = model.skillIndex.skills.filter((skill) => matchesSkill(skill, model.skillFilters));
  if (!visible.length) return '<p class="gm-empty" role="status">No matches. Try another name or clear the filters.</p>';
  return [true, false].map((core) => renderSkillGroup(visible.filter((skill) => skill.core === core), core, model)).join("");
}

export function renderTechnicalSkills(model, feedback, draftError) {
  return `<section class="gm-technical-skills" aria-label="Technical Skills">
    <div class="gm-skill-header"><h2 data-gm-heading tabindex="-1">Technical Skills</h2></div>
    ${feedback}
    ${model.draft ? renderSkillEditor(model, draftError) : `${renderFilters(model.skillFilters)}
      <div class="gm-skill-groups">${renderSkillGroups(model)}</div>`}
  </section>`;
}

function renderSkillLinks(skills = []) {
  return skills.map(({ id, title }) => `<li><button type="button" data-gm-linked-skill="${esc(id)}">${esc(title)}</button></li>`);
}

export function renderPrincipleSkills(item, index) {
  const entry = index.byPrinciple.get(item.id);
  if (!entry) return "";
  const linked = entry.actions.map((action) => index.byAction.get(action.id));
  const conditional = entry.skills.filter((skill) => linked.some((a) => a.conditional.includes(skill))
    && !linked.some((a) => a.direct.includes(skill)));
  return `<div class="gm-action-skills">
    ${renderLinks("Player actions", entry.actions.map((action) => renderItemLink(action)))}
    ${renderLinks("Technical Skills", renderSkillLinks(entry.skills.filter((skill) => !conditional.includes(skill))))}
    ${renderLinks("If needed", renderSkillLinks(conditional))}
    ${!entry.skills.length && !entry.note ? '<p class="gm-skill-note">No technical skill linked.</p>' : ""}
    ${entry.note ? `<p class="gm-skill-note">${esc(entry.note)}</p>` : ""}
  </div>`;
}

export function renderActionSkills(item, index) {
  const entry = index.byAction.get(item.id);
  if (!entry) return "";
  function list(label, skills) {
    return skills.length ? `<p>${label}</p><ul>${skills.map((skill) => `<li>
      <details class="gm-skill-detail">
        <summary>${esc(skill.title)}</summary>
        ${renderSkillInfo(skill)}
        <button type="button" class="gm-quiet" data-gm-linked-skill="${esc(skill.id)}">View in Technical Skills</button>
      </details></li>`).join("")}</ul>` : "";
  }
  const related = entry.principles.filter(({ id }) => id !== item.relatedPrincipleId);
  return `<div class="gm-action-skills">
    ${renderLinks("Suggested MG Principles", related.map((principle) => renderItemLink(principle, phaseLabel(principle))))}
    ${!entry.direct.length ? `<p class="gm-skill-note">${entry.tactical ? "<strong>Tactical action.</strong> " : ""}No direct technical skill linked.</p>` : ""}
    ${list("Technical Skills", entry.direct)}
    ${list("If needed", entry.conditional)}
    ${entry.note ? `<p class="gm-skill-note">${esc(entry.note)}</p>` : ""}
  </div>`;
}

export function renderTechnicalSkillFields(ids = [], index) {
  const selectedCount = index.skills.filter((s) => ids.includes(s.id)).length;
  return `<details class="gm-skill-picker">
    <summary><span>Technical skills (optional)</span> <span data-gm-selected-count>${selectedCount} selected</span></summary>
    ${renderFilters({}, true)}
    <div class="gm-skill-selection">
      <label><input type="checkbox" data-gm-selected-only> Selected only</label>
      <span role="status" data-gm-match-count>${index.skills.length} skills</span>
    </div>
    <div class="gm-skill-results">
      ${index.skills.map(({ id, title, category }) => `<label class="gm-skill-choice">
        <input type="checkbox" name="technicalSkillIds" value="${esc(id)}" aria-label="${esc(title)}"${enabled(ids.includes(id))}>
        <span>${esc(title)}<small>${esc(category)}</small></span>
      </label>`).join("")}
    </div>
  </details>`;
}

function renderChecklist(label, name, choices, values) {
  return `<fieldset class="gm-skill-fields">
    <legend>${label}</legend>
    <div>${choices.map(({ id, title, label }) => `<label>
      <input type="checkbox" name="${name}" value="${esc(id)}"${enabled(values.includes(id))}>
      <span>${esc(label || title)}</span>
    </label>`).join("")}</div>
  </fieldset>`;
}

function renderSkillEditor({ draft, saving, editable, conflict }, draftError) {
  const field = (name, label, max) => `<label class="gm-field">${label}
    <textarea name="${name}" maxlength="${max}" rows="3" required>${esc(draft[name])}</textarea></label>`;
  return `<form class="gm-editor gm-skill-editor" data-gm-editor aria-label="Edit skill" aria-busy="${saving}">
    <h3>Edit skill</h3>
    <fieldset${saving || !editable ? " disabled" : ""}>
      <label class="gm-field">Skill name
        <input name="title" value="${esc(draft.title)}" maxlength="120" required>
      </label>
      <label class="gm-field">Category
        <select name="category">${categoryOptions(draft.category)}</select>
      </label>
      <p class="gm-skill-note">The original name stays searchable after a rename.</p>
      ${field("definition", "Definition", 300)}
      ${field("coachingPoints", "Coaching points", 600)}
      ${field("whatGoodLooksLike", "What good looks like", 400)}
      ${draft.core ? '<p class="gm-skill-note">Core skill for every position.</p>' :
        renderChecklist("Position priorities", "positionIds", positionChoices, draft.positionIds)}
      ${renderChecklist("Technical qualities", "qualityIds", skillQualities, draft.qualityIds)}
      ${renderChecklist("Variations", "variationIds", skillVariations, draft.variationIds)}
    </fieldset>
    ${draftError}
    <div class="gm-editor-actions">
      <button type="button" data-gm-cancel${saving ? " disabled" : ""}>Cancel</button>
      <button type="submit" class="gm-primary"${saving || !editable || conflict ? " disabled" : ""}>${saving ? "Saving…" : "Save changes"}</button>
    </div>
  </form>`;
}
