import { BODY_MOTION_MAX_MS, MOTION_FRAME_BYTES } from "./bodyMotionContract.mjs";

const fingerprints = new WeakMap();

// Only an existing pitch calibration needs an original-file fingerprint.
// Hash in bounded chunks off the UI thread, never upload the original.
export function calibrationHash(file, win) {
  if (!fingerprints.has(file)) {
    const result = new Promise((resolve,reject) => {
      const worker = new win.Worker(new URL("./motionFingerprint.js",import.meta.url),{type:"module"});
      const finish = value => {
        win.clearTimeout(timeout);
        worker.terminate();
        if (/^[a-f0-9]{64}$/.test(value)) resolve(value);
        else reject(new Error("Could not verify video for calibration."));
      };
      const timeout = win.setTimeout(() => finish(""),120000);
      worker.onerror = () => finish("");
      worker.onmessage = event => finish(event.data);
      worker.postMessage(file);
    }).catch(() => { fingerprints.delete(file); return ""; });
    fingerprints.set(file,result);
  }
  return fingerprints.get(file);
}

// Sample in both directions from the exact frame the coach selected.
// No pre-roll or post-roll outside the selected camera interval.
export function motionTimes(prompt) {
  const start = Math.round(prompt.sourceStartMs);
  const end = Math.round(prompt.sourceEndMs);
  const at = Math.min(end-1,Math.max(start,Math.round(prompt.sourcePromptAtMs)));
  if (![start,end,at].every(Number.isSafeInteger) || start<0 || end<=start || end-start>BODY_MOTION_MAX_MS) {
    throw new Error("Check the selected video interval.");
  }
  const times = [at];
  for (let t=at-125;t>=start;t-=125) times.unshift(t);
  for (let t=at+125;t<end;t+=125) times.push(t);
  if (times[0]-start>40) times.unshift(start);
  if (end-times.at(-1)>60) times.push(end-1);
  return times;
}

export function waitFor(video,event,signal) {
  return new Promise((resolve,reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(fail,12000);
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener(event,done);
      video.removeEventListener("error",fail);
      signal?.removeEventListener("abort",fail);
      resolve();
    };
    function fail() {
      reject(signal?.reason || new Error("Cannot read selected frames. Reconnect the original video."));
      done();
    }
    video.addEventListener(event,done);
    video.addEventListener("error",fail);
    signal?.addEventListener("abort",fail);
  });
}

export async function seek(video, ms, signal) {
  if (video.currentTime * 1000 !== ms || video.seeking) {
    const ready = waitFor(video, "seeked", signal);
    video.currentTime = ms / 1000;
    await ready;
  }
  if (video.readyState < 2 || Math.abs(video.currentTime * 1000 - ms) > 2) {
    throw new Error("Unable to seek the original video.");
  }
}

// Decode once on long-GOP footage. Keep actual presentation timestamps, never
// substitute a nearby frame for the coach's anchor. Misses are sought below.
function scan(video, times, anchor, capture, signal) {
  if (!video.requestVideoFrameCallback || video.ownerDocument.hidden || times.length < 5) return;
  return new Promise(resolve => {
    let index = 1, callback, timer, stopped = false;
    let misses = 0;
    function stop() {
      stopped = true;
      clearTimeout(timer);
      video.cancelVideoFrameCallback(callback);
      video.removeEventListener("ended", stop);
      signal?.removeEventListener("abort", stop);
      video.pause();
      resolve();
    }
    function sample(_, { mediaTime }) {
      if (stopped) return;
      const ms = Math.round(mediaTime * 1000);
      // Keep the actual timestamps and stay below the Companion's 180 ms gap
      // limit (125 + 2 * 26). Slow down if the decoder skips sample windows.
      while (index < times.length && times[index] < ms - 26) {
        if (times[index++] !== anchor && ++misses === 2) video.playbackRate = 1.5;
      }
      if (index >= times.length || ms >= times.at(-1)) return stop();
      if (Math.abs(ms - times[index]) <= 26 && index < times.length - 1) {
        if (times[index] !== anchor) capture(index, ms);
        index++;
      }
      callback = video.requestVideoFrameCallback(sample);
    }
    signal?.addEventListener("abort", stop, { once: true });
    video.addEventListener("ended", stop);
    video.playbackRate = 2.5;
    callback = video.requestVideoFrameCallback(sample);
    timer = setTimeout(stop, times.at(-1) - times[0] + 1000);
    video.play().catch(stop);
  });
}

