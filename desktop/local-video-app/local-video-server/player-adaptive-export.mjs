import { promises as fs } from "node:fs";
import path from "node:path";

const maximumBytes = 32 * 1024 * 1024;
const freeHeaderBytes = 8;

function planLevels({ width, height }, durationMs) {
  // Reserve one second per rate-control buffer plus container and AAC overhead.
  let available = Math.floor(246_000 / (durationMs / 1_000 + 1));
  const levels = [];
  const add = (lines, video, audio) => {
    levels.push({ height: lines, width: Math.round(width * lines / height / 2) * 2, video, audio });
    available -= video + audio;
  };
  add(360, 420, 64);
  const include720 = height >= 900 && available >= 6_500;
  if (height >= 640 && available >= (include720 ? 10_800 : 5_000)) add(480, 980, 80);
  if (include720) add(720, 2_100, 96);
  add(height, Math.min(height > 720 ? 8_000 : 6_000, available - 128), 128);
  return levels;
}

function hlsOutput(base, level, durationMs, crf) {
  return [
    "-t", (durationMs / 1_000).toFixed(3), "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", `scale=${level.width}:${level.height}`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf),
    "-maxrate", `${level.video}k`, "-bufsize", `${level.video}k`,
    "-profile:v", "high", "-pix_fmt", "yuv420p",
    "-force_key_frames", "expr:gte(t,n_forced*3)", "-sc_threshold", "0",
    "-c:a", "aac", "-b:a", `${level.audio}k`,
    "-f", "hls", "-hls_playlist_type", "vod", "-hls_flags", "single_file+independent_segments",
    "-hls_segment_type", "fmp4", "-hls_time", "3", "-hls_segment_filename", `${base}.mp4`, `${base}.m3u8`,
  ];
}

function indexLevel({ width, height }, playlist, media, offset, durationMs) {
  const initBytes = Number(playlist.match(/^#EXT-X-MAP:.*BYTERANGE="(\d+)@0"/m)?.[1]);
  if (!initBytes || initBytes > media.length) throw new Error("Missing initialization segment.");
  const init = media.subarray(0, initBytes);
  const avc = init.indexOf("avcC");
  if (avc < 4 || avc + 8 > initBytes || init[avc + 4] !== 1) throw new Error("Missing AVC configuration.");
  const codecs = "avc1." + init.toString("hex", avc + 5, avc + 8) + (init.includes("mp4a") ? ",mp4a.40.2" : "");
  const segments = [];
  let length = initBytes;
  let total = 0;
  for (const item of playlist.matchAll(/^#EXTINF:([\d.]+),\r?\n#EXT-X-BYTERANGE:(\d+)@(\d+)/gm)) {
    const ms = Math.round(Number(item[1]) * 1_000);
    const bytes = Number(item[2]);
    if (Number(item[3]) !== length || !bytes || !ms || ms > 5_000) throw new Error("Invalid segment.");
    segments.push([ms, offset + length, bytes]);
    total += ms;
    length += bytes;
  }
  if (!segments.length || length !== media.length || Math.abs(total - durationMs) > 300) {
    throw new Error("Incomplete player clip.");
  }
  return { width, height, codecs, init: [offset, initBytes], segments };
}

async function pack(directory, plan, durationMs, outputPath, signal) {
  // The first rendition remains a standalone MP4. Other complete fMP4 files
  // share its authorization and deletion lifecycle inside an ignored ISO free box.
  const primary = plan.at(-1);
  const base = (level) => path.join(directory, String(level.height));
  const file = (level) => `${base(level)}.mp4`;
  const sizes = await Promise.all(plan.map(async level => (await fs.stat(file(level))).size));
  const total = sizes.reduce((sum, size) => sum + size, freeHeaderBytes);
  if (total > maximumBytes) throw new Error("Adaptive clip exceeds upload limit.");
  const free = Buffer.alloc(freeHeaderBytes);
  free.writeUInt32BE(total - sizes.at(-1));
  free.write("free", 4);
  const levels = [];
  let offset = 0;
  for (const level of [primary, ...plan.slice(0, -1)]) {
    signal?.throwIfAborted();
    const playlist = await fs.readFile(`${base(level)}.m3u8`, "utf8");
    const data = await fs.readFile(file(level), { signal });
    const index = indexLevel(level, playlist, data, offset, durationMs);
    if (levels.length && (index.segments.length !== levels[0].segments.length ||
      index.segments.some(([ms], i) => ms !== levels[0].segments[i][0]))) throw new Error("Unaligned segments.");
    levels.push(index);
    await fs.appendFile(file(primary), level === primary ? free : data);
    offset += data.length + (level === primary ? freeHeaderBytes : 0);
  }
  signal?.throwIfAborted();
  await fs.rename(file(primary), outputPath);
  return { version: 1, levels: levels.sort((a, b) => a.height - b.height) };
}

export async function renderAdaptiveClip({ run, source, outputPath, height, durationMs, crf, options }) {
  if (durationMs < 1_000 || durationMs > 120_000 || height > 1080) return null;
  // Probe one decoded frame so that rotation and source dimensions are respected.
  const probe = await run([
    "-v", "error", "-nostats", ...source, "-map", "0:v:0", "-frames:v", "1",
    "-vf", `scale=-2:min(${height}\\,trunc(ih/2)*2)`, "-f", "framecrc", "pipe:2",
  ], { signal: options.signal });
  const dimensions = probe.match(/^#dimensions 0: (\d+)x(\d+)/m);
  if (!dimensions || +dimensions[2] <= 360 || +dimensions[1] > 4096) return null;
  const plan = planLevels({ width: +dimensions[1], height: +dimensions[2] }, durationMs);
  const directory = await fs.mkdtemp(`${outputPath}.levels-`);
  try {
    await run([
      "-y", "-hide_banner", "-progress", "pipe:1", "-nostats", ...source,
      ...plan.flatMap(level => hlsOutput(path.join(directory, String(level.height)), level, durationMs, crf)),
    ], options);
    return await pack(directory, plan, durationMs, outputPath, options.signal);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
