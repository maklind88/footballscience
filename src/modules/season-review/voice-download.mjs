// This worker only receives a download decision. It is terminated before capture.
const model = "https://huggingface.co/Xenova/whisper-base/resolve/64da57285918e20ea79ea5c88eed7197933abaa8/";
const runtime = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/ort-wasm-simd-threaded.jsep.wasm";
const sources = [
  ["config.json", 2248, "d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b"],
  ["generation_config.json", 3776, "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05"],
  ["tokenizer.json", 2480466, "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
  ["tokenizer_config.json", 282683, "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce"],
  ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
  ["onnx/encoder_model_quantized.onnx", 23200850, "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9"],
  ["onnx/decoder_model_merged_quantized.onnx", 53707539, "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861"],
  ["wasm", 21596019, "c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39"],
];

async function verified(response, size, expected) {
  if (!response?.ok) return;
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== size) return;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  if (hex === expected) return buffer;
}

async function prepare(allowDownload) {
  let cache;
  try { cache = await caches.open("sr-whisper-base-3.8.1"); } catch { /* Private browsing may disable caches. */ }
  const files = {};
  let loaded = 0;
  for (const [name, size, digest] of sources) {
    const url = name === "wasm" ? runtime : model + name;
    let buffer;
    try { buffer = await verified(await cache?.match(url), size, digest); } catch { /* Retry a damaged cache. */ }
    if (!buffer) {
      if (!allowDownload) return postMessage({ type: "permission" });
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      buffer = await verified(response, size, digest);
      if (!buffer) throw new Error("Invalid speech model");
      try { await cache?.put(url, new Response(buffer)); } catch { /* The current session still works. */ }
    }
    files[name] = buffer;
    loaded += size;
    if (allowDownload) postMessage({ type: "progress", mb: Math.round(loaded / 1e6) });
  }
  postMessage({ type: "files", files }, Object.values(files));
}

self.onmessage = ({ data }) => {
  if (data !== "check" && data !== "download") return;
  prepare(data === "download").catch(() => postMessage({ type: "error" }));
};
