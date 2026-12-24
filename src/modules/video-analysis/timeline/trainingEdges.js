import { exerciseLanes, isMatch, isTraining, moveSessionClock, setupFor, trainingDate, updateSetup } from "../services/trainingSession.js";
import { activeVideoTimeFromMatchMs, matchTimeFromActiveVideoMs } from "../services/mediaProductionService.js";
import { matchSetupForSave, recordingLimit } from "../services/matchPeriods.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { getTimelineDurationMs } from "./timeline.service.js";
import { preserveTimelineViewport } from "./timeline.viewport.js";

// Only the grabbed exercise moves. Protect neighbours in this row and any
// exercises on the same pitch in a different row of a parallel session.
export function dragBounds(exercises, exercise, edge, limit) {
  const lane = exerciseLanes(exercises).find(row => row.includes(exercise));
  let left = 0;
  let right = limit;
  for (const other of exercises) {
    if (other === exercise || (!lane.includes(other) && other.pitch.toLowerCase() !== exercise.pitch.toLowerCase())) continue;
    if (other.endMs <= exercise.startMs) left = Math.max(left, other.endMs);
    if (other.startMs >= exercise.endMs) right = Math.min(right, other.startMs);
  }
  const { startMs, endMs, bibChanges = [] } = exercise;
  if (edge === "start") {
    right = Math.min(endMs - 1000, ...bibChanges.map(c => c.atMs));
  } else if (edge === "end") {
    left = Math.max(startMs + 1000, ...bibChanges.map(c => c.atMs + 1));
  } else {
    right -= endMs - startMs;
  }
  return { min: Math.ceil(left / 1000) * 1000, max: Math.floor(right / 1000) * 1000 };
}

export function shiftExercise(exercise, edge, atMs) {
  if (edge === "start") return { ...exercise, startMs: atMs };
  if (edge === "end") return { ...exercise, endMs: atMs };
  const delta = atMs - exercise.startMs;
  const moved = { ...exercise, startMs: atMs, endMs: exercise.endMs + delta };
  if (exercise.bibChanges) moved.bibChanges = exercise.bibChanges.map(c => ({ ...c, atMs: c.atMs + delta }));
  return moved;
}

function beginEdgePreview(segment, video, state, timeline, duration) {
  const source = video?.src;
  const originalTime = video?.currentTime;
  const originalMs = video ? matchTimeFromActiveVideoMs(state, originalTime * 1000) : state.timeline?.playheadMs;
  const active = () => segment.isConnected && video?.src === source;
  let targetMs;
  let requestedMs;
  let finished = false;

  // Let a pending frame decode before requesting the latest pointer position.
  // Restarting an in-flight seek on every move can leave long videos frozen.
  function seek() {
    if (!active() || !video?.isConnected || video.error || requestedMs === targetMs) return;
    const time = Math.min(video.duration, activeVideoTimeFromMatchMs(state, targetMs) / 1000);
    if (!Number.isFinite(time)) return;
    requestedMs = targetMs;
    if (Math.abs(video.currentTime - time) > 0.001) video.currentTime = time;
  }
  video?.addEventListener("seeked", seek);
  return {
    video,
    show(ms) {
      if (!active() || targetMs === ms) return;
      targetMs = ms;
      timeline.syncPlayheads(ms, Math.max(duration, ms));
      if (!video?.seeking) seek();
    },
    flush() {
      video?.removeEventListener("seeked", seek);
      seek();
    },
    finish(saved) {
      if (finished) return;
      finished = true;
      video?.removeEventListener("seeked", seek);
      if (!active()) return;
      if (saved && video?.isConnected && !video.error) return matchTimeFromActiveVideoMs(state, video.currentTime * 1000);
      if (video?.isConnected && !video.error) video.currentTime = originalTime;
      timeline.syncPlayheads(originalMs, duration);
    },
  };
}

async function commitDrag(run, state, setup, next, segment, preview) {
  const root = segment.closest("#analysisRoomWorkspace");
  const match = isMatch(state);
  const current = () => {
    const now = run.store.getState();
    return now.canEdit && now.video?.id === state.video.id && now.match?.id === state.match.id &&
      isMatch(now) === match && now.staff?.viewerId === state.staff?.viewerId &&
      setupFor(now).revision === setup.revision;
  };
  if (!current()) return;
  segment.setAttribute("aria-busy", "true");
  try {
    if (state.plannerPreview?.setup === setup && !run.context.getTrainingPlan(trainingDate(state), true)) {
      throw new Error("Plan unavailable. Reopen the video.");
    }
    const exercises = setup.exercises.map(ex => ex.id === next.id ? next : ex);
    const result = await run.clips.saveTrainingSetup({
      videoId: state.video.id, matchId: state.match.id, expectedRevision: setup.revision,
      ...(match ? { matchSetup: true } : {}),
      setup: match ? matchSetupForSave({ ...setup, exercises }) : { groups: setup.groups, exercises },
    });
    if (!current()) return;
    const restore = preserveTimelineViewport(root);
    const position = preview?.finish(true);
    run.store.update(now => {
      const updated = updateSetup(now, state.video.id, result.setup);
      return position == null ? updated : moveSessionClock(updated, position);
    });
    restore();
  } catch (error) {
    if (current()) {
      preview?.finish(false);
      const restore = preserveTimelineViewport(root);
      run.store.setState({ error: error.message || (match ? "Could not save match times." : "Could not save exercise times.") });
      restore();
    }
  } finally {
    segment.removeAttribute("aria-busy");
  }
}

