import { ensureRuntime } from "./video-analysis.runtime.js";
import { runtime, currentPlayheadMs } from "./video-analysis.context.js";
import { sameTagSession, pendingOutcomeFor, waitForPendingTag } from "./services/pendingTagOutcome.js";
import { buildClipPayload, toApiClipPayload, applyCodingButtonToClip } from "./services/clipInstanceService.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { loadClips } from "./video-analysis.clip-list.js";
import {
  resolveCodingTargetClip, resolveSameMomentCodingTargetClips, sameMomentTagWindowMs,
  findReusableSameCategoryClip, resolveOutcomeTargetClip,
} from "./services/codingInteractionService.js";
import { exerciseAt, isTraining, taggingExercise } from "./services/trainingSession.js";
import { replaceClipInState } from "./video-analysis.clip-trim.js";
import { clipStartMs } from "./services/clipLibraryService.js";
import { videoAnalysisOutcomes } from "./constants/outcomes.js";

export const inFlightSubPhaseTagKeys = new Set();

export const pendingSubPhaseTagSaves = new Map();

export async function saveDraftClip(context = {}, stateOverride = null, { autoPhase = false } = {}) {
  const run = ensureRuntime(context);
  const state = stateOverride || run.store.getState();
  const isCurrent = () => runtime === run && sameTagSession(state, run.store.getState());
  try {
    const clip = buildClipPayload(state);
    run.store.setState({ status: "saving-clip", message: autoPhase ? `Saving ${clip.subPhase}...` : "", error: "" });
    const payload = await run.clips.save(toApiClipPayload(clip), { autoPhase });
    if (!isCurrent()) return false;
    const savedClip = normalizeClipInstance(payload?.clip || clip);
    if (autoPhase && run.pendingOutcome?.state === state) run.pendingOutcome.savedId = savedClip.id;
    const nextDurationMs = Math.max(1000, Number(state.template?.defaultClipDurationMs || state.codingSession?.defaultClipDurationMs || 15000));
    if (!autoPhase || run.store.getState().draft?.metadata === state.draft.metadata) run.store.update((current) => ({
      ...current,
      draft: { ...current.draft, startMs: clip.endMs, endMs: clip.endMs + nextDurationMs, tags: "", note: "", miniGamePrincipleId: "", miniGamePrincipleIds: [] },
      codingSession: {
        ...(current.codingSession || {}),
        manualInMs: null,
        openTag: null,
        miniGamePrincipleDraftIds: [],
        miniGamePrinciplePickerOpen: false,
        lastClipId: savedClip.id || current.codingSession?.lastClipId || "",
        lastTaggedAtMs: clip.startMs,
        lastTaggedRangeMs: { startMs: clip.startMs, endMs: clip.endMs },
      },
      selectedClipId: savedClip.id || current.selectedClipId,
      timeline: {
        ...(current.timeline || {}),
        playheadMs: isTraining(current) ? current.timeline.playheadMs : clip.startMs,
      },
      message: autoPhase ? `${savedClip.subPhase} saved.` : "Clip saved.",
    }));
    await loadClips();
    return savedClip;
  } catch (error) {
    if (isCurrent()) run.store.setState({ status: "error", message: "", error: error.message || "Could not save clip." });
    return false;
  }
}

export function findClipForLabelAction(state = {}, playheadMs = 0) {
  return resolveCodingTargetClip(state, playheadMs);
}

function findClipsForSameMomentLabelAction(state = {}, playheadMs = 0) {
  return resolveSameMomentCodingTargetClips(state, playheadMs, {
    toleranceMs: 750,
    sameMomentToleranceMs: sameMomentTagWindowMs,
  });
}

function clipMomentKey(clip = {}) {
  return String(clip.metadata?.momentKey || clip.metadata?.moment_key || "").trim();
}

export function buildMomentKey(state = {}, startMs = 0) {
  const videoId = state.video?.id || state.videoId || "video";
  const bucketMs = Math.round(Math.max(0, Number(startMs || 0)) / 2000) * 2000;
  return [videoId, state.staff?.viewerId, exerciseAt(state, startMs)?.id, String(bucketMs)].filter(Boolean).join(":");
}

export function momentKeyForTagAction(state = {}, playheadMs = 0) {
  const sameMoment = findClipsForSameMomentLabelAction(state, playheadMs);
  return sameMoment.map(clipMomentKey).find(Boolean) || buildMomentKey(state, playheadMs);
}

export function subPhaseTagActionKey(state = {}, button = {}, startMs = 0, endMs = 0, momentKey = "") {
  return [
    state.match?.id || "",
    state.video?.id || "",
    button.databaseId || button.id || button.value || "",
    Math.max(0, Math.round(Number(startMs || 0))),
    Math.max(0, Math.round(Number(endMs || 0))),
    momentKey,
  ].join(":");
}

export function reusableSubPhaseClipForTag(state = {}, subPhase = "", startMs = 0, endMs = 0) {
  return findReusableSameCategoryClip(state, {
    laneMode: "subPhase",
    label: subPhase,
    startMs,
    endMs,
    toleranceMs: sameMomentTagWindowMs,
    taggedAtMs: state.timeline?.playheadMs,
  });
}

