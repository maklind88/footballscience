import { footballSpelling } from "./voice-football.mjs";
import { speechSegments } from "./voice-segments.mjs";

// The signed Mac client exposes a reply handler on the production page.
// Browsers do not probe localhost or ask for an additional permission.
function bridge(view) {
  if (view.top !== view || view.location?.origin !== "https://footballscience.xyz") return;
  return view.webkit?.messageHandlers?.footballScienceVoice;
}

// WebKit passes property-list values, not transferable typed arrays. Send
// only mono 16 kHz PCM, never editor text, identity or an application token.
function encode(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768)));
    bytes[i * 2] = value;
    bytes[i * 2 + 1] = value >> 8;
  }
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x6000) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000))));
  }
  return parts.join("");
}

// Give the final model half a second of context around speech even when
// Stop immediately follows a word. Never wait for silence or trim the clip.
function padded(samples) {
  const frame = 320, edge = 8000;
  function missing(reverse) {
    let i = 0;
    for (; i < edge && i + frame <= samples.length; i += frame) {
      const start = reverse ? samples.length - i - frame : i;
      let energy = 0;
      for (let j = start; j < start + frame; j++) energy += samples[j] ** 2;
      if (energy > .003 ** 2 * frame) break;
    }
    return edge - i;
  }
  const before = missing(false), after = missing(true);
  const length = samples.length + before + after;
  if (length === samples.length || length > 121 * 16000) return samples;
  const result = new Float32Array(length);
  result.set(samples, before);
  return result;
}

function turns(samples) {
  const segments = speechSegments(samples);
  const start = segment => (segment.byteOffset - samples.byteOffset) / 4;
  // Two 240 ms pads already surround a phrase. Do not run a separate
  // language detector on short hesitations inside a football term.
  return segments.slice(1).flatMap((next, i) => {
    const end = start(segments[i]) + segments[i].length;
    return start(next) - end >= .08 * 16000 ? [Math.floor((end + start(next)) / 2)] : [];
  });
}

export function withMacVoice(view, web) {
  const native = bridge(view);
  if (typeof native?.postMessage !== "function" || !view.crypto?.randomUUID) return web;
  let session, pendingPreview, disabled = false;

  function send(id, action, fields) {
    return Promise.resolve().then(() => native.postMessage({ version: 1, session: id, action, ...fields }));
  }

  function release() {
    if (session) send(session, "close").catch(() => {});
    pendingPreview?.controller.abort();
    pendingPreview = session = null;
  }

  async function request(action, fields, signal, timeout) {
    signal.throwIfAborted();
    const id = session;
    let timer, abort;
    const stop = new Promise((_, reject) => {
      abort = () => reject(signal.reason ?? new Error("Voice interrupted"));
      signal.addEventListener("abort", abort, { once: true });
      timer = view.setTimeout(abort, timeout);
    });
    try {
      const response = await Promise.race([send(id, action, fields), stop]);
      signal.throwIfAborted();
      if (id !== session) throw new Error("Expired voice session");
      return response;
    } finally {
      view.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  async function prepare(download, signal, progress) {
    signal.throwIfAborted();
    if (session) return true;
    if (!disabled && !download) {
      const opening = session = view.crypto.randomUUID();
      try {
        const reply = await request("open", {}, signal, 10000);
        if (reply?.version === 1 && reply.ready === true) return true;
      } catch { /* A local cache may still be available. */ }
      if (opening !== session) throw new Error("Expired voice session");
      release();
      signal.throwIfAborted();
      disabled = true;
    }
    return web.prepare(download, signal, progress);
  }

  async function recognize(samples, signal, preview) {
    if (!(samples instanceof Float32Array) || !samples.length || samples.length > (preview ? 10 : 121) * 16000) {
      throw new Error("Invalid audio");
    }
    if (!preview) samples = padded(samples);
    const cuts = preview ? [] : turns(samples);
    const response = await request("run", { pcm: encode(samples), preview, cuts }, signal, preview ? 6000 : 60000);
    if (typeof response?.text !== "string") throw new Error("Invalid voice result");
    return footballSpelling(response.text.trim(), true);
  }

  async function preview(samples, signal, onText) {
    if (!session) return web.preview(samples, signal, onText);
    signal.throwIfAborted();
    const controller = new AbortController();
    const job = pendingPreview = { controller, id: session };
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    try {
      const line = await recognize(samples, controller.signal, true);
      signal.throwIfAborted();
      if (controller.signal.aborted || job !== pendingPreview) return "";
      if (line) onText?.(line);
      return line;
    } catch {
      if (job.id === session && job === pendingPreview) send(session, "cancel").catch(() => {});
      signal.throwIfAborted();
      // A speculative timeout must not discard the accurate engine.
      return "";
    } finally {
      signal.removeEventListener("abort", abort);
      if (pendingPreview === job) pendingPreview = null;
    }
  }

  async function transcribe(samples, signal, options) {
    if (session) {
      const id = session;
      try {
        return await recognize(samples, signal, false);
      } catch (error) {
        if (session !== id) throw error;
        release();
        signal.throwIfAborted();
        disabled = true;
        // Original PCM is still intact. Use verified cached support only.
        if (!await web.prepare(false, signal)) throw error;
      }
    }
    return web.transcribe(samples, signal, options);
  }

  return {
    prepare, preview, transcribe,
    stopPreview() {
      if (!session) return web.stopPreview();
      if (!pendingPreview) return;
      // Release the JS queue immediately, even when the Mac is still
      // unwinding inference. Its serial worker receives cancel before run.
      pendingPreview.controller.abort();
      pendingPreview = null;
      send(session, "cancel").catch(() => {});
    },
    clear() { release(); disabled = false; web.clear(); },
    get canUseNative() { return !disabled; },
    get native() { return Boolean(session); },
    get previousModel() { return web.previousModel; },
  };
}
