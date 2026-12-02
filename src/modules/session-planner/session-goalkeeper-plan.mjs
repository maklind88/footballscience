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
    if (!isRecord(block) || Object.keys(block).length !== 5 || !isBlockId(block.id) || ids.has(block.id) ||
        !textWithin(block.title, goalkeeperPlanLimits.title) ||
        !Number.isInteger(block.minutes) || block.minutes < 0 || block.minutes > goalkeeperPlanLimits.minutes ||
        !textWithin(block.setup, goalkeeperPlanLimits.text) || !textWithin(block.equipment, goalkeeperPlanLimits.text)) return false;
    ids.add(block.id);
    return true;
  });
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
    return { ...snapshot, date, ...(preservePlan ? { goalkeeperPlan: current.goalkeeperPlan } : {}) };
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
  return {
    ...stored,
    selectedDate: date,
    sessions: { ...stored?.sessions, [date]: { ...previous, goalkeeperPlan: plan } },
  };
}
