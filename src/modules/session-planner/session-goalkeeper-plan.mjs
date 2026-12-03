import { preserveOmittedTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";

export const goalkeeperPlanLimits = Object.freeze({ blocks: 40, title: 160, minutes: 180, text: 4000 });

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isBlockId = (value) => typeof value === "string" && /^[\w-]{1,100}$/.test(value);
const isTeamLink = (value) => typeof value === "string" && value.length <= 200;
const textWithin = (value, limit) => typeof value === "string" && value.length <= limit;
const boundedText = (value, limit) => typeof value === "string" ? value.slice(0, limit) : "";

export function normalizeGoalkeeperPlan(value) {
  const seen = new Set();
  const blocks = [];
  for (const block of Array.isArray(value?.blocks) ? value.blocks : []) {
    if (blocks.length >= goalkeeperPlanLimits.blocks) break;
    if (!isBlockId(block?.id) || seen.has(block.id)) continue;
    seen.add(block.id);
    const minutes = typeof block.minutes === "number" || typeof block.minutes === "string" ? Number(block.minutes) : 0;
    blocks.push({
      id: block.id,
      title: boundedText(block.title, goalkeeperPlanLimits.title),
      minutes: Number.isFinite(minutes) ? Math.min(goalkeeperPlanLimits.minutes, Math.max(0, Math.trunc(minutes))) : 0,
      ...(typeof block.objective === "string" ? { objective: boundedText(block.objective, goalkeeperPlanLimits.text) } : {}),
      setup: boundedText(block.setup, goalkeeperPlanLimits.text),
      equipment: boundedText(block.equipment, goalkeeperPlanLimits.text),
    });
  }
  return { blocks, joinBlockId: isTeamLink(value?.joinBlockId) ? value.joinBlockId : "" };
}

export function isValidGoalkeeperPlan(value) {
  if (!isRecord(value) || Object.keys(value).length !== 2 || !isTeamLink(value.joinBlockId) ||
      !Array.isArray(value.blocks) || value.blocks.length > goalkeeperPlanLimits.blocks) return false;
  const ids = new Set();
  return value.blocks.every((block) => {
    if (!isRecord(block)) return false;
    const hasObjective = Object.hasOwn(block, "objective");
    if (Object.keys(block).length !== (hasObjective ? 6 : 5) || !isBlockId(block.id) || ids.has(block.id) ||
        !textWithin(block.title, goalkeeperPlanLimits.title) ||
        (hasObjective && !textWithin(block.objective, goalkeeperPlanLimits.text)) ||
        !Number.isInteger(block.minutes) || block.minutes < 0 || block.minutes > goalkeeperPlanLimits.minutes ||
        !textWithin(block.setup, goalkeeperPlanLimits.text) || !textWithin(block.equipment, goalkeeperPlanLimits.text)) return false;
    ids.add(block.id);
    return true;
  });
}

// Older editors omit the field. An explicit empty string clears it.
export function preserveOmittedGoalkeeperObjectives(plan, previousPlan) {
  if (!Array.isArray(plan?.blocks) || !Array.isArray(previousPlan?.blocks)) return plan;
  const objectives = new Map(previousPlan.blocks
    .filter((block) => isBlockId(block?.id) && textWithin(block.objective, goalkeeperPlanLimits.text))
    .map((block) => [block.id, block.objective]));
  if (!objectives.size) return plan;

  let changed = false;
  const blocks = plan.blocks.map((block) => {
    if (!isRecord(block) || Object.hasOwn(block, "objective") || !objectives.has(block.id)) return block;
    changed = true;
    return { ...block, objective: objectives.get(block.id) };
  });
  return changed ? { ...plan, blocks } : plan;
}

function emptyTeamSession(date) {
  return { id: `session-${date}`, date, title: "", theme: "", blocks: [] };
}

export function isGoalkeeperOnlyDateShell(session, date) {
  return Boolean(session?.goalkeeperPlan && session.id === `session-${date}` && session.date === date &&
    session.title === "" && session.theme === "" && Array.isArray(session.blocks) && !session.blocks.length &&
    Object.keys(session).length === 6);
}

export function restoreSessionWithGoalkeeperPlan(current, snapshot, date, { undoGoalkeeperCreation = false } = {}) {
  if (snapshot) {
    const preservePlan = current?.goalkeeperPlan && !Object.hasOwn(snapshot, "goalkeeperPlan");
    const blocks = preserveOmittedTeamGoalkeeperRequirements(snapshot.blocks, current?.blocks);
    return {
      ...snapshot, date,
      ...(blocks === snapshot.blocks ? {} : { blocks }),
      ...(preservePlan ? { goalkeeperPlan: current.goalkeeperPlan } : {}),
    };
  }
  if (undoGoalkeeperCreation && current) return { ...current, goalkeeperPlan: normalizeGoalkeeperPlan() };
  return current?.goalkeeperPlan ? { ...emptyTeamSession(date), goalkeeperPlan: current.goalkeeperPlan } : null;
}

// A plan edit uses the accepted date shell, including raw Team blocks and any
// legacy fields the Team editor normalizes as part of its view.
export function projectGoalkeeperPlanWrite(stored, date, plan) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidGoalkeeperPlan(plan)) {
    throw new Error("Invalid goalkeeper plan.");
  }
  const previous = stored?.sessions?.[date] || emptyTeamSession(date);
  const goalkeeperPlan = preserveOmittedGoalkeeperObjectives(plan, previous.goalkeeperPlan);
  return {
    ...stored,
    selectedDate: date,
    sessions: { ...stored?.sessions, [date]: { ...previous, goalkeeperPlan } },
  };
}
