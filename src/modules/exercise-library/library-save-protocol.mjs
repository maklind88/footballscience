import { isIndividualTemplate } from "./individual-training.mjs";

export const librarySaveKeys = Object.freeze([
  "football-session-exercise-library-v1", "football-session-exercise-library-folders-v1",
]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
export const sameLibraryRecord = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

// Keep the ID reserved for offline replays without retaining the exercise or its versions.
export const isDeletedLibraryExercise = row => row?.exerciseKind === "deleted-exercise";

export function deletedExerciseMarker(exercise, deletedAt) {
  return {
    id: exercise.id, exerciseKind: "deleted-exercise",
    archivedAt: new Date(exercise.archivedAt).toISOString(), deletedAt, updatedAt: deletedAt,
  };
}

function validDeletion(change, { before, after }) {
  if (!isDeletedLibraryExercise(before) && !isDeletedLibraryExercise(after)) return true;
  if (change.key !== librarySaveKeys[0] || change.records.length !== 1 ||
      !before?.archivedAt || ["goalkeeper", "warm-up"].includes(before.exerciseKind) ||
      isDeletedLibraryExercise(before) || !isDeletedLibraryExercise(after)) return false;
  const archived = new Date(before.archivedAt).getTime();
  return Number.isFinite(archived) && archived !== 0 &&
    typeof after.deletedAt === "string" && Number.isFinite(Date.parse(after.deletedAt)) &&
    sameLibraryRecord(after, deletedExerciseMarker(before, after.deletedAt));
}

export function libraryRecords(value) {
  const records = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(records)) throw new Error("Library data must be a record list.");
  const ids = new Set();
  for (const row of records) {
    if (!row || typeof row !== "object" || Array.isArray(row) || typeof row.id !== "string" || !row.id.trim() || ids.has(row.id)) {
      throw new Error("Library records require unique ids.");
    }
    ids.add(row.id);
  }
  return records;
}

// Only ordinary editor saves can opt in. Preserve the editor's eight-version
// limit without truncating either contributor's history during a merge.
const versionLimit = 8;
const independentFields = new Set(["title", "objective", "material", "minutes"]);
const versionTextFields = [
  "title", "focus", "phase", "subPhase", "time",
  "pitchSize", "material", "objective", "why", "organization", "principles", "diagram",
];
const versionFields = [...versionTextFields, "tags", "minutes", "intensity"];
const validTime = value => typeof value === "string" && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function ordinaryExercise(row) {
  return row && !Object.hasOwn(row, "exerciseKind") && !isIndividualTemplate(row) &&
    row.archivedAt === "" && row.archivedBy === "" && !Object.hasOwn(row, "name") &&
    versionTextFields.every(field => typeof row[field] === "string") && row.title.trim() &&
    Array.isArray(row.tags) && row.tags.every(tag => typeof tag === "string") &&
    Number.isFinite(row.intensity) && row.intensity >= 1 && row.intensity <= 5 &&
    Number.isSafeInteger(row.minutes) && row.minutes >= 0 &&
    validTime(row.createdAt) && validTime(row.updatedAt) && typeof row.updatedBy === "string" &&
    Array.isArray(row.versions) && row.versions.length <= versionLimit &&
    row.versions.every(v => typeof v?.id === "string" && v.id.trim()) &&
    new Set(row.versions.map(v => v.id)).size === row.versions.length;
}

// A version snapshots the predecessor, never the new values. A stable suffix
// alone is insufficient evidence of an edit (copies, archives and restores).
function editedSnapshot(version, before) {
  const { id, createdAt, createdBy, reason, ...fields } = version;
  return reason === "Edited" && validTime(createdAt) && typeof createdBy === "string" &&
    sameLibraryRecord(fields, {
      ...Object.fromEntries(versionFields.map(field => [field, before[field]])),
      tacticalPitchMode: before.tacticalPitchMode ?? "full",
      playerBoardLayoutMode: before.playerBoardLayoutMode ?? "auto",
    });
}

function editDelta(before, row) {
  if (!ordinaryExercise(row) || Date.parse(row.updatedAt) < Date.parse(before.updatedAt)) return null;
  const count = row.versions.length - before.versions.length;
  if (count < 0 || count > 2 || !sameLibraryRecord(row.versions.slice(count), before.versions)) return null;
  const versions = row.versions.slice(0, count);
  if (!versions.every(v => editedSnapshot(v, before)) ||
      row.updatedBy !== (versions[0]?.createdBy ?? before.updatedBy)) return null;
  const fields = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(row)])) {
    if (key === "versions" || key === "updatedAt" || key === "updatedBy" || sameLibraryRecord(before[key], row[key])) continue;
    if (!independentFields.has(key) || (key === "minutes" && before.time)) return null;
    fields.push(key);
  }
  return { fields, versions };
}

function singleEditorChange(change) {
  if (change.key !== librarySaveKeys[0] || change.records.length !== 1) return null;
  const { before, after } = change.records[0];
  if (!ordinaryExercise(before)) return null;
  const edit = editDelta(before, after);
  return edit?.fields.length && edit.versions.length === 1 ? edit : null;
}

