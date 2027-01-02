// The client and the server share a closed vocabulary. Never use a page title,
// URL, editor label or record identifier as a view name.
const views = {
  home: ["Home"], "my-profile": ["Profile"], settings: ["Settings"], staff: ["Team"],
  admin: ["Access & Users", "Staff accounts", "Clubs & teams", "Permissions", "Incidents"],
  "player-profiles": ["Squad Room"], academy: ["Academy"], schedule: ["Schedule", "Month", "Week"],
  periodization: ["Period"], "medical-team": ["Medical"], nutrition: ["Nutrition"],
  "session-planner": ["Sessions", "Planner", "Exercise Library", "Player Board"],
  "set-pieces-room": ["Set Pieces"], "game-model": ["Game Model"], gameplan: ["Gameplan"], "game-simulator": ["Game Simulator"],
  idp: ["IDP"], sdp: ["SDP"], "analysis-room": ["Analysis"], "video-analysis": ["Video Analysis"],
  scouting: ["Scouting"], "transfer-room": ["Transfers"], "performance-room": ["Performance"],
  "football-science-db": ["Football Science DB"], "exercise-library": ["Exercise Library"],
  leaderboard: ["Leaderboard"], lift: ["Lift"], chat: ["Staff Chat"],
};

// Longer than a 90 s heartbeat plus normal network jitter. Both clocks must be fresh.
export const activeWindowMs = 120_000;
export const awayWindowMs = 360_000;

export function staffView(id, tab) {
  if (typeof id !== "string" || !Object.hasOwn(views, id)) return { workspaceId: "", tab: "", label: "" };
  const [label, ...tabs] = views[id];
  return { workspaceId: id, tab: tabs.includes(tab) ? tab : "", label };
}

export function isRecent(time, now, maxAge = activeWindowMs) {
  return Number.isFinite(time) && time > 0 && time <= now && now - time < maxAge;
}
