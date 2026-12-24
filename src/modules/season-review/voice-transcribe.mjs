// A separate, network-isolated worker. The only inputs are verified public model
// files and a temporary mono buffer. Nothing is written to disk.
import { env, pipeline } from "/assets/season-review/transformers-3.8.1/transformers.min.js";
import { recognizeSpeech } from "./voice-language.mjs";

let transcribe;
async function load(files) {
  // Use the embedded single-threaded loader. No WebGPU, remote model lookup or proxy worker.
  Object.assign(env.backends.onnx.wasm, {
    wasmPaths: undefined, wasmBinary: new Uint8Array(files.wasm), numThreads: 1, proxy: false,
  });
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = "/models/";
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = {
    async match(url) {
      const file = files[String(url).replace(/^\/models\/Xenova\/whisper-base\//, "")];
      if (file) return new Response(file);
    },
    async put() {},
  };
  transcribe = await pipeline("automatic-speech-recognition", "Xenova/whisper-base", {
    device: "wasm", dtype: "q8", local_files_only: true,
  });
  env.customCache = null;
  env.backends.onnx.wasm.wasmBinary = undefined;
  postMessage({ type: "ready" });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") return await load(data.files);
    if (!transcribe || data.type !== "run" || !(data.samples instanceof Float32Array) ||
        !data.samples.length || data.samples.length > 121 * 16000) throw new Error();
    const text = await recognizeSpeech(transcribe, data.samples, {
      mixedFootball: data.mixedFootball === true,
      onPart: (part, total) => postMessage({ type: "progress", part, total }),
    });
    postMessage({ type: "result", text });
  } catch {
    postMessage({ type: "error" });
  }
};
