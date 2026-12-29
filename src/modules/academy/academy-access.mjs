import { departmentSelection, normalizeDepartments } from "../../core/department-access.mjs";
import { academyDefaultRoles, squadEditRoles, squadViewRoles } from "../../core/platform-contracts.mjs";

const levels = new Set(["none", "view", "edit"]);
const list = (roles, eligible) => eligible.filter(role => Array.isArray(roles) && roles.includes(role));
const validId = id => /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !Object.hasOwn(Object.prototype, id);

// Unversioned workspace settings were generated from the full Squad defaults,
// including a forced admin grant. They do not represent an Academy decision.
export function normalizeAcademyAccess(entry) {
  if (entry?.version === undefined) {
    return { version: 1, view: [...academyDefaultRoles], edit: [...academyDefaultRoles], users: {}, ...normalizeDepartments(entry) };
  }
  if (entry.version !== 1) return { version: 1, view: [], edit: [], users: {} };
  const view = list(entry.view, squadViewRoles);
  const edit = list(entry.edit, squadEditRoles).filter(role => view.includes(role));
  const users = Object.fromEntries(Object.entries(entry.users || {})
    .filter(([id, level]) => validId(id) && levels.has(level))
    .sort(([a], [b]) => a.localeCompare(b)));
  return { version: 1, view, edit, users, ...normalizeDepartments(entry) };
}

export function academyAccessLevel(user, entry) {
  const role = user?.role;
  if (!squadViewRoles.includes(role)) return "none";
  const access = normalizeAcademyAccess(entry);
  const override = user.id && Object.hasOwn(access.users, user.id) ? access.users[user.id] : "";
  const requested = override || departmentSelection(access, user) || (access.edit.includes(role) ? "edit" : access.view.includes(role) ? "view" : "none");
  return requested === "edit" && !squadEditRoles.includes(role) ? "view" : requested;
}
