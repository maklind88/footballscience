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
      if (data.part) {
        // Guard stalled recognition per segment, including on slower devices.
        view.clearTimeout(deadline);
        deadline = view.setTimeout(fail, 240000);
        progress?.(data.part, data.total);
      } else progress?.(data.mb);
    };
    signal.addEventListener("abort", fail, { once: true });
    try { worker.postMessage(data, transfer); } catch { fail(); }
  });
}

export function voiceEngine(view, { reflection = false } = {}) {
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

  async function prepare(download, signal, progress) {
    if (speech) return true;
    const action = download ? "download" : "check";
    let model;
    try {
      model = await assets(reflection ? action + "-reflection" : action, signal, progress);
    } catch (error) {
      if (!reflection || !download || signal.aborted) throw error;
      // A failed upgrade may use the previous verified cache, never another
      // network request or any service that receives the recording.
      model = await assets("check", signal);
      if (model.type !== "files") throw error;
    }
    if (reflection && model.type === "permission" && view.navigator?.onLine === false) {
      model = await assets("check", signal);
    }
    signal.throwIfAborted();
    if (model.type === "permission") return false;
    const { files } = model;
    const worker = new view.Worker("/src/modules/season-review/voice-transcribe.mjs", { type: "module" });
    try {
      const reply = await exchange(view, worker, { type: "load", files }, Object.values(files), signal);
      signal.throwIfAborted();
      if (reply.type !== "ready") throw new Error("Voice unavailable.");
      speech = worker;
      previousModel = reflection && !files["sv/config.json"];
    } catch (error) {
      worker.terminate();
      throw error;
    }
    return true;
  }

  async function transcribe(samples, signal, { mixedFootball = false, onPart } = {}) {
    const request = { type: "run", samples };
    if (mixedFootball) request.mixedFootball = true;
    const reply = await exchange(view, speech, request, [samples.buffer], signal, onPart);
    return reply.text;
  }
  return { prepare, transcribe, clear, get previousModel() { return previousModel; } };
}
