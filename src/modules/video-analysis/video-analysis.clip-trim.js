import { clipStartMs, clipEndMs } from "./services/clipLibraryService.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { pushTimelineHistory } from "./services/clipEditingService.js";
import { staffTimelineClips, canChangeTag } from "./timeline/timeline.staff.js";

const KEYBOARD_CLIP_TRIM_MIN_MS = 1000;

function patchClipTimesInState(current = {}, clipId = "", startMs = 0, endMs = 100) {
  const patchList = (clips = []) => clips.map((clip) => (
    clip.id === clipId ? { ...clip, startMs, endMs, start_ms: startMs, end_ms: endMs } : clip
  ));
  return {
    ...current,
    clips: patchList(current.clips || []),
    allClips: Array.isArray(current.allClips) ? patchList(current.allClips) : current.allClips,
  };
}

const clipTrimCommitQueues = new Map();

export function findClipInStateById(state = {}, clipId = "") {
  const id = String(clipId || "").trim();
  if (!id) return null;
  return [...(state.clips || []), ...(state.allClips || [])].find((item) => String(item.id || "") === id) || null;
}

function stateHasClipTimes(state = {}, clipId = "", startMs = 0, endMs = 0) {
  const clip = findClipInStateById(state, clipId);
  return Boolean(clip?.id && clipStartMs(clip) === startMs && clipEndMs(clip) === endMs);
}

function enqueueClipTrimCommit(clipId = "", task = async () => {}) {
  const previous = clipTrimCommitQueues.get(clipId) || Promise.resolve();
  const queued = previous.catch(() => {}).then(task);
  const cleanup = queued.finally(() => {
    if (clipTrimCommitQueues.get(clipId) === cleanup) {
      clipTrimCommitQueues.delete(clipId);
    }
  });
  clipTrimCommitQueues.set(clipId, cleanup);
  return queued;
}

export function replaceClipInState(current = {}, nextClip = {}) {
  if (!nextClip?.id) return current;
  const patchList = (clips = []) => clips.map((clip) => (clip.id === nextClip.id ? nextClip : clip));
  return {
    ...current,
    clips: patchList(current.clips || []),
    allClips: Array.isArray(current.allClips) ? patchList(current.allClips) : current.allClips,
  };
}

async function commitClipTrim(payload = {}, context = {}) {
  const run = ensureRuntime(context);
  const clipId = payload.clipId || "";
  if (!clipId) return false;
  return enqueueClipTrimCommit(clipId, async () => {
    try {
      const sourceClip = run.store.getState().clips.find((clip) => clip.id === clipId);
      const result = await run.clips.trim({
        id: clipId,
        startMs: payload.startMs,
        endMs: payload.endMs,
        expectedRevision: sourceClip?.revision || null,
      });
      const savedClip = normalizeClipInstance(result.clip || {});
      const startMs = savedClip.startMs ?? payload.startMs;
      const endMs = savedClip.endMs ?? payload.endMs;
      run.store.update((current) => pushTimelineHistory({
        ...(
          stateHasClipTimes(current, clipId, payload.startMs, payload.endMs)
            ? patchClipTimesInState(current, clipId, startMs, endMs)
            : current
        ),
        selectedClipId: clipId,
        message: "Clip timing updated.",
        error: "",
      }, {
        type: "trim",
        clipId,
        before: { startMs: payload.originalStartMs, endMs: payload.originalEndMs },
        after: { startMs, endMs },
      }));
      return true;
    } catch (error) {
      run.store.update((current) => ({
        ...(
          stateHasClipTimes(current, clipId, payload.startMs, payload.endMs)
            ? patchClipTimesInState(current, clipId, payload.originalStartMs, payload.originalEndMs)
            : current
        ),
        error: error.message || "Could not update clip timing.",
      }));
      return false;
    }
  });
}

export function trimSelectedClipByKeyboard(context = {}, payload = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const clipId = state.selectedClipId || state.timeline?.selectedCategory?.activeClipId || state.codingSession?.lastClipId || "";
  const clip = staffTimelineClips(state).find(item => item.id === clipId && canChangeTag(state, item));
  if (!clip?.id) {
    run.store.update((current) => ({ ...current, message: "Select a tag before trimming." }));
    return true;
  }

  const originalStartMs = clipStartMs(clip);
  const originalEndMs = clipEndMs(clip);
  const deltaMs = Math.round(Number(payload.deltaMs || 0));
  const videoDurationMs = Math.max(0, Math.round(Number(state.videoRef?.durationMs || 0)));
  let startMs = originalStartMs;
  let endMs = originalEndMs;

  if (payload.edge === "start") {
    startMs = Math.max(0, Math.min(originalEndMs - KEYBOARD_CLIP_TRIM_MIN_MS, originalStartMs + deltaMs));
  } else if (payload.edge === "end") {
    const maxEndMs = videoDurationMs > 0 ? videoDurationMs : Number.POSITIVE_INFINITY;
    endMs = Math.min(maxEndMs, Math.max(originalStartMs + KEYBOARD_CLIP_TRIM_MIN_MS, originalEndMs + deltaMs));
  } else {
    return true;
  }

  if (startMs === originalStartMs && endMs === originalEndMs) {
    return true;
  }

  run.store.update((current) => ({
    ...patchClipTimesInState(current, clip.id, startMs, endMs),
    selectedClipId: clip.id,
    message: payload.edge === "start" ? "Tag start adjusted by 1s." : "Tag end adjusted by 1s.",
    error: "",
  }));
  void commitClipTrim({ clipId: clip.id, startMs, endMs, originalStartMs, originalEndMs }, context);
  return true;
}
