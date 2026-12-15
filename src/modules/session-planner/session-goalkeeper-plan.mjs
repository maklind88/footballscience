import { preserveOmittedTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";
import { isValidGoalkeeperDiagram } from "./session-goalkeeper-pitch.mjs";

export const goalkeeperPlanLimits = Object.freeze({ blocks: 40, title: 160, minutes: 180, text: 4000 });

export const goalkeeperFocusFields = [
  { key: "phase", label: "Phase", choices: ["Defending the Goal", "Defending the Area", "Defending the Space"] },
  { key: "subPhase", label: "Sub-Phase", choices: [
    "Shot-stopping", "Reaction Saves", "Recoveries", "Passing Zone Entries",
    "1v1: Block/Spread/Smother", "Crossing", "Clearances",
  ] },
  { key: "possessionFocus", label: "In-Possession Focus", choices: ["Playing Around", "Playing Through", "Playing Over"] },
];
export const goalkeeperTextFields = ["principles", "postSessionNotes"];
const planFields = [...goalkeeperFocusFields.map(({ key }) => key), ...goalkeeperTextFields];
const planKeys = new Set(["blocks", "joinBlockId", ...planFields]);
const blockKeys = new Set(["id", "title", "minutes", "objective", "setup", "equipment", "diagram"]);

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
      ...(isValidGoalkeeperDiagram(block.diagram) ? { diagram: structuredClone(block.diagram) } : {}),
    });
  }
  const plan = { blocks, joinBlockId: isTeamLink(value?.joinBlockId) ? value.joinBlockId : "" };
  for (const { key, choices } of goalkeeperFocusFields) {
    if (value?.[key] === "" || choices.includes(value?.[key])) plan[key] = value[key];
  }
  for (const key of goalkeeperTextFields) {
    if (typeof value?.[key] === "string") plan[key] = boundedText(value[key], goalkeeperPlanLimits.text);
  }
  return plan;
}

export function isValidGoalkeeperPlan(value) {
  if (!isRecord(value) || Object.keys(value).some((key) => !planKeys.has(key)) || !isTeamLink(value.joinBlockId) ||
      goalkeeperFocusFields.some(({ key, choices }) => Object.hasOwn(value, key) && value[key] !== "" && !choices.includes(value[key])) ||
      goalkeeperTextFields.some((key) => Object.hasOwn(value, key) && !textWithin(value[key], goalkeeperPlanLimits.text)) ||
      !Array.isArray(value.blocks) || value.blocks.length > goalkeeperPlanLimits.blocks) return false;
  const ids = new Set();
  return value.blocks.every((block) => {
    if (!isRecord(block)) return false;
    const hasObjective = Object.hasOwn(block, "objective");
    if (Object.keys(block).some((key) => !blockKeys.has(key)) || !isBlockId(block.id) || ids.has(block.id) ||
        (Object.hasOwn(block, "diagram") && !isValidGoalkeeperDiagram(block.diagram)) ||
        !textWithin(block.title, goalkeeperPlanLimits.title) ||
        (hasObjective && !textWithin(block.objective, goalkeeperPlanLimits.text)) ||
        !Number.isInteger(block.minutes) || block.minutes < 0 || block.minutes > goalkeeperPlanLimits.minutes ||
        !textWithin(block.setup, goalkeeperPlanLimits.text) || !textWithin(block.equipment, goalkeeperPlanLimits.text)) return false;
    ids.add(block.id);
    return true;
  });
}

// Keep this entry point for legacy writes and the date journal. A blank value
// or an empty pitch is an explicit clear. An omitted field is an older editor.
export function preserveOmittedGoalkeeperObjectives(plan, previousPlan) {
  if (!Array.isArray(plan?.blocks) || !Array.isArray(previousPlan?.blocks)) return plan;
  const previous = normalizeGoalkeeperPlan(previousPlan);
  const saved = new Map(previous.blocks.map((block) => [block.id, block]));
  function preserve(target, source, fields) {
    if (!source) return target;
    const omitted = fields.filter((key) => !Object.hasOwn(target, key) && Object.hasOwn(source, key));
    if (!omitted.length) return target;
    return { ...target, ...Object.fromEntries(omitted.map((key) => [key, source[key]])) };
  }
  const next = preserve(plan, previous, planFields);
  const blocks = plan.blocks.map((block) => {
    if (!isRecord(block)) return block;
    return preserve(block, saved.get(block.id), ["objective", "diagram"]);
  });
  return blocks.some((block, index) => block !== plan.blocks[index]) ? { ...next, blocks } : next;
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
