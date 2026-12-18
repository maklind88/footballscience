import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import ffmpegStaticPath from "ffmpeg-static";

const run = promisify(execFile);
const worker = fileURLToPath(new URL("../body-motion/analyze.py", import.meta.url));

export function createBodyMotionEngine(env = process.env) {
  const python = env.FOOTBALL_SCIENCE_BODY_MOTION_PYTHON || "";
  const model = env.FOOTBALL_SCIENCE_BODY_MOTION_MODEL || "";
  const ffmpeg = env.FS_FFMPEG_PATH || ffmpegStaticPath || "ffmpeg";
  const childEnv = { PATH: env.PATH, PYTHONPATH: env.FOOTBALL_SCIENCE_BODY_MOTION_PYTHONPATH, PYTHONDONTWRITEBYTECODE: "1" };
  let preflight;
  const available = () => preflight ||= (path.isAbsolute(python) && path.isAbsolute(model)
    ? Promise.all([run(python, [worker, model], { env: childEnv, timeout: 15_000 }),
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

  async function analyze(input, trackPath, prompt, sampleFps, signal) {
    if (!Number.isFinite(sampleFps) || sampleFps < 1 || sampleFps > 25) throw new Error("Body Motion requires a timed player track.");
    const frames = await fs.mkdtemp(path.join(path.dirname(trackPath), "body-frames-"));
    try {
      await run(ffmpeg, ["-nostdin", "-v", "error", "-i", input, "-ss", String(prompt.sourceStartMs / 1000),
        "-t", String((prompt.sourceEndMs - prompt.sourceStartMs) / 1000), "-map", "0:v:0", "-an", "-threads", "2",
        "-vf", `fps=${sampleFps},scale=w='min(1280,iw)':h=-2:flags=lanczos`, "-frames:v", "750", "-q:v", "3",
        "-start_number", "0", path.join(frames, "%06d.jpg")], { env: childEnv, signal, timeout: 90_000 });
      const { stdout } = await run(python, [worker, model, trackPath, frames], {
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
  return { available, prepareWindow, analyze };
}
