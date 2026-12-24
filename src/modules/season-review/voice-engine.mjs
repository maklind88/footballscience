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

export function voiceEngine(view) {
  let speech;
  function clear() {
    speech?.terminate();
    speech = null;
  }

  async function prepare(download, signal, progress) {
    if (speech) return true;
    const loader = new view.Worker("/src/modules/season-review/voice-download.mjs", { type: "module" });
    let model;
    try {
      model = await exchange(view, loader, download ? "download" : "check", [], signal, progress);
    } finally { loader.terminate(); }
    signal.throwIfAborted();
    if (model.type === "permission") return false;
    const { files } = model;
    speech = new view.Worker("/src/modules/season-review/voice-transcribe.mjs", { type: "module" });
    const reply = await exchange(view, speech, { type: "load", files }, Object.values(files), signal);
    if (reply.type !== "ready") throw new Error("Voice unavailable.");
    return true;
  }

  async function transcribe(samples, signal, { mixedFootball = false, onPart } = {}) {
    const request = { type: "run", samples };
    if (mixedFootball) request.mixedFootball = true;
    const reply = await exchange(view, speech, request, [samples.buffer], signal, onPart);
    return reply.text;
  }
  return { prepare, transcribe, clear };
}
