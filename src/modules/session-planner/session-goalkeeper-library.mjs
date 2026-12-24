import {
  goalkeeperExerciseKind, isGoalkeeperLibraryExercise, normalizeExerciseLibraryTitle,
} from "../exercise-library/exercise-library-state.mjs";
import { goalkeeperPlanLimits, normalizeGoalkeeperPlan } from "./session-goalkeeper-plan.mjs";
import { sameSessionValue } from "./session-save-protocol.mjs";
import { openGoalkeeperLibraryPicker } from "./session-goalkeeper-library-picker.mjs";

// Compare only the editable contents. A library record has its own identity and timestamps.
function reusableFields(source) {
  const [block] = normalizeGoalkeeperPlan({ blocks: [{ ...source, id: "template" }] }).blocks;
  // An explicitly cleared drill and an older template without these fields are equivalent.
  for (const key of ["phase", "subPhase", "possessionFocus", "why", "coachingPoints"]) {
    if (!block[key]?.length) delete block[key];
  }
  return { ...block, objective: block.objective || "" };
}

function templateTitle(source, existing) {
  const byTitle = new Map(existing.map((item) => [normalizeExerciseLibraryTitle(item.title), item]));
  for (let n = 1; n <= existing.length + 1; n++) {
    const suffix = n === 1 ? "" : ` (${n})`;
    const candidate = source.title.slice(0, goalkeeperPlanLimits.title - suffix.length).trimEnd() + suffix;
    const match = byTitle.get(normalizeExerciseLibraryTitle(candidate));
    if (!match) return candidate;
    const saved = { ...reusableFields(match), title: source.title };
    if (!saved.diagram && source.diagram?.pitch === "box" && !source.diagram.marks.length) saved.diagram = source.diagram;
    if (sameSessionValue(saved, source)) return "";
  }
}

export function createGoalkeeperLibrary({
  canEditSessionPlanner, cloneSessionPlannerLibraryExercise, createSessionPlannerStableId,
  getSessionPlannerExerciseLibrary, getSessionPlannerLibraryNow, getSessionPlannerLibraryUserId,
  setSessionPlannerExerciseLibrary, showSessionPlannerToast, writeSessionPlannerExerciseLibraryToStorage, win,
}) {
  const scope = () => JSON.stringify([win?.footballScienceCentralState?.getReadScope?.(), getSessionPlannerLibraryUserId()]);
  const templates = () => getSessionPlannerExerciseLibrary().filter(isGoalkeeperLibraryExercise);
  let saving = false;

  function open(useDrill, { replaceTitle = "" } = {}) {
    if (!canEditSessionPlanner()) return;
    const openedIn = scope();
    openGoalkeeperLibraryPicker({
      replaceTitle,
      exercises: templates().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      use(template) {
        if (!canEditSessionPlanner() || scope() !== openedIn) return false;
        const latest = templates().find((item) => item.id === template.id);
        if (!latest || !sameSessionValue(latest, template)) return false;
        return useDrill(latest);
      },
    });
  }

  async function save(drill, button) {
    if (!canEditSessionPlanner() || saving) return;
    const savedIn = scope();
    saving = true;
    button.disabled = true;
    try {
      const library = getSessionPlannerExerciseLibrary();
      const source = reusableFields(drill);
      const title = templateTitle(source, library.filter(isGoalkeeperLibraryExercise));
      if (!title) {
        showSessionPlannerToast("This exercise is already in GK Library.");
        return;
      }
      const now = getSessionPlannerLibraryNow();
      const user = getSessionPlannerLibraryUserId();
      const template = cloneSessionPlannerLibraryExercise({
        ...source, title,
        id: createSessionPlannerStableId("gk-template"), exerciseKind: goalkeeperExerciseKind,
        createdAt: now, updatedAt: now, createdBy: user, updatedBy: user,
      });
      const result = await writeSessionPlannerExerciseLibraryToStorage([template, ...library], { goalkeeperTemplate: true });
      if (scope() !== savedIn || !canEditSessionPlanner()) return;
      if (!result.saved) {
        showSessionPlannerToast(result.reason || result.error?.message || "Could not save to GK Library. Try again.", "error");
        return;
      }
      setSessionPlannerExerciseLibrary(result.exercises);
      showSessionPlannerToast(result.pending
        ? "Saved locally. GK Library will sync when connected."
        : `Saved “${template.title}” to GK Library.`, result.pending ? "warning" : "success");
    } catch {
      if (scope() === savedIn) showSessionPlannerToast("Could not save to GK Library. Try again.", "error");
    } finally {
      saving = false;
      button.disabled = false;
    }
  }

  return { open, save };
}
