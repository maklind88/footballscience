import {
  adjustableWorkspaces, isPermissionTarget, ruleWorkspaces, supportedLevels,
  workspaceLevel, workspacePersonalLevel, workspaceRoleLevel,
} from "../../core/workspace-person-access.mjs";
import { platformRoles } from "../../core/platform-contracts.mjs";
import { platformDefaultTeamId } from "../../core/app-runtime-constants.mjs";
import { academyAccessLevel, normalizeAcademyAccess } from "../academy/academy-access.mjs";

const fullName = person => [person.firstName, person.lastName].filter(Boolean).join(" ") || person.username || person.email || "Staff";
const department = person => String(person.department || "").trim().replace(/\s+/g, " ");
const groupKey = person => JSON.stringify([person.organizationId, person.clubId || person.club_id, person.teamId || person.team_id, department(person).toLowerCase()]);
const keyFor = (id, recipient) => id + "::" + (recipient.id || recipient.role);
const team = user => user?.teamId === "team-ncc-first" ? platformDefaultTeamId : user?.teamId;
const signature = entry => JSON.stringify([entry?.view, entry?.edit, entry?.people ?? {}, entry?.rules, entry?.users, entry?.version]);
const sameAccount = (a, b) => isPermissionTarget(b) && a.id === b.id && a.role === b.role && groupKey(a) === groupKey(b);

// Keep the policy choice distinct from the level it currently grants.
// A default can change, an explicit selection remains until it is removed.
export function permissionSetting(id, entry, recipient) {
  if (id === "academy") {
    return recipient.id ? entry?.users?.[recipient.id] ?? "inherit" : academyAccessLevel(recipient, entry);
  }
  if (recipient.id) return workspacePersonalLevel(id, entry, recipient) ?? "inherit";
  return ruleWorkspaces.includes(id) ? entry?.rules?.roles?.[recipient.role] ?? "default"
    : workspaceRoleLevel(id, entry, recipient.role);
}

export function patchRole(entry, role, level) {
  const update = (list = [], include) => include ? [...new Set([...list, role])] : list.filter(value => value !== role);
  return { ...entry, view: update(entry?.view, level !== "none"), edit: update(entry?.edit, level === "edit") };
}

export function applyPermissionChanges(config, changes) {
  const result = { ...config };
  for (const { recipient, workspace, level } of changes) {
    const { id, role } = recipient;
    const entry = result[workspace];
    if (ruleWorkspaces.includes(workspace)) {
      const roles = { ...entry?.rules?.roles };
      const people = { ...entry?.rules?.people };
      if (!id && level === "default") delete roles[role];
      else if (!id) roles[role] = level;
      else if (level === "inherit") delete people[id];
      else people[id] = { role, level };
      result[workspace] = { ...entry, rules: { roles, people } };
      continue;
    }
    if (workspace === "academy") {
      const academy = normalizeAcademyAccess(entry);
      if (id && level === "inherit") delete academy.users[id];
      else if (id) academy.users[id] = level;
      result[workspace] = id ? academy : normalizeAcademyAccess(patchRole(academy, role, level));
      continue;
    }
    if (!id) {
      result[workspace] = patchRole(entry, role, level);
      continue;
    }
    const people = { ...entry?.people };
    if (level === "inherit") delete people[id];
    else people[id] = { role, level };
    result[workspace] = { ...entry, people };
  }
  return result;
}

export function matchesAccessReceipt(value, changes) {
  let access;
  try { access = JSON.parse(value)?.workspaceAccess; } catch { return false; }
  return changes.length > 0 && changes.every(({ workspace, recipient, level }) => {
    const entry = access?.[workspace];
    if (!entry) return false;
    if (ruleWorkspaces.includes(workspace)) {
      if (!entry.rules?.roles || !entry.rules.people) return false;
      if (level === "inherit") return !Object.hasOwn(entry.rules.people, recipient.id);
      if (level === "default") return !Object.hasOwn(entry.rules.roles, recipient.role);
    } else {
      if (!Array.isArray(entry.view) || !Array.isArray(entry.edit)) return false;
      if (workspace === "academy" && (entry.version !== 1 || !entry.users)) return false;
      if (level === "inherit") return !(workspace === "academy" ? entry.users : entry.people)?.[recipient.id];
    }
    return permissionSetting(workspace, entry, recipient) === level;
  });
}

