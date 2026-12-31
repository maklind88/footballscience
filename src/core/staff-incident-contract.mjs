import { supportDiagnoses } from "./staff-support.mjs";

// This is the entire vocabulary permitted across the Staff diagnostic boundary.
// No route arguments, account details, raw errors, saved values or stack traces.
export const incidentSources = Object.freeze({
  platform: "Staff platform", sync: "Central sync", storage: "Device storage",
  home: "Home", schedule: "Schedule", "session-planner": "Sessions",
  "medical-team": "Medical", "exercise-library": "Exercise Library",
  "set-pieces-room": "Set Pieces", gameplan: "Gameplan", scouting: "Scouting",
  periodization: "Period", "transfer-room": "Transfer Room", "game-simulator": "Simulator",
  "player-profiles": "Squad Room", chat: "Staff Chat", idp: "IDP", sdp: "SDP",
  performance: "Performance", nutrition: "Nutrition", rtp: "Return to Play",
  "game-model": "Game Model", analysis: "Video Analysis", leaderboard: "Leaderboard",
  "season-review": "Season Review", notifications: "Notifications", admin: "Administration",
  backup: "Backup", database: "Football Science DB", presence: "Staff presence",
  academy: "Academy", profile: "Profile", staff: "Team", wellness: "Wellness",
  "presentation-mode": "Presentation", "tactical-board": "Tactical Board",
});

export const incidentDiagnoses = Object.freeze({
  ...supportDiagnoses, unverified: "Operation not confirmed", runtime: "Application error",
});
export const incidentAdvice = Object.freeze({
  offline: "Check connectivity. Keep the tab open until pending work syncs.",
  network: "Check the connection and verify the latest saved version.",
  busy: "Check service availability before trying again.",
  session: "Protect any unsynced work before signing in again.",
  denied: "Check team membership and module permissions.",
  conflict: "Compare both versions before choosing how to merge them.",
  quota: "Keep the tab open. Check Storage health before freeing space.",
  storage: "Check device storage permissions and retain the current tab.",
  unverified: "Check the latest version and any pending changes.",
  unknown: "Check the affected workspace and the support inbox.",
  runtime: "Check this workspace in the current release and review the support inbox.",
});
export const incidentRecoveries = Object.freeze({
  "read-retry": "Data loaded on a second read",
  receipt: "Saved version verified with the server",
  "local-receipt": "Local confirmation restored without resending the edit",
});
const receipts = new Set(["schedule", "gameplan", "scouting", "periodization", "transfer-room"]);
const has = (map, key) => typeof key === "string" && Object.hasOwn(map, key);
const fields = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
function validDetails(row, required) {
  const recovered = row.status === "recovered";
  if (!fields(row, [...required, "source", "diagnosis", "status", ...(recovered ? ["recovery"] : [])]) ||
      !has(incidentSources, row.source) || !has(incidentDiagnoses, row.diagnosis)) return false;
  if (!recovered) return row.status === "attention" || row.status === "closed";
  if (!has(incidentRecoveries, row.recovery)) return false;
  if (row.recovery !== "read-retry" && !receipts.has(row.source)) return false;
  return row.recovery === "local-receipt"
    ? ["quota", "storage", "unverified"].includes(row.diagnosis)
    : ["network", "busy"].includes(row.diagnosis);
}

export function validIncidentEvent(row) {
  if (typeof row?.eventId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.eventId)) return false;
  // Transition only. The persisted schema stays readable by existing clients.
  if (row.status === "resolved") return row.source === "exercise-library" && row.diagnosis === "conflict" &&
    fields(row, ["eventId", "source", "diagnosis", "status"]);
  if (row.evidence === "record-409") return row.source === "exercise-library" && row.diagnosis === "conflict" &&
    row.status === "attention" && fields(row, ["eventId", "source", "diagnosis", "status", "evidence"]);
  return row.status !== "closed" && validDetails(row, ["eventId"]);
}

const iso = value => typeof value === "string" && value.length === 24 &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
export function validIncidentRow(row) {
  return typeof row?.id === "string" && /^[0-9a-f]{64}$/.test(row.id) &&
    iso(row.createdAt) && iso(row.updatedAt) && row.createdAt <= row.updatedAt &&
    validDetails(row, ["id", "createdAt", "updatedAt"]);
}
