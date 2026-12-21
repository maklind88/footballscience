import { openMiniGamePrincipleCapture } from "./video-analysis.principles.js";
import { openUnitCapture } from "./video-analysis.unit-tags.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { runTagButtonAction } from "./services/tagButtonFeedbackService.js";
import {
  saveClipOutcome, saveButtonLabelOnClip, momentKeyForTagAction, subPhaseTagActionKey,
  reusableSubPhaseClipForTag, selectReusableSubPhaseClipState, pendingSubPhaseTagForMoment,
  inFlightSubPhaseTagKeys, registerPendingSubPhaseTagSave, saveDraftClip, pendingSubPhaseTagSaves,
} from "./video-analysis.tag-moments.js";
import {
  findTemplateButton, canonicalCodingTargetField, buildCodingButtonAction,
} from "./services/codingTemplateService.js";
import { currentPlayheadMs, runtime } from "./video-analysis.context.js";
import {
  needsPitch, pitchRequired, exerciseAt, isTraining, moveSessionClock, afterPlayerTag,
} from "./services/trainingSession.js";
import { buildPlayerOnlyClipPayload, toApiClipPayload } from "./services/clipInstanceService.js";
import { sameTagSession } from "./services/pendingTagOutcome.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { replaceClipInState } from "./video-analysis.clip-trim.js";
import { loadClips } from "./video-analysis.clip-list.js";

export function applyMomentAction(action, context) {
  if (action === "mg") return openMiniGamePrincipleCapture(context);
  if (action === "unit") return openUnitCapture(context);
  const { store } = ensureRuntime(context);
  return runTagButtonAction(store, `outcome:${action}`, () => saveClipOutcome(action, context));
}

export async function applyCodeButton(buttonId = "", context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const button = findTemplateButton(state.template, buttonId);
  if (!button) return false;
  const targetField = canonicalCodingTargetField(button.targetField || button.type || "");
  if (targetField === "outcome") return applyMomentAction(button.value, context);
  const currentMs = currentPlayheadMs(context, state);
  if (needsPitch(state, currentMs)) {
    run.store.setState({ error: pitchRequired, message: "" });
    return false;
  }
  const action = buildCodingButtonAction(state, button, currentMs);
  if (!action.shouldCreateClip && button.appliesLabel) {
    const savedOnClip = await saveButtonLabelOnClip(button, action, context, state, currentMs);
    if (savedOnClip) return true;
  }
  const nextState = {
    ...state,
    draft: action.shouldCreateClip && isTraining(state)
      ? { ...action.nextDraft, metadata: { ...action.nextDraft.metadata, taggedAtMs: currentMs } }
      : action.nextDraft,
    codingSession: action.nextSession,
    timeline: {
      ...(state.timeline || {}),
      playheadMs: currentMs,
    },
    message: action.message,
    error: "",
  };
  if (action.shouldCreateClip && state.match?.id && state.video?.id) {
    if (targetField === "subPhase") {
      const startMs = Math.max(0, Math.round(Number(action.nextDraft?.startMs ?? currentMs)));
      const endMs = Math.max(startMs + 1000, Math.round(Number(action.nextDraft?.endMs ?? startMs + 15000)));
      const momentKey = momentKeyForTagAction(state, isTraining(state) || exerciseAt(state, currentMs) ? currentMs : startMs);
      const subPhaseActionKey = subPhaseTagActionKey(state, button, startMs, endMs, momentKey);
      const reusableSubPhaseClip = reusableSubPhaseClipForTag(nextState, action.nextDraft?.subPhase, startMs, endMs);
      if (reusableSubPhaseClip?.id) {
        run.store.update((current) => selectReusableSubPhaseClipState(
          current,
          reusableSubPhaseClip,
          startMs,
          `${button.label || "Sub-phase"} already tagged for this moment.`
        ));
        return true;
      }
      const pendingSubPhaseTag = pendingSubPhaseTagForMoment(nextState, action.nextDraft?.subPhase, startMs);
      if (pendingSubPhaseTag?.promise) {
        const savedPendingClip = await pendingSubPhaseTag.promise;
        if (savedPendingClip?.id) {
          run.store.update((current) => selectReusableSubPhaseClipState(
            current,
            savedPendingClip,
            startMs,
            `${button.label || "Sub-phase"} already tagged for this moment.`
          ));
          return true;
        }
        return false;
      }
      if (inFlightSubPhaseTagKeys.has(subPhaseActionKey)) {
        return true;
      }
      inFlightSubPhaseTagKeys.add(subPhaseActionKey);
      const pendingSave = registerPendingSubPhaseTagSave(subPhaseActionKey, nextState, action.nextDraft?.subPhase, startMs, endMs);
      const subPhaseState = {
        ...nextState,
        draft: {
          ...(nextState.draft || {}),
          playerId: "",
          playerIds: [],
          metadata: {
            ...(nextState.draft?.metadata && typeof nextState.draft.metadata === "object" ? nextState.draft.metadata : {}),
            clipKind: "subPhase",
            taggedAtMs: currentMs,
            momentKey,
            source: "sub-phase-button",
          },
        },
      };
      run.pendingOutcome = { state: subPhaseState, promise: pendingSave.promise };
      try {
        run.store.update(() => subPhaseState);
        const savedSubPhaseClip = await saveDraftClip(context, subPhaseState, { autoPhase: true });
        pendingSave.resolve(savedSubPhaseClip || false);
        return Boolean(savedSubPhaseClip);
      } finally {
        if (run.pendingOutcome?.state === subPhaseState) run.pendingOutcome = null;
        pendingSubPhaseTagSaves.delete(subPhaseActionKey);
        inFlightSubPhaseTagKeys.delete(subPhaseActionKey);
      }
    }
    run.store.update(() => nextState);
    return Boolean(await saveDraftClip(context, nextState));
  }
  if (action.shouldCreateClip && (!state.match?.id || !state.video?.id)) {
    run.store.update(() => ({
      ...nextState,
      message: "",
      error: "Link a local match or training video before creating timeline tags.",
    }));
    return false;
  }
  run.store.update(() => nextState);
  return true;
}

