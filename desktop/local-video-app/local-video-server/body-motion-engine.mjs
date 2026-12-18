import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import ffmpegStaticPath from "ffmpeg-static";

const run = promisify(execFile);
const worker = fileURLToPath(new URL("../body-motion/analyze.py", import.meta.url));
const selectionWorker = fileURLToPath(new URL("../body-motion/selection.py", import.meta.url));

// fps selects a decoded input near each sample. Its real presentation time
// can differ from frameIndex / fps, particularly for variable-rate recordings.
export function alignBodySamples(artifact, prompt, timestamps) {
  const times = new Map();
  const sourceSpan = prompt.sourceEndMs - prompt.sourceStartMs;
  const scale = (prompt.endMs - prompt.startMs) / sourceSpan;
  for (const row of timestamps.trim().split(/\r?\n/)) {
    const [index, pts, num, den] = row.split(/[ /]/).map(Number);
    const delta = pts*num*1000/den;
    if (!Number.isInteger(index) || !Number.isFinite(delta) || delta < 0 || delta > sourceSpan) continue;
    times.set(index, prompt.startMs + Math.round(delta*scale));
  }
  let last = -1;
  for (const segment of artifact.segments) {
    segment.points = segment.points.filter(point => {
      const time = times.get(point.frameIndex);
      if (!Number.isInteger(time) || time < last || time > prompt.endMs) throw new Error("Invalid source frame time.");
      if (time === last) return false;
      point.atMs = last = time;
      return true;
    });
    segment.startMs = segment.points[0]?.atMs;
    segment.endMs = segment.points.at(-1)?.atMs;
  }
  artifact.segments = artifact.segments.filter(segment => segment.points.length);
}

export function createBodyMotionEngine(env = process.env) {
  const python = env.FOOTBALL_SCIENCE_BODY_MOTION_PYTHON || "";
  const model = env.FOOTBALL_SCIENCE_BODY_MOTION_MODEL || "";
  const ffmpeg = env.FS_FFMPEG_PATH || ffmpegStaticPath || "ffmpeg";
  const childEnv = { PATH: env.PATH, PYTHONPATH: env.FOOTBALL_SCIENCE_BODY_MOTION_PYTHONPATH, PYTHONDONTWRITEBYTECODE: "1" };
  let preflight;
  const available = () => preflight ||= (path.isAbsolute(python) && path.isAbsolute(model)
    ? Promise.all([fs.access(selectionWorker), run(python, [worker, model], { env: childEnv, timeout: 15_000 }),
      run(ffmpeg, ["-version"], { env: childEnv, timeout: 5_000 })]).then(() => true, () => false)
    : Promise.resolve(false));

  // Seek once before decoding. Both engines must sample the same pixels and
  // frame origin, even on a variable-frame-rate source late in the match.
  async function prepareWindow(input, output, prompt, signal) {
    const duration = prompt.sourceEndMs - prompt.sourceStartMs;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 30000) throw new Error("Invalid Body Motion range.");
    await run(ffmpeg, ["-nostdin", "-v", "error", "-ss", String(prompt.sourceStartMs / 1000),
      "-i", input, "-t", String(duration / 1000), "-map", "0:v:0", "-an", "-sn", "-dn",
      "-vf", "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos",
      "-fps_mode", "passthrough", "-c:v", "ffv1", "-threads", "2", "-map_metadata", "-1", output],
    { env:childEnv, signal, timeout:90000 });
    return { ...prompt, sourceStartMs:0, sourceEndMs:duration, sourcePromptAtMs:prompt.sourcePromptAtMs - prompt.sourceStartMs };
  }

  async function analyze(input, trackPath, prompt, sampleFps, signal, artifact) {
    if (!Number.isFinite(sampleFps) || sampleFps < 1 || sampleFps > 25) throw new Error("Body Motion requires a timed player track.");
    const frames = await fs.mkdtemp(path.join(path.dirname(trackPath), "body-frames-"));
    try {
      const { stdout: timestamps } = await run(ffmpeg, ["-nostdin", "-v", "error", "-i", input, "-ss", String(prompt.sourceStartMs / 1000),
        "-t", String((prompt.sourceEndMs - prompt.sourceStartMs) / 1000), "-map", "0:v:0", "-an", "-threads", "2",
        "-vf", `fps=${sampleFps},scale=w='min(1280,iw)':h=-2:flags=lanczos`, "-frames:v", "750", "-q:v", "3",
        "-stats_mux_pre", "pipe:1", "-stats_mux_pre_fmt", "{n} {ptsi} {tbi}",
        "-start_number", "0", path.join(frames, "%06d.jpg")], { env: childEnv, signal, timeout: 90_000 });
      alignBodySamples(artifact, prompt, timestamps);
      const aligned = path.join(frames, "aligned.json");
      await fs.writeFile(aligned, JSON.stringify(artifact));
      const { stdout } = await run(python, [worker, model, aligned, frames], {
        env: childEnv, signal, timeout: 120_000, maxBuffer: 1024 * 1024,
      });
      return JSON.parse(stdout);
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error("Body Motion could not analyze this clip. Try a shorter clip with a clear view of the player.");
    } finally {
      await fs.rm(frames, { recursive: true, force: true });
    }
  }
  async function selection(input, prompts, signal) {
    const first = prompts[0];
    const duration = first.sourceEndMs - first.sourceStartMs;
    const config = {
      start: first.startMs, matchSpan: first.endMs - first.startMs, duration,
      anchor: Math.min(duration - 1, first.sourcePromptAtMs - first.sourceStartMs),
      boxes: prompts.map(prompt => prompt.box),
    };
    try {
      const { stdout } = await run(python, [selectionWorker, model, input, JSON.stringify(config)], {
        env: { ...childEnv, OPENCV_IO_MAX_IMAGE_PIXELS: "1638400", OPENCV_IO_MAX_IMAGE_WIDTH: "1280", OPENCV_IO_MAX_IMAGE_HEIGHT: "1280" },
        signal, timeout: 120_000, maxBuffer: 2 * 1024 * 1024,
      });
      return JSON.parse(stdout);
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error("Cannot analyze selection. Try a shorter interval with a clear view of the player.");
    }
  }
  return { available, prepareWindow, analyze, selection };
}
