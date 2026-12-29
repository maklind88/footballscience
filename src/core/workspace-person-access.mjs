import { defaultWorkspaceAccess, defaultWorkspaceEditAccess } from "./app-runtime-constants.mjs";
import { platformRoles } from "./platform-contracts.mjs";
import { isStaffPlatformAccount } from "./staff-platform-account.mjs";

// A profile department is self editable. Only an authenticated Staff id and the
// role reviewed by the admin can match a personal workspace setting.
export const adjustableWorkspaces = ["schedule", "periodization", "analysis-room"];
export const isAccountId = id => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export const isPermissionTarget = user => isStaffPlatformAccount(user) && user.status === "active"
  && isAccountId(user.id) && platformRoles.includes(user.role) && user.role !== "admin";

export function supportedLevels(id, role) {
  if (!adjustableWorkspaces.includes(id) || role === "admin" || !platformRoles.includes(role)) return [];
  const levels = [];
  if (defaultWorkspaceAccess[id].includes(role) || (id === "analysis-room" && role === "performance")) {
    levels.push("none", "view");
    if (defaultWorkspaceEditAccess[id].includes(role)) levels.push("edit");
  }
  return levels;
}

export function normalizePeople(id, people) {
  if (!adjustableWorkspaces.includes(id) || !people || typeof people !== "object" || Array.isArray(people)) return {};
  const entries = Object.entries(people).filter(([key, rule]) => isAccountId(key)
    && supportedLevels(id, rule?.role).includes(rule?.level));
  return { people: Object.fromEntries(entries.map(([key, { role, level }]) => [key, { role, level }])) };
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
