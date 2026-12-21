import { normalizeMediaAngle } from "../domain/mediaAngle.model.js";
import { createLocalVideoReference, localVideoIdentifierForFile, revokeLocalVideoReference } from "../services/localVideoBridgeService.js";
import {
  cancelLocalMediaExport,
  downloadLocalMediaExport,
  downloadLocalMediaManifest,
  renderLocalMediaExport,
} from "../services/localMediaExportService.js";
import {
  mediaSourcePayload,
  persistedMediaAnglePayload,
  replaceMediaAngle,
} from "../services/mediaAnglePersistenceService.js";
import { buildMediaOverlaySpec } from "../services/mediaOverlayExportService.js";
import {
  activeMediaAngle,
  mediaPatch,
  buildMediaExportManifest,
  manifestSha256,
  mediaAnglesForState,
  mediaReferenceForAngle,
  normalizedReplayRange,
  primaryMediaAngleForState,
} from "../services/mediaProductionService.js";
import { angleCoversMatchTime, matchTimeToAngleTime, relativePlaybackRate, secondaryClock } from "../services/multiAngleSyncService.js";
import { isSameVideoSession } from "../services/localVideoSessionService.js";
import { eventElement } from "../video-analysis.dom-events.js";
import { createMediaCameraController } from "./mediaCameraController.js";
import { openCameraSync } from "../components/CameraSync.js";

function localId(prefix = "angle") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
}