function suppressDragClick(segment) {
  // The workspace delegates clicks in capture phase. Intercept the synthetic
  // click before that handler, including a release after pressing Escape.
  const win = segment.ownerDocument.defaultView;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  win.addEventListener("pointerdown", () => controller.abort(), options);
  win.addEventListener("click", ev => {
    controller.abort();
    if (!ev.detail || !segment.contains(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
  }, options);
}

export function startTrainingDrag(event, segment, run, timeline) {
  const state = run.store.getState();
  if (event.button !== 0 || !event.isPrimary || !state.canEdit || !(isTraining(state) || isMatch(state))) return false;
  if (run.trainingDrag) return true;
  const handle = event.target.closest("[data-exercise-edge]") || segment;
  const edge = handle.dataset.exerciseEdge || "move";
  const track = segment.parentElement;
  const { width } = track.getBoundingClientRect();
  const setup = setupFor(state);
  const exercise = setup.exercises.find(e => e.id === segment.dataset.id);
  if (!width || !exercise) return false;
  const duration = getTimelineDurationMs(state);
  const limit = isMatch(state) ? recordingLimit(state)
    : Number(state.video?.duration_ms) || Number(state.videoRef?.durationMs) || 86400000;
  const { min, max } = dragBounds(setup.exercises, exercise, edge, limit);
  if (max < min) return false;
  event.stopPropagation();
  handle.setPointerCapture(event.pointerId);
  const drag = { preview: null };
  run.trainingDrag = drag;
  const original = segment.style.cssText;
  const initial = edge === "end" ? exercise.endMs : exercise.startMs;
  const doc = segment.ownerDocument;
  const hint = doc.createElement("span");
  hint.className = "fs-exercise-hint";
  let next = exercise;
  let dragged = false;
  function update(ev) {
    if (ev.pointerId !== event.pointerId) return;
    const dx = ev.clientX - event.clientX;
    if (!dragged) {
      if (Math.abs(dx) < 3) return;
      dragged = true;
      const video = segment.closest("[data-video-analysis-fs-player-workstation]")?.querySelector("[data-video-analysis-video]");
      video?.pause();
      if (edge !== "move") drag.preview = beginEdgePreview(segment, video, state, timeline, duration);
      segment.classList.add("is-dragging");
      track.append(hint);
    }
    const at = Math.round((initial + dx * duration / width) / 1000) * 1000;
    next = shiftExercise(exercise, edge, Math.max(min, Math.min(max, at)));
    drag.preview?.show(edge === "end" ? next.endMs : next.startMs);
    segment.style.left = 100 * next.startMs / duration + "%";
    segment.style.width = 100 * (next.endMs - next.startMs) / duration + "%";
    hint.textContent = formatVideoTime(next.startMs) + " - " + formatVideoTime(next.endMs);
    const x = ev.clientX - track.getBoundingClientRect().left;
    hint.style.left = `clamp(72px, ${x}px, 100% - 72px)`;
  }

  const controller = new AbortController();
  const options = { signal: controller.signal };
  async function finish(ev) {
    if (ev.pointerId !== undefined && ev.pointerId !== event.pointerId) return;
    if (ev.type === "keydown" && ev.key !== "Escape") return;
    if (ev.type === "pointerup") update(ev);
    controller.abort();
    hint.remove();
    segment.classList.remove("is-dragging");
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (dragged) suppressDragClick(segment);
    try {
      if (ev.type === "pointerup" && segment.isConnected &&
          (next.startMs !== exercise.startMs || next.endMs !== exercise.endMs)) {
        drag.preview?.flush();
        await commitDrag(run, state, setup, next, segment, drag.preview);
      }
    } finally {
      drag.preview?.finish(false);
      segment.style.cssText = original;
      run.trainingDrag = false;
    }
  }
  // Capture on the document so a repaint or cancelled touch cannot leave a stuck drag.
  doc.addEventListener("pointermove", update, { ...options, capture: true });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) doc.addEventListener(name, finish, { ...options, capture: true });
  doc.addEventListener("keydown", finish, options);
  doc.defaultView.addEventListener("blur", finish, options);
  return true;
}
