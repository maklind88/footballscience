// Workers live only for the lifetime of one editor. No draft ever goes to the downloader.
function exchange(view, worker, data, transfer, signal, progress) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const fail = () => finish();
    let deadline = view.setTimeout(fail, 240000);
    function finish(value) {
      view.clearTimeout(deadline);
      signal.removeEventListener("abort", fail);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (!value || value.type === "error") reject(new Error("Voice processing stopped."));
      else resolve(value);
    }
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.type !== "progress") return finish(data);
      // Large verified files and speech segments each have a stall limit.
      view.clearTimeout(deadline);
      deadline = view.setTimeout(fail, 240000);
      if (data.part) {
        progress?.(data.part, data.total);
      } else progress?.(data.mb);
    };
    signal.addEventListener("abort", fail, { once: true });
    try { worker.postMessage(data, transfer); } catch { fail(); }
  });
}

export function voiceEngine(view, { reflection = false, accurate = false } = {}) {
  let speech;
  let previousModel = false;
  function clear() {
    speech?.terminate();
    speech = null;
    previousModel = false;
  }

  async function assets(action, signal, progress) {
    const loader = new view.Worker("/src/modules/season-review/voice-download.mjs", { type: "module" });
    try {
      return await exchange(view, loader, action, [], signal, progress);
    } finally { loader.terminate(); }
  }

  async function initialize(action, signal, progress) {
    const model = await assets(action, signal, progress);
    signal.throwIfAborted();
    if (model.type === "permission") return false;
    const { files } = model;
    const full = action.endsWith("-accurate-reflection");
    const worker = new view.Worker("/src/modules/season-review/voice-transcribe.mjs", { type: "module" });
    try {
      const request = { type: "load", files, accurate: full };
      const reply = await exchange(view, worker, request, Object.values(files), signal);
      signal.throwIfAborted();
      if (reply.type !== "ready") throw new Error("Voice unavailable.");
      speech = worker;
      previousModel = reflection && ((accurate && !full) || action === "check");
    } catch (error) {
      worker.terminate();
      throw error;
    }
    return true;
  }

  // Fallback is strictly cache-only. Release each failed worker before
  // trying another set of weights, and never continue after editor close.
  async function previousSupport(signal, failure) {
    for (const cached of accurate ? ["check-reflection", "check"] : ["check"]) {
      signal.throwIfAborted();
      try {
        if (await initialize(cached, signal)) return true;
      } catch (error) {
        signal.throwIfAborted();
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return false;
  }

  async function prepare(download, signal, progress) {
    signal.throwIfAborted();
    if (speech) return true;
    const action = download ? "download" : "check";
    if (!reflection) return initialize(action, signal, progress);
    try {
      const profile = accurate ? "-accurate-reflection" : "-reflection";
      if (await initialize(action + profile, signal, progress)) return true;
    } catch (error) {
      return previousSupport(signal, error);
    }
    // Online, ask before upgrading even when an older cache exists.
    return view.navigator?.onLine === false ? previousSupport(signal) : false;
  }

  async function transcribe(samples, signal, { mixedFootball = false, onPart } = {}) {
    // The worker takes ownership of the PCM buffer. On memory-constrained
    // devices keep one in-memory copy for a single, local retry.
    const canRetry = accurate && !previousModel;
    async function run(input) {
      const request = { type: "run", samples: input };
      if (mixedFootball) request.mixedFootball = true;
      if (accurate) request.accurate = true;
      const reply = await exchange(view, speech, request, [input.buffer], signal, onPart);
      return reply.text;
    }
    try {
      return await run(canRetry ? samples.slice() : samples);
    } catch (error) {
      if (!canRetry || signal.aborted) throw error;
      clear();
      await previousSupport(signal, error);
      return run(samples);
    }
  }
  return { prepare, transcribe, clear, get previousModel() { return previousModel; } };
}
