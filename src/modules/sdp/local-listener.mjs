import { voiceEngine } from "../season-review/voice-engine.mjs";

const rate = 16_000;
const unsupported = "Local listening is unavailable. Try another browser or type your notes.";
const interrupted = "Listening stopped. Check your microphone and try again.";
const incomplete = "Transcription stopped. Review the notes so far and fill in any gaps.";

// Keep one short window while the device transcribes the previous one. Prefer
// a break between speakers and skip silence, which can produce invented text.
function speechWindow(emit) {
  const buffer = new Float32Array(25 * rate);
  let length = 0, voiced = 0, quiet = 0;

  function clear() {
    buffer.fill(0, 0, length);
    length = voiced = quiet = 0;
  }
  function flush() {
    const samples = voiced >= .12 * rate && buffer.slice(0, length);
    clear();
    if (samples) emit(samples);
  }
  function append(frame) {
    let energy = 0;
    for (const value of frame) energy += value * value;
    if (energy > frame.length * .004 ** 2) {
      voiced += frame.length;
      quiet = 0;
    } else {
      if (!length) return;
      quiet += frame.length;
    }
    buffer.set(frame, length);
    length += frame.length;
    if (length >= 24 * rate || quiet >= 2 * rate ||
      (length >= 10 * rate && quiet >= .55 * rate)) flush();
  }
  return { append, flush, clear };
}

export function startLocalListener(win, callbacks, download = false) {
  const { onText, onError, onStart, onProgress, onDownloadNeeded } = callbacks;
  const controller = new AbortController();
  const { signal } = controller;
  const engine = voiceEngine(win);
  const queue = [];
  const window = speechWindow(enqueue);
  let context, stream, source, processor, deadline, resolve;
  let busy = false, stopping = false, drained = false;
  const done = new Promise(end => { resolve = end; });

  function releaseMic() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  }
  function disconnect() {
    win.clearTimeout(deadline);
    releaseMic();
    source?.disconnect();
    if (processor) {
      processor.port.onmessage = processor.onprocessorerror = null;
      processor.port.close();
      processor.disconnect();
    }
    if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
    }
    source = context = processor = null;
  }
  function finish(error) {
    if (signal.aborted) return;
    controller.abort();
    disconnect();
    window.clear();
    queue.length = 0;
    engine.clear();
    resolve();
    if (error) onError(error);
  }

  async function pump() {
    if (busy || signal.aborted) return;
    busy = true;
    try {
      while (queue.length && !signal.aborted) {
        const text = await engine.transcribe(queue.shift(), signal);
        if (!signal.aborted && text) onText(text);
      }
      if (drained) finish();
    } catch { finish(incomplete); }
    finally { busy = false; }
  }
  function enqueue(samples) {
    if (queue.length >= 3) return finish("Device too slow for live transcription. Check for missing notes.");
    queue.push(samples);
    pump();
  }
  function receive({ data }) {
    if (signal.aborted || drained) return;
    if (data instanceof Float32Array && data.length <= 2048) return window.append(data);
    if (data !== null || !stopping) return finish(interrupted);
    disconnect();
    window.flush();
    drained = true;
    pump();
  }
  function stop() {
    if (signal.aborted || stopping) return done;
    stopping = true;
    if (!processor) finish();
    else {
      releaseMic();
      deadline = win.setTimeout(() => finish(incomplete), 3000);
      processor.port.postMessage("stop");
    }
    return done;
  }

  async function start() {
    if (!win.AudioContext || !win.AudioWorkletNode || !win.Worker ||
        !win.navigator.mediaDevices?.getUserMedia) {
      return finish(unsupported);
    }
    // Unlock the context in the user's gesture. Do not request a microphone
    // until the verified local model is ready and its downloader terminated.
    context = new win.AudioContext({ sampleRate: rate });
    if (context.sampleRate !== rate || !context.audioWorklet) return finish(unsupported);
    deadline = win.setTimeout(() => finish(unsupported), 10000);
    await context.resume();
    if (signal.aborted) return;
    await context.audioWorklet.addModule("/src/modules/sdp/listener-frames.mjs");
    if (signal.aborted) return;
    win.clearTimeout(deadline);
    const ready = await engine.prepare(download, signal, onProgress);
    if (signal.aborted) return;
    if (!ready) {
      finish();
      onDownloadNeeded();
      return;
    }
    const mic = await win.navigator.mediaDevices.getUserMedia({ audio: true });
    if (signal.aborted) return mic.getTracks().forEach(track => track.stop());
    stream = mic;
    const lost = () => { if (!stopping) finish(interrupted); };
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", lost, { signal });
      track.addEventListener("mute", lost, { signal });
    }
    if (context.state !== "running") return finish(interrupted);
    context.onstatechange = () => { if (context?.state !== "running") lost(); };
    source = context.createMediaStreamSource(stream);
    processor = new win.AudioWorkletNode(context, "sdp-listener", {
      channelCount: 1, channelCountMode: "explicit",
    });
    processor.port.onmessage = receive;
    processor.onprocessorerror = () => finish(interrupted);
    source.connect(processor);
    processor.connect(context.destination);
    onStart();
  }

  queueMicrotask(() => {
    if (!signal.aborted) start().catch(error => finish(error.name === "NotAllowedError"
      ? "Allow microphone access to use listening." : unsupported));
  });
  return { stop, abort: () => finish() };
}
