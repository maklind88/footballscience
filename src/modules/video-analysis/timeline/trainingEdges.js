import { isTraining, setupFor } from "../services/trainingSession.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { getTimelineDurationMs } from "./timeline.service.js";
import { reviewExerciseTime } from "../components/TrainingPlan.js";

// Preview just one edge; the normal revision-checked exercise editor owns the write.
export function adjustTrainingEdge(event, handle, run, clockMs) {
  const state = run.store.getState();
  if (event.button !== 0 || !event.isPrimary || !state.canEdit || !isTraining(state)) return false;
  const segment = handle.closest("[data-fs-session=focus]");
  const track = segment.parentElement;
  const { width } = track.getBoundingClientRect();
  const { revision, exercises } = setupFor(state);
  const id = segment.dataset.id;
  const exercise = exercises.find(e => e.id === id);
  if (!width || !exercise) return false;
  const edge = handle.dataset.exerciseEdge;
  const start = edge === "start";
  const duration = getTimelineDurationMs(state);
  const low = start ? 0 : exercise.startMs + 1000;
  const high = start ? exercise.endMs - 1000 : Math.floor(duration / 1000) * 1000;
  if (low > high) return false;
  event.preventDefault();
  event.stopPropagation();
  handle.setPointerCapture(event.pointerId);
  handle.closest("[data-video-analysis-fs-player-workstation]")?.querySelector("[data-video-analysis-video]")?.pause();
  const doc = handle.ownerDocument;
  const hint = doc.createElement("span");
  hint.className = "fs-exercise-hint";
  track.append(hint);
  const original = segment.style.cssText;
  const initial = start ? exercise.startMs : exercise.endMs;
  let atMs = initial;
  const update = ev => {
    if (ev.pointerId !== event.pointerId) return;
    const offset = (ev.clientX - event.clientX) * duration / width;
    atMs = Math.max(low, Math.min(high, Math.round((initial + offset) / 1000) * 1000));
    const from = start ? atMs : exercise.startMs;
    const to = start ? exercise.endMs : atMs;
    segment.style.left = 100 * from / duration + "%";
    segment.style.width = 100 * (to - from) / duration + "%";
    hint.textContent = formatVideoTime(atMs);
    hint.style.left = 100 * atMs / duration + "%";
  };
  const finish = ev => {
    if (ev.pointerId !== undefined && ev.pointerId !== event.pointerId) return;
    if (ev.type === "keydown" && ev.key !== "Escape") return;
    if (ev.type === "pointerup") update(ev);
    controller.abort();
    hint.remove();
    segment.style.cssText = original;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    const current = run.store.getState();
    if (ev.type !== "pointerup" || !segment.isConnected || !current.canEdit ||
        current.video?.id !== state.video.id || setupFor(current).revision !== revision) return;
    reviewExerciseTime(doc, run, clockMs, { id, edge, atMs });
  };
  const controller = new AbortController();
  const options = {signal:controller.signal};
  handle.addEventListener("pointermove", update, options);
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(name, finish, options);
  doc.addEventListener("keydown", finish, options);
  doc.defaultView.addEventListener("blur", finish, options);
  update(event);
  return true;
}
