// Browser counterpart of staff-workspace-policy.cjs, covered by parity tests.
// The server sends just the current account's match to non-administrators.
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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

export { departmentKey, validDepartmentKey, validDepartmentMap, departmentMatch };

export function normalizeDepartments(entry) {
  return entry?.departments && validDepartmentMap(entry.departments) ? { departments: entry.departments } : {};
}

export function departmentSelection(entry, user) {
  if (!entry?.departments || !user?.id || user.role === "admin") return undefined;
  if (!validDepartmentMap(entry.departments)) return "none";
  const level = departmentMatch(entry, user)?.[1].level;
  if (level === undefined) return undefined;
  return user.status === "active" && !user.playerOnly && !user.staffIdentityUnknown &&
    accountId.test(user.id) && (user.appMetadataRole === undefined || user.appMetadataRole === user.role)
    ? level : "none";
}
