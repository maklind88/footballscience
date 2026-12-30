import { defaultWorkspaceAccess, defaultWorkspaceEditAccess } from "./app-runtime-constants.mjs";
import { platformRoles, squadEditRoles, squadViewRoles } from "./platform-contracts.mjs";
import { isStaffPlatformAccount } from "./staff-platform-account.mjs";
import { academyAccessLevel } from "../modules/academy/academy-access.mjs";

import { departmentSelection } from "./department-access.mjs";
export { departmentKey, validDepartmentKey } from "./department-access.mjs";

const direct = ["schedule", "periodization", "analysis-room"];
export const moreWorkspaces = ["game-model", "gameplan", "scouting", "sdp", "transfer-room", "performance-room", "staff"];
export const ruleWorkspaces = [...moreWorkspaces, "player-profiles", "session-planner", "medical-team",
  "idp", "set-pieces-room", "chat", "home", "lift", "exercise-library", "game-simulator", "leaderboard"];
// Retain old SDP rules for round-tripping existing hub settings only.
// Neither an old grant nor a new selection can enable this private module.
const storedWorkspaces = [...direct, ...ruleWorkspaces, "academy"];
export const adjustableWorkspaces = storedWorkspaces.filter(id => id !== "sdp");
export const isAccountId = id => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export const isPermissionTarget = user => isStaffPlatformAccount(user) && user.status === "active"
  && isAccountId(user.id) && platformRoles.includes(user.role) && user.role !== "admin";

// This browser module cannot import CommonJS. QA compares every level against
// the server permission matrix. A workspace choice never creates a new role.
const staff = platformRoles.filter(role => role !== "guest");
const management = ["club-admin", "team-admin"];
const performance = [...management, "performance"];
const service = {
  "analysis-room": [[...defaultWorkspaceAccess["analysis-room"], "performance"], defaultWorkspaceEditAccess["analysis-room"]],
  academy: [squadViewRoles, squadEditRoles],
  idp: [staff, [...management, "coach", "analyst"]],
  "performance-room": [defaultWorkspaceAccess["performance-room"], performance],
  staff: [management, management],
  "transfer-room": [staff, staff], // The room must also include this user in its team's allowlist.
  home: [platformRoles, staff],
  leaderboard: [staff, [...management, "coach"]],
  lift: [performance, performance],
  "exercise-library": [staff, defaultWorkspaceEditAccess["session-planner"]],
};

export function supportedLevels(id, role) {
  if (!storedWorkspaces.includes(id) || role === "admin" || !platformRoles.includes(role)) return [];
  const [readers, writers] = service[id] ?? [defaultWorkspaceAccess[id], defaultWorkspaceEditAccess[id]];
  if (!readers?.includes(role)) return [];
  return writers?.includes(role) ? ["none", "view", "edit"] : ["none", "view"];
}

function cleanPeople(id, people) {
  return Object.fromEntries(Object.entries(people || {}).filter(([key, rule]) =>
    isAccountId(key) && supportedLevels(id, rule?.role).includes(rule?.level))
    .map(([key, {role, level}]) => [key, {role, level}]));
}

export function normalizePeople(id, people) {
  if (!direct.includes(id) || !people || typeof people !== "object" || Array.isArray(people)) return {};
  return { people: cleanPeople(id, people) };
}

export function normalizeRules(id, rules) {
  if (!ruleWorkspaces.includes(id) || !rules || typeof rules !== "object" || Array.isArray(rules)) return {};
  const roles = Object.fromEntries(Object.entries(rules.roles || {})
    .filter(([role, level]) => supportedLevels(id, role).includes(level)));
  return { rules: { roles, people: cleanPeople(id, rules.people) } };
}

export function personalLevel(entry, user) {
  if (!isPermissionTarget(user)) return undefined;
  const rule = entry?.people?.[user.id];
  return rule?.role === user.role ? rule.level : undefined;
}

export function roleLevel(entry, role) {
  if (!entry?.view?.includes(role)) return "none";
  return entry.edit?.includes(role) ? "edit" : "view";
}

export function workspacePersonalLevel(id, entry, user) {
  if (!isPermissionTarget(user)) return undefined;
  if (id === "academy") return entry?.users?.[user.id];
  return personalLevel(ruleWorkspaces.includes(id) ? entry?.rules : entry, user);
}

export function departmentLevel(id, entry, user) {
  const choice = departmentSelection(entry, user);
  if (choice === undefined || choice === "none") return choice;
  const allowed = supportedLevels(id, user.role);
  return allowed.includes(choice) ? choice : allowed.includes("view") ? "view" : "none";
}

export function explicitWorkspaceLevel(id, entry, user) {
  if (!adjustableWorkspaces.includes(id) || id === "academy" || user?.role === "admin") return undefined;
  const level = workspacePersonalLevel(id, entry, user) ?? departmentLevel(id, entry, user) ?? entry?.rules?.roles?.[user?.role];
  if (level === undefined) return undefined;
  if (!isStaffPlatformAccount(user) || user.status !== "active" ||
      !supportedLevels(id, user.role).includes(level)) return "none";
  return level;
}

export function workspaceRoleLevel(id, entry, role) {
  if (id === "nutrition") return "none";
  if (id === "academy") return academyAccessLevel({ role }, entry);
  if (role === "admin") return "edit";
  if (id === "admin" || id === "season-review" || id === "sdp") return "none";
  if (!ruleWorkspaces.includes(id)) return roleLevel(entry, role);
  const allowed = supportedLevels(id, role);
  if (!allowed.length) return "none";
  const choice = entry?.rules?.roles?.[role];
  if (choice) return allowed.includes(choice) ? choice : "none";
  if (moreWorkspaces.includes(id)) return "none";
  if (["home", "exercise-library", "lift", "leaderboard"].includes(id)) return allowed.at(-1);
  const base = roleLevel(entry, role);
  return base === "edit" && !allowed.includes("edit") ? "view" : base;
}

export function workspaceLevel(id, entry, user) {
  if (id === "sdp" || id === "nutrition") return "none"; // These grants are checked separately by the shell.
  if (id === "academy") return academyAccessLevel(user, entry);
  return workspacePersonalLevel(id, entry, user) ?? departmentLevel(id, entry, user) ?? workspaceRoleLevel(id, entry, user?.role);
}