export function createPermissionModel({ users, roles, config, workspaces, label, ownerId, previous, renderIcon = () => "" }) {
  const actor = users.find(user => ownerId && user.id === ownerId);
  const staff = users.filter(user => isPermissionTarget(user) && user.id !== ownerId)
    .map(user => ({ id: user.id, role: user.role, name: fullName(user), department: department(user), status: user.status,
      email: user.email || user.username || "", clubId: user.clubId || user.club_id, teamId: user.teamId || user.team_id,
      team: user.teamName || "", organizationId: user.organizationId }))
    .sort((a,b) => a.name.localeCompare(b.name));
  const byId = new Map(staff.map(person => [person.id, person]));
  const groups = new Map();
  for (const person of staff) {
    if (!person.department) continue;
    const key = groupKey(person);
    if (!groups.has(key)) groups.set(key, { name: person.department, members: [], team: person.team || person.teamId });
    groups.get(key).members.push(person);
  }
  const choices = {
    role: roles.filter(role => platformRoles.includes(role)).map(role => [role, label(role)]),
    department: [...groups].map(([key, group]) => {
      const duplicate = [...groups.values()].some(g => g !== group && g.name.toLowerCase() === group.name.toLowerCase());
      return [key, duplicate && group.team ? group.name + " · " + group.team : group.name];
    }).sort((a,b) => a[1].localeCompare(b[1])),
    person: staff.map(user => [user.id, [user.name, user.email].filter(Boolean).join(" · ")]),
  };
  const draft = previous?.ownerId === ownerId && previous ? previous : {
    ownerId, mode: "role", selected: { role: "coach" }, excluded: new Set(), changes: new Map(),
  };
  for (const [mode, options] of Object.entries(choices)) {
    if (!options.some(([key]) => key === draft.selected[mode])) draft.selected[mode] = options[0]?.[0];
  }
  function audience() {
    const selected = draft.selected[draft.mode];
    if (!selected) return [];
    if (draft.mode === "role") return [{ role: selected, name: label(selected) }];
    if (draft.mode === "person") return [byId.get(selected)];
    return groups.get(selected).members.filter(person => !draft.excluded.has(person.id));
  }

  const preview = () => applyPermissionChanges(config, draft.changes.values());

  function inAcademyTeam(user) {
    if (!team(actor)) return false;
    if (!user.id) return true;
    return team(actor) === team(user) && (!actor.organizationId || !user.organizationId || actor.organizationId === user.organizationId);
  }

  function sourceLimit(id, user, access) {
    if (id === "exercise-library") return workspaceLevel("session-planner", access["session-planner"], user);
    if (id !== "academy") return "edit";
    if (!inAcademyTeam(user) || workspaceLevel("schedule", access.schedule, user) === "none") return "none";
    return workspaceLevel("player-profiles", access["player-profiles"], user);
  }

  function effective(id, user, access) {
    const limit = sourceLimit(id, user, access);
    if (limit === "none") return "none";
    const level = workspaceLevel(id, access[id], user);
    return level === "edit" && limit !== "edit" ? "view" : level;
  }

  function choicesFor(id, user, access) {
    if (!adjustableWorkspaces.includes(id) || !workspaces.some(item => item.id === id)) return [];
    let levels = supportedLevels(id, user.role);
    if (!levels.length) return [];
    if (id === "academy" && !inAcademyTeam(user)) return [];
    const limit = sourceLimit(id, user, access);
    if (limit === "none") levels = ["none"];
    else if (limit === "view") levels = levels.filter(level => level !== "edit");
    if (user.id) return ["inherit", ...levels];
    return ruleWorkspaces.includes(id) ? ["default", ...levels] : levels;
  }

  function record(workspace, level) {
    const access = preview();
    const recipients = audience().filter(target => choicesFor(workspace, target, access).length);
    if (!recipients.length || !recipients.every(target => choicesFor(workspace, target, access).includes(level))) return;
    for (const recipient of recipients) {
      const key = keyFor(workspace, recipient);
      const original = permissionSetting(workspace, config[workspace], recipient);
      if (original === level) draft.changes.delete(key);
      else draft.changes.set(key, { workspace, recipient, original, level, mode: draft.mode,
        base: signature(config[workspace]) });
    }
  }

  function toggleMember(id, include) {
    if (include) draft.excluded.delete(id);
    else {
      draft.excluded.add(id);
      for (const [key, change] of draft.changes) {
        if (change.mode === "department" && change.recipient.id === id) draft.changes.delete(key);
      }
    }
  }

  function validate(current = config, directory = staff) {
    const accounts = new Map(directory.map(user => [user.id, user]));
    const access = applyPermissionChanges(current, draft.changes.values());
    for (const change of draft.changes.values()) {
      const { workspace, recipient, level, base } = change;
      if (base !== signature(current[workspace])) return "Permissions changed while you were editing. Discard your draft and review the latest settings.";
      if (recipient.id && !sameAccount(recipient, accounts.get(recipient.id))) return "A selected account changed. Discard your draft and review the recipients.";
      if (!choicesFor(workspace, recipient, access).includes(level)) {
        if (workspace === "academy") return "Check Schedule and Squad Room access before saving Academy changes.";
        if (workspace === "exercise-library") return "Check Sessions access before saving Exercise Library changes.";
        return "This access level is unavailable.";
      }
    }
    return "";
  }
  return { draft, choices, staff, groups, workspaces, label, audience, validate, record, toggleMember, renderIcon,
    preview, choicesFor, effective, before: (id, user) => effective(id, user, config) };
}
