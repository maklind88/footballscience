const { hasModulePermission, platformRoles } = require("../../src/core/permission-matrix.cjs");
const {
  ruleLevel, validRules, supportedLevels, ruleWorkspaces, validDepartments, departmentLevel, departmentMatch,
} = require("../../src/core/staff-workspace-policy.cjs");

// The older three modules place person exceptions directly beside role arrays.
const ceilings = new Map([
  ["schedule", "schedule"], ["periodization", "periodization"],
  ["analysis-room", "video-analysis"],
]);
const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const accessAdmin = actor => actor?.status === "active" && !actor.playerOnly &&
  actor.role === "admin" && actor.appMetadataRole === "admin";

function validRule(workspace, id, rule) {
  const moduleId = ceilings.get(workspace);
  return Boolean(moduleId && accountId.test(id) && record(rule) && Object.keys(rule).length === 2 &&
    rule.role !== "admin" && platformRoles.includes(rule.role) &&
    ["none", "view", "edit"].includes(rule.level) && hasModulePermission(rule, moduleId, "read") &&
    (rule.level !== "edit" || hasModulePermission(rule, moduleId, "write")));
}

function validPeople(workspace, people) {
  return ceilings.has(workspace) && record(people) &&
    Object.entries(people).every(([id, rule]) => validRule(workspace, id, rule));
}

// Retain previously stored role settings, including those saved by older
// clients. A new grant must also be supported by the corresponding service.
function validRoleChanges(previous, next, legacyWorkspaces = {}) {
  for (const [workspace, moduleId] of ceilings) {
    for (const [level, action] of [["view", "read"], ["edit", "write"]]) {
      for (const role of next[workspace]?.[level] || []) {
        if (!previous[workspace]?.[level]?.includes(role) && !hasModulePermission({ role }, moduleId, action)) return false;
      }
    }
  }
  // Old clients also submit view/edit on some of the newly adjustable
  // modules. Those arrays cannot add a grant beyond the service ceiling.
  for (const id of ruleWorkspaces) {
    if (!Object.hasOwn(legacyWorkspaces, id)) continue;
    for (const mode of ["view", "edit"]) {
      for (const role of next[id]?.[mode] || []) {
        if (role === "admin" || previous[id]?.[mode]?.includes(role)) continue;
        if (id === "transfer-room" && role !== "team-admin") return false;
        if (!supportedLevels(id, role).includes(mode)) return false;
      }
    }
  }
  return true;
}

// Undefined means there is no override. A dedicated service must still apply
// its own team, membership and resource checks even for a positive result.
function ruleAllowed(actor, workspace, permission, edit = false) {
  const role = actor?.role || "guest";
  if (!permission) return undefined;
  const scoped = Object.hasOwn(permission, "departments");
  const sparse = Object.hasOwn(permission, "rules");
  if ((scoped && !validDepartments(workspace, permission.departments)) ||
      (sparse && !validRules(workspace, permission.rules))) return false;
  const rule = (sparse ? permission.rules.people : permission.people)?.[actor?.id];
  const person = rule?.role === role && (sparse || validRule(workspace, actor.id, rule));
  if ((scoped || sparse || person) && actor?.appMetadataRole !== undefined && actor.appMetadataRole !== role) return false;
  // A role change expires that person's exception. The current department
  // can still apply, with the person's new service ceiling.
  const level = person ? rule.level : departmentLevel(workspace, permission, actor) ?? ruleLevel(permission, actor);
  if (level === undefined) return undefined;
  if (actor?.playerOnly || actor?.staffIdentityUnknown || ((person || actor?.status) && actor.status !== "active")) return false;
  return level === "edit" || (!edit && level === "view");
}

function accessAllowed(actor, workspace, permission, edit = false) {
  const decision = ruleAllowed(actor, workspace, permission, edit);
  if (decision !== undefined) return decision;
  const role = actor?.role || "guest";
  return Boolean(permission?.view?.includes(role) && (!edit || permission?.edit?.includes(role)));
}

function projectPeople(actor, access) {
  if (accessAdmin(actor)) return access;
  return Object.fromEntries(Object.entries(access).map(([workspace, { people, rules, departments, ...permissions }]) => {
    if (departments) {
      const group = actor?.status === "active" && !actor.playerOnly && !actor.staffIdentityUnknown &&
        actor.appMetadataRole === actor.role && accountId.test(actor.id) && departmentMatch({ departments }, actor);
      permissions.departments = group ? { [group[0]]: { level: group[1].level, members: [actor.id] } } : {};
    }
    if (rules) {
      const person = rules.people[actor?.id];
      const matches = person && person.role === actor.role && actor.appMetadataRole === actor.role &&
        actor.status === "active" && !actor.playerOnly;
      permissions.rules = { roles: rules.roles, people: matches ? { [actor.id]: person } : {} };
    }
    const own = people?.[actor?.id];
    if (own && own.role === actor.role && actor.appMetadataRole === own.role &&
        actor.status === "active" && !actor.playerOnly && validRule(workspace, actor.id, own)) {
      permissions.people = { [actor.id]: own };
    }
    return [workspace, permissions];
  }));
}

// Old tabs submit role arrays only. Missing fields never erase existing people.
// Explicit {} clears one workspace. Invalid input must fail the entire write.
function mergeAccess(previous = {}, incoming = {}) {
  if (!record(previous) || !record(incoming)) return null;
  const merged = { ...previous };
  for (const [workspace, entry] of Object.entries(incoming)) {
    if (["__proto__", "prototype", "constructor"].includes(workspace)) return null;
    if (!Array.isArray(entry) && !record(entry)) return null;
    const before = Array.isArray(previous[workspace]) ? { view: previous[workspace] } : previous[workspace];
    const current = Array.isArray(entry) ? { view: entry } : entry;
    if (["view", "edit"].some(key => Object.hasOwn(current, key) && !Array.isArray(current[key]))) return null;
    if ((ceilings.has(workspace) || ruleWorkspaces.includes(workspace)) &&
        ["view", "edit"].some(key => current[key]?.some(role => !platformRoles.includes(role)))) return null;
    merged[workspace] = { ...before, ...current };
  }
  for (const [workspace, entry] of Object.entries(merged)) {
    if (entry && Object.hasOwn(entry, "people") && !validPeople(workspace, entry.people)) return null;
    if (entry && Object.hasOwn(entry, "rules") && !validRules(workspace, entry.rules)) return null;
    if (entry && Object.hasOwn(entry, "departments") && !validDepartments(workspace, entry.departments)) return null;
  }
  return merged;
}

function changedPeople(before = {}, after = {}) {
  let count = 0;
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[id]?.role !== after[id]?.role || before[id]?.level !== after[id]?.level) count++;
  }
  return count;
}

function changedDepartments(before = {}, after = {}) {
  let count = 0;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const previous = before[key], next = after[key];
    const members = new Set(next?.members);
    if (!previous || !next || previous.level !== next.level || previous.members.length !== members.size ||
        previous.members.some(id => !members.has(id))) count++;
  }
  return count;
}

module.exports = { accessAdmin, accessAllowed, ruleAllowed, projectPeople, mergeAccess, changedPeople, changedDepartments,
  validPeople, validRoleChanges, validRules, validDepartments };
