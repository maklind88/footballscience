const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");

const requiredWarmUpFields = ["title", "focus", "material", "minutes"];
const warmUpTemplateFields = new Set([
  ...requiredWarmUpFields, "phase", "subPhase", "objective", "why", "organization", "principles",
]);
const warmUpFields = new Set([...warmUpTemplateFields, "postSessionNotes"]);
const sessionFields = new Set(["id", "date", "title", "theme", "blocks", "selectedBlockId"]);
const templateFields = new Set(["id", "exerciseKind", ...warmUpTemplateFields, "createdAt", "createdBy", "updatedAt", "updatedBy"]);
const blockDefaults = {
  time: "", intensity: 2, pitchSize: "", libraryExerciseId: "",
  diagram: "empty", tacticalPitchMode: "full", tacticalFrames: [], tacticalActiveFrameId: "",
  playerBoardLayoutMode: "auto", visualImage: "", playerBoardPositions: {}, playerBoardColors: {},
  playerBoardCustomPeople: [], tacticalElements: [],
};
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const timestamp = (value) => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const denial = () => ({ ok: false, status: 403, reason: "Performance can save only Warm Up for its own team." });
const unavailable = () => ({ ok: false, status: 503, reason: "Warm Up access could not be verified. Local changes were retained." });

async function authorizePerformanceWarmUp(actor, canViewSessions, {
  readIdentity = resolvePlatformActorScope,
  resolveTeam = resolvePerformanceTeam,
} = {}) {
  if (actor?.role !== "performance" || !actor.id || !canViewSessions) return denial();
  try {
    const identity = await readIdentity(actor);
    if (!identity?.ok) return identity?.status >= 500 ? unavailable() : denial();
    if (identity.actor?.id !== actor.id || identity.actor.status !== "active" ||
        (identity.actor.profile && identity.actor.profile.status !== "active")) return denial();
    const owner = await resolveTeam(identity, "write");
    if (!owner?.canEdit || !owner.teamId || !owner.organizationId) return denial();
    const member = identity.scope?.memberships?.find((membership) =>
      membership.status === "active" && timestamp(membership.acceptedAt) && membership.scope === "team" &&
      membership.role === "performance" && membership.teamId === owner.teamId &&
      membership.organizationId === owner.organizationId);
    return member ? { ok: true } : denial();
  } catch {
    return unavailable();
  }
}

function validWarmUpValue(field, value) {
  if (field === "minutes") return Number.isInteger(value) && value >= 0 && value <= 180;
  if (typeof value !== "string") return false;
  return field === "title" ? value.length <= 160 && Boolean(value.trim()) : value.length <= 4000;
}

function isWarmUp(block, date) {
  const label = typeof block.label === "string" ? block.label.trim() : "";
  const id = typeof block.id === "string" ? block.id.trim() : "";
  if (/^Block[\s_-]*\d+\b/i.test(label)) return false;
  if (/^warm[\s_-]*up$/i.test(label) || /^warm[\s_-]*up$/i.test(id)) return true;
  const prefix = `session-${date}-warm-up-`;
  return id.startsWith(prefix) && /^[1-9]\d*$/.test(id.slice(prefix.length));
}

function parseEnvelope(envelope, date) {
  if (!record(envelope) || Object.keys(envelope).length !== 2 || !record(envelope.tombstones) ||
      !Object.hasOwn(envelope, "session")) return null;
  if (envelope.session === null) return { session: null, warmUp: null, regular: [], tombstones: envelope.tombstones };
  const { session, tombstones } = envelope;
  if (!record(session) || session.date !== date || !Array.isArray(session.blocks) ||
      session.blocks.some((block) => !record(block) || typeof block.id !== "string" || !block.id) ||
      new Set(session.blocks.map((block) => block.id)).size !== session.blocks.length) return null;
  const warmUps = session.blocks.filter((block) => isWarmUp(block, date));
  if (warmUps.length > 1) return null;
  return {
    session, warmUp: warmUps[0] || null,
    regular: session.blocks.filter((block) => block !== warmUps[0]), tombstones,
  };
}

function validFieldStamps(before, after, same) {
  if (same(before, after)) return true;
  if (!record(after)) return false;
  const previous = record(before) ? before : {};
  return [...new Set([...Object.keys(previous), ...Object.keys(after)])].every((key) =>
    same(previous[key], after[key]) || (warmUpFields.has(key) && timestamp(after[key])));
}

function warmUpCreationId(date, tombstones) {
  const prefix = `session-${date}-warm-up-`;
  let generation = 1;
  while (Object.hasOwn(tombstones, `${prefix}${generation}`)) generation += 1;
  return `${prefix}${generation}`;
}

