// A separate, network-isolated worker. The only inputs are verified public model
// files and a temporary mono buffer. Nothing is written to disk.
import { env, pipeline } from "/assets/season-review/transformers-3.8.1/transformers.min.js";
import { previewSpeech, recognizeSpeech } from "./voice-language.mjs";

let transcribe, swedish;
async function load(files, accurate) {
  // Use the embedded single-threaded loader. No WebGPU, remote model lookup or proxy worker.
  Object.assign(env.backends.onnx.wasm, {
    wasmPaths: undefined, wasmBinary: new Uint8Array(files.wasm), numThreads: 1, proxy: false,
  });
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = "/models/";
  env.useBrowserCache = false;
  env.useCustomCache = true;
  async function localModel(id, prefix = "") {
    const root = "/models/" + id + "/";
    env.customCache = {
      async match(url) {
        if (!String(url).startsWith(root)) return;
        const key = prefix + String(url).slice(root.length);
        const file = files[key];
        if (file) return new Response(file);
      },
      async put() {},
    };
    const recognizer = await pipeline("automatic-speech-recognition", id, {
      device: "wasm", dtype: "q8", local_files_only: true,
    });
    // Tokenizers may request a file more than once during setup.
    for (const name of Object.keys(files)) {
      if (name.startsWith("sv/") === Boolean(prefix)) delete files[name];
    }
    return recognizer;
  }
  if (files["sv/config.json"]) {
    transcribe = await localModel("Xenova/whisper-tiny");
    const id = accurate ? "KBLab/kb-whisper-small" : "KBLab/kb-whisper-tiny";
    swedish = await localModel(id, "sv/");
  } else {
    transcribe = await localModel("Xenova/whisper-base");
  }
  env.customCache = null;
  env.backends.onnx.wasm.wasmBinary = undefined;
  postMessage({ type: "ready" });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") return await load(data.files, data.accurate === true);
    if (!transcribe || data.type !== "run" || !(data.samples instanceof Float32Array) ||
        !data.samples.length || data.samples.length > 121 * 16000) throw new Error();
    if (data.preview === true) {
      const text = await previewSpeech(transcribe, data.samples, partial => postMessage({ type: "partial", partial }));
      return postMessage({ type: "result", text });
    }
    const text = await recognizeSpeech(transcribe, data.samples, {
      mixedFootball: data.mixedFootball === true, swedish, accurate: data.accurate === true,
      onPart: (part, total) => postMessage({ type: "progress", part, total }),
    });
    postMessage({ type: "result", text });
  } catch {
    postMessage({ type: "error" });
  }
};
