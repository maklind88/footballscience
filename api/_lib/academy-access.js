const { isDeepStrictEqual: equal } = require("node:util");
const { hasModulePermission, getModulePermissionContract } = require("../../src/core/permission-matrix.cjs");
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
  if (entry?.version === undefined) {
    return { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"], users: {} };
  }
  if (entry.version !== 1) return { version: 1, view: [], edit: [], users: {} };
  const view = squad.read.filter(role => Array.isArray(entry.view) && entry.view.includes(role));
  const edit = squad.write.filter(role => view.includes(role) && Array.isArray(entry.edit) && entry.edit.includes(role));
  const users = Object.fromEntries(Object.entries(entry.users || {})
    .filter(([key, level]) => /^[a-zA-Z0-9_-]{1,128}$/.test(key) && !Object.hasOwn(Object.prototype, key) &&
      ["none", "view", "edit"].includes(level))
    .sort(([a], [b]) => a.localeCompare(b)));
  return { version: 1, view, edit, users };
}

// The legacy Squad record belongs to one team. Only verified membership in that
// team can grant access, regardless of client-side settings or job title.
async function context(actor, config, resolve = staffContext) {
  const ctx = await resolve(actor, "team-ncc-first", { config: () => [], getAccess: async () => config });
  return ctx?.team?.id && ctx.team.organizationId && ctx.actor?.id === actor.id ? ctx : null;
}

async function allowedContext(actor, edit, config, resolve) {
  if (!verified(actor) || !config || !hasModulePermission(actor, "player-profiles", edit ? "write" : "read")) return false;
  const { view, edit: editors, users } = normalizeAcademyAccess(config.academy);
  const level = Object.hasOwn(users, actor.id) ? users[actor.id] :
    editors.includes(actor.role) ? "edit" : view.includes(actor.role) ? "view" : "none";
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

// Existing hub saves and older admin pages may omit the versioned section.
// In that case retain the current policy, including individual denials.
async function protect(actor, previous, incoming, config) {
  const current = normalizeAcademyAccess(previous);
  if (!incoming?.version || actor.role !== "admin") return { value: current };
  const next = normalizeAcademyAccess(incoming);
  if (equal(current, next)) return { value: current };
  if (!manager(actor)) return forbidden;
  if (incoming.version !== 1 || !Array.isArray(incoming.view) || !Array.isArray(incoming.edit) ||
      incoming.view.length !== next.view.length || incoming.edit.length !== next.edit.length ||
      !incoming.users || typeof incoming.users !== "object" || Array.isArray(incoming.users) ||
      !equal(incoming.users, next.users) || Object.keys(next.users).length > 500) return invalid;
  const ctx = await context(actor, config);
  if (!ctx) return forbidden;
  const changed = Object.keys(next.users).filter(id => current.users[id] !== next.users[id]);
  if (changed.some(id => !isUuid(id))) return invalid;
  for (let i = 0; i < changed.length; i += 40) {
    const ids = changed.slice(i, i + 40);
    const team = await directory(ctx, ids);
    for (const id of ids) {
      const person = team.get(id);
      if (!person || (next.users[id] !== "none" &&
          !hasModulePermission(person, "player-profiles", next.users[id] === "edit" ? "write" : "read"))) return invalid;
    }
  }
  return { value: next };
}

// A workspace lookup only needs the current staff member's exception. Keep
// the full user list exclusive to the administrator managing this team.
async function project(actor, config) {
  const entry = config.academy;
  if (!entry?.users || !Object.keys(entry.users).length) return config;
  if (manager(actor) && await context(actor, config).catch(() => null)) return config;
  const users = verified(actor) && Object.hasOwn(entry.users, actor.id) ? { [actor.id]: entry.users[actor.id] } : {};
  return { ...config, academy: { ...entry, users } };
}

module.exports = { allowed, allowedContext, normalizeAcademyAccess, project, protect };
