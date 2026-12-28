import { goalkeeperActions } from "./goalkeeper-actions.mjs";
import { actionSkillMap, principleSkillMap } from "./skill-mapping.mjs";
import { gameModelTechnicalSkills } from "./technical-skills.mjs";

function unique(values) {
  return [...new Set(values)];
}

export function recommendedSkillIds(actionId, saved = []) {
  const mapping = actionSkillMap[actionId];
  return mapping ? unique([...saved, ...mapping.direct, ...mapping.conditional]) : saved;
}

// Original names stay searchable after a team renames a skill. Only the editable
// fields in the server projection can vary by team. Never mutate shared seeds.
export function mergeSkillEdits(edits = []) {
  const records = new Map(edits.map((row) => [row.id, row]));
  return gameModelTechnicalSkills.map((seed) => {
    const edit = records.get(seed.id);
    if (!edit) return { ...seed, revision: 0 };
    const aliases = unique([seed.title, ...seed.aliases]).filter((title) => title !== edit.title);
    const categories = unique([edit.category, ...(seed.categories || []).filter((name) => name !== seed.category)]);
    return { ...seed, ...edit, aliases, categories };
  });
}

function addSkillToPrinciple(skill, principle, bySkill, byPrinciple) {
  const target = byPrinciple.get(principle.id);
  if (target.skills.includes(skill)) return;
  target.skills.push(skill);
  bySkill.get(skill.id).principles.push(principle);
}

// Read model for staff, training and development. Only the action stores its
// skill choices. Rebuild both directions from the active team's current items.
export function buildSkillIndex(items, technicalSkills = gameModelTechnicalSkills) {
  const skills = technicalSkills;
  const skillById = new Map(skills.map((skill) => [skill.id, skill]));
  const bySkill = new Map(skills.map((skill) => [skill.id, { actions: [], principles: [] }]));
  const byAction = new Map();
  const byPrinciple = new Map();
  const active = items.filter((item) => !item.archived);
  const principles = active.filter((item) => item.kind === "mini-game-principle");
  const mgById = new Map(principles.map((item) => [item.id, item]));
  for (const principle of principles) {
    const extra = principleSkillMap[principle.id];
    byPrinciple.set(principle.id, { actions: [], skills: [], note: extra?.note || "" });
    for (const id of extra?.skillIds || []) {
      const skill = skillById.get(id);
      if (skill) addSkillToPrinciple(skill, principle, bySkill, byPrinciple);
    }
  }
  // GK cues remain session-only. Do not add them to the outfield IDP picker.
  const gk = goalkeeperActions.map((action) => ({
    ...action, kind: "goalkeeper-action", positionIds: ["GK"], technicalSkillIds: recommendedSkillIds(action.id),
  }));
  const outfield = active.filter((item) => item.kind === "individual-action");
  for (const action of [...outfield, ...gk]) {
    const mapping = actionSkillMap[action.id];
    const links = unique([action.relatedPrincipleId, ...(mapping?.principleIds || [])])
      .map((id) => mgById.get(id))
      .filter((mg) => mg && (action.kind === "goalkeeper-action" || mg.subPhaseId === action.subPhaseId));
    const match = {
      direct: [], conditional: [], principles: links, note: mapping?.note || "",
      tactical: Boolean(mapping && !mapping.direct.length && !mapping.conditional.length && !action.technicalSkillIds?.length),
    };
    byAction.set(action.id, match);
    for (const mg of links) byPrinciple.get(mg.id).actions.push(action);
    // An explicitly empty selection always supersedes the original mapping.
    for (const id of unique(action.technicalSkillIds || [])) {
      const skill = skillById.get(id);
      if (!skill) continue;
      const group = mapping?.conditional.includes(id) ? match.conditional : match.direct;
      group.push(skill);
      bySkill.get(id).actions.push(action);
      for (const mg of links) addSkillToPrinciple(skill, mg, bySkill, byPrinciple);
    }
  }
  return { skills, bySkill, byAction, byPrinciple };
}
