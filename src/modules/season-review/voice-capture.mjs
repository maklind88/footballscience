const sampleRate = 16_000;
const maxBytes = 12 * 1024 * 1024;
const maxConversationBytes = 125 * 1024 * 1024;
export const hasClipSpace = retained => retained + maxBytes <= maxConversationBytes;
const tooLarge = () => new Error("Recording too large. Try a shorter reflection.");
const unavailable = () => new Error("Could not record audio. Check your microphone and try again.");

// The caller owns the session timer and aborts when the editor closes.
export async function startCapture(view, { signal, primed, onEnded, onStream, onSegment, onRotate, retainedBytes = 0 }) {
  signal.throwIfAborted();
  if (!view.MediaRecorder || !view.navigator.mediaDevices?.getUserMedia) throw unavailable();
  const stream = await view.navigator.mediaDevices.getUserMedia({ audio: true });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    stream.getTracks().forEach(track => track.stop());
  };
  try {
    // Permission can arrive after the coach has left the editor.
    signal.throwIfAborted();
    // Keep the permission request in the original Record gesture. On Mac,
    // start both audio paths together and release immediately on dismissal.
    if (primed) {
      signal.addEventListener("abort", release, { once: true });
      try { await primed; }
      finally { signal.removeEventListener("abort", release); }
      signal.throwIfAborted();
    }
    const capture = typeof onSegment === "function"
      ? continuous(view, stream, signal, onEnded, onSegment, retainedBytes, onRotate)
      : record(view, new view.MediaRecorder(stream), stream.getTracks(), signal, onEnded);
    // Streaming is optional. MediaRecorder remains responsible for this stream.
    try { onStream?.(stream); } catch { /* The complete recording is still available. */ }
    return capture;
  } catch (error) {
    release();
    throw error;
  }
}

// MediaRecorder timeslices alone may lack container headers. Finalize each clip
// and start a new recorder on the same stream before waiting for the last data.
function continuous(view, stream, signal, onEnded, onSegment, retainedBytes, onRotate) {
  const tracks = stream.getTracks();
  const scope = new AbortController();
  const now = () => view.performance?.now() ?? Date.now();
  let total = retainedBytes;
  let started;
  let active;
  let timer;
  let rotated = false;
  let released = false;
  let failure;
  let result;
  let delivered = Promise.resolve();

  function release() {
    if (released) return;
    released = true;
    view.clearTimeout(timer);
    for (const track of tracks) {
      track.removeEventListener?.("ended", interrupted);
      track.removeEventListener?.("mute", interrupted);
      track.stop();
    }
  }

  function fail(error = unavailable()) {
    if (failure) return;
    failure = error;
    signal.removeEventListener("abort", abort);
    scope.abort(error);
    release();
    if (!result && !signal.aborted) onEnded(error);
  }

  function abort() { fail(signal.reason); }
  function interrupted() {
    if (released) return;
    // The device may stop before its final data event. Release it now, but
    // let the editor retrieve the same final clip even if it responds later.
    stop().catch(() => {});
    onEnded(unavailable());
  }

  function recorderEnded(error) {
    // Some browsers finalize the recorder before emitting track.ended.
    if (error) fail(error);
    else interrupted();
  }

  function acceptBytes(size) {
    total += size;
    return total <= maxConversationBytes;
  }

  function begin() {
    // Only the session owns the tracks. Stopping a clip leaves them live.
    active = record(view, new view.MediaRecorder(stream), [], scope.signal, recorderEnded, acceptBytes);
    started = now();
    timer = view.setTimeout(rotate, 90_000);
  }

  function rotate() {
    if (released) return;
    const part = active.stop();
    onRotate?.();
    delivered = Promise.all([delivered, part]).then(([, blob]) => {
      scope.signal.throwIfAborted();
      onSegment(blob);
    }).catch(fail);
    rotated = true;
    try { begin(); } catch (error) { fail(error); }
  }

  function stop() {
    if (result) return result;
    if (failure) return result = Promise.reject(failure);
    const last = active.stop(rotated && now() - started < 1000);
    result = Promise.all([delivered, last]).then(([, blob]) => {
      scope.signal.throwIfAborted();
      return blob;
    }).catch(error => {
      fail(error);
      throw error;
    }).finally(() => signal.removeEventListener("abort", abort));
    release();
    return result;
  }

  if (!tracks.length || tracks.some(track => track.readyState === "ended" || track.muted)) throw unavailable();
  begin();
  signal.addEventListener("abort", abort, { once: true });
  for (const track of tracks) {
    track.addEventListener?.("ended", interrupted);
    track.addEventListener?.("mute", interrupted);
  }
  return { stop };
}

function record(view, recorder, tracks, signal, onEnded, acceptBytes) {
  const chunks = [];
  let bytes = 0;
  let stopping = false;
  let finished = false;
  let deadline;
  let finish;
  let result;
  const ended = new Promise(resolve => { finish = resolve; });

  function release() {
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      settle(unavailable());
    } finally {
      tracks.forEach(track => track.stop());
    }
  }

  function settle(error) {
    if (finished) return;
    finished = true;
    view.clearTimeout(deadline);
    signal.removeEventListener("abort", abort);
    const unexpected = !stopping && !signal.aborted;
    if (!stopping) release();
    if (error) chunks.length = 0;
    finish(error);
    if (unexpected) onEnded(error);
  }

  function stop(allowEmpty = false) {
    if (!result) result = ended.then(error => {
      if (error) throw error;
      signal.throwIfAborted();
      if (!bytes && allowEmpty) return null;
      if (!bytes) throw unavailable();
      const blob = new view.Blob(chunks, { type: chunks[0].type || recorder.mimeType });
      chunks.length = 0;
      return blob;
    });
    if (stopping || finished) return result;
    stopping = true;
    // Release the device now, even though the final data event is asynchronous.
    deadline = view.setTimeout(() => settle(unavailable()), 5000);
    release();
    return result;
  }

  function abort() { settle(signal.reason); }
  recorder.ondataavailable = ({ data }) => {
    if (finished || !data?.size) return;
    bytes += data.size;
    if (bytes > maxBytes || (acceptBytes && !acceptBytes(data.size))) return settle(tooLarge());
    chunks.push(data);
  };
  recorder.onstop = () => settle();
  recorder.onerror = () => settle(unavailable());
  recorder.start(1000);
  signal.addEventListener("abort", abort, { once: true });
  return { stop };
}

export async function decodeSpeech(view, blob) {
  if (!blob?.size) throw unavailable();
  if (blob.size > maxBytes) throw tooLarge();
  const context = new view.OfflineAudioContext(1, 1, sampleRate);
  const audio = await context.decodeAudioData(await blob.arrayBuffer());
  // Allow a little extra for encoder padding and the final recorder event.
  if (audio.duration > 121) throw tooLarge();
  const samples = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const input = audio.getChannelData(channel);
    for (let i = 0; i < input.length; i++) samples[i] += input[i] / audio.numberOfChannels;
  }
  // Avoid feeding silence or a single click to the speech model.
  let audible = 0;
  for (const sample of samples) {
    if (Math.abs(sample) > .003 && ++audible >= sampleRate * .05) return samples;
  }
  throw Object.assign(new Error("No clear audio. Try speaking closer to the microphone."), { code: "NO_SPEECH" });
}
