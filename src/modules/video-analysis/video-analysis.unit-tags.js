import { ensureRuntime } from "./video-analysis.runtime.js";
import { currentPlayheadMs, videoElement, syncPlaybackControls } from "./video-analysis.context.js";
import {
  defaultMomentTagDurationMs, nextUnitEditorLabel, closeUnitPickerState,
} from "./services/tagPanelStateService.js";
import {
  unitTagOptionsForState, normalizeUnitTagOptions, withUnitTagOptions,
} from "./services/unitTagService.js";
import { momentKeyForTagAction } from "./video-analysis.tag-moments.js";
import { buildUnitOnlyClipPayload, toApiClipPayload } from "./services/clipInstanceService.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { replaceClipInState } from "./video-analysis.clip-trim.js";
import { loadClips } from "./video-analysis.clip-list.js";

export function openUnitCapture(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (!state.match?.id || !state.video?.id) {
    run.store.setState({
      status: "error",
      message: "",
      error: "Link a local match or training video before tagging a unit.",
    });
    return false;
  }
  const currentMs = currentPlayheadMs(context, state);
  const video = videoElement(context);
  if (video) {
    try {
      video.pause();
    } catch {
      // Best-effort pause; the timestamp capture is still valid if playback rejects pause.
    }
  }
  syncPlaybackControls(context, video, false);
  const capture = {
    startMs: Math.max(0, Math.round(Number(currentMs || 0))),
    durationMs: defaultMomentTagDurationMs(state),
    period: state.draft?.period || "1",
    visibility: state.draft?.visibility || state.draft?.clipVisibility || "private",
  };
  run.store.update((current) => ({
    ...current,
    codingSession: {
      ...(current.codingSession || {}),
      mode: "instant",
      unitPickerOpen: true,
      unitCapture: capture,
    },
    timeline: {
      ...(current.timeline || {}),
      playheadMs: capture.startMs,
    },
    message: "Unit timestamp captured. Choose the involved unit.",
    error: "",
  }));
  return true;
}

export function openUnitEditor(context = {}) {
  const run = ensureRuntime(context);
  run.store.update((state) => ({
    ...state,
    codingSession: {
      ...(state.codingSession || {}),
      unitEditorOpen: true,
      unitEditorDraft: unitTagOptionsForState(state),
    },
    message: "",
    error: "",
  }));
  return true;
}

export function updateUnitEditorDraft(index = 0, value = "", context = {}) {
  const run = ensureRuntime(context);
  const draftIndex = Math.max(0, Number(index || 0));
  run.store.update((state) => {
    const draft = Array.isArray(state.codingSession?.unitEditorDraft)
      ? [...state.codingSession.unitEditorDraft]
      : unitTagOptionsForState(state);
    draft[draftIndex] = String(value ?? "");
    return {
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        unitEditorDraft: draft,
      },
    };
  });
  return true;
}

export function addUnitEditorDraftOption(context = {}) {
  const run = ensureRuntime(context);
  run.store.update((state) => {
    const draft = Array.isArray(state.codingSession?.unitEditorDraft)
      ? [...state.codingSession.unitEditorDraft]
      : unitTagOptionsForState(state);
    return {
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        unitEditorOpen: true,
        unitEditorDraft: [...draft, nextUnitEditorLabel(draft)],
      },
      message: "",
      error: "",
    };
  });
  return true;
}

export function removeUnitEditorDraftOption(index = 0, context = {}) {
  const run = ensureRuntime(context);
  const draftIndex = Math.max(0, Number(index || 0));
  run.store.update((state) => {
    const draft = Array.isArray(state.codingSession?.unitEditorDraft)
      ? [...state.codingSession.unitEditorDraft]
      : unitTagOptionsForState(state);
    const nextDraft = draft.filter((_, optionIndex) => optionIndex !== draftIndex);
    return {
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        unitEditorOpen: true,
        unitEditorDraft: nextDraft.length ? nextDraft : [""],
      },
      message: "",
      error: "",
    };
  });
  return true;
}

