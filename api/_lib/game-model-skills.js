const { databaseRequest, isScoped } = require("./game-model-catalog.js");

const resource = "game_model_skill_overrides";
const fields = "id,title,category,definition,coaching_points,success_criteria,position_ids,quality_ids,variation_ids,revision";

function teamQuery(scope) {
  return new URLSearchParams({
    select: fields,
    organization_id: `eq.${scope.organizationId}`,
    team_id: `eq.${scope.teamId}`,
  });
}

function skillFields(row) {
  return {
    id: row.id, title: row.title, category: row.category, definition: row.definition,
    coachingPoints: row.coaching_points, whatGoodLooksLike: row.success_criteria,
    positionIds: row.position_ids, qualityIds: row.quality_ids,
    variationIds: row.variation_ids, revision: row.revision,
  };
}

async function readGameModelSkillEdits(scope, options = {}) {
  if (!isScoped(scope, "read")) return { ok: false, status: 403, reason: "Active team membership required." };
  const query = teamQuery(scope);
  const skillEdits = [];
  query.set("order", "id.asc");
  query.set("limit", "200");
  while (true) {
    const result = await databaseRequest(query, options, resource);
    if (!result.ok) return result;
    skillEdits.push(...result.rows.map(skillFields));
    if (result.rows.length < 200) return { ok: true, skillEdits };
    query.set("id", `gt.${result.rows.at(-1).id}`);
  }
}

function validText(text, limit) {
  return typeof text === "string" && Boolean(text.trim()) && !text.includes("\0") && Array.from(text.trim()).length <= limit;
}

function validIds(ids, options) {
  return Array.isArray(ids) && ids.length <= options.length && ids.length === new Set(ids).size
    && ids.every((id) => options.some((option) => option.id === id));
}

function validSkill(skill, seed, positions, library) {
  return seed && Number.isInteger(skill.revision) && skill.revision >= 0 && skill.revision < 2147483647
    && validText(skill.title, 120) && validText(skill.definition, 300) && validText(skill.coachingPoints, 600)
    && validText(skill.whatGoodLooksLike, 400) && library.skillCategories.includes(skill.category)
    && validIds(skill.positionIds, positions) && (seed.core ? !skill.positionIds.length : skill.positionIds.length > 0)
    && validIds(skill.qualityIds, library.skillQualities) && validIds(skill.variationIds, library.skillVariations);
}

async function saveGameModelSkill(scope, skill, options = {}) {
  if (!isScoped(scope, "write") || !scope.canEdit) {
    return { ok: false, status: 403, reason: "You do not have permission to edit Game Model." };
  }
  const library = await import("../../src/modules/game-model/technical-skills.mjs");
  const { gameModelPositions } = await import("../../src/modules/game-model/catalog.mjs");
  const { mergeSkillEdits } = await import("../../src/modules/game-model/skill-index.mjs");
  const seed = library.gameModelTechnicalSkills.find((entry) => entry.id === skill?.id);
  if (!validSkill(skill, seed, [...gameModelPositions, { id: "GK" }], library)) {
    return { ok: false, status: 400, reason: "Check the skill name, category, coaching details and selections." };
  }
  const title = skill.title.trim().replace(/\s+/g, " ");
  const collision = library.gameModelTechnicalSkills.some((entry) => entry.id !== skill.id
    && [entry.title, ...entry.aliases].some((name) => name.toLowerCase() === title.toLowerCase()));
  if (collision && title !== seed.title) {
    return { ok: false, status: 400, reason: "This name belongs to another skill. Choose a different name." };
  }
  const inserting = skill.revision === 0;
  const query = inserting ? new URLSearchParams({ select: fields }) : teamQuery(scope);
  if (!inserting) {
    query.set("id", `eq.${seed.id}`);
    query.set("revision", `eq.${skill.revision}`);
  }
  const body = {
    ...(inserting ? { id: seed.id, organization_id: scope.organizationId, team_id: scope.teamId } : {}),
    title, category: skill.category, definition: skill.definition.trim(),
    coaching_points: skill.coachingPoints.trim(), success_criteria: skill.whatGoodLooksLike.trim(),
    position_ids: skill.positionIds, quality_ids: skill.qualityIds, variation_ids: skill.variationIds,
    revision: skill.revision + 1, updated_by: scope.actor.id, updated_at: new Date().toISOString(),
  };
  const result = await databaseRequest(query, { ...options, method: inserting ? "POST" : "PATCH", body }, resource);
  if (result.status === 409 || (result.ok && result.rows.length !== 1)) {
    return { ok: false, status: 409, reason: "The skill changed or its name is already used. Refresh and check the saved version." };
  }
  if (!result.ok) return result;
  const saved = skillFields(result.rows[0]);
  if (saved.id !== seed.id || saved.revision !== body.revision) {
    return { ok: false, status: 503, reason: "The saved skill could not be verified." };
  }
  return { ok: true, skill: mergeSkillEdits([saved]).find((entry) => entry.id === seed.id) };
}

module.exports = { readGameModelSkillEdits, saveGameModelSkill };
