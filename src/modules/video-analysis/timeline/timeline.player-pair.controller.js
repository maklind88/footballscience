import { inspectLocalTrackingProvider, trackLocalBodyReplay, trackLocalObjects } from "../services/localTrackingService.js";
import { BODY_MOTION_MAX_MS } from "../services/bodyMotionContract.mjs";
import { bodyImageBounds, bodyOverlay, bodyReplayFrame, bodyReplayPoint, pairReplayFrame } from "../services/replayFrames.js";
import { createPlayerFocus } from "../components/PlayerFocus.js";
import { registerMotionPlane } from "../services/motionCalibration.js";
import { isTraining } from "../services/trainingSession.js";
import { openPitchReplay } from "./timeline.pitch-replay.js";
import { openMotionCalibration } from "./motionCalibrationDialog.js";
import { getLocalVideoFile } from "../services/localVideoBridgeService.js";
import { activeMediaAngle, activeMediaReference, matchTimeFromActiveVideoMs } from "../services/mediaProductionService.js";
import { buildLocalVideoHandleIdentity } from "../services/localVideoSessionService.js";
import { clipPreviewRange } from "./timeline.clip-preview.controller.js";
import { containedVideoRect, pairPointerPoint, pairPromptBox, playerPairAt, verifiedPairDistance } from "./timeline.player-pair.geometry.js";
import { drawPlayerPair } from "./timeline.player-pair.view.js";
import { loadPairCalibration, estimatedPairDistance, pairDistanceLabel, mayHavePitchProfile } from "../services/playerPairCalibrationService.js";
import { calibrationHash } from "../services/motionFrames.js";

const trackHash = target => target?.metadata?.windowSha256 || target?.metadata?.localSourceSha256;

export function playerPairContext(state, clipId, range, context = {}) {
  const reference = activeMediaReference(state);
  const angle = activeMediaAngle(state);
  const sourceRange = clipPreviewRange(state, range.startMs, range.endMs, range.sourceDurationMs ?? reference?.durationMs);
  const file = reference ? getLocalVideoFile(reference) : null;
  if (!file || !sourceRange || reference?.playbackWindow || reference?.playbackProxy) return null;
  const scope = buildLocalVideoHandleIdentity(state, context, { reference });
  return {
    file, reference, angle, sourceRange,
    key: JSON.stringify([scope.organizationId, scope.teamId, scope.userId, state.match?.id, state.video?.id,
      clipId, angle?.id, angle?.syncOffsetMs, angle?.driftPpm, range.startMs, range.endMs]),
  };
}

// Exact File identity prevents reuse after a different same-named video is attached.
export function createPlayerPairCache() {
  const entries = new Map();
  return {
    get(context) { const entry = entries.get(context?.key); return entry && entry.file === context?.file ? entry.tracks : null; },
    remove(context) { entries.delete(context?.key); },
    set(context, tracks) {
      entries.delete(context.key);
      entries.set(context.key, { file: context.file, tracks });
      while (entries.size > 10) entries.delete(entries.keys().next().value);
    },
  };
}