export function saveUnitEditorOptions(context = {}) {
  const run = ensureRuntime(context);
  run.store.update((state) => {
    const draft = Array.isArray(state.codingSession?.unitEditorDraft)
      ? state.codingSession.unitEditorDraft
      : unitTagOptionsForState(state);
    const options = normalizeUnitTagOptions(draft);
    if (!options.length) {
      return {
        ...state,
        message: "",
        error: "Keep at least one unit button.",
      };
    }
    const currentUnit = String(state.draft?.unit || "").trim();
    const currentLastUnit = String(state.codingSession?.lastUnitTag || "").trim();
    const hasCurrentUnit = !currentUnit || options.includes(currentUnit);
    const hasLastUnit = !currentLastUnit || options.includes(currentLastUnit);
    return {
      ...state,
      template: withUnitTagOptions(state.template || {}, options),
      draft: {
        ...(state.draft || {}),
        unit: hasCurrentUnit ? currentUnit : "",
      },
      codingSession: {
        ...(state.codingSession || {}),
        unitEditorOpen: false,
        unitEditorDraft: [],
        lastUnitTag: hasLastUnit ? currentLastUnit : "",
        templateDirty: true,
      },
      message: "Unit buttons updated.",
      error: "",
    };
  });
  return true;
}

export async function createUnitTagFromCapture(unit = "", context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const label = String(unit || "").trim();
  const capture = state.codingSession?.unitCapture || null;
  if (!capture) return false;
  if (!unitTagOptionsForState(state).includes(label)) return false;
  if (!state.match?.id || !state.video?.id) {
    run.store.setState({ status: "error", message: "", error: "Link a local match or training video before tagging a unit." });
    return false;
  }
  const startMs = Math.max(0, Math.round(Number(capture.startMs || 0)));
  const durationMs = Math.max(1000, Number(capture.durationMs || defaultMomentTagDurationMs(state)));
  const momentKey = momentKeyForTagAction(state, startMs);
  let unitClip = null;
  try {
    unitClip = buildUnitOnlyClipPayload({
      ...state,
      draft: {
        ...(state.draft || {}),
        period: capture.period || state.draft?.period || "1",
        visibility: capture.visibility || state.draft?.visibility || "private",
        clipVisibility: capture.visibility || state.draft?.clipVisibility || "private",
      },
    }, label, startMs, durationMs, {
      momentKey,
      metadata: { source: "unit-button" },
    });
  } catch (error) {
    run.store.setState({ status: "error", message: "", error: error.message || "Could not tag unit." });
    return false;
  }
  run.store.update((current) => ({
    ...current,
    status: "saving-clip",
    codingSession: {
      ...(current.codingSession || {}),
      mode: "instant",
      unitPickerOpen: true,
      lastUnitTag: label,
    },
    draft: {
      ...(current.draft || {}),
      unit: label,
    },
    timeline: {
      ...(current.timeline || {}),
      playheadMs: startMs,
    },
    message: `${label} tagged.`,
    error: "",
  }));
  try {
    const payload = await run.clips.save(toApiClipPayload(unitClip));
    const savedClip = normalizeClipInstance(payload?.clip || unitClip);
    run.store.update((current) => ({
      ...replaceClipInState(closeUnitPickerState(current), savedClip),
      status: "ready",
      selectedClipId: savedClip.id || current.selectedClipId,
      codingSession: {
        ...(current.codingSession || {}),
        mode: "instant",
        unitPickerOpen: false,
        unitCapture: null,
        lastUnitTag: label,
        lastClipId: savedClip.id || current.codingSession?.lastClipId || "",
      },
      timeline: {
        ...(current.timeline || {}),
        playheadMs: startMs,
      },
      message: `${label} unit tag created.`,
      error: "",
    }));
    await loadClips();
    return true;
  } catch (error) {
    run.store.setState({ status: "error", message: "", error: error.message || "Could not tag unit for this moment." });
    return false;
  }
}
