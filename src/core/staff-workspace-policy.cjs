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

// This key is built only for an explicit admin assignment or to group the
// directory in the editor. Reading permissions never trusts profile text.
const clean = value => typeof value === "string" ? value.trim() : "";
const scopeId = value => {
  if (value === "club-north-carolina-courage") return "club-ncc";
  if (value === "team-north-carolina-courage") return "team-ncc-first";
  return value;
};

function departmentKey(user) {
  if (!user) return "";
  if (user.staffDepartment !== undefined) return validDepartmentKey(user.staffDepartment) ? user.staffDepartment : "";
  const parts = [clean(user.organizationId ?? user.organization_id), scopeId(clean(user.clubId ?? user.club_id)),
    scopeId(clean(user.teamId ?? user.team_id)), clean(user.department).replace(/\s+/g, " ").toLowerCase()];
  if (!parts[2] || !parts[3] || parts.some(part => part.length > 120 || /[\x00-\x1f\x7f]/.test(part))) return "";
  return JSON.stringify(parts);
}

function validDepartmentKey(key) {
  if (typeof key !== "string" || !key || key.length > 1000) return false;
  try {
    const values = JSON.parse(key);
    if (!Array.isArray(values) || values.length !== 4 || !values.every(value => typeof value === "string")) return false;
    const [organizationId, clubId, teamId, department] = values;
    return departmentKey({ organizationId, clubId, teamId, department }) === key;
  } catch { return false; }
}

function validDepartmentMap(departments) {
  if (!record(departments)) return false;
  const seen = new Set();
  for (const [key, rule] of Object.entries(departments)) {
    if (!validDepartmentKey(key) || !record(rule) || Object.keys(rule).length !== 2 ||
        !["edit", "view", "none"].includes(rule.level) || !Array.isArray(rule.members)) return false;
    for (const id of rule.members) {
      if (typeof id !== "string" || !accountId.test(id) || seen.has(id)) return false;
      seen.add(id);
    }
  }
  return true;
}

// Existing accounts can be included explicitly when the administrator
// approves the group. A trusted reassignment (even unassigned) supersedes
// that list. New users can match without the rule being rewritten.
function departmentMatch(entry, actor) {
  const groups = entry?.departments;
  if (!groups || !actor?.id || actor.role === "admin") return undefined;
  if (actor.staffDepartment !== undefined) {
    const key = actor.staffDepartment;
    if (validDepartmentKey(key) && Object.hasOwn(groups, key)) return [key, groups[key]];
    return undefined;
  }
  return Object.entries(groups).find(([, rule]) => rule?.members?.includes(actor.id));
}

const departmentModules = new Map([
  ["schedule", "schedule"], ["periodization", "periodization"],
  ["analysis-room", "video-analysis"], ["academy", "player-profiles"],
]);

function validDepartments(id, departments) {
  return (departmentModules.has(id) || ruleWorkspaces.includes(id)) && validDepartmentMap(departments);
}

function departmentLevel(id, entry, actor) {
  if (!entry?.departments || actor?.role === "admin") return undefined;
  if (!validDepartments(id, entry.departments)) return "none";
  const choice = departmentMatch(entry, actor)?.[1].level;
  if (choice === undefined) return undefined;
  if (actor.status !== "active" || actor.playerOnly || actor.staffIdentityUnknown ||
      !accountId.test(actor.id) || !platformRoles.includes(actor.role) ||
      (actor.appMetadataRole !== undefined && actor.appMetadataRole !== actor.role)) return "none";
  if (choice === "none") return "none";
  const contract = departmentModules.get(id);
  if (contract) {
    if (!hasModulePermission(actor, contract, "read")) return "none";
    return choice === "edit" && hasModulePermission(actor, contract, "write") ? "edit" : "view";
  }
  const allowed = supportedLevels(id, actor.role);
  return allowed.includes(choice) ? choice : allowed.includes("view") ? "view" : "none";
}

module.exports = { moreWorkspaces, ruleWorkspaces, validRules, supportedLevels, ruleLevel,
  departmentKey, validDepartmentKey, validDepartments, departmentMatch, departmentLevel };
