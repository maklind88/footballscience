import { promises as fs } from "node:fs";
import { MOTION_FRAMES, MOTION_FRAME_BYTES, validBodyMotionFrames } from "../../../src/modules/video-analysis/services/bodyMotionContract.mjs";
import { validateTrackingArtifact, validateTrackingArtifacts } from "./tracking-artifact-validator.mjs";

export function isMotionSelection(prompts, sourceId, bytes) {
  if (!prompts.some(prompt => prompt.motionFrames !== undefined)) return false;
  if (sourceId || prompts.length > 2 || (prompts.length === 1 && prompts[0].bodyMotion !== true)
    || prompts.some(prompt => prompt.motionFrames !== MOTION_FRAMES || !prompt.id || prompt.entityType !== "player"
      || ![prompt.startMs, prompt.endMs, prompt.sourceStartMs, prompt.sourceEndMs, prompt.sourcePromptAtMs].every(Number.isSafeInteger))) {
    throw Object.assign(new Error("Invalid player selection."), { statusCode: 400 });
  }
  if (!Number.isSafeInteger(bytes) || bytes > MOTION_FRAME_BYTES) {
    throw Object.assign(new Error("Selected frames are too large."), { statusCode: 413 });
  }
  return true;
}

function buildTrack(points, prompt) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 242) {
    throw new Error("Not enough reliable motion. Select a clearer player.");
  }
  const segments = [];
  for (const point of points) {
    if (!segments.length || point.atMs - segments.at(-1).points.at(-1).atMs > 180) {
      segments.push({ points: [] });
    }
    segments.at(-1).points.push(point);
  }
  return {
    id: prompt.id, promptId: prompt.id, entityType: "player", segments,
    metadata: { sampleFps: 8, model: "RTMPose + LK", device: "cpu", providerProtocol: MOTION_FRAMES },
  };
}

export async function runMotionSelection(engine, input, output, prompts, sourceSha256, signal) {
  const results = await engine.selection(input, prompts, signal);
  if (!Array.isArray(results) || results.length !== prompts.length) throw new Error("Incomplete motion results.");
  const tracks = results.map((points, index) => buildTrack(points, prompts[index]));
  const prompt = prompts[0];
  const batch = tracks.length === 2;
  const validated = batch ? validateTrackingArtifacts({ tracks }, prompts) : validateTrackingArtifact(tracks[0], prompt);
  const artifact = batch ? { tracks: validated.artifacts } : validated.artifact;
  if (!batch) {
    const frames = results[0].map(({ atMs, joints }) => ({ atMs, joints }));
    if (!validBodyMotionFrames(frames, prompt.startMs, prompt.endMs)) throw new Error("Invalid Body Motion output.");
    artifact.bodyMotion = { frames, promptId: prompt.id, angleId: prompt.angleId, sourceSha256 };
  }
  await fs.writeFile(output, JSON.stringify(artifact), { signal });
  return {
    engine: "motion-selection", engineVersion: "1", trackCount: tracks.length,
    pointCount: validated.pointCount, segmentCount: validated.segmentCount,
    runtime: { mode: MOTION_FRAMES, device: "cpu", sampleFps: 8 },
  };
}
