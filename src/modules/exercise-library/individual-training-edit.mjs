import { createExerciseLibraryStateAdapter, normalizeExerciseLibraryTitle } from "./exercise-library-state.mjs";
import { libraryRecords, librarySaveKeys, sameLibraryRecord } from "./library-save-protocol.mjs";
import { libraryDrawingFields } from "./exercise-library-edit-draft.mjs";
import { isBuiltInTemplate, isIndividualTemplate } from "./individual-training.mjs";

const [key] = librarySaveKeys;
const editable = row => isIndividualTemplate(row) && !row.archivedAt && !row.deletedAt && !row.exerciseKind;
const text = value => typeof value === "string" ? value.trim() : "";
const fields = ["title", "objective", "organization", "principles", "pitchSize", "material", "why"];
const changed = "Another coach changed this template. Reopen Individual Technical Training to see the latest version.";
const unavailable = "Could not verify the shared library. Keep this window open and try again.";

export function individualCopyDescription(row) {
  const details = [row.minutes ? row.minutes + " min" : "", text(row.pitchSize), text(row.material)].filter(Boolean).join(" · ");
  return [text(row.objective), details, text(row.organization)].filter(Boolean).join("\n");
}

function updatedTemplate(original, values, drawing, actorId) {
  const next = { ...original, minutes: Number(values.minutes), ...libraryDrawingFields(drawing) };
  for (const name of fields) next[name] = text(values[name]);
  if (!next.title || next.title.length > 180) throw new Error("Enter an exercise name of up to 180 characters.");
  if (!Number.isInteger(next.minutes) || next.minutes < 1 || next.minutes > 120) throw new Error("Enter 1 to 120 whole minutes.");
  if (!next.organization || !next.principles) throw new Error("Add a setup and coaching points.");
  const over = individualCopyDescription(next).length - 1200;
  if (over > 0) throw new Error("Shorten the exercise details by " + over + " characters so they fit on Player Board.");
  if (next.principles.length > 800) throw new Error("Use up to 800 characters for coaching points.");
  if (drawing?.tacticalFrames?.some(frame => frame.elements.length > 250)) {
    throw new Error("Use up to 250 items per frame on Player Board.");
  }
  if (sameLibraryRecord(original, next)) return original;
  const now = new Date().toISOString();
  const adapter = createExerciseLibraryStateAdapter({
    getUserId: () => actorId, getNow: () => now, normalizeTacticalPitchMode: mode => mode || "full",
  });
  return { ...next, updatedAt: now, updatedBy: actorId, versions: adapter.appendVersion(original, "Edited") };
}

// Bind the edit to the same account and team that opened the picker. Feed the
// journal just one observed pair so it never replaces the whole library.
export function individualTemplateEditor({ bridge, actorId, canEdit, resolveTemplates, isDefault = () => false }) {
  const scope = bridge?.getReadScope?.();
  const allowed = () => Boolean(scope && actorId && scope === bridge.getReadScope() && canEdit()
    && bridge.usesLibraryStorage?.(key) && bridge.canAutoSyncKey?.(key) && bridge.saveLibrary);
  function checkAccess() {
    if (!allowed()) throw new Error("Library access changed. Reopen Player Board.");
  }
  async function save(original, values, drawing) {
    checkAccess();
    if (!editable(original)) throw new Error("This template is unavailable.");
    const next = updatedTemplate(original, values, drawing, actorId);
    if (next === original) return original;
    // IDP's GET does not initialize the library journal. Refresh just this
    // key and compare with the original shown to the coach, never a rebase.
    if (!await bridge.hydrate({ keys: [key], fresh: true })) throw new Error(unavailable);
    checkAccess();
    const state = bridge.getLibrarySaveState(key);
    if (!state?.value || state.readDenied || state.readError || state.offline) throw new Error(unavailable);
    if (state.pending || state.conflicts?.length) {
      throw new Error("There are pending library changes. Check Storage health before saving.");
    }
    const rows = resolveTemplates ? [...resolveTemplates(state.value).values()] : libraryRecords(state.value);
    const current = rows.find(row => row.id === original.id);
    const firstEdit = isBuiltInTemplate(original) && isDefault(original);
    if (firstEdit !== isDefault(current) || !sameLibraryRecord(current, original)) throw new Error(changed);
    if (rows.some(row => editable(row) && row.id !== next.id &&
        normalizeExerciseLibraryTitle(row.title) === normalizeExerciseLibraryTitle(next.title))) {
      throw new Error("Another shared template already has that name.");
    }
    // A built-in template has no central predecessor. Two first edits must
    // conflict in the same journal as two edits to an existing record.
    if (firstEdit) {
      next.createdAt = next.updatedAt;
      next.createdBy = actorId;
    }
    const result = await bridge.saveLibrary(key, firstEdit ? [] : [original], [next]);
    checkAccess();
    if (result?.conflict) throw new Error("This template changed during the save. Review the versions in Storage health.");
    if (!result?.saved || !result.centrallySaved) {
      if (result?.locallySaved) throw new Error("Saved on this device only. Check Storage health before using it for the team.");
      throw new Error(unavailable);
    }
    const confirmed = libraryRecords(result.value).find(row => row.id === next.id);
    if (!sameLibraryRecord(confirmed, next)) throw new Error(changed);
    return confirmed;
  }
  return { allowed, save };
}