async function encodeFrame(canvas, budget, qualities) {
  for (const quality of qualities) {
    const image = await new Promise(resolve => { canvas.toBlob(resolve, "image/jpeg", quality); });
    if (image?.type === "image/jpeg" && image.size <= budget) return image;
  }
  return null;
}

// Keep just the latest completed packet for reselection on the same File.
// A new anchor changes the sampling grid, even within the same clip.
let recent;
export async function motionFrames(file,prompt,options) {
  const { signal, onProgress, win } = options;
  signal?.throwIfAborted();
  const times = motionTimes(prompt);
  const key = [prompt.sourceStartMs, prompt.sourceEndMs, prompt.sourcePromptAtMs].join(":");
  if (recent?.file === file && recent.key === key) {
    onProgress?.({ stage: "frames", ratio: .18 });
    return { ...recent.result };
  }
  const result = await prepareFrames(file, prompt, times, options);
  signal?.throwIfAborted();
  if (recent) win.clearTimeout(recent.timer);
  recent = { file, key, result, timer: win.setTimeout(() => { recent = null; }, 45000) };
  return { ...result };
}

async function prepareFrames(file,prompt,times,{win,signal,onProgress}) {
  const video = win.document.createElement("video");
  const canvas = win.document.createElement("canvas");
  const url = win.URL.createObjectURL(file);
  video.muted = video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = waitFor(video,"loadeddata",signal);
    video.src = url;
    await loaded;
    if (times.at(-1)>video.duration*1000+1) throw new Error("Selected interval exceeds the original video.");
    const scale = Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight));
    canvas.width = Math.round(scale*video.videoWidth);
    canvas.height = Math.round(scale*video.videoHeight);
    const ctx = canvas.getContext("2d",{alpha:false});
    const budget = Math.min(2097152, Math.floor(MOTION_FRAME_BYTES / times.length) - 8);
    const samples = new Map();
    function capture(index, ms) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      // toBlob snapshots now. Never retry on this moving canvas after an await.
      samples.set(index, { ms, image: encodeFrame(canvas, budget, [budget < 300000 ? .82 : .91]).catch(() => null) });
      onProgress?.({ stage: "frames", ratio: .18 * samples.size / times.length });
    }
    await seek(video, times[0], signal);
    capture(0, times[0]);
    const anchor = Math.min(Math.round(prompt.sourceEndMs) - 1, Math.round(prompt.sourcePromptAtMs));
    await scan(video, times, anchor, capture, signal);
    const parts = [];
    for (const [i, time] of times.entries()) {
      signal?.throwIfAborted();
      if (!samples.has(i)) {
        await seek(video, time, signal);
        capture(i, time);
      }
      const { ms, image } = samples.get(i);
      let jpeg = await image;
      if (!jpeg) {
        await seek(video, ms, signal);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        jpeg = await encodeFrame(canvas, budget, [.75, .6, .45]);
      }
      if (!jpeg) throw new Error("Video frame limit reached. Choose a shorter interval.");
      const header = new DataView(new ArrayBuffer(8));
      header.setUint32(0,ms-Math.round(prompt.sourceStartMs));
      header.setUint32(4,jpeg.size);
      parts.push(header.buffer,jpeg);
    }
    signal?.throwIfAborted();
    const packet = new Blob(parts,{type:"application/octet-stream"});
    const digest = await win.crypto.subtle.digest("SHA-256",await packet.arrayBuffer());
    return {packet,sha:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")};
  } finally {
    video.removeAttribute("src");
    video.load();
    win.URL.revokeObjectURL(url);
    canvas.width=canvas.height=0;
  }
}