// Compare attempts only for a retained conflict. This is never proof that
// the server accepted an edit, nor permission to remove a journal entry.
export function sameLibraryEditAttempt(left, right) {
  if (left?.schema !== 1 || right?.schema !== 1 || left.key !== right.key || !librarySaveKeys.includes(left.key) ||
      !Array.isArray(left.records) || !Array.isArray(right.records) || !left.records.length ||
      left.records.length !== right.records.length) return false;
  if (JSON.stringify(left.records) === JSON.stringify(right.records)) return true;
  // The ordinary editor creates a new snapshot ID and two timestamps on
  // every click. Compare everything else, including the complete predecessor.
  function retryContent(change) {
    const record = change.records[0];
    if (!record?.id || record.id !== record.before?.id || record.id !== record.after?.id ||
        !singleEditorChange(change) || !record.after.updatedBy.trim()) return null;
    const { updatedAt, versions, ...fields } = record.after;
    const { id, createdAt, ...snapshot } = versions[0];
    return { ...record, after: { ...fields, versions: [snapshot, ...versions.slice(1)] } };
  }
  const first = retryContent(left), next = retryContent(right);
  return Boolean(first && next && sameLibraryRecord(first, next));
}

function mergeIndependentEdit(change, existing, current) {
  const local = singleEditorChange(change);
  if (!local) return null;
  const { before, after } = change.records[0];
  const central = editDelta(before, existing);
  if (!central) return null;
  const [version] = local.versions;
  // The client verifies the server receipt by applying the same change again.
  // A reused version ID must never revive an edit that was subsequently undone.
  if (central.versions.some(v => v.id === version.id)) {
    const hasPeerFields = central.fields.length > local.fields.length;
    return (central.versions.length === 2) === hasPeerFields &&
      central.versions.some(v => sameLibraryRecord(v, version)) &&
      local.fields.every(key => existing[key] === after[key]) ? existing : null;
  }
  // Accept exactly one independent peer edit or a timestamp-only refresh.
  const expectedVersions = central.fields.length ? 1 : 0;
  if (central.versions.length !== expectedVersions ||
      existing.versions.length >= versionLimit || local.fields.some(key => central.fields.includes(key))) return null;
  const titleKey = title => String(title || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (local.fields.includes("title") && current.some(row =>
      row.id !== existing.id && titleKey(row.title) === titleKey(after.title))) return null;
  return {
    ...existing, ...Object.fromEntries(local.fields.map(key => [key, after[key]])),
    updatedAt: Date.parse(after.updatedAt) > Date.parse(existing.updatedAt) ? after.updatedAt : existing.updatedAt,
    updatedBy: after.updatedBy, versions: [version, ...existing.versions],
  };
}

export function createLibraryChange(key, beforeValue, afterValue, id, options = {}) {
  if (!librarySaveKeys.includes(key) || typeof id !== "string" || !id) throw new Error("Invalid library change.");
  const before = libraryRecords(beforeValue), after = libraryRecords(afterValue);
  const old = new Map(before.map(row => [row.id, row]));
  const afterIds = new Set(after.map(row => row.id));
  if (before.some(row => !afterIds.has(row.id))) throw new Error("Archive library records instead of deleting them.");
  const change = { schema: 1, id, key, records: after.filter(row => !sameLibraryRecord(old.get(row.id) ?? null, row)).map(row => ({
    id: row.id, before: old.get(row.id) ?? null, after: row,
  })) };
  if (change.records.some(record => !validDeletion(change, record))) {
    throw new Error("Only a single archived exercise can be deleted. Refresh the library before retrying.");
  }
  if (options.fieldMerge === true && singleEditorChange(change)) change.fieldMerge = 1;
  return change;
}

// Each changed record carries its actual observed predecessor. Unrelated records
// are never replaced. Replaying an already-applied change is a content no-op.
export function applyLibraryChange(value, change) {
  if (change?.schema !== 1 || !librarySaveKeys.includes(change.key) || typeof change.id !== "string" || !change.id ||
      !Array.isArray(change.records) || change.records.length > 10000) throw new Error("Invalid library change.");
  const current = libraryRecords(value), byId = new Map(current.map(row => [row.id, row]));
  const seen = new Set(), conflicts = [];
  for (const record of change.records) {
    if (!record || record.id !== record.after?.id || seen.has(record.id) ||
        (record.before !== null && record.before?.id !== record.id)) throw new Error("Invalid library record change.");
    libraryRecords([record.after]);
    if (record.before !== null) libraryRecords([record.before]);
    if (!validDeletion(change, record)) throw new Error("Invalid archived exercise deletion.");
    seen.add(record.id);
    const existing = byId.get(record.id) ?? null;
    if (sameLibraryRecord(existing, record.before) || sameLibraryRecord(existing, record.after)) {
      byId.set(record.id, record.after);
      continue;
    }
    const merged = change.fieldMerge === 1 && mergeIndependentEdit(change, existing, current);
    if (merged) byId.set(record.id, merged);
    else conflicts.push(record.id);
  }
  if (conflicts.length) return { ok: false, conflicts };
  const valueNext = JSON.stringify([...byId.values()]);
  return { ok: true, value: valueNext, unchanged: sameLibraryRecord(current, [...byId.values()]) };
}
