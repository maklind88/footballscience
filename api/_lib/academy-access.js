const { isDeepStrictEqual: equal } = require("node:util");
const { hasModulePermission, getModulePermissionContract } = require("../../src/core/permission-matrix.cjs");
const { validDepartments, departmentLevel } = require("../../src/core/staff-workspace-policy.cjs");
const { staffContext } = require("./home-staff-context.js");
const { accessAllowed } = require("./workspace-people.js");
const { directory } = require("./reflection-readers.js");
const { isUuid } = require("./leaderboard-contract.js");

const verified = actor => actor?.status === "active" && !actor.playerOnly && actor.role && actor.appMetadataRole === actor.role;
const manager = actor => verified(actor) && actor.role === "admin";
const invalid = { ok: false, status: 400, reason: "Check Academy roles and active team staff." };
const forbidden = { ok: false, status: 403, reason: "Academy permissions require a verified team administrator." };

// Keep the serverless entry point CommonJS-only. Contract tests check the
// browser's role and exception normalization against the server matrix.
const squad = getModulePermissionContract("player-profiles").permissions;
function normalizeAcademyAccess(entry) {
  const groups = {};
  if (entry && Object.hasOwn(entry, "departments")) {
    if (!validDepartments("academy", entry.departments)) throw new Error("Invalid Academy departments.");
    groups.departments = entry.departments;
  }
  if (entry?.version === undefined) {
    return { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"], users: {}, ...groups };
  }
  if (entry.version !== 1) return { version: 1, view: [], edit: [], users: {} };
  const view = squad.read.filter(role => Array.isArray(entry.view) && entry.view.includes(role));
  const edit = squad.write.filter(role => view.includes(role) && Array.isArray(entry.edit) && entry.edit.includes(role));
  const users = Object.fromEntries(Object.entries(entry.users || {})
    .filter(([key, level]) => /^[a-zA-Z0-9_-]{1,128}$/.test(key) && !Object.hasOwn(Object.prototype, key) &&
      ["none", "view", "edit"].includes(level))
    .sort(([a], [b]) => a.localeCompare(b)));
  return { version: 1, view, edit, users, ...groups };
}

// The legacy Squad record belongs to one team. Only verified membership in that
// team can grant access, regardless of client-side settings or job title.
async function context(actor, config, resolve = staffContext) {
  const ctx = await resolve(actor, "team-ncc-first", { config: () => [], getAccess: async () => config });
  return ctx?.team?.id && ctx.team.organizationId && ctx.actor?.id === actor.id ? ctx : null;
}

async function allowedContext(actor, edit, config, resolve) {
  if (!verified(actor) || !config || !hasModulePermission(actor, "player-profiles", edit ? "write" : "read")) return false;
  const access = normalizeAcademyAccess(config.academy);
  const { view, edit: editors, users } = access;
  const level = Object.hasOwn(users, actor.id) ? users[actor.id] :
    departmentLevel("academy", access, actor) ??
      (editors.includes(actor.role) ? "edit" : view.includes(actor.role) ? "view" : "none");
  if (level === "none" || (edit && level !== "edit")) return false;
  if (actor.role !== "admin") {
    if (!["player-profiles", "schedule"].every(id => accessAllowed(actor, id, config[id]))) return false;
    if (edit && !accessAllowed(actor, "player-profiles", config["player-profiles"], true)) return false;
  }
  return context(actor, config, resolve);
}

async function allowed(...args) {
  return Boolean(await allowedContext(...args));
}

// This legacy Squad source has a single verified team. A grouped edit must
// satisfy the same team and staff checks as individual Academy assignments.
function changedGroupMembers(ctx, current, next) {
  const members = new Set();
  let size = 0;
  for (const [key, rule] of Object.entries(next.departments || {})) {
    const previous = current.departments?.[key];
    if (equal(rule, previous)) continue;
    const [org, club, team] = JSON.parse(key);
    if (org && org !== ctx.team.organizationId) return null;
    if (club && club !== "club-ncc" && club !== ctx.team.clubId) return null;
    if (team !== "team-ncc-first" && team !== ctx.team.id) return null;
    size += rule.members.length;
    if (size > 500) return null;
    // Only an additive update at the same level may retain an old ID without
    // reassigning it. Reads still require active team membership on every request.
    const ids = new Set(rule.members);
    if (previous?.level === rule.level && previous.members.every(id => ids.has(id))) {
      for (const id of previous.members) ids.delete(id);
    }
    for (const id of ids) members.add(id);
  }
  return members;
}

// Old admin panels know version 1 but omit departments. A standalone group
// save also must not overwrite the versioned role and user policy.
async function protect(actor, previous, incoming, config) {
  const current = normalizeAcademyAccess(previous);
  if (!incoming || actor.role !== "admin") return { value: current };
  const grouped = Object.hasOwn(incoming, "departments");
  if (!incoming.version && !grouped) return { value: current };
  if (grouped && !validDepartments("academy", incoming.departments)) return invalid;
  if (incoming.version === undefined) incoming = { ...current, departments: incoming.departments };
  else if (!grouped && current.departments) incoming = { ...incoming, departments: current.departments };
  const next = normalizeAcademyAccess(incoming);
  if (equal(current, next)) return { value: current };
  if (!manager(actor)) return forbidden;
  if (incoming.version !== 1 || !Array.isArray(incoming.view) || !Array.isArray(incoming.edit) ||
      incoming.view.length !== next.view.length || incoming.edit.length !== next.edit.length ||
      !incoming.users || typeof incoming.users !== "object" || Array.isArray(incoming.users) ||
      !equal(incoming.users, next.users) || Object.keys(next.users).length > 500) return invalid;
  const ctx = await context(actor, config);
  if (!ctx) return forbidden;
  const groups = changedGroupMembers(ctx, current, next);
  if (!groups) return invalid;
  const changed = [...new Set([...groups, ...Object.keys(next.users).filter(id => current.users[id] !== next.users[id])])];
  if (changed.some(id => !isUuid(id))) return invalid;
  for (let i = 0; i < changed.length; i += 40) {
    const ids = changed.slice(i, i + 40);
    const team = await directory(ctx, ids);
    for (const id of ids) {
      const person = team.get(id);
      if (!person || (next.users[id] && next.users[id] !== "none" &&
          !hasModulePermission(person, "player-profiles", next.users[id] === "edit" ? "write" : "read"))) return invalid;
    }
  }
  return { value: next };
}

// A workspace lookup only needs the current staff member's exception. Keep
// the full user list exclusive to the administrator managing this team.
async function project(actor, config) {
  const entry = config.academy;
  if (!entry?.users || (!Object.keys(entry.users).length && !entry.departments)) return config;
  if (manager(actor) && await context(actor, config).catch(() => null)) return config;
  const users = verified(actor) && Object.hasOwn(entry.users, actor.id) ? { [actor.id]: entry.users[actor.id] } : {};
  // Other staff receive just their group in the common hub projection.
  // An admin outside the team is not allowed to inspect its membership.
  const academy = { ...entry, users };
  if (manager(actor)) delete academy.departments;
  return { ...config, academy };
}

module.exports = { allowed, allowedContext, normalizeAcademyAccess, project, protect };