function playerLabel(player = {}) {
  return String(player.name || player.playerName || player.player_label || player.id || "Player").trim();
}

export async function applyPlayerQuickTag(playerId = "", context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const ids = Array.isArray(playerId) ? playerId : [String(playerId || "").trim()];
  const players = (state.players || []).filter(item => ids.includes(item.id || item.playerId || item.player_id));
  if (!players.length || players.length !== ids.length) {
    run.store.setState({ status: "error", message: "", error: "Player is not available in the current squad." });
    return false;
  }
  const id = players.length === 1 ? ids[0] : "";
  const label = id ? playerLabel(players[0]) : players.length + " players";
  if (!state.match?.id || !state.video?.id) {
    run.store.setState({ status: "error", message: "", error: "Link a local match or training video before tagging players." });
    return false;
  }

  const currentMs = currentPlayheadMs(context, state);
  if (needsPitch(state, currentMs)) {
    run.store.setState({ error: pitchRequired, message: "" });
    return false;
  }
  if (isTraining(state) && exerciseAt(state, currentMs)?.id !== exerciseAt(state, state.timeline?.playheadMs ?? 0)?.id) {
    run.store.update(current => ({ ...moveSessionClock(current, currentMs), message: "", error: "Exercise changed. Select players again." }));
    return false;
  }
  const durationMs = Math.max(1000, Number(state.template?.defaultClipDurationMs || state.codingSession?.defaultClipDurationMs || 15000));
  const momentKey = momentKeyForTagAction(state, currentMs);
  let playerClip = null;
  try {
    playerClip = buildPlayerOnlyClipPayload(state, players, currentMs, durationMs, {
      momentKey,
      metadata: { source: "player-button", ...(isTraining(state) ? { taggedAtMs: currentMs } : {}) },
    });
  } catch (error) {
    run.store.setState({ status: "error", message: "", error: error.message || "Could not tag player." });
    return false;
  }

  run.store.update((current) => ({
    ...current,
    status: "saving-clip",
    codingSession: {
      ...(current.codingSession || {}),
      mode: "instant",
      activePlayerId: id,
      lastPlayerTagId: id,
    },
    timeline: {
      ...(current.timeline || {}),
      playheadMs: currentMs,
    },
    message: `Saving ${label}...`,
    error: "",
  }));
  try {
    const payload = await run.clips.save(toApiClipPayload(playerClip));
    if (runtime !== run || !sameTagSession(state, run.store.getState())) return true;
    const savedClip = normalizeClipInstance(payload?.clip || playerClip);
    run.store.update((current) => ({
      ...replaceClipInState(current, savedClip),
      playerSelection: afterPlayerTag(current, ids, payload?.clip?.id),
      status: "ready",
      selectedClipId: savedClip.id || current.selectedClipId,
      codingSession: {
        ...(current.codingSession || {}),
        mode: "instant",
        activePlayerId: id,
        lastPlayerTagId: id,
        lastClipId: savedClip.id || current.codingSession?.lastClipId || "",
      },
      message: payload.idpClipBank?.failed || payload.idpClipBank?.ok === false
        ? "Tag saved. Some player clip banks could not be updated."
        : id ? `${label} player tag created.` : `Tagged ${label}.`,
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    if (runtime === run && sameTagSession(state, run.store.getState())) {
      run.store.setState({ status: "error", message: "", error: error.message || "Could not tag player for this moment." });
    }
    return false;
  }
}