function validNewWarmUp(block, date, tombstones, same) {
  if (block.id !== warmUpCreationId(date, tombstones) || block.label !== "Warm Up" ||
      !requiredWarmUpFields.every((field) => validWarmUpValue(field, block[field]))) return false;
  return Object.entries(block).every(([field, value]) => {
    if (field === "id" || field === "label") return true;
    if (warmUpFields.has(field)) return validWarmUpValue(field, value);
    if (field === "createdAt") return timestamp(value);
    if (field === "updatedAt") return value === "" || timestamp(value);
    if (field === "fieldUpdatedAt") return validFieldStamps({}, value, same);
    return Object.hasOwn(blockDefaults, field) && same(blockDefaults[field], value);
  });
}

function validWarmUpEdit(before, after, same) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].every((key) => {
    if (same(before[key], after[key])) return true;
    if (warmUpFields.has(key)) return validWarmUpValue(key, after[key]);
    if (key === "updatedAt") return timestamp(after[key]);
    if (key === "fieldUpdatedAt") return validFieldStamps(before[key], after[key], same);
    return false;
  });
}

function validSessionShell(before, after, date, same) {
  const { blocks, ...shell } = after;
  if (before) {
    const { blocks: beforeBlocks, ...previous } = before;
    return same(previous, shell);
  }
  return Object.keys(after).every((key) => sessionFields.has(key)) &&
    shell.id === `session-${date}` && shell.date === date &&
    shell.title === "" &&
    (shell.theme === undefined || shell.theme === "");
}

function validateWarmUpTransition(beforeValue, afterValue, date, same, allowNoop = false) {
  const before = parseEnvelope(beforeValue, date);
  const after = parseEnvelope(afterValue, date);
  if (!before || !after?.session || !validSessionShell(before.session, after.session, date, same) ||
      !same(before.regular, after.regular) || (after.warmUp && after.session.blocks[0] !== after.warmUp)) return null;
  if (allowNoop && same(beforeValue, afterValue)) return { action: "noop" };
  if (!before.warmUp && after.warmUp &&
      same(before.tombstones, after.tombstones) && validNewWarmUp(after.warmUp, date, before.tombstones, same)) {
    return { action: "add", id: after.warmUp.id };
  }
  if (before.warmUp && after.warmUp?.id === before.warmUp.id &&
      same(before.tombstones, after.tombstones) && validWarmUpEdit(before.warmUp, after.warmUp, same) &&
      [...warmUpFields].some((key) => !same(before.warmUp[key], after.warmUp[key]))) {
    return { action: "edit", id: before.warmUp.id };
  }
  if (before.warmUp && !after.warmUp) {
    const id = before.warmUp.id;
    const { [id]: deletedAt, ...remaining } = after.tombstones;
    if (!Object.hasOwn(before.tombstones, id) && timestamp(deletedAt) && same(before.tombstones, remaining)) {
      return { action: "delete", id };
    }
  }
  return null;
}

function matchesAuthoritativeWarmUp(currentValue, operation, date) {
  const current = parseEnvelope(currentValue, date);
  if (!current) return false;
  if (operation.action === "add") {
    return (current.warmUp?.id === operation.id || !current.warmUp) &&
      operation.id === warmUpCreationId(date, current.tombstones);
  }
  if (operation.action === "delete" && !current.warmUp) {
    return Object.hasOwn(current.tombstones, operation.id);
  }
  return current.warmUp?.id === operation.id;
}

function validateWarmUpTemplateAdd(change, actorId) {
  if (typeof actorId !== "string" || !actorId || !record(change) || change.schema !== 1 || !/^[\w-]{1,180}$/.test(change.id || "") ||
      Object.keys(change).length !== 4 || !Array.isArray(change.records) || change.records.length !== 1) return false;
  const [entry] = change.records;
  const template = entry?.after;
  return record(entry) && Object.keys(entry).length === 3 && entry.before === null && record(template) &&
    entry.id === template.id && typeof template.id === "string" && /^[\w-]{1,180}$/.test(template.id) &&
    Object.keys(template).every((field) => templateFields.has(field)) &&
    template.exerciseKind === "warm-up" && requiredWarmUpFields.every((field) => validWarmUpValue(field, template[field])) &&
    Object.entries(template).every(([field, value]) => !warmUpTemplateFields.has(field) || validWarmUpValue(field, value)) &&
    template.createdBy === actorId && template.updatedBy === actorId && timestamp(template.createdAt) &&
    template.updatedAt === template.createdAt;
}

function validateMergedWarmUpTemplateAdd(current, merged, template, same) {
  return (merged.length === current.length && same(current, merged) &&
    current.some((record) => same(record, template))) ||
    (merged.length === current.length + 1 && !current.some((record) => record.id === template.id) &&
      same(current, merged.slice(0, -1)) && same(merged.at(-1), template));
}

module.exports = {
  authorizePerformanceWarmUp, denial, matchesAuthoritativeWarmUp,
  validateWarmUpTransition, validateWarmUpTemplateAdd, validateMergedWarmUpTemplateAdd,
};
