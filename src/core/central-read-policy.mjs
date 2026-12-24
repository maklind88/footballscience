// Applies only to verified server reads. Journal-owned projections bypass
// localStorage already and must keep their own pending generations.
const kib = 1024;
const cacheLimits = new Map([
  ["football-medical-team-v1", 256],
  ["football-player-profiles-v1", 128],
  ["football-session-planner-v3", 256],
  ["football-periodization-v2", 128],
  ["football-schedule-v1", 128],
  ["football-scouting-v1", 128],
  ["football-transfer-room-v1", 128],
  ["football-gameplan-v1", 128],
  ["football-simulator-sequence-v1", 128],
  ["football-simulator-sequence-library-v2", 128],
  ["football-dashboard-tasks-v1", 64],
  ["football-dashboard-presentation-mode-v1", 64],
  ["football-dashboard-notification-seen-v1", 32],
  ["football-dashboard-tutorial-prefs-v1", 32],
  ["football-dashboard-news-seen-v1", 32],
  ["football-workspace-hub-v3", 64],
  ["football-platform-structure-v1", 64],
  ["football-platform-appearance-v1", 64],
]);

export function centralReadLimit(key) {
  return (cacheLimits.get(key) || 0) * kib;
}

export function needsMemoryRead(key, value, storage, read) {
  const limit = centralReadLimit(key);
  if (!limit || typeof value !== "string") return false;
  let bytes = (key.length + value.length) * 2;
  if (bytes >= limit) return true;
  if (bytes < 16 * kib) return false;
  const budget = 6 * 1024 * kib;
  for (let i = 0; i < storage.length && bytes <= budget; i++) {
    const name = storage.key(i);
    if (name === null) return false;
    bytes += (name.length + (read(name)?.length || 0)) * 2;
  }
  return bytes > budget;
}