export function pendingSubPhaseTagForMoment(state = {}, subPhase = "", startMs = 0) {
  const label = String(subPhase || "").trim();
  if (!label) return null;
  const matchId = String(state.match?.id || state.matchId || state.match_id || "").trim();
  const videoId = String(state.video?.id || state.videoId || state.video_id || "").trim();
  const targetStartMs = Math.max(0, Math.round(Number(startMs || 0)));
  return [...pendingSubPhaseTagSaves.values()].find((entry) => (
    entry
    && entry.subPhase === label
    && entry.exerciseId === taggingExercise(state)?.id
    && (!matchId || !entry.matchId || entry.matchId === matchId)
    && (!videoId || !entry.videoId || entry.videoId === videoId)
    && Math.abs(entry.startMs - targetStartMs) <= sameMomentTagWindowMs
  )) || null;
}

export function registerPendingSubPhaseTagSave(key = "", state = {}, subPhase = "", startMs = 0, endMs = 0) {
  let resolvePending = () => {};
  const promise = new Promise((resolve) => {
    resolvePending = resolve;
  });
  const entry = {
    key,
    promise,
    resolve: resolvePending,
    matchId: String(state.match?.id || state.matchId || state.match_id || "").trim(),
    videoId: String(state.video?.id || state.videoId || state.video_id || "").trim(),
    subPhase: String(subPhase || "").trim(),
    exerciseId: taggingExercise(state)?.id,
    startMs: Math.max(0, Math.round(Number(startMs || 0))),
    endMs: Math.max(0, Math.round(Number(endMs || 0))),
  };
  pendingSubPhaseTagSaves.set(key, entry);
  return entry;
}

export function selectReusableSubPhaseClipState(current = {}, clip = {}, startMs = 0, message = "") {
  return {
    ...replaceClipInState(current, clip),
    status: "ready",
    selectedClipId: clip.id || current.selectedClipId,
    codingSession: {
      ...(current.codingSession || {}),
      lastClipId: clip.id || current.codingSession?.lastClipId || "",
    },
    timeline: {
      ...(current.timeline || {}),
      playheadMs: isTraining(current) ? current.timeline.playheadMs : Math.max(0, Math.round(Number(startMs || clipStartMs(clip) || 0))),
    },
    message,
    error: "",
  };
}

export async function saveButtonLabelOnClip(button = {}, action = {}, context = {}, state = {}, playheadMs = 0) {
  const run = ensureRuntime(context);
  const targetClip = findClipForLabelAction(state, playheadMs);
  if (!targetClip?.id) return false;
  const nextClip = normalizeClipInstance(applyCodingButtonToClip(targetClip, button, state.players || []));
  run.store.update(() => ({
    ...state,
    draft: action.nextDraft,
    codingSession: {
      ...(action.nextSession || state.codingSession || {}),
      lastClipId: nextClip.id,
    },
    selectedClipId: nextClip.id,
    status: "saving-clip",
    message: `Applying ${button.label || "label"} to selected clip.`,
    error: "",
  }));
  try {
    const payload = await run.clips.save(toApiClipPayload(nextClip));
    const savedClip = normalizeClipInstance(payload?.clip || nextClip);
    run.store.update((current) => ({
      ...replaceClipInState(current, savedClip),
      status: "ready",
      selectedClipId: savedClip.id,
      codingSession: {
        ...(current.codingSession || {}),
        lastClipId: savedClip.id,
      },
      message: `${button.label || "Label"} applied to selected clip.`,
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...replaceClipInState(current, targetClip),
      status: "error",
      error: error.message || "Could not apply label to selected clip.",
    }));
    return false;
  }
}

export async function saveClipOutcome(outcome, context) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (!videoAnalysisOutcomes.includes(outcome) || state.canEdit === false) return false;
  const playhead = currentPlayheadMs(context, state);
  const pending = pendingOutcomeFor(run, state, playhead);
  if (!pending && state.status === "saving-clip") return false;
  const target = pending ? await waitForPendingTag(run, pending, outcome) : resolveOutcomeTargetClip(state, playhead);
  if (runtime !== run || !sameTagSession(state, run.store.getState()) || (pending && !target)) return false;
  if (!target) {
    run.store.setState({ message: "", error: "Select a clip or move the playhead onto a clip to set its outcome." });
    return false;
  }
  const message = pending ? `${target.subPhase} · ${outcome} saved.` : `Clip marked ${outcome}.`;
  if (target.outcome === outcome) {
    run.store.setState({ status: "ready", message, error: "" });
    return true;
  }
  const nextClip = { ...target, outcome };
  const isCurrent = () => runtime === run && sameTagSession(state, run.store.getState());
  run.store.setState({ status: "saving-clip", message: "", error: "" });
  try {
    const payload = await run.clips.save(toApiClipPayload(nextClip));
    if (!isCurrent()) return false;
    const savedClip = normalizeClipInstance(payload?.clip || nextClip);
    run.store.update((current) => ({
      ...replaceClipInState(current, savedClip),
      status: "ready",
      message,
      error: "",
    }));
    return true;
  } catch (error) {
    if (isCurrent()) run.store.setState({ status: "error", message: "", error: error.message || "Could not save the clip outcome." });
    return false;
  }
}
