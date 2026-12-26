import { getLibraryEditDrawing, setLibraryEditDrawing } from "../exercise-library/exercise-library-edit-draft.mjs";
import { renderReadonlyTacticalPlayback } from "./session-planner-readonly-playback-renderer.mjs";
import { bindSessionPlannerRuntimeBindings } from "./session-planner-runtime-bindings.mjs";
import { openLibraryDrawingEditor } from "./session-library-drawing-editor.mjs";

// The fields, diagram draft and playback all belong to the same library dialog.
// Keep them together across workspace redraws such as a session sync acknowledgement.
export function prepareLibraryEdit({
  workspace, getExercise, canEditSessionPlanner, confirmSessionPlannerAction,
  getPlayerProfilesState, playback, renderVisual,
}) {
  const exercise = getExercise?.();
  if (!exercise) return null;
  const selector = "[data-session-library-edit-dialog]";
  const previous = workspace.querySelector(selector);
  const retained = previous?.dataset.sessionLibraryEditDialog === exercise.id ? previous : null;
  const focus = retained?.contains(document.activeElement) ? document.activeElement : null;
  const key = `library-edit-${exercise.id}`;
  const preview = { ...exercise, ...getLibraryEditDrawing(retained) };

  function mount() {
    const next = workspace.querySelector(selector);
    if (next?.dataset.sessionLibraryEditDialog !== exercise.id) return;
    if (retained) {
      next.replaceWith(retained);
      focus?.focus({ preventScroll: true });
      return;
    }
    const editDiagram = next.querySelector("[data-session-edit-library-diagram]");
    const viewport = next.querySelector("[data-session-library-edit-preview]");
    const title = next.querySelector('[data-session-library-edit-field="title"]');
    const heading = next.querySelector(".session-library-edit-dialog-head h3");
    title.addEventListener("input", () => {
      heading.textContent = title.value.trim() || "Untitled Exercise";
    });
    viewport.innerHTML = renderReadonlyTacticalPlayback(preview, renderVisual);
    const canEdit = () => next.isConnected && canEditSessionPlanner() && getExercise()?.id === exercise.id;
    editDiagram.addEventListener("click", () => {
      if (!canEdit()) return;
      playback.stop();
      const drawing = getLibraryEditDrawing(next);
      openLibraryDrawingEditor({
        exercise: { ...exercise, ...drawing, title: title.value.trim() || exercise.title },
        dialog: next, getPlayerProfilesState, confirmSessionPlannerAction,
        canEditSessionPlanner: canEdit,
        bindRuntime: bindSessionPlannerRuntimeBindings,
        onApply(patch) {
          if (!canEdit()) return;
          const updated = { ...drawing, ...patch };
          setLibraryEditDrawing(next, updated);
          const view = { ...exercise, ...updated };
          playback.retain(view, key);
          viewport.innerHTML = renderReadonlyTacticalPlayback(view, renderVisual);
          playback.mount();
          editDiagram.focus({ preventScroll: true });
        },
      });
    });
    const close = next.querySelector("[data-session-cancel-library-edit]");
    const last = next.querySelector("[data-session-save-library-edit]");
    next.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.click();
      } else if (event.key === "Tab" && event.target === (event.shiftKey ? editDiagram : last)) {
        event.preventDefault();
        (event.shiftKey ? last : editDiagram).focus();
      }
    });
    editDiagram.focus({ preventScroll: true });
  }
  return { key, preview, mount };
}
