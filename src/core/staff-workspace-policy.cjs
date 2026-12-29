const { hasModulePermission, platformRoles } = require("./permission-matrix.cjs");

// These sparse overrides narrow existing Staff authorization. A missing rule
// keeps the previous service policy (including any independent team checks).
const moreWorkspaces = Object.freeze(["game-model", "gameplan", "scouting", "sdp",
  "transfer-room", "performance-room", "staff"]);
const ruleWorkspaces = Object.freeze([...moreWorkspaces, "player-profiles", "session-planner",
  "medical-team", "idp", "set-pieces-room", "chat", "home", "lift", "exercise-library", "game-simulator", "leaderboard"]);
const record = value => value != null && typeof value === "object" && !Array.isArray(value);
const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function supportedLevels(id, role) {
  if (!ruleWorkspaces.includes(id) || !platformRoles.includes(role) || role === "admin") return [];
  // The room's existing per-team allowlist independently authorizes selected
  // staff. These choices only restrict those grants, never add room members.
  if (id === "transfer-room" && role !== "guest") return ["none", "view", "edit"];
  if (id === "staff") return ["club-admin", "team-admin"].includes(role) ? ["none", "view", "edit"] : [];
  if (id === "lift") return ["performance", "club-admin", "team-admin"].includes(role) ? ["none", "view", "edit"] : [];
  if (!hasModulePermission({ role }, id, "read")) return [];
  return hasModulePermission({ role }, id, "write") ? ["none", "view", "edit"] : ["none", "view"];
}

function validRules(id, rules) {
  return ruleWorkspaces.includes(id) && record(rules) && Object.keys(rules).length === 2 &&
    record(rules.roles) && record(rules.people) &&
    Object.entries(rules.roles).every(([role, level]) => supportedLevels(id, role).includes(level)) &&
    Object.entries(rules.people).every(([key, rule]) => accountId.test(key) && record(rule) &&
      Object.keys(rule).length === 2 && supportedLevels(id, rule.role).includes(rule.level));
}

function ruleLevel(entry, actor) {
  const { role, id } = actor || {};
  const rules = entry?.rules;
  if (!rules || role === "admin") return undefined;
  const personal = id && rules.people?.[id];
  const level = personal && personal.role === role ? personal.level : rules.roles?.[role];
  if (level === undefined) return undefined;
  if ((actor.status && actor.status !== "active") || actor.playerOnly || actor.staffIdentityUnknown ||
      (actor.appMetadataRole !== undefined && actor.appMetadataRole !== role)) return "none";
  return ["view", "edit"].includes(level) ? level : "none";
}

module.exports = { moreWorkspaces, ruleWorkspaces, validRules, supportedLevels, ruleLevel };
