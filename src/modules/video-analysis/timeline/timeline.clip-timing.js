import { getClipEndMs, getClipStartMs } from "./timeline.selectors.js";

export function formatClipSeconds(ms) {
  return String(Math.floor(Math.max(0, ms) / 1000));
}

export function formatClipTiming(clip) {
  const start = Number(formatClipSeconds(getClipStartMs(clip)));
  const end = Math.max(start + 1, Number(formatClipSeconds(getClipEndMs(clip))));
  return { startMs: String(start), endMs: String(end), duration: String(end - start) };
}

export function parseClipSeconds(value = "") {
  const seconds = String(value).trim();
  if (!/^\d+$/.test(seconds)) return NaN;
  const ms = Number(seconds) * 1000;
  return Number.isSafeInteger(ms) ? ms : NaN;
}

export function clipTimingInMs(fields = {}, originalClip = null) {
  const timing = {
    startMs: parseClipSeconds(fields.startMs),
    endMs: parseClipSeconds(fields.endMs),
    durationMs: parseClipSeconds(fields.duration),
  };
  if (!originalClip) return timing;
  const displayed = clipTimingInMs(formatClipTiming(originalClip));
  if (Object.keys(timing).some(key => timing[key] !== displayed[key])) return timing;
  // Whole seconds are a display projection until the user actually changes a time.
  const startMs = getClipStartMs(originalClip), endMs = getClipEndMs(originalClip);
  return { startMs, endMs, durationMs: endMs - startMs };
}

export function clipTimingIssue({ startMs, endMs, durationMs }, sourceDurationMs = 0) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { field: Number.isFinite(startMs) ? "endMs" : "startMs", message: "Enter whole seconds, for example 137." };
  }
  if (endMs <= startMs) return { field: "endMs", message: "End must be after start." };
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { field: "duration", message: "Enter a positive whole number of seconds." };
  }
  if (sourceDurationMs > 0 && endMs > sourceDurationMs) {
    return { field: "endMs", message: `End cannot exceed ${formatClipSeconds(sourceDurationMs)} s.` };
  }
  if (durationMs !== endMs - startMs) return { field: "duration", message: "Duration must match Start and End." };
  return null;
}