export function createPlayerPairController({ dialog, clipId, getState, getRange, getContext = () => ({}), cache, bodyCache,
  onBusy, onResult, visionSource,
  inspect = inspectLocalTrackingProvider, track = trackLocalObjects, analyzeBody = trackLocalBodyReplay, loadCalibration = loadPairCalibration }) {
  const win = dialog.ownerDocument.defaultView;
  const video = dialog.querySelector("[data-video-analysis-clip-preview]");
  const root = dialog.querySelector("[data-player-pair]");
  const canvas = root.querySelector("canvas");
  const toggle = dialog.querySelector("[data-player-pair-toggle]");
  const bodyToggle = dialog.querySelector("[data-body-motion-toggle]");
  const options = root.querySelector("[data-fs-body-options]");
  const calibrate = root.querySelector("[data-pair-calibrate]");
  const spotlight = options?.querySelector("[data-body-spotlight]");
  let registration, calibrationDialog;
  const detail = dialog.querySelector("[data-fs-motion-detail]");
  const focus = detail && createPlayerFocus(detail, paint);
  let profileRequested = false, lastAttempt;
  const jointsToggle = detail?.querySelector("[data-action=visibility]");
  const replay = dialog.querySelector("[data-fs-replay]");
  let pitchDialog, replayAfterSelection = false;
  const output = root.querySelector("[data-player-pair-status]");
  const retry = root.querySelector("[data-player-pair-retry]");
  const events = new win.AbortController();
  let enabled = false, body = false, disposed = false, selecting = false, checking = false;
  let tracks = null, boxes = [], pointer = null, promptAtMs = null, job = null, epoch = 0, animation = null;
  let motion = null;
  let activeContext = null;
  let calibration = null;
  const context = () => playerPairContext(getState(), clipId, getRange(), getContext());
  const sameContext = value => value && activeContext?.key === value.key && activeContext?.file === value.file;
  const status = text => { if (output.textContent !== text) output.textContent = text; };
  const listen = (node, type, callback) => node.addEventListener(type, callback, { signal: events.signal });

  function setSelecting(value) {
    selecting = value;
    root.classList.toggle("is-selecting", value);
    canvas.setAttribute("aria-label", value ? `Select player ${boxes.length + 1}` : body ? "Body Motion overlay" : "Player tracking overlay");
  }

  function clearWork() {
    epoch += 1;
    job?.abort(); job = null;
    onBusy?.(false);
    checking = false; pointer = null; boxes = []; promptAtMs = null;
    calibration = null;
    profileRequested = false;
    lastAttempt = null;
    focus?.hide();
    registration = null;
    calibrationDialog?.close();
    calibrationDialog = null;
    setSelecting(false);
  }

  function hide() {
    clearWork();
    replayAfterSelection = false;
    enabled = false;
    root.hidden = true;
    toggle.setAttribute("aria-pressed", "false");
    bodyToggle?.setAttribute("aria-pressed", "false");
    if (animation !== null) win.cancelAnimationFrame(animation);
    animation = null;
  }

  function paint() {
    if (disposed || !enabled) return;
    if (activeContext && !sameContext(context())) {
      clearWork(); tracks = null; motion = null; activeContext = null;
      status("Video or clip range changed");
    }
    const state = getState();
    const atMs = matchTimeFromActiveVideoMs(state, video.currentTime * 1000);
    const points = tracks && !selecting && !job && !video.seeking ? playerPairAt(tracks, atMs) : null;
    if (calibrate) {
      calibrate.hidden = !tracks || selecting || !!job;
      calibrate.disabled = !points || video.readyState < 2;
    }
    const verified = points ? verifiedPairDistance(points, state.presentation?.spatial?.calibration, {
      atMs, sourceSha256: tracks[0]?.metadata?.localSourceSha256, videoId: state.video?.id,
      angleId: activeContext?.angle?.id || "",
    }) : null;
    const estimate = points && verified === null ? estimatedPairDistance(points, calibration, {
      sourceSha256: tracks[0]?.metadata?.localSourceSha256, sourceAtMs: video.currentTime * 1000,
      width: video.videoWidth, height: video.videoHeight,
    }) : null;
    const manual = points && verified === null && estimate === null && registration?.(video)?.project(points);
    const [a,b] = manual?.positions || [];
    const metres = a && b ? Math.hypot(a[0]-b[0],a[1]-b[1]) : null;
    const label = pairDistanceLabel(verified ?? estimate ?? metres, verified === null);
    const visibleBoxes = job && Math.abs(atMs - promptAtMs) > 50 ? [] : boxes;
    if (options) options.hidden = !motion || selecting || !!job;
    const { joints, trail } = motion && !selecting && !job && !video.seeking
      ? bodyOverlay(motion.frames, atMs, options?.querySelector("select").value, options?.querySelector("[data-body-trail]").checked)
      : { joints:null };
    const hiddenJoints = jointsToggle?.getAttribute("aria-pressed") === "false";
    const point = motion && !selecting && !job && !video.seeking && video.readyState >= 2
      ? bodyReplayPoint(state, motion, activeContext.angle?.id || "", atMs) : null;
    if (focus && motion && !selecting && !job) {
      detail.hidden = false;
      const pitch = point && focus.wantsPitch ? detailPitch(state, atMs) : null;
      if (calibrate) {
        calibrate.hidden = !focus.wantsPitch || !point || !!pitch?.positions;
        calibrate.disabled = !point;
      }
      const ready = !video.seeking && video.readyState >= 2;
      const crop = point || (ready && bodyImageBounds(state, motion, activeContext.angle?.id || "", atMs));
      focus.draw(ready ? video : null, { ...pitch, point:crop, joints: hiddenJoints ? null : joints,
        caption:point ? "" : "2D / Track uncertain", hiddenJoints, trail:true }, atMs);
    }
    drawPlayerPair(canvas, video, { points, joints: hiddenJoints ? null : joints, trail: hiddenJoints ? [] : trail,
      spotlight: spotlight?.checked && point?.groundPoint ? point : null, boxes: visibleBoxes, distanceLabel: label });
    if (motion && !selecting && !job) status(joints ? "Body Motion" : "No reliable joints here");
    if (tracks && !selecting && !job) status(points ? label || (registration ? "Outside calibration" : "Calibration needed") : "Tracking unavailable here");
    if (calibrate && label && !registration) calibrate.hidden = true;
    output.title = label && verified === null ? "Estimated distance" : "";
    retry.disabled = checking;
    const retryLabel = job ? "Cancel tracking and select again" : body ? "Select a player again" : "Select two players again";
    retry.title = retryLabel;
    retry.setAttribute("aria-label", retryLabel);
  }

  function detailPitch(state, atMs) {
    if (!profileRequested) {
      profileRequested = true;
      void prepareCalibration([motion.track], epoch);
    }
    const angle = activeContext.angle?.id || "";
    const data = bodyReplayFrame(state, motion, calibration, angle, video, atMs);
    if (data?.positions) return data;
    if (!data?.point) return null;
    if (!registration && !isTraining(state) && (lastAttempt == null || Math.abs(atMs-lastAttempt) > 950)) {
      lastAttempt = atMs;
      try {
        registration = registerMotionPlane(video, null, { length:105, width:68, training:false, circle:true });
      } catch { return null; }
    }
    return registration?.(video)?.project([data.point]);
  }

  async function calibrationFor(source, targets) {
    const metadata = targets[0]?.metadata;
    const calibration = getState().presentation?.spatial?.calibration;
    const candidate = calibration?.status === "verified" && calibration.videoId === targets[0]?.videoId
      && calibration.metadata?.angleId === metadata?.angleId && calibration.frames?.some(frame =>
        frame.validToMs >= targets[0].startMs && frame.validFromMs <= targets[0].endMs);
    if (metadata?.windowSha256 && !metadata.localSourceSha256 &&
      (candidate || mayHavePitchProfile(source.file, source.sourceRange))) {
      const sha = await calibrationHash(source.file, win);
      if (sha) for (const target of targets) target.metadata.localSourceSha256 = sha;
    }
    return loadCalibration(metadata?.localSourceSha256, win);
  }

  async function prepareCalibration(result, current) {
    let value = null;
    try { value = await calibrationFor(activeContext, result); } catch { /* Tracking remains usable without metres. */ }
    if (!disposed && enabled && current === epoch && sameContext(context())) { calibration = value; paint(); }
  }

  function tick() {
    animation = null;
    paint();
    if (enabled && !disposed && !video.paused) animation = win.requestAnimationFrame(tick);
  }

  async function beginSelection() {
    clearWork(); tracks = null; motion = null;
    video.pause();
    activeContext = context();
    (body ? bodyCache : cache)?.remove?.(activeContext);
    if (!activeContext || video.readyState < 2) { status("Reconnect the original video"); paint(); return; }
    if (getRange().endMs - getRange().startMs > BODY_MOTION_MAX_MS
      || activeContext.sourceRange.end - activeContext.sourceRange.start > BODY_MOTION_MAX_MS) {
      status("Maximum clip length: 30 s"); paint(); return;
    }
    const current = epoch;
    checking = true; status("Connecting"); paint();
    let provider;
    try { provider = await inspect(win); }
    catch { provider = { status: "offline" }; }
    if (disposed || !enabled || current !== epoch) return;
    checking = false;
    if (!sameContext(context())) { status("Video or clip range changed"); paint(); return; }
    if (!provider.motionFramesAvailable && !(body ? provider.bodyMotionAvailable : provider.batchAvailable)) {
      status(provider.status === "offline" ? "Open FS Companion, then retry"
        : body ? "Body Motion is not installed in FS Companion" : "Tracking engine unavailable");
      paint(); return;
    }
    if (provider.motionFramesAvailable === false) {
      status("Update FS Companion for selected-frame analysis."); paint(); return;
    }
    if (video.currentTime * 1000 >= activeContext.sourceRange.end - 160) video.currentTime = activeContext.sourceRange.start / 1000;
    setSelecting(true); status(selectionLabel()); paint();
  }

  function selectionLabel() {
    if (!body) return "Player 1 / 2";
    return replayAfterSelection ? "3D replay: select a player" : "Select a player";
  }

  async function run() {
    setSelecting(false);
    const current = epoch;
    const controller = new win.AbortController();
    job = controller;
    onBusy?.(true);
    const state = getState(), range = getRange();
    const sourcePromptAtMs = video.currentTime * 1000;
    const sourceEndMs = activeContext.sourceRange.end;
    const prompts = boxes.map((box, index) => ({
      id: `pair-${win.crypto.randomUUID()}`, entityType: "player", playerLabel: `Player ${index + 1}`,
      startMs: range.startMs, endMs: matchTimeFromActiveVideoMs(state, sourceEndMs), promptAtMs,
      sourceStartMs: activeContext.sourceRange.start, sourceEndMs,
      sourcePromptAtMs, angleId: activeContext.angle?.id || "", box,
    }));
    status(body ? "Analyzing player" : "Tracking 0%"); paint();
    try {
      const request = { clipId, videoId: state.video?.id, videoRef: activeContext.reference, win, signal: controller.signal,
        motionOnly: true,
        onProgress(progress) {
          if (disposed || current !== epoch) return;
          const stage = progress.stage === "frames" ? "Reading selection" : body ? (progress.stage === "body motion" ? "Reading joints" : "Analyzing player") : "Tracking";
          status(`${stage} ${Math.round(progress.ratio * 100)}%`);
        },
      };
      const result = body ? await analyzeBody({ ...request, prompt: prompts[0] }) : await track({ ...request, prompts });
      if (disposed || current !== epoch || !sameContext(context())) return;
      if (body) {
        const target = result?.track;
        if (!target || target.clipId !== clipId || target.videoId !== state.video?.id
          || target.metadata?.angleId !== (activeContext.angle?.id || "")
          || !/^[a-f0-9]{64}$/.test(trackHash(target) || "")) {
          throw new Error("Body Motion returned a different video or camera");
        }
        if (!result.frames?.length) throw new Error("No reliable joints. Select a clearer player.");
        motion = result; boxes = [];
        bodyCache?.set(activeContext, result);
        onResult?.("body");
        // If the first sampled frame is later than the requested start, show
        // that actual frame instead of extrapolating it to the window edge.
        const first = target.segments?.[0]?.startMs;
        const source = activeContext.sourceRange;
        const delta = (first - promptAtMs)*(source.end-source.start)/(range.endMs-range.startMs);
        video.currentTime = (sourcePromptAtMs + (delta>0 && delta<=100 ? delta : 0)) / 1000;
        if (replayAfterSelection) showReplay(activeContext, null, motion);
        return;
      }
      const sourceSha256 = trackHash(result?.[0]);
      if (!Array.isArray(result) || result.length !== 2 || !/^[a-f0-9]{64}$/.test(sourceSha256 || "")
        || result.some(item => item.clipId !== clipId || item.videoId !== state.video?.id
          || trackHash(item) !== sourceSha256
          || item.metadata?.angleId !== (activeContext.angle?.id || ""))) {
        throw new Error("Tracking returned a different video or camera");
      }
      tracks = result; boxes = [];
      cache?.set(activeContext, tracks);
      onResult?.("pair");
      void prepareCalibration(tracks, current);
      video.currentTime = sourcePromptAtMs / 1000;
      if (replayAfterSelection) showReplay(activeContext, tracks, null);
    } catch (error) {
      if (!disposed && current === epoch && error.name !== "AbortError") status(error.message || "Tracking failed. Retry.");
    } finally {
      if (!disposed && current === epoch) { job = null; onBusy?.(false); paint(); }
    }
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    return pairPointerPoint(event.clientX - bounds.left, event.clientY - bounds.top,
      containedVideoRect(bounds.width, bounds.height, video.videoWidth, video.videoHeight));
  }
  listen(canvas, "pointerdown", event => {
    if (!selecting || event.button !== 0 || pointer || video.seeking) return;
    const point = position(event);
    if (!point) return;
    event.preventDefault(); event.stopPropagation(); video.pause();
    pointer = { id: event.pointerId, first: point };
    canvas.setPointerCapture(event.pointerId);
  });
  listen(canvas, "pointermove", event => {
    if (pointer?.id !== event.pointerId || !selecting) return;
    const box = pairPromptBox(pointer.first, position(event), video.videoWidth, video.videoHeight);
    drawPlayerPair(canvas, video, { boxes: box ? [...boxes, box] : boxes });
  });
  listen(canvas, "pointerup", event => {
    if (pointer?.id !== event.pointerId || !selecting) return;
    const box = pairPromptBox(pointer.first, position(event), video.videoWidth, video.videoHeight);
    pointer = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (!box) return;
    if (boxes.some(item => Math.abs(item.left - box.left) < item.width / 2 && Math.abs(item.top - box.top) < item.height / 2)) return;
    boxes.push(box);
    promptAtMs = matchTimeFromActiveVideoMs(getState(), video.currentTime * 1000);
    if (body || boxes.length === 2) void run();
    else { status("Player 2 / 2"); setSelecting(true); paint(); }
  });
  listen(canvas, "pointercancel", () => { pointer = null; paint(); });
  function activate(useBody) {
    const wasActive = enabled && useBody === body;
    if (enabled) hide();
    if (wasActive) return;
    body = useBody;
    enabled = true; root.hidden = false;
    (body ? bodyToggle : toggle).setAttribute("aria-pressed", "true");
    activeContext = context();
    tracks = !body && activeContext && cache?.get(activeContext);
    motion = body && activeContext && bodyCache?.get(activeContext);
    if (tracks) { void prepareCalibration(tracks, epoch); paint(); if (!video.paused) tick(); }
    else if (motion) { paint(); if (!video.paused) tick(); }
    else void beginSelection();
  }
  listen(toggle, "click", () => activate(false));
  if (jointsToggle) listen(jointsToggle, "click", () => {
    const visible = jointsToggle.getAttribute("aria-pressed") !== "true";
    jointsToggle.setAttribute("aria-pressed", String(visible));
    jointsToggle.title = visible ? "Hide joints" : "Show joints";
    jointsToggle.setAttribute("aria-label", jointsToggle.title);
    paint();
  });
  if (options) listen(options, "change", paint);
  if (calibrate) listen(calibrate, "click", () => {
    if ((!tracks && !motion) || video.seeking || video.readyState < 2 || !sameContext(context())) return;
    video.pause();
    const current = epoch;
    calibrationDialog = openMotionCalibration(video, locate => {
      if (current !== epoch || disposed || !sameContext(context())) return;
      registration = locate;
      paint();
    }, {automatic:!registration});
  });
  function showReplay(source, pair, single) {
    replayAfterSelection = false;
    video.pause();
    const range = getRange();
    const at = matchTimeFromActiveVideoMs(getState(), video.currentTime * 1000);
    const isCurrent = () => {
      const now = !disposed && context();
      return now?.key === source.key && now?.file === source.file;
    };
    pitchDialog = openPitchReplay(dialog.ownerDocument, {
      range, at, isCurrent, file:source.file, sourceRange:source.sourceRange, single:!!single,
      profile:calibrationFor(source, single ? [single.track] : pair),
      frame: (ms, profile, plane) => (single ? bodyReplayFrame : pairReplayFrame)(
        getState(), single || pair, profile, source.angle?.id || "", video, ms, plane),
      onClose: seconds => { if (isCurrent()) video.currentTime = seconds; },
    });
  }
  if (replay) listen(replay, "click", () => {
    if (pitchDialog?.open) return;
    const local=!enabled && visionSource?.();
    if(local){
      pitchDialog=openPitchReplay(dialog.ownerDocument,local);
      return;
    }
    if (enabled && (job || checking || selecting)) {
      replayAfterSelection = true;
      if (selecting && body) status(selectionLabel());
      return;
    }
    const source = context();
    const pair = source && cache?.get(source);
    const single = source && bodyCache?.get(source);
    if (single && (body || !pair)) return showReplay(source, null, single);
    if (pair) return showReplay(source, pair, null);
    if (enabled) hide();
    replayAfterSelection = true;
    activate(true);
  });
  if (bodyToggle) listen(bodyToggle, "click", () => activate(true));
  listen(retry, "click", () => { void beginSelection(); });
  listen(root.querySelector("[data-player-pair-hide]"), "click", hide);
  listen(video, "play", () => { if (selecting || job) video.pause(); else if (animation === null) tick(); });
  listen(video, "pause", paint);
  listen(video, "seeking", () => { if (selecting) { boxes = []; pointer = null; status(selectionLabel()); } paint(); });
  listen(video, "seeked", paint);
  listen(video, "timeupdate", paint);
  listen(video, "emptied", () => { if (enabled) { hide(); tracks = null; } });
  const observer = new win.ResizeObserver(paint);
  observer.observe(canvas);
  return { hide, get selecting() { return selecting || checking; },
    dispose() { disposed = true; pitchDialog?.close(); hide(); focus?.dispose(); events.abort(); observer.disconnect(); } };
}
