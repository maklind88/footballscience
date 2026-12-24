// This worker only receives a download decision. It never receives audio.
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

// Season Review uses two local models. Only the model weights
// are cached, with the same runtime as the original conversation listener.
const multilingual = "https://huggingface.co/Xenova/whisper-tiny/resolve/5332fcc35e32a33b86612b9a57a89be7906102b1/";
const multilingualFiles = [
  ["config.json", 2248, "2b2e4e519084e0ea028b19b153f95202735a971870d6844aa26e559edd292e94"],
  ["generation_config.json", 3716, "68ac791fcb4999461a313472125042934656240ba1cba7d1c2627fcbb19ac24c"],
  ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
  ["tokenizer.json", 2480466, "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
  ["tokenizer_config.json", 282683, "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce"],
  ["onnx/encoder_model_quantized.onnx", 10124910, "fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e"],
  ["onnx/decoder_model_merged_quantized.onnx", 30727765, "6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0"],
];
const compactSwedish = "https://huggingface.co/KBLab/kb-whisper-tiny/resolve/76d796af43a50fa34321efa562c9b9887a187463/";
const compactSwedishFiles = [
  ["config.json", 3562, "274338b88f0e0763cb0214ced0b8af30826970d466571e0dc921f6fa1338aaf4"],
  ["generation_config.json", 3693, "214672cb90169cba1ecc6d8602245ea53a47465fb9fe2c2b8e791cbd79f7d504"],
  ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
  ["tokenizer.json", 3931232, "b2eda7f36f7ca45f3be94a568f1623453b4246083013dfe5db3fe43b9b35dd1b"],
  ["tokenizer_config.json", 282604, "053e40687c8ad71e74ebab784a129d88b3e768ac156880d8542610b9153af307"],
  ["onnx/encoder_model_quantized.onnx", 10072852, "66275d2dfcc10c2b875e470896ecbf5aa121551d993e299627c21b27beda2bee"],
  ["onnx/decoder_model_merged_quantized.onnx", 109681506, "c66dc191a35404a04de12ebc3f21a70af96a5f18deb58c55cf92a5dc6b9ed5cd"],
];

const swedish = "https://huggingface.co/KBLab/kb-whisper-small/resolve/3564d61a42fc210ceaa55a22a96dd64478959c78/";
const swedishFiles = [
  ["config.json", 3690, "140db3a6a718f234e0b6ddbd12841fde9180b97b8689840601d4f4acc8c1d4e1"],
  ["generation_config.json", 3911, "90d06484338974d48edd3c047c304e139e978d1b2b8fd6eef129f4261f52f12f"],
  ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
  ["tokenizer.json", 3931232, "b2eda7f36f7ca45f3be94a568f1623453b4246083013dfe5db3fe43b9b35dd1b"],
  ["tokenizer_config.json", 282604, "053e40687c8ad71e74ebab784a129d88b3e768ac156880d8542610b9153af307"],
  ["onnx/encoder_model_quantized.onnx", 92169288, "61b11cc46d251167fbeb6e423b9d4da8672f14e175afbd974204e534c61652a7"],
  ["onnx/decoder_model_merged_quantized.onnx", 314495772, "d086c6efe30770ed137621c7999145cc757c171306a0e392cb7bb438ac4a08f0"],
];

function reflectionFiles(accurate) {
  const root = accurate ? swedish : compactSwedish;
  const weights = accurate ? swedishFiles : compactSwedishFiles;
  return [
    ...multilingualFiles.map(row => [...row, multilingual, ""]),
    ...weights.map(row => [...row, root, "sv/"]),
    sources.find(([name]) => name === "wasm"),
  ];
}

async function verified(response, size, expected) {
  if (!response?.ok) return;
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== size) return;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  if (hex === expected) return buffer;
}

async function prepare(allowDownload, filesToLoad) {
  let cache;
  try { cache = await caches.open("sr-whisper-base-3.8.1"); } catch { /* Private browsing may disable caches. */ }
  const files = {};
  let loaded = 0;
  for (const [name, size, digest, root = model, prefix = ""] of filesToLoad) {
    const url = name === "wasm" ? runtime : root + name;
    let buffer;
    try { buffer = await verified(await cache?.match(url), size, digest); } catch { /* Retry a damaged cache. */ }
    if (!buffer) {
      if (!allowDownload) return postMessage({ type: "permission" });
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      buffer = await verified(response, size, digest);
      if (!buffer) throw new Error("Invalid speech model");
      try { await cache?.put(url, new Response(buffer)); } catch { /* The current session still works. */ }
    }
    files[prefix + name] = buffer;
    loaded += size;
    if (allowDownload) postMessage({ type: "progress", mb: Math.round(loaded / 1e6) });
  }
  postMessage({ type: "files", files }, Object.values(files));
}

self.onmessage = ({ data }) => {
  const accurate = data === "check-accurate-reflection" || data === "download-accurate-reflection";
  const bilingual = accurate || data === "check-reflection" || data === "download-reflection";
  if (!bilingual && data !== "check" && data !== "download") return;
  const allowDownload = data === "download" || data === "download-reflection" || data === "download-accurate-reflection";
  prepare(allowDownload, bilingual ? reflectionFiles(accurate) : sources)
    .catch(() => postMessage({ type: "error" }));
};
