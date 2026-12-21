import { currentPlayheadMs, runtime, videoElement, syncPlaybackControls } from "./video-analysis.context.js";
import { findClipForLabelAction, buildMomentKey } from "./video-analysis.tag-moments.js";
import {
  clipMiniGamePrincipleIds, uniqueMiniGamePrincipleIds, withMiniGamePrinciples,
  subPhaseForMiniGamePrinciple, miniGamePrincipleLabel,
} from "./services/miniGamePrincipleService.js";
import {
  isPickerMiniGamePrincipleId, pickerVisibleMiniGamePrincipleIds, closeMiniGamePrinciplePickerState,
  buildMiniGamePrincipleCapture, defaultMomentTagDurationMs, patchMiniGamePrincipleDraftState,
} from "./services/tagPanelStateService.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import {
  toApiClipPayload, isMiniGamePrincipleOnlyClip, buildClipPayload,
} from "./services/clipInstanceService.js";
import { replaceClipInState, findClipInStateById } from "./video-analysis.clip-trim.js";
import { loadClips } from "./video-analysis.clip-list.js";
import { phaseForSubPhase } from "./services/footballLanguageService.js";
import { findReusableSameCategoryClip, sameMomentTagWindowMs } from "./services/codingInteractionService.js";

function activeMiniGamePrincipleIds(state = {}) {
  const playheadMs = currentPlayheadMs(runtime?.context || {}, state);
  const targetClip = findClipForLabelAction(state, playheadMs);
  if (targetClip?.id) return clipMiniGamePrincipleIds(targetClip);
  return uniqueMiniGamePrincipleIds([
    ...(Array.isArray(state.codingSession?.miniGamePrincipleDraftIds) ? state.codingSession.miniGamePrincipleDraftIds : []),
    ...(Array.isArray(state.draft?.miniGamePrincipleIds) ? state.draft.miniGamePrincipleIds : []),
    state.draft?.miniGamePrincipleId,
  ]);
}

function toggledMiniGamePrincipleIds(state = {}, id = "") {
  const principleId = String(id || "").trim();
  if (!isPickerMiniGamePrincipleId(principleId)) return null;
  const currentIds = pickerVisibleMiniGamePrincipleIds(state.codingSession?.miniGamePrincipleDraftIds || activeMiniGamePrincipleIds(state));
  const selected = new Set(currentIds);
  if (selected.has(principleId)) selected.delete(principleId);
  else selected.add(principleId);
  return pickerVisibleMiniGamePrincipleIds([...selected]);
}

export async function saveMiniGamePrinciplesForActiveClip(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (state.codingSession?.miniGamePrincipleCapture) {
    run.store.update((current) => closeMiniGamePrinciplePickerState(current));
    return true;
  }
  const ids = pickerVisibleMiniGamePrincipleIds(state.codingSession?.miniGamePrincipleDraftIds || []);
  const targetClip = findClipForLabelAction(state, currentPlayheadMs(context, state));
  if (!targetClip?.id) {
    run.store.update((current) => ({
      ...current,
      draft: {
        ...(current.draft || {}),
        miniGamePrincipleId: ids[0] || "",
        miniGamePrincipleIds: ids,
      },
      codingSession: {
        ...(current.codingSession || {}),
        miniGamePrincipleDraftIds: ids,
        miniGamePrinciplePickerOpen: false,
      },
      message: ids.length ? "MG principles ready for next tag." : "MG principles cleared for next tag.",
      error: "",
    }));
    return true;
  }
  const nextClip = normalizeClipInstance(withMiniGamePrinciples(targetClip, ids));
  run.store.update((current) => ({
    ...current,
    status: "saving-clip",
    selectedClipId: nextClip.id,
    message: "Saving MG principles.",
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
        miniGamePrincipleDraftIds: clipMiniGamePrincipleIds(savedClip),
        miniGamePrinciplePickerOpen: false,
      },
      message: ids.length ? "MG principles saved to clip." : "MG principles cleared from clip.",
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...replaceClipInState(current, targetClip),
      status: "error",
      error: error.message || "Could not save MG principles.",
    }));
    return false;
  }
}

export function openMiniGamePrincipleCapture(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (!state.match?.id || !state.video?.id) {
    run.store.setState({
      status: "error",
      message: "",
      error: "Link a local match or training video before tagging MG principles.",
    });
    return false;
  }
  const currentMs = currentPlayheadMs(context, state);
  const video = videoElement(context);
  if (video) {
    try {
      video.pause();
    } catch {
      // Pausing is best-effort here; timestamp capture should still open if the browser rejects it.
    }
  }
  syncPlaybackControls(context, video, false);
  const targetClip = findClipForLabelAction(state, currentMs);
  const capture = { ...buildMiniGamePrincipleCapture(state, currentMs, targetClip), targetClipId: "" };
  run.store.update((current) => ({
    ...current,
    codingSession: {
      ...(current.codingSession || {}),
      mode: "instant",
      miniGamePrinciplePickerOpen: true,
      miniGamePrincipleDraftIds: [],
      miniGamePrincipleSearch: "",
      miniGamePrincipleCapture: capture,
    },
    timeline: {
      ...(current.timeline || {}),
      playheadMs: capture.startMs,
    },
    message: "MG timestamp captured. Choose one or more principles.",
    error: "",
  }));
  return true;
}