export function createMediaProductionController(options = {}) {
  const getState = options.getState || (() => ({}));
  const updateState = options.updateState || (() => {});
  const getVideoElement = options.getVideoElement || (() => null);
  const getRoot = options.getRoot || (() => null);
  const win = () => options.getWindow?.() || globalThis.window;
  let activeJob = null;
  let exportAbort = null;
  let angleFilePicker = null;
  const camera = createMediaCameraController({ ...options, getWindow: win, syncSecondaryVideos });

  function seekAfterPaint(matchMs = 0, play = false) {
    win()?.requestAnimationFrame?.(() => {
      options.seekToMatchMs?.(matchMs);
      const video = getVideoElement();
      if (play) video?.play?.().catch?.(() => {});
      syncSecondaryVideos(video);
    });
  }

  async function initialize(force = false) {
    const state = getState();
    const isCurrent = () => isSameVideoSession(state, getState());
    const matchId = state.match?.id || state.video?.match_id || "";
    if (!matchId || (!force && state.mediaProduction?.loadedMatchId === matchId)) return false;
    updateState((current) => mediaPatch(current, { status: "loading", loadedMatchId: matchId, error: "" }));
    try {
      const payload = await options.repository.workspace(matchId);
      if (!isCurrent()) return false;
      let angles = Array.isArray(payload.angles) ? payload.angles.map(normalizeMediaAngle) : [];
      if (!angles.length) {
        const primary = primaryMediaAngleForState(getState());
        if (primary.matchId && primary.videoId && primary.sourceId) {
          try {
            const saved = await options.repository.saveAngle(persistedMediaAnglePayload(primary));
            if (saved.angle) angles = [normalizeMediaAngle(saved.angle)];
          } catch {
            angles = [];
          }
        }
      }
      if (!isCurrent()) return false;
      updateState((current) => mediaPatch(current, {
        status: "ready",
        angles,
        exports: payload.exports || [],
        loadedMatchId: matchId,
        activeAngleId: angles.some((angle) => angle.id === current.mediaProduction?.activeAngleId)
          ? current.mediaProduction.activeAngleId
          : angles.find((angle) => angle.primary)?.id || current.mediaProduction?.activeAngleId || "",
        error: "",
      }));
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      updateState((current) => mediaPatch(current, { status: "ready", loadedMatchId: matchId, error: error.message || "Media metadata could not be loaded." }));
      return false;
    }
  }

  function openPanel(panel = "angles") {
    const anglePreviewMs = options.getCurrentMatchMs?.() ?? getState().timeline?.playheadMs ?? 0;
    updateState((state) => mediaPatch(state, {
      panelOpen: panel === "toggle" ? !state.mediaProduction?.panelOpen : true,
      panel: panel === "toggle" ? "angles" : panel,
      anglePreviewMs,
      angleSettingsOpen: false,
      error: "",
    }));
    void initialize();
    return true;
  }

  async function persistAngle(angle = {}) {
    if (!angle.matchId || !angle.videoId || !angle.sourceId) return angle;
    const payload = await options.repository.saveAngle(persistedMediaAnglePayload(angle));
    return normalizeMediaAngle(payload.angle || angle);
  }

  function pickAngleFile(targetId = "") {
    const doc = getRoot()?.ownerDocument;
    if (!doc?.body) return false;
    const before = getState();
    angleFilePicker?.remove();
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = "video/*";
    input.hidden = true;
    angleFilePicker = input;
    const clean = () => {
      input.remove();
      if (angleFilePicker === input) angleFilePicker = null;
    };
    input.addEventListener("cancel", clean, { once: true });
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      clean();
      if (file && isSameVideoSession(before, getState())) void connectAngleFile(file, targetId);
    }, { once: true });
    // Keep the input alive when playback or metadata repaints the dialog.
    doc.body.appendChild(input);
    input.click();
    return true;
  }

  async function connectAngleFile(file, targetId = "", overrides = {}) {
    const before = getState();
    if (!file || before.mediaProduction?.angleFileBusy || before.mediaProduction?.portable?.playback?.active) return false;
    const isCurrent = () => isSameVideoSession(before, getState());
    const attach = (angle, reference, adding) => {
      const state = getState();
      const matchMs = options.getCurrentMatchMs?.() ?? state.timeline?.playheadMs ?? 0;
      const video = getVideoElement();
      const playing = Boolean(video && !video.paused && !video.ended);
      const refresh = activeMediaAngle(state)?.id === angle.id;
      updateState(current => mediaPatch(adding ? replaceMediaAngle(current, angle) : current, {
        angleRefs: { ...(current.mediaProduction?.angleRefs || {}), [angle.id]: reference },
        angleFileBusy: false,
      }));
      camera.selectAngle(angle.id, { matchMs, playing, refresh });
    };
    updateState(state => mediaPatch(state, { angleFileBusy: true, error: "" }));
    let reference;
    let attached = false;
    try {
      const identifier = await localVideoIdentifierForFile(file);
      if (!isCurrent()) return false;
      const angles = mediaAnglesForState(getState());
      const target = targetId ? angles.find(angle => angle.id === targetId) : null;
      if (targetId && (!target || target.primary)) throw new Error("Camera angle could not be found.");
      if (target?.localVideoIdentifier && target.localVideoIdentifier !== identifier) {
        throw new Error("This file does not match the saved camera angle.");
      }
      if (angles.some(angle => angle.id !== targetId && angle.localVideoIdentifier === identifier)
          || (target && mediaReferenceForAngle(getState(), target)?.objectUrl)) {
        throw new Error("This file is already linked. Choose a separate recording for another camera angle.");
      }
      reference = await createLocalVideoReference(file, win());
      if (!isCurrent()) return false;
      if (target) {
        attach(target, reference, false);
        attached = true;
        return true;
      }
      const role = overrides.role || "tactical";
      const label = overrides.label || reference.displayName.replace(/\.[^.]+$/, "");
      let source = null;
      try { source = await options.createLocalSource(mediaSourcePayload(reference, before)); } catch { source = null; }
      if (!isCurrent()) return false;
      let angle = normalizeMediaAngle({
        id: localId("angle"),
        matchId: source?.video?.match_id || before.match?.id || "",
        videoId: source?.video?.id || "",
        sourceId: source?.source?.id || "",
        label,
        role,
        localVideoIdentifier: reference.localVideoIdentifier,
        durationMs: reference.durationMs,
        syncOffsetMs: Number(overrides.syncOffsetMs) || 0,
        status: "available",
        syncConfidence: 0,
        metadata: { sourceId: source?.source?.id || "", deviceLocal: true, ...(overrides.metadata || {}) },
      });
      try { angle = await persistAngle(angle); } catch { /* Local angle remains usable. */ }
      if (!isCurrent()) return false;
      attach({ ...angle, localVideoIdentifier: reference.localVideoIdentifier }, reference, true);
      attached = true;
      if (!angle.revision) updateState(state => mediaPatch(state, { error: "Angle connected locally. Metadata sync is pending." }));
      return true;
    } catch (error) {
      if (isCurrent()) updateState(state => mediaPatch(state, { error: error.message || "Camera angle could not be connected." }));
      return false;
    } finally {
      if (reference && !attached) revokeLocalVideoReference(reference, win());
      if (isCurrent() && getState().mediaProduction?.angleFileBusy) {
        updateState(state => mediaPatch(state, { angleFileBusy: false }));
      }
    }
  }

  async function updateAngle(id = "", field = "", value = "") {
    const state = getState();
    const matchMs = options.getCurrentMatchMs?.() ?? state.timeline?.playheadMs ?? 0;
    const angle = mediaAnglesForState(state).find((entry) => entry.id === id);
    if (!angle) return false;
    const patch = field === "syncOffsetSeconds"
      ? { syncOffsetMs: Math.round((Number(value) || 0) * 1000), syncConfidence: 0.8 }
      : field === "driftPpm"
        ? { driftPpm: Number(value) || 0 }
        : { [field]: value };
    let updated = normalizeMediaAngle({ ...angle, ...patch });
    updateState((current) => replaceMediaAngle(current, updated));
    try {
      updated = await persistAngle(updated);
      updateState((current) => replaceMediaAngle(current, updated));
    } catch (error) {
      updateState((current) => mediaPatch(current, { error: error.message || "Angle settings could not be synced." }));
    }
    seekAfterPaint(matchMs);
    return true;
  }

  function updateReplay(patch = {}) {
    updateState((state) => mediaPatch(state, { replay: normalizedReplayRange(state, patch), error: "" }));
    return true;
  }

  function markReplay(edge = "in") {
    const atMs = Math.max(0, Math.round(options.getCurrentMatchMs?.() ?? getState().timeline?.playheadMs ?? 0));
    const replay = getState().mediaProduction?.replay || {};
    return updateReplay(edge === "out"
      ? { outMs: Math.max((replay.inMs ?? 0) + 1, atMs) }
      : { inMs: Math.min(atMs, replay.outMs == null ? atMs : Math.max(0, replay.outMs - 1)) });
  }

  function playReplay() {
    const replay = normalizedReplayRange(getState());
    if (replay.inMs == null || replay.outMs == null) return false;
    seekAfterPaint(replay.inMs, true);
    return true;
  }

  function syncSecondaryVideos(mainVideo = getVideoElement()) {
    const state = getState();
    const matchMs = options.getCurrentMatchMs?.() ?? state.timeline?.playheadMs ?? 0;
    const playing = Boolean(mainVideo && !mainVideo.paused && !mainVideo.ended);
    const videos = getRoot()?.querySelectorAll?.("[data-video-analysis-media-secondary]");
    if (!videos?.length) return;
    const angles = mediaAnglesForState(state);
    const mainAngle = activeMediaAngle(state);
    videos.forEach((video) => {
      const angle = angles.find((entry) => entry.id === video.dataset.videoAnalysisMediaSecondary);
      if (!angle) return;
      const targetSeconds = matchTimeToAngleTime(matchMs, angle) / 1000;
      const missing = !angleCoversMatchTime(matchMs, angle) || targetSeconds >= video.duration;
      video.parentElement?.classList.toggle("is-out-of-range", missing);
      if (missing) {
        video.pause?.();
        return;
      }
      const baseRate = relativePlaybackRate(mainVideo?.playbackRate, mainAngle, angle);
      const { rate, seek } = secondaryClock(baseRate, targetSeconds - Number(video.currentTime || 0), playing);
      if (seek) {
        try { video.currentTime = targetSeconds; } catch { /* Metadata may still be loading. */ }
      }
      video.muted = true;
      if (Math.abs(video.playbackRate - rate) > .000001) video.playbackRate = rate;
      if (playing) video.play?.().catch?.(() => {});
      else video.pause?.();
    });
  }

  function handleVideoTimeUpdate(video = getVideoElement()) {
    const state = getState();
    const replay = normalizedReplayRange(state);
    const matchMs = options.getCurrentMatchMs?.() ?? state.timeline?.playheadMs ?? 0;
    if (replay.outMs != null && matchMs >= replay.outMs) {
      if (replay.loop && replay.inMs != null) seekAfterPaint(replay.inMs, true);
      else {
        video?.pause?.();
        if (replay.outMs != null) options.seekToMatchMs?.(replay.outMs);
      }
    }
    syncSecondaryVideos(video);
  }

  async function renderExport() {
    const state = getState();
    const angle = activeMediaAngle(state);
    const reference = mediaReferenceForAngle(state, angle);
    if (!reference?.objectUrl) {
      updateState((current) => mediaPatch(current, { error: "Reconnect the active camera angle before exporting." }));
      return false;
    }
    const draft = state.mediaProduction?.export || {};
    const draftManifest = buildMediaExportManifest(state, { title: draft.title, preset: draft.preset });
    const overlaySpec = buildMediaOverlaySpec(state, {
      range: draftManifest.range,
      preset: draftManifest.preset,
    });
    exportAbort = new AbortController();
    activeJob = null;
    updateState((current) => mediaPatch(current, { export: { ...draft, id: draftManifest.exportId, status: "rendering", stage: "compositing", progress: 0.01, result: null, error: "" }, error: "" }));
    try {
      const overlaySha256 = overlaySpec.primitives.length
        ? await manifestSha256(overlaySpec, win()?.crypto || globalThis.crypto)
        : "";
      const manifest = {
        ...draftManifest,
        analysis: {
          ...draftManifest.analysis,
          compositeMode: overlaySpec.primitives.length ? "burn-in" : "source-only",
          compositePrimitiveCount: overlaySpec.primitives.length,
          overlaySha256,
          overlayTruncated: overlaySpec.truncated,
        },
      };
      let result = await renderLocalMediaExport({
        manifest,
        overlaySpec,
        videoRef: reference,
        win: win(),
        signal: exportAbort.signal,
        onQueued: (job) => { activeJob = job; },
        onProgress: (progress) => updateState((current) => mediaPatch(current, {
          export: { ...(current.mediaProduction?.export || {}), status: "rendering", stage: progress.stage, progress: progress.ratio },
        })),
      });
      let warning = "";
      try {
        const saved = await options.repository.saveExportManifest({
          matchId: manifest.source.matchId,
          videoId: manifest.source.videoId,
          sourceId: manifest.source.sourceId,
          angleId: angle?.revision ? angle.id : "",
          presentationId: manifest.analysis.presentationId,
          presentationItemId: manifest.analysis.presentationItemId,
          clipId: manifest.analysis.clipId,
          title: manifest.title,
          startMs: manifest.range.startMs,
          endMs: manifest.range.endMs,
          preset: manifest.preset,
          manifestSha256: result.manifestSha256,
          outputSha256: result.sha256,
          outputSizeBytes: result.sizeBytes,
          renderedAt: new Date().toISOString(),
          layerSummary: manifest.analysis,
        });
        result = { ...result, exportManifestId: saved?.exportManifest?.id || "" };
      } catch {
        warning = "Render complete. Central export metadata is pending sync.";
      }
      updateState((current) => mediaPatch(current, {
        export: { ...(current.mediaProduction?.export || {}), status: "ready", stage: "complete", progress: 1, result, error: "" },
        error: warning,
      }));
      return true;
    } catch (error) {
      updateState((current) => mediaPatch(current, {
        export: { ...(current.mediaProduction?.export || {}), status: error?.name === "AbortError" ? "cancelled" : "error", stage: "", progress: 0, error: error.message || "Export failed." },
      }));
      return false;
    } finally {
      activeJob = null;
      exportAbort = null;
    }
  }

  async function cancelExport() {
    if (activeJob) await cancelLocalMediaExport(activeJob, win()).catch(() => false);
    exportAbort?.abort();
    return true;
  }

  function handleClick(event) {
    const target = eventElement(event);
    const panel = target?.closest?.("[data-video-analysis-media-panel]")?.dataset?.videoAnalysisMediaPanel;
    if (panel) return openPanel(panel);
    const actionNode = target?.closest?.("[data-video-analysis-media-action]");
    const action = actionNode?.dataset?.videoAnalysisMediaAction;
    if (!action) return false;
    if (action === "toggle") return openPanel("toggle");
    if (action === "close") return camera.close();
    if (action === "sync") {
      const state = getState();
      if (!state.canEdit || state.mediaProduction?.portable?.playback?.active) return true;
      const at = options.getCurrentMatchMs?.() ?? state.timeline?.playheadMs ?? 0;
      getVideoElement()?.pause();
      if (state.mediaProduction?.panelOpen) camera.close();
      openCameraSync(target.ownerDocument, state, at, async (angle, syncOffsetMs, driftPpm) => {
        if (!isSameVideoSession(state, getState())) throw new Error("Recording changed.");
        const saved = await persistAngle({ ...angle, syncOffsetMs, driftPpm, syncConfidence: .8 });
        updateState(current => isSameVideoSession(state, current) ? replaceMediaAngle(current, saved) : current);
        return saved;
      }, ms => {
        if (isSameVideoSession(state, getState())) seekAfterPaint(ms);
      });
      return true;
    }
    if (action === "refresh-frames") {
      const anglePreviewMs = options.getCurrentMatchMs?.() ?? getState().timeline?.playheadMs ?? 0;
      updateState(state => mediaPatch(state, { anglePreviewMs }));
      return true;
    }
    if (action === "angle-settings") {
      updateState(state => mediaPatch(state, { angleSettingsOpen: !state.mediaProduction?.angleSettingsOpen }));
      return true;
    }
    if (action === "add-angle" || action === "reconnect") {
      return pickAngleFile(actionNode.dataset.videoAnalysisMediaAngle);
    }
    if (action === "select-angle") return camera.selectAngle(actionNode.dataset.videoAnalysisMediaAngle);
    if (["view-single", "view-split", "view-compare"].includes(action)) {
      const matchMs = options.getCurrentMatchMs?.() ?? getState().timeline?.playheadMs ?? 0;
      updateState((state) => mediaPatch(state, { viewMode: action.slice(5) }));
      seekAfterPaint(matchMs);
      return true;
    }
    if (action === "mark-in" || action === "mark-out") return markReplay(action === "mark-out" ? "out" : "in");
    if (action === "clear-replay") return updateReplay({ inMs: null, outMs: null, loop: false });
    if (action === "toggle-loop") return updateReplay({ loop: !getState().mediaProduction?.replay?.loop });
    if (action === "play-replay") return playReplay();
    if (action === "render") { void renderExport(); return true; }
    if (action === "cancel-export") { void cancelExport(); return true; }
    if (action === "download") return downloadLocalMediaExport(getState().mediaProduction?.export?.result, win());
    if (action === "download-manifest") return downloadLocalMediaManifest(getState().mediaProduction?.export?.result, win());
    return false;
  }

  function handleChange(event) {
    const target = eventElement(event);
    if (target?.matches?.("[data-split-angle]")) {
      const splitAngleId = target.value;
      updateState(state => mediaPatch(state, { splitAngleId }));
      win().requestAnimationFrame(() => syncSecondaryVideos());
      return true;
    }
    const angleField = target?.closest?.("[data-video-analysis-media-angle-field]");
    if (angleField) {
      void updateAngle(angleField.dataset.videoAnalysisMediaAngle, angleField.dataset.videoAnalysisMediaAngleField, angleField.value);
      return true;
    }
    const field = target?.closest?.("[data-video-analysis-media-field]");
    if (!field) return false;
    const key = field.dataset.videoAnalysisMediaField;
    updateState((state) => mediaPatch(state, key.startsWith("export.")
      ? { export: { ...(state.mediaProduction?.export || {}), [key.slice(7)]: field.value } }
      : { [key]: field.value }));
    return true;
  }

  return { camera, connectAngleFile, handleChange, handleClick, handleVideoTimeUpdate, initialize, syncSecondaryVideos };
}
