import { speechPhrases } from "./voice-phrases.mjs";

const rate = 16_000;

// One optional worklet on the recorder's own microphone. Each rotation
// closes the old phrase buffer synchronously, before either blob arrives.
export function createSpeechStream(view, options) {
  const { signal } = options;
  const clips = [];
  let context, source, processor, buffer, opening;
  let stopped = false, index = 0, skip = false;

  function begin(offset) {
    const part = index;
    buffer = speechPhrases({
      ...options,
      onText: (stable, draft) => options.onText?.(part, stable, draft),
    }, offset);
    clips[part] = buffer;
  }

  function rotate() {
    buffer?.seal();
    buffer = null;
    index++;
    // The next 100ms block can straddle the boundary. If the new clip
    // starts with speech, the complete decoded recording takes precedence.
    if (processor) skip = true;
  }

  function disconnect() {
    stopped = true;
    if (processor) {
      processor.onprocessorerror = processor.port.onmessage = processor.port.onmessageerror = null;
      processor.port.close();
      processor.disconnect();
    }
    source?.disconnect();
    if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
    }
    processor = source = context = null;
    buffer?.seal();
    buffer = null;
  }

  function cancel() {
    if (!stopped) options.onUnavailable?.();
    buffer?.cancel();
    disconnect();
  }

  function receive({ data }) {
    if (stopped) return;
    if (!(data instanceof Float32Array) || data.length !== rate / 10) return cancel();
    if (skip) {
      skip = false;
      begin(rate / 10);
      return;
    }
    buffer.append(data);
  }

  function connect(stream, started) {
    if (stopped) return;
    try {
      if (context.state !== "running") return cancel();
      context.onstatechange = () => { if (!stopped && context.state !== "running") cancel(); };
      source = context.createMediaStreamSource(stream);
      processor = new view.AudioWorkletNode(context, "season-review-speech", {
        channelCount: 1, channelCountMode: "explicit",
      });
      processor.port.onmessage = receive;
      processor.onprocessorerror = processor.port.onmessageerror = cancel;
      const offset = Math.round((view.performance.now() - started) * rate / 1000);
      if (offset > rate && !options.preview) return cancel();
      begin(offset);
      source.connect(processor);
      processor.connect(context.destination);
    } catch { cancel(); }
  }

  // Cold WebKit can take several hundred milliseconds to load the worklet.
  // If the recorder starts first, speech in that gap forces a full replay.
  // Load in parallel with microphone permission. A slow or unavailable
  // worklet must never prevent the independent recorder from starting.
  async function prime() {
    if (stopped || !opening) return;
    let timer;
    const limit = new Promise(resolve => { timer = view.setTimeout(resolve, 600); });
    try { await Promise.race([opening, limit]); }
    catch { /* The opening rejection already cancels this optional stream. */ }
    finally { view.clearTimeout(timer); }
  }

  function attach(stream) {
    if (stopped) return;
    const started = view.performance.now();
    opening.then(() => connect(stream, started), cancel);
  }

  function finish(decoded, part = 0) {
    if (part === index) disconnect();
    return clips[part]?.finish(decoded) ?? Promise.resolve(null);
  }

  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", () => {
      for (const clip of clips) clip?.cancel();
      disconnect();
    }, { once: true });
    context = new view.AudioContext({ sampleRate: rate });
    if (context.sampleRate !== rate || !context.audioWorklet || !view.AudioWorkletNode) cancel();
    else {
      opening = Promise.all([context.resume(), context.audioWorklet.addModule(
        "/src/modules/season-review/voice-stream-frames.mjs",
      )]);
      opening.catch(cancel);
    }
  } catch { cancel(); }
  return { prime, attach, rotate, finish, seal: disconnect, cancel, get available() { return !stopped; } };
}
