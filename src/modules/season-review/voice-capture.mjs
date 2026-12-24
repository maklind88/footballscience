const sampleRate = 16_000;
const maxBytes = 12 * 1024 * 1024;
const tooLarge = () => new Error("Recording too large. Try a shorter reflection.");
const unavailable = () => new Error("Could not record audio. Check your microphone and try again.");

// The caller owns the two-minute timer and aborts when the editor closes.
export async function startCapture(view, { signal, onEnded, onStream }) {
  signal.throwIfAborted();
  if (!view.MediaRecorder || !view.navigator.mediaDevices?.getUserMedia) throw unavailable();
  const stream = await view.navigator.mediaDevices.getUserMedia({ audio: true });
  try {
    // Permission can arrive after the coach has left the editor.
    signal.throwIfAborted();
    const recorder = new view.MediaRecorder(stream);
    const capture = record(view, recorder, stream.getTracks(), signal, onEnded);
    // Streaming is optional. MediaRecorder remains responsible for this stream.
    try { onStream?.(stream); } catch { /* The complete recording is still available. */ }
    return capture;
  } catch (error) {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
}

function record(view, recorder, tracks, signal, onEnded) {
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
    if (unexpected) onEnded();
  }

  function stop() {
    if (!result) result = ended.then(error => {
      if (error) throw error;
      signal.throwIfAborted();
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
    if (bytes > maxBytes) return settle(tooLarge());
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
  throw new Error("No clear audio. Try speaking closer to the microphone.");
}
