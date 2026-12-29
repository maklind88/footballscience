const { hasModulePermission, platformRoles } = require("../../src/core/permission-matrix.cjs");

// Department is editable profile text. Permissions apply only to the individual
// accounts the administrator reviewed, and only while their trusted role matches.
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
function validRoleChanges(previous, next) {
  for (const [workspace, moduleId] of ceilings) {
    for (const [level, action] of [["view", "read"], ["edit", "write"]]) {
      for (const role of next[workspace]?.[level] || []) {
        if (!previous[workspace]?.[level]?.includes(role) && !hasModulePermission({ role }, moduleId, action)) return false;
      }
    }
  }
  return true;
}

function accessAllowed(actor, workspace, permission, edit = false) {
  const role = actor?.role || "guest";
  const rule = permission?.people?.[actor?.id];
  if (rule && rule.role === role && validRule(workspace, actor.id, rule)) {
    // The coaching directory supplies trusted active appointments. Auth actors
    // also carry appMetadataRole, empty when their role is only profile text.
    if (actor.status !== "active" || actor.playerOnly ||
        (actor.appMetadataRole !== undefined && actor.appMetadataRole !== role)) return false;
    return rule.level === "edit" || (!edit && rule.level === "view");
  }
  return Boolean(permission?.view?.includes(role) && (!edit || permission?.edit?.includes(role)));
}

function projectPeople(actor, access) {
  if (accessAdmin(actor)) return access;
  return Object.fromEntries(Object.entries(access).map(([workspace, { people, ...permissions }]) => {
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
    if (ceilings.has(workspace) && ["view", "edit"].some(key => current[key]?.some(role => !platformRoles.includes(role)))) return null;
    merged[workspace] = { ...before, ...current };
  }
  for (const [workspace, entry] of Object.entries(merged)) {
    if (entry && Object.hasOwn(entry, "people") && !validPeople(workspace, entry.people)) return null;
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

module.exports = { accessAdmin, accessAllowed, projectPeople, mergeAccess, changedPeople, validPeople, validRoleChanges };