async function createMiniGamePrincipleTagFromCapture(principleId = "", context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const id = String(principleId || "").trim();
  const capture = state.codingSession?.miniGamePrincipleCapture || null;
  if (!capture) return false;
  if (!isPickerMiniGamePrincipleId(id)) return false;
  if (!state.match?.id || !state.video?.id) {
    run.store.setState({
      status: "error",
      message: "",
      error: "Link a local match or training video before tagging MG principles.",
    });
    return false;
  }
  const startMs = Math.max(0, Math.round(Number(capture.startMs || 0)));
  const durationMs = Math.max(1000, Number(capture.durationMs || defaultMomentTagDurationMs(state)));
  const endMs = startMs + durationMs;
  const subPhase = subPhaseForMiniGamePrinciple(id, capture.targetClipId ? capture.subPhase : "")
    || capture.subPhase
    || state.draft?.subPhase
    || "";
  const phase = phaseForSubPhase(subPhase, capture.phase || state.draft?.phase || "");
  const label = miniGamePrincipleLabel(id) || "MG principle";
  const targetClip = findClipInStateById(state, capture.targetClipId);
  const captureTargetIsMiniGameClip = Boolean(targetClip?.id && isMiniGamePrincipleOnlyClip(targetClip));
  const reusableMiniGameClip = findReusableSameCategoryClip(state, {
    laneMode: "miniGamePrinciple",
    label,
    startMs,
    endMs,
    toleranceMs: sameMomentTagWindowMs,
  });
  const targetPrincipleClip = captureTargetIsMiniGameClip
    ? targetClip
    : (reusableMiniGameClip?.id && isMiniGamePrincipleOnlyClip(reusableMiniGameClip) ? reusableMiniGameClip : null);
  const baseIds = pickerVisibleMiniGamePrincipleIds(
    state.codingSession?.miniGamePrincipleDraftIds?.length
      ? state.codingSession.miniGamePrincipleDraftIds
      : targetPrincipleClip
        ? clipMiniGamePrincipleIds(targetPrincipleClip)
        : []
  );
  const selectedIds = new Set(baseIds);
  const adding = !selectedIds.has(id) || !captureTargetIsMiniGameClip;
  if (adding) selectedIds.add(id);
  else selectedIds.delete(id);
  const nextIds = pickerVisibleMiniGamePrincipleIds([...selectedIds]);

  if (targetPrincipleClip?.id) {
    const nextClip = normalizeClipInstance(withMiniGamePrinciples(targetPrincipleClip, nextIds));
    run.store.update((current) => ({
      ...replaceClipInState(patchMiniGamePrincipleDraftState(current, nextIds), nextClip),
      status: "saving-clip",
      selectedClipId: nextClip.id,
      codingSession: {
        ...(current.codingSession || {}),
        miniGamePrincipleDraftIds: nextIds,
        miniGamePrinciplePickerOpen: true,
        miniGamePrincipleCapture: { ...capture, targetClipId: nextClip.id || capture.targetClipId || "" },
        lastClipId: nextClip.id,
      },
      message: `${label} ${adding ? "tagged on clip." : "removed from clip."}`,
      error: "",
    }));
    try {
      const payload = await run.clips.save(toApiClipPayload(nextClip));
      const savedClip = normalizeClipInstance(payload?.clip || nextClip);
      const savedIds = pickerVisibleMiniGamePrincipleIds(clipMiniGamePrincipleIds(savedClip));
      run.store.update((current) => ({
        ...replaceClipInState(current, savedClip),
        status: "ready",
        selectedClipId: savedClip.id,
        codingSession: {
          ...(current.codingSession || {}),
          miniGamePrincipleDraftIds: savedIds,
          miniGamePrinciplePickerOpen: true,
          miniGamePrincipleCapture: { ...capture, targetClipId: savedClip.id || nextClip.id || capture.targetClipId || "" },
          lastClipId: savedClip.id,
        },
        message: savedIds.length ? "MG principles saved to clip." : "MG principles cleared from clip.",
        error: "",
      }));
      await loadClips();
      return true;
    } catch (error) {
      run.store.update((current) => ({
        ...replaceClipInState(current, targetPrincipleClip),
        status: "error",
        error: error.message || "Could not save MG principles.",
      }));
      return false;
    }
  }

  if (!nextIds.length) {
    run.store.update((current) => ({
      ...patchMiniGamePrincipleDraftState(current, nextIds),
      message: "No MG principles selected for this timestamp.",
      error: "",
    }));
    return true;
  }
  const nextState = {
    ...state,
    draft: {
      ...(state.draft || {}),
      startMs,
      endMs,
      period: capture.period || state.draft?.period || "1",
      phase,
      subPhase,
      teamPrincipleId: capture.teamPrincipleId || state.draft?.teamPrincipleId || "",
      outcome: capture.outcome || state.draft?.outcome || "",
      playerId: capture.playerId || state.draft?.playerId || "",
      playerRole: capture.playerRole || state.draft?.playerRole || "primary",
      unit: capture.unit || state.draft?.unit || "",
      pitchZone: capture.pitchZone || state.draft?.pitchZone || "",
      pressure: capture.pressure || state.draft?.pressure || "",
      decision: capture.decision || state.draft?.decision || "",
      execution: capture.execution || state.draft?.execution || "",
      visibility: capture.visibility || state.draft?.visibility || "private",
      clipVisibility: capture.visibility || state.draft?.clipVisibility || "private",
      miniGamePrincipleId: nextIds[0] || "",
      miniGamePrincipleIds: nextIds,
      tags: "",
      note: "",
      metadata: {
        clipKind: "miniGamePrinciple",
        momentKey: buildMomentKey(state, startMs),
        source: "mg-principle-capture",
      },
    },
    codingSession: {
      ...(state.codingSession || {}),
      mode: "instant",
      preRollMs: 0,
      postRollMs: durationMs,
      miniGamePrincipleDraftIds: nextIds,
      miniGamePrinciplePickerOpen: true,
      miniGamePrincipleCapture: capture,
    },
    timeline: {
      ...(state.timeline || {}),
      playheadMs: startMs,
    },
    message: `${label} ${adding ? "selected for timestamp." : "removed from timestamp."}`,
    error: "",
  };
  try {
    const clip = buildClipPayload(nextState);
    run.store.update(() => ({ ...nextState, status: "saving-clip" }));
    const payload = await run.clips.save(toApiClipPayload(clip));
    const savedClip = normalizeClipInstance(payload?.clip || clip);
    const savedIds = pickerVisibleMiniGamePrincipleIds(clipMiniGamePrincipleIds(savedClip));
    run.store.update((current) => ({
      ...current,
      draft: {
        ...(current.draft || {}),
        startMs,
        endMs,
        miniGamePrincipleId: savedIds[0] || "",
        miniGamePrincipleIds: savedIds,
      },
      codingSession: {
        ...(current.codingSession || {}),
        mode: "instant",
        preRollMs: 0,
        postRollMs: durationMs,
        miniGamePrincipleDraftIds: savedIds,
        miniGamePrinciplePickerOpen: true,
        miniGamePrincipleSearch: current.codingSession?.miniGamePrincipleSearch || state.codingSession?.miniGamePrincipleSearch || "",
        miniGamePrincipleCapture: { ...capture, targetClipId: savedClip.id || "" },
        lastClipId: savedClip.id || current.codingSession?.lastClipId || "",
      },
      selectedClipId: savedClip.id || current.selectedClipId,
      status: "ready",
      timeline: {
        ...(current.timeline || {}),
        playheadMs: startMs,
      },
      message: "MG principles saved to timestamp.",
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    run.store.setState({ status: "error", message: "", error: error.message || "Could not save MG principles." });
    return false;
  }
}

export async function toggleMiniGamePrincipleForActiveClip(principleId = "", context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (state.codingSession?.miniGamePrincipleCapture) {
    return createMiniGamePrincipleTagFromCapture(principleId, context);
  }
  const ids = toggledMiniGamePrincipleIds(state, principleId);
  if (!ids) return false;
  const targetClip = findClipForLabelAction(state, currentPlayheadMs(context, state));
  if (!targetClip?.id) {
    run.store.update((current) => ({
      ...patchMiniGamePrincipleDraftState(current, ids),
      message: ids.length ? "MG principles ready for next tag." : "MG principles cleared for next tag.",
      error: "",
    }));
    return true;
  }
  const nextClip = normalizeClipInstance(withMiniGamePrinciples(targetClip, ids));
  const label = miniGamePrincipleLabel(principleId) || "MG principle";
  run.store.update((current) => ({
    ...replaceClipInState(patchMiniGamePrincipleDraftState(current, ids), nextClip),
    status: "saving-clip",
    selectedClipId: nextClip.id,
    codingSession: {
      ...(current.codingSession || {}),
      miniGamePrincipleDraftIds: ids,
      miniGamePrinciplePickerOpen: true,
      lastClipId: nextClip.id,
    },
    message: `${label} ${ids.includes(principleId) ? "tagged on clip." : "removed from clip."}`,
    error: "",
  }));
  try {
    const payload = await run.clips.save(toApiClipPayload(nextClip));
    const savedClip = normalizeClipInstance(payload?.clip || nextClip);
    const savedIds = pickerVisibleMiniGamePrincipleIds(clipMiniGamePrincipleIds(savedClip));
    run.store.update((current) => ({
      ...replaceClipInState(current, savedClip),
      status: "ready",
      selectedClipId: savedClip.id,
      codingSession: {
        ...(current.codingSession || {}),
        miniGamePrincipleDraftIds: savedIds,
        miniGamePrinciplePickerOpen: true,
        lastClipId: savedClip.id,
      },
      message: savedIds.length ? "MG principles saved to clip." : "MG principles cleared from clip.",
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...replaceClipInState(current, targetClip),
      status: "error",
      error: error.message || "Could not save MG principles.",
    }));
    return false;
  }
}
