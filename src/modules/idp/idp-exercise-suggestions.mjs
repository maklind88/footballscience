import { matchesSkill } from "../game-model/workspace-technical-skills.mjs";
import { buildSkillIndex } from "../game-model/skill-index.mjs";
import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { renderFocusSelect } from "./idp-focus-controls.mjs";
import { idpTrainingExercises } from "./idp-training-exercises.mjs";
import { playerExercises } from "./idp-exercise-library.mjs";
import { exercisePositions } from "./idp-exercise-positions.mjs";
import { exerciseBoardState } from "./idp-exercise-diagram.mjs";
import { measuredCard } from "./training/measured-practice.mjs";
import { practiceNote, originalPracticeNote } from "./idp-practice-notes.mjs";
import { buildIdpPlayerBoardBlock } from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";

// Use the same team links as scheduled training. A saved action is a snapshot,
// so it cannot by itself confirm a current skill link.
function focusSuggestions(focus, positions, catalog, library, byId) {
  const result = new Map();
  if (!focus) return result;
  const saved = focus.gameModelAction;
  if (saved) {
    if (!positions.includes(saved.positionId)) return result;
    const action = catalog?.items?.find(a => !a.archived && a.kind === "individual-action"
      && a.id === saved.actionId && a.positionIds?.includes(saved.positionId));
    if (!action) return result;
    const technicalSkillIds = focus.technicalSkillId ? action.technicalSkillIds
      : buildSkillIndex(catalog.items).byAction.get(action.id)?.direct.map(s => s.id);
    focus = { ...focus, gameModelAction: { ...saved, technicalSkillIds } };
  }
  // Prefer the first compatible role. Keep both variants, once, for a shared skill.
  const roles = saved ? [saved.positionId] : positions.length ? positions : [""];
  for (const position of roles) {
    const choices = new Map();
    for (const card of idpTrainingExercises({ position, library, focus })) {
      const skill = byId.get(card.skillId);
      if (!skill || result.has(skill.id) || !matchesSkill(skill, { positionId: position })) continue;
      if (!choices.has(skill.id)) choices.set(skill.id, []);
      choices.get(skill.id).push(card);
    }
    for (const [id, cards] of choices) result.set(id, cards);
  }
  return result;
}

function exerciseDraft(card, focusId) {
  const note = practiceNote(card);
  return {
    title: card.title, focusId,
    objective: note.length <= 1200 ? note : originalPracticeNote(card),
    coachingCue: card.cue, successCriteria: [card.measure, card.outcome],
    boardState: { ...exerciseBoardState(card.diagram, card.goalType, card.goalRotation), trainingArea: card.trainingArea },
  };
}

const searchKey = text => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function showSkillList(body, skills, recommended, choose, titles) {
  body.innerHTML = `<label class="idp-skill-search"><span>What should the player work on?</span>
    <input type="search" aria-label="Search technical skills" placeholder="Search skills, e.g. first touch or 1v1" autocomplete="off">
    </label><div class="idp-skill-list"></div>`;
  const input = body.querySelector("input");
  const list = body.querySelector(".idp-skill-list");
  const rows = skills.map(skill => ({
    skill, keywords: searchKey([skill.title, skill.category, titles.get(skill.id), ...(skill.aliases || [])].join(" ")),
  }));
  function filter() {
    const terms = searchKey(input.value).split(" ");
    const groups = new Map();
    for (const { skill, keywords } of rows) {
      if (!terms.every(term => keywords.includes(term))) continue;
      const group = recommended.has(skill.id) ? "From this focus" : skill.category;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(skill);
    }
    const entries = [...groups].sort(([a], [b]) => Number(b === "From this focus") - Number(a === "From this focus"));
    list.innerHTML = entries.map(([group, items]) => `<h3>${esc(group)}</h3>
      ${items.map(skill => `<button type="button" data-skill="${esc(skill.id)}">${esc(skill.title)}<span aria-hidden="true">›</span></button>`).join("")}`
    ).join("") || '<p role="status">No matching skills. Try a different search.</p>';
    list.scrollTop = 0;
  }
  input.addEventListener("input", filter);
  list.addEventListener("click", event => {
    const id = event.target.closest("[data-skill]")?.dataset.skill;
    if (id) choose(id);
  });
  filter();
  input.focus({ preventScroll: true });
}

