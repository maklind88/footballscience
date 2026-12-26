import { activeMediaReference, activeVideoTimeFromMatchMs, matchTimeFromActiveVideoMs } from "../services/mediaProductionService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { createClipShuttle } from "./timeline.clip-shuttle.js";

export function clipPreviewRange(state, startMs, endMs, durationMs = 0) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) return null;
  const start = activeVideoTimeFromMatchMs(state, startMs);
  const end = activeVideoTimeFromMatchMs(state, endMs);
  // Reject clipped offsets/windows instead of showing a different moment in the match.
  if (end <= start || (durationMs > 0 && end > durationMs + 2)) return null;
  if (Math.abs(matchTimeFromActiveVideoMs(state, start) - startMs) > 2
    || Math.abs(matchTimeFromActiveVideoMs(state, end) - endMs) > 2) return null;
  return { start, end, duration: endMs - startMs };
}

export function createClipPreview({ dialog, getState, getPlaybackState, getRange, subscribe, reconnect, selectFile, onContextChange,
  disconnectedMessage, canReconnect, nextPausePoint, onFinish }) {
  const video = dialog.querySelector("[data-video-analysis-clip-preview]");
  const play = dialog.querySelector("[data-clip-preview-play]");
  const seek = dialog.querySelector("[data-clip-preview-seek]");
  const output = dialog.querySelector("[data-clip-preview-time]");
  const empty = dialog.querySelector("[data-clip-preview-empty]");
  const status = dialog.querySelector("[data-clip-preview-status]");
  const connect = dialog.querySelector("[data-clip-preview-reconnect]");
  const input = dialog.querySelector("[data-clip-preview-file]");
  const win = dialog.ownerDocument.defaultView;
  const events = new win.AbortController();
  const initial = getState();
  const identity = state => `${state.match?.id || ""}:${state.video?.id || ""}`;
  const originalIdentity = identity(initial);
  let source = "";
  let range = null;
  let frame = null;
  let disposed = false;
  let locked = false;
  let mediaError = false;
  let connectError = "";
  let shuttle = null;
  let previousTime = null;
  let drawingPause = null;
  let finished = false;
  const ready = () => Boolean(source && range && video.readyState >= 1 && !mediaError && !locked && !disposed);

  function cancelFrame() {
    if (frame != null) win.cancelAnimationFrame(frame);
    frame = null;
  }

  function updateTransport() {
    if (disposed) return;
    play.disabled = !ready();
    seek.disabled = !ready();
    const paused = video.paused && !shuttle?.isActive();
    const label = paused ? "Play clip" : "Pause clip";
    play.setAttribute("aria-label", label);
    play.title = label;
    if (play.dataset.icon !== label) {
      play.innerHTML = playerHeaderIcon(paused ? "play" : "pause");
      play.dataset.icon = label;
    }
    const draft = getRange();
    const duration = Math.max(0, draft.endMs - draft.startMs) || 0;
    const elapsed = range ? Math.max(0, Math.min(duration, (video.currentTime * 1000 - range.start) / (range.end - range.start) * duration)) : 0;
    seek.max = String(duration);
    seek.value = String(Math.round(elapsed));
    seek.style.setProperty("--clip-preview-progress", `${duration ? elapsed / duration * 100 : 0}%`);
    seek.setAttribute("aria-valuetext", `${formatVideoTime(elapsed)} / ${formatVideoTime(duration)}`);
    output.textContent = `${formatVideoTime(elapsed)} / ${formatVideoTime(duration)}`;
  }

  function cancelDrawingPause() {
    if (drawingPause?.timer != null) win.clearTimeout(drawingPause.timer);
    drawingPause = null;
  }

  function timeDrawingPause() {
    const cue = drawingPause;
    if (!cue || cue.timer != null || video.seeking || video.readyState < 2) return;
    // Count real seconds only once the annotated frame is ready, regardless of playback rate.
    cue.timer = win.setTimeout(() => {
      if (drawingPause !== cue) return;
      drawingPause = null;
      if (video.paused && !video.seeking && !shuttle.isActive() && dialog.open
        && Math.round(video.currentTime * 1000) === cue.atMs) void start();
    }, cue.pauseSeconds * 1000);
  }

  function stop() {
    cancelDrawingPause();
    previousTime = null;
    shuttle?.cancel();
    video.pause();
    cancelFrame();
    updateTransport();
  }

  function seekTo(ms) {
    if (!range || video.readyState < 1) return;
    const seconds = Math.max(range.start, Math.min(range.end, ms)) / 1000;
    // Setting the same end time again can restart the seek before it has settled.
    if (video.currentTime !== seconds) video.currentTime = seconds;
    updateTransport();
  }

  function enforceRange(playing = false) {
    if (disposed || !range) return;
    const time = video.currentTime * 1000;
    if (playing && !video.seeking && !shuttle?.isActive() && previousTime !== null) {
      const cue = nextPausePoint?.(previousTime, Math.min(time, range.end));
      if (cue) {
        stop();
        seekTo(cue.atMs);
        drawingPause = cue;
        timeDrawingPause();
        return;
      }
    }
    if (playing && !video.seeking) previousTime = Math.max(previousTime ?? time, time);
    if (time >= range.end) {
      stop();
      seekTo(range.end);
      if (playing && !finished) { finished = true; onFinish?.(); }
    } else if (time < range.start - 2) seekTo(range.start);
    updateTransport();
  }

  function tick() {
    frame = null;
    enforceRange(!video.paused && !video.seeking && !shuttle?.isActive());
    if (!disposed && !video.paused) frame = win.requestAnimationFrame(tick);
  }

  async function start(restart = false) {
    if (!ready()) return;
    cancelDrawingPause();
    if (restart || video.currentTime * 1000 >= range.end - 2 || video.currentTime * 1000 < range.start) {
      seekTo(range.start);
      // Include a drawing on the very first frame, but never re-trigger it on resume.
      previousTime = Math.floor(range.start) - 1;
    } else previousTime = Math.round(video.currentTime * 1000);
    finished = false;
    try { await video.play(); } catch { /* A blocked autoplay leaves the explicit Play control available. */ }
    if (disposed || locked) video.pause();
  }

  function updateRange({ rewind = false } = {}) {
    if (disposed) return;
    const state = getPlaybackState();
    const draft = getRange();
    const actualDuration = Number.isFinite(video.duration) ? video.duration * 1000 : 0;
    const declaredDuration = activeMediaReference(state)?.durationMs || 0;
    const nextRange = clipPreviewRange(state, draft.startMs, draft.endMs, actualDuration || declaredDuration);
    if (nextRange?.start !== range?.start || nextRange?.end !== range?.end) {
      cancelDrawingPause();
      shuttle?.cancel();
    }
    range = nextRange;
    empty.hidden = Boolean(source && range && !mediaError);
    status.textContent = connectError || (mediaError ? "Video unavailable" : source && !range ? "Clip outside available video" : !source ? disconnectedMessage : "");
    connect.hidden = Boolean(source && !mediaError) || !canReconnect();
    if (!range) stop();
    else if (rewind || video.currentTime * 1000 < range.start || video.currentTime * 1000 > range.end) seekTo(range.start);
    updateTransport();
  }

  function refresh(retry = false) {
    if (disposed) return;
    const state = getState();
    if (identity(state) !== originalIdentity) { stop(); onContextChange(); return; }
    const next = state.status === "saving-source" ? "" : String(activeMediaReference(getPlaybackState())?.objectUrl || "");
    if (next !== source || (retry && next && mediaError)) {
      stop();
      source = next;
      previousTime = null;
      finished = false;
      mediaError = false;
      connectError = "";
      if (source) video.src = source;
      else video.removeAttribute("src");
      video.load();
      updateRange({ rewind: true });
    } else updateRange();
  }

  const surface = dialog.querySelector(".video-analysis-clip-editor__media");
  shuttle = createClipShuttle({ surface, video, getRange: () => range, isReady: ready, seekTo, onChange: updateTransport, signal: events.signal });
  function toggle() {
    if (shuttle.isActive() || !video.paused) stop();
    else void start();
  }
  const listen = (element, type, callback) => element.addEventListener(type, callback, { signal: events.signal });
  listen(video, "loadedmetadata", () => { updateRange(); void start(true); });
  listen(video, "play", () => {
    if (video.paused) return;
    cancelDrawingPause();
    previousTime ??= Math.round(video.currentTime * 1000);
    cancelFrame();
    tick();
  });
  listen(video, "pause", () => { cancelFrame(); updateTransport(); });
  listen(video, "ended", () => { cancelFrame(); enforceRange(true); });
  listen(video, "timeupdate", () => enforceRange(!video.paused && !video.seeking && !shuttle.isActive()));
  listen(video, "seeking", () => {
    if (drawingPause && Math.round(video.currentTime * 1000) !== drawingPause.atMs) cancelDrawingPause();
    if (range && Math.abs(video.currentTime * 1000 - range.start) > 1) previousTime = null;
    enforceRange();
  });
  listen(video, "seeked", () => {
    if (!video.paused) previousTime ??= Math.round(video.currentTime * 1000);
    timeDrawingPause();
  });
  listen(video, "loadeddata", timeDrawingPause);
  listen(dialog.ownerDocument, "visibilitychange", () => {
    if (dialog.ownerDocument.hidden) cancelDrawingPause();
  });
  listen(dialog, "click", event => {
    if (event.target.closest("[data-player-pair-toggle], [data-body-motion-toggle], [data-fs-replay], [data-pair-calibrate]")) cancelDrawingPause();
  });
  listen(video, "error", () => { mediaError = true; stop(); updateRange(); });
  listen(play, "click", toggle);
  listen(seek, "input", () => {
    if (!range || locked) return;
    const position = Number(seek.value);
    stop();
    seekTo(range.start + position / range.duration * (range.end - range.start));
  });
  listen(connect, "click", async () => {
    if (locked) return;
    try { await reconnect(input); refresh(true); }
    catch (error) { connectError = error.message || "Could not reconnect video"; updateRange(); }
  });
  listen(input, "change", async () => {
    if (!input.files?.[0] || locked) return;
    connectError = "";
    try { await selectFile(input.files[0]); refresh(true); }
    catch (error) { connectError = error.message || "Could not reconnect video"; updateRange(); }
  });
  const unsubscribe = subscribe(() => refresh());
  refresh();

  return {
    updateRange,
    refresh,
    pause: stop,
    seekTo,
    restart() { stop(); void start(true); },
    range: () => range,
    setBusy(value) { locked = value; if (value) stop(); updateTransport(); },
    dispose() {
      disposed = true;
      cancelDrawingPause();
      shuttle.cancel();
      unsubscribe();
      events.abort();
      cancelFrame();
      video.pause();
      video.removeAttribute("src");
      video.load();
      // The main player owns the shared object URL; closing a preview must never revoke it.
    },
  };
}
