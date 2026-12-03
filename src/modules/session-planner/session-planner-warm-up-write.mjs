import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";

export const newWarmUpTitle = "New Warm Up";
export const unsetWarmUpMinutes = 0;
export const warmUpTemplateDetailFields = Object.freeze(["phase", "subPhase", "objective", "why", "organization", "principles"]);
export const warmUpTemplateFields = Object.freeze(["title", "minutes", "focus", "material", ...warmUpTemplateDetailFields]);
export const warmUpEditableFields = Object.freeze([...warmUpTemplateFields, "postSessionNotes"]);

export function warmUpFieldValue(field, rawValue) {
  if (field === "minutes") {
    const minutes = Number(rawValue);
    return Number.isInteger(minutes) && minutes >= 0 && minutes <= 180 ? minutes : undefined;
  }
  if (!warmUpEditableFields.includes(field)) return undefined;
  const value = String(rawValue ?? "");
  if (value.length > (field === "title" ? 160 : 4000)) return undefined;
  return field === "title" ? value.trim() || newWarmUpTitle : value;
}

function updateWarmUp(before, after, fields) {
  const next = { ...before };
  const stamps = { ...before.fieldUpdatedAt };
  for (const field of fields) {
    const value = warmUpFieldValue(field, after[field]);
    if (value === undefined) throw new Error("Invalid Warm Up field.");
    next[field] = value;
    if (after.fieldUpdatedAt?.[field]) stamps[field] = after.fieldUpdatedAt[field];
  }
  if (Object.keys(stamps).length) next.fieldUpdatedAt = stamps;
  if (fields.length && after.updatedAt) next.updatedAt = after.updatedAt;
  return next;
}

// Restrict the draft to the requested Warm Up edit over the unnormalized cache.
export function projectWarmUpWrite(stored = {}, state, { blockId, fields = [] }) {
  const date = state.selectedDate;
  const previous = stored.sessions?.[date];
  const source = state.sessions?.[date];
  const previousBlocks = previous?.blocks || [];
  const previousBlock = previousBlocks.find((block) => block.id === blockId);
  const nextBlock = source?.blocks.find((block) => block.id === blockId);
  if (!source || (!previousBlock && !nextBlock) ||
      (previousBlock && !isSessionPlannerWarmUpBlock(previousBlock)) ||
      (nextBlock && !isSessionPlannerWarmUpBlock(nextBlock))) {
    throw new Error("No Warm Up change available.");
  }

  let blocks;
  let tombstones = stored.blockDeletionTombstones;
  if (previousBlock && nextBlock) {
    const updated = updateWarmUp(previousBlock, nextBlock, fields);
    blocks = [updated, ...previousBlocks.filter((block) => block.id !== blockId)];
  } else if (nextBlock) {
    const base = { id: blockId, label: "Warm Up", ...(nextBlock.createdAt ? { createdAt: nextBlock.createdAt } : {}) };
    const created = updateWarmUp(base, nextBlock, warmUpEditableFields);
    blocks = [created, ...previousBlocks];
  } else {
    const timestamp = state.blockDeletionTombstones?.[date]?.[blockId];
    if (!timestamp) throw new Error("Warm Up deletion must keep its timestamp.");
    tombstones = { ...tombstones, [date]: { ...tombstones?.[date], [blockId]: timestamp } };
    blocks = previousBlocks.filter((block) => block.id !== blockId);
  }

  const session = previous || { id: `session-${date}`, date, title: "", theme: "" };
  return {
    ...stored,
    selectedDate: date,
    sessions: { ...stored.sessions, [date]: { ...session, selectedBlockId: source.selectedBlockId, blocks } },
    ...(tombstones ? { blockDeletionTombstones: tombstones } : {}),
  };
}
