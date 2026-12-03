export function formatClipSeconds(ms) {
  const value = Math.max(0, Math.round(ms));
  const whole = Math.floor(value / 1000);
  const fraction = String(value % 1000).padStart(3, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function parseClipSeconds(value = "") {
  const parts = String(value).trim().match(/^(\d*)(?:[.,](\d{1,3}))?$/);
  if (!parts || !(parts[1] || parts[2])) return NaN;
  const ms = Number(parts[1]) * 1000 + Number((parts[2] || "").padEnd(3, "0"));
  return Number.isSafeInteger(ms) ? ms : NaN;
}

export function clipTimingInMs(fields = {}) {
  return {
    startMs: parseClipSeconds(fields.startMs),
    endMs: parseClipSeconds(fields.endMs),
    durationMs: parseClipSeconds(fields.duration),
  };
}

export function clipTimingIssue({ startMs, endMs, durationMs }, sourceDurationMs = 0) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { field: Number.isFinite(startMs) ? "endMs" : "startMs", message: "Enter seconds, for example 137.987." };
  }
  if (endMs <= startMs) return { field: "endMs", message: "End must be after start." };
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { field: "duration", message: "Enter a duration greater than zero in seconds." };
  }
  if (sourceDurationMs > 0 && endMs > sourceDurationMs) {
    return { field: "endMs", message: `End cannot exceed ${formatClipSeconds(sourceDurationMs)} s.` };
  }
  if (durationMs !== endMs - startMs) return { field: "duration", message: "Duration must match Start and End." };
  return null;
}