function showPreview(body, cards, skill, focusId, profile, change, onDraft) {
  body.innerHTML = `<div class="idp-start-skill"><strong>${esc(skill.title)}</strong>
    <button type="button" data-change>Change skill</button></div>
    <div class="idp-start-variants" role="group" aria-label="Exercise variation">
      ${cards.map((card,i) => `<button type="button" data-variant="${i}">${card.variant === "lighter" ? "Less pressure" : "Standard"} · ${card.minutes} min</button>`).join("")}
    </div><div class="idp-start-preview" aria-live="polite"></div>`;
  const preview = body.querySelector(".idp-start-preview");
  const buttons = [...body.querySelectorAll("[data-variant]")];
  function select(index) {
    const card = measuredCard(cards[index]);
    const draft = exerciseDraft(card, focusId);
    const block = buildIdpPlayerBoardBlock({ profile }, { intervention: draft });
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(index === i)));
    preview.innerHTML = `<div class="idp-start-diagram" role="img" aria-label="${esc(card.title)}">
        ${renderIdpPlayerBoardExerciseVisual(block, {}, { large: true })}
      </div>
      <div class="idp-start-practice">
        <h3>${esc(card.title)}</h3>
        <small>${esc([card.area, card.players].filter(Boolean).join(" · "))}</small>
        <p>${esc(card.setup)}</p>
        <ul>${card.cues.map(cue => `<li>${esc(cue)}</li>`).join("")}</ul>
        <details><summary>Practice details</summary>
          <p>${esc(card.equipment)}</p><p>${esc(card.timing)}</p><p>${esc(card.measure)}</p>
          <small>${esc([card.sourceTitle, card.sourceNote].filter(Boolean).join(" · "))}</small>
        </details>
      </div>`;
    onDraft(draft);
  }
  body.querySelector("[data-change]").addEventListener("click", change);
  buttons.forEach((button, index) => button.addEventListener("click", () => select(index)));
  select(0);
  body.querySelector("button").focus({ preventScroll: true });
}

export function showSuggestions(content, { profile, positions = exercisePositions(profile).positions, focuses, preferred, catalog, library: records, accept, back }) {
  const { library, skills, titles, roleBySkill } = playerExercises(records, positions, catalog);
  const byId = new Map(skills.map(skill => [skill.id, skill]));
  let draft;
  let matches;
  let focusId = preferred?.id || "";
  content.innerHTML = `<div class="idp-action-form">
    <div class="idp-form-dialog-body">
      ${focuses.length ? renderFocusSelect({ focuses }, focusId, { attribute: "data-start-focus" }) : ""}
      <div class="idp-start-body"></div>
    </div>
    <footer class="idp-form-dialog-footer">
      <button type="button" data-back>‹ Back</button>
      <div class="idp-form-dialog-actions"><button type="button" data-use hidden>Use suggestion</button></div>
    </footer></div>`;
  const body = content.querySelector(".idp-start-body");
  const use = content.querySelector("[data-use]");
  const focus = content.querySelector("[data-start-focus]");
  function choose(id) {
    if (!byId.has(id)) return list();
    const cards = matches.get(id) || idpTrainingExercises({ skillId: id, library, position: roleBySkill.get(id) });
    if (!cards.length) return list();
    showPreview(body, cards, byId.get(id), focusId, profile, list, value => { draft = value; });
    use.hidden = false;
    body.parentElement.scrollTop = 0;
  }
  function list() {
    draft = null;
    use.hidden = true;
    showSkillList(body, skills, matches, choose, titles);
    body.parentElement.scrollTop = 0;
  }
  function updateFocus() {
    focusId = focus?.value || "";
    matches = focusSuggestions(focuses.find(f => f.id === focusId), positions, catalog, library, byId);
    if (matches.size) choose(matches.keys().next().value);
    else list();
  }
  focus?.addEventListener("change", updateFocus);
  content.querySelector("[data-back]").addEventListener("click", back);
  use.addEventListener("click", () => { if (draft) accept(draft); });
  updateFocus();
}
