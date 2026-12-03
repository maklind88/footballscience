import { getSessionPlannerMedicalBlockRule, isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";

export function isValidTeamGoalkeeperRequirement(value) {
  return value === null || Boolean(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === 2 && Object.hasOwn(value, "count") && Object.hasOwn(value, "inherit") &&
    Number.isSafeInteger(value.count) && value.count >= 0 && typeof value.inherit === "boolean");
}

export function normalizeTeamGoalkeeperRequirement(value) {
  if (!isValidTeamGoalkeeperRequirement(value)) return undefined;
  return value === null ? null : { count: value.count, inherit: value.inherit };
}

export function getTeamGoalkeeperAvailability(blocks, goalkeepers) {
  const availability = new Map();
  const unconfirmed = goalkeepers.filter(({ record }) => !record).length;
  let blockNumber = 0;
  for (const block of blocks) {
    if (!block?.id || isSessionPlannerWarmUpBlock(block)) continue;
    blockNumber += 1;
    const { min } = getSessionPlannerMedicalBlockRule(block, blockNumber);
    const available = goalkeepers.filter(({ record, participation }) => record && participation >= min).length;
    availability.set(block.id, { available, unconfirmed });
  }
  return availability;
}

export function getTeamGoalkeeperRequirements(blocks = [], availability) {
  const requirements = new Map();
  let defaultCount;
  for (const block of blocks) {
    if (!block?.id || isSessionPlannerWarmUpBlock(block)) continue;
    const requirement = normalizeTeamGoalkeeperRequirement(block.goalkeeperRequirement);
    if (requirement) {
      requirements.set(block.id, { count: requirement.count, inherited: false });
      if (requirement.inherit && requirement.count > 0) defaultCount = requirement.count;
    } else if (defaultCount !== undefined) {
      const cap = availability?.get(block.id)?.available ?? defaultCount;
      requirements.set(block.id, { count: Math.min(defaultCount, cap), inherited: true });
    }
  }
  return requirements;
}

export function updateTeamGoalkeeperRequirement(blocks, blockId, delta, availability) {
  const availableCount = availability?.get(blockId)?.available;
  if ((delta !== 1 && delta !== -1) || !Number.isSafeInteger(availableCount) || availableCount < 0) return undefined;
  const current = getTeamGoalkeeperRequirements(blocks, availability).get(blockId)?.count ?? 0;
  if ((delta === 1 && current >= availableCount) || (delta === -1 && current === 0)) return undefined;
  const count = current + delta;
  return { count, inherit: delta === 1 && count === availableCount };
}

export function preserveOmittedTeamGoalkeeperRequirements(blocks, baselineBlocks) {
  if (!Array.isArray(blocks) || !Array.isArray(baselineBlocks)) return blocks;
  const saved = new Map();
  for (const block of baselineBlocks) {
    const requirement = normalizeTeamGoalkeeperRequirement(block?.goalkeeperRequirement);
    if (requirement !== undefined) saved.set(block.id, requirement);
  }
  let changed = false;
  const projected = blocks.map((block) => {
    if (!block || Object.hasOwn(block, "goalkeeperRequirement") || !saved.has(block.id)) return block;
    changed = true;
    return { ...block, goalkeeperRequirement: saved.get(block.id) };
  });
  return changed ? projected : blocks;
}
