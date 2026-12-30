import {
  adjustableWorkspaces, departmentKey, isPermissionTarget, ruleWorkspaces, supportedLevels, validDepartmentKey,
  workspaceLevel, workspacePersonalLevel, workspaceRoleLevel,
} from "../../core/workspace-person-access.mjs";
import { validDepartmentMap } from "../../core/department-access.mjs";
import { platformRoles } from "../../core/platform-contracts.mjs";
import { platformDefaultTeamId } from "../../core/app-runtime-constants.mjs";
import { academyAccessLevel, normalizeAcademyAccess } from "../academy/academy-access.mjs";

const fullName = person => [person.firstName, person.lastName].filter(Boolean).join(" ") || person.username || person.email || "Staff";
const department = person => String(person.department || "").trim().replace(/\s+/g, " ");
const keyFor = (id, recipient) => id + "::" + (recipient.departmentKey || recipient.id || recipient.role);
const team = user => user?.teamId === "team-ncc-first" ? platformDefaultTeamId : user?.teamId;
const signature = entry => JSON.stringify([entry?.view, entry?.edit, entry?.people ?? {}, entry?.rules, entry?.users, entry?.version, entry?.departments]);
const sameAccount = (a, b) => isPermissionTarget(b) && a.id === b.id && a.role === b.role && departmentKey(a) === departmentKey(b)
  && a.staffDepartment === b.staffDepartment && a.teamId === (b.teamId || b.team_id)
  && a.clubId === (b.clubId || b.club_id) && a.organizationId === (b.organizationId || b.organization_id);
const roster = members => JSON.stringify(members.map(user => [user.id, user.role, user.staffDepartment === undefined]).sort());
const memberIds = members => members.filter(user => user.staffDepartment === undefined).map(user => user.id).sort();
const sameMembers = (actual, ids) => Array.isArray(actual) && actual.length === ids.length
  && [...actual].sort().every((value, index) => value === ids[index]);

// A free-text profile edit cannot move an account that was already confirmed.
// A later trusted assignment (including an explicit removal) always wins.
function directoryScope(config) {
  const confirmed = new Map();
  for (const entry of Object.values(config)) {
    for (const [key, rule] of Object.entries(entry?.departments ?? {})) {
      for (const id of rule.members) {
        confirmed.set(id, confirmed.has(id) && confirmed.get(id) !== key ? "" : key);
      }
    }
  }
  return person => {
    if (person.staffDepartment !== undefined) return departmentKey(person);
    if (confirmed.has(person.id)) return confirmed.get(person.id);
    // Defaults used for displaying incomplete profiles are not membership evidence.
    return person.departmentSuggestionMissing ? "" : departmentKey(person);
  };
}

// Use the trusted scope, even if a profile has a different free-text label.
// Include saved scopes after the last staff member has moved away.
function departmentGroups(staff, config, scope) {
  const groups = new Map();
  function include(key, person) {
    if (!validDepartmentKey(key)) return;
    if (!groups.has(key)) {
      const [organizationId, clubId, teamId, slug] = JSON.parse(key);
      const name = person?.department.toLowerCase() === slug ? person.department : slug[0].toUpperCase() + slug.slice(1);
      groups.set(key, { key, name, organizationId, clubId, teamId, team: person?.team || teamId, members: [] });
    }
    if (person) groups.get(key).members.push(person);
  }
  staff.forEach(person => include(scope(person), person));
  for (const entry of Object.values(config)) {
    for (const key of Object.keys(entry?.departments ?? {})) include(key);
  }
  for (const group of groups.values()) {
    const peers = [...groups.values()].filter(other => other.name.toLowerCase() === group.name.toLowerCase());
    const sameTeam = peers.some(other => other !== group && other.team === group.team);
    const scope = sameTeam ? [group.organizationId, group.clubId, group.teamId].filter(Boolean).join(" / ") : group.team;
    group.label = peers.length > 1 ? group.name + " · " + scope : group.name;
    group.recipient = { departmentKey: group.key, name: group.label, organizationId: group.organizationId,
      clubId: group.clubId, teamId: group.teamId, roster: roster(group.members), members: memberIds(group.members) };
  }
  return groups;
}

// Keep the policy choice distinct from the level it currently grants.
// A default can change, an explicit selection remains until it is removed.
export function permissionSetting(id, entry, recipient) {
  if (recipient.departmentKey) return entry?.departments?.[recipient.departmentKey]?.level ?? "inherit";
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
    const { id, role, departmentKey: key } = recipient;
    const entry = result[workspace];
    if (key) {
      const departments = { ...entry?.departments };
      if (level === "inherit") delete departments[key];
      else departments[key] = { level, members: [...recipient.members] };
      result[workspace] = { ...entry, departments };
      continue;
    }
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
    if (recipient.departmentKey) {
      const rules = entry.departments;
      if (!validDepartmentMap(rules)) return false;
      if (level === "inherit") return !Object.hasOwn(rules, recipient.departmentKey);
      const rule = rules[recipient.departmentKey];
      return rule?.level === level && sameMembers(rule.members, recipient.members);
    }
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
      team: user.teamName || "", organizationId: user.organizationId || user.organization_id, staffDepartment: user.staffDepartment,
      departmentSuggestionMissing: user.departmentSuggestionMissing === true }))
    .sort((a,b) => a.name.localeCompare(b.name));
  const byId = new Map(staff.map(person => [person.id, person]));
  const scope = directoryScope(config);
  const groups = departmentGroups(staff, config, scope);
  const choices = {
    role: roles.filter(role => platformRoles.includes(role)).map(role => [role, label(role)]),
    department: [...groups].map(([key, group]) => [key, group.label]).sort((a,b) => a[1].localeCompare(b[1])),
    person: staff.map(user => [user.id, [user.name, user.email].filter(Boolean).join(" · ")]),
  };
  const draft = previous?.ownerId === ownerId && previous ? previous : {
    ownerId, mode: "role", selected: { role: "coach" }, changes: new Map(),
  };
  for (const [mode, options] of Object.entries(choices)) {
    if (!options.some(([key]) => key === draft.selected[mode])) draft.selected[mode] = options[0]?.[0];
  }
  function audience() {
    const selected = draft.selected[draft.mode];
    if (!selected) return [];
    if (draft.mode === "role") return [{ role: selected, name: label(selected) }];
    if (draft.mode === "person") return [byId.get(selected)];
    return [groups.get(selected).recipient];
  }

  const preview = () => applyPermissionChanges(config, draft.changes.values());

  function inAcademyTeam(user) {
    if (!team(actor)) return false;
    if (!user.id && !user.departmentKey) return true;
    return team(actor) === team(user) && (!actor.organizationId || !user.organizationId || actor.organizationId === user.organizationId);
  }

  function sourceLimit(id, user, access) {
    if (id === "exercise-library") return workspaceLevel("session-planner", access["session-planner"], user);
    if (id !== "academy") return "edit";
    if (!inAcademyTeam(user) || workspaceLevel("schedule", access.schedule, user) === "none") return "none";
    return workspaceLevel("player-profiles", access["player-profiles"], user);
  }

  function effective(id, user, access) {
    if (user.departmentKey) {
      const levels = new Set(groups.get(user.departmentKey)?.members.map(person => effective(id, person, access)));
      return levels.size > 1 ? "mixed" : levels.values().next().value ?? "empty";
    }
    const limit = sourceLimit(id, user, access);
    if (limit === "none") return "none";
    const level = workspaceLevel(id, access[id], user);
    return level === "edit" && limit !== "edit" ? "view" : level;
  }

  function choicesFor(id, user, access) {
    if (!adjustableWorkspaces.includes(id) || !workspaces.some(item => item.id === id)) return [];
    if (id === "academy" && !inAcademyTeam(user)) return [];
    // The ceiling is enforced separately for each member, including future joiners.
    if (user.departmentKey) return ["inherit", "none", "view", "edit"];
    let levels = supportedLevels(id, user.role);
    if (!levels.length) return [];
    const limit = sourceLimit(id, user, access);
    if (limit === "none") levels = ["none"];
    else if (limit === "view") levels = levels.filter(level => level !== "edit");
    if (user.id) return ["inherit", ...levels];
    return ruleWorkspaces.includes(id) ? ["default", ...levels] : levels;
  }

  function approvedRosters(recipient) {
    return workspaces.filter(({ id }) => config[id]?.departments?.[recipient.departmentKey]
      && choicesFor(id, recipient, config).length)
      .map(({ id }) => new Set(config[id].departments[recipient.departmentKey].members));
  }

  function needsConfirmation(workspace, recipient, access) {
    const saved = access[workspace]?.departments?.[recipient.departmentKey];
    return Boolean(saved && recipient.members.some(id => !saved.members.includes(id)));
  }

  function pendingModules(recipient, access) {
    return workspaces.filter(({ id }) => needsConfirmation(id, recipient, access)
      && choicesFor(id, recipient, access).length).map(({ id }) => id);
  }

  // Extend only this rule's existing roster. An inactive or temporarily missing
  // account must not be dropped, or added to a different module by association.
  function includedIds(entry, key, activeIds) {
    return [...new Set([...(entry?.departments?.[key]?.members ?? []), ...activeIds])].sort();
  }

  function stage(workspace, target, level, linked = false) {
    const entry = config[workspace];
    const recipient = target.departmentKey && level !== "inherit"
      ? { ...target, members: includedIds(entry, target.departmentKey, target.members) } : target;
    draft.changes.set(keyFor(workspace, target), { workspace, recipient, level, linked,
      original: permissionSetting(workspace, entry, target), mode: draft.mode, base: signature(entry) });
  }

  // A department is one roster across its configured modules. Only a deliberate
  // department edit may expand it. Never derive grants while reading a profile.
  function linkMemberships(target) {
    const sameGroup = change => change.recipient.departmentKey === target.departmentKey;
    const active = [...draft.changes.values()].some(change =>
      sameGroup(change) && !change.linked && change.level !== "inherit");
    if (!active) {
      for (const [key, change] of draft.changes) {
        if (sameGroup(change) && change.linked) draft.changes.delete(key);
      }
      return;
    }
    for (const id of pendingModules(target, config)) {
      if (!draft.changes.has(keyFor(id, target))) stage(id, target, permissionSetting(id, config[id], target), true);
    }
  }

  function undo(key) {
    const change = draft.changes.get(key);
    if (!change || change.linked) return;
    draft.changes.delete(key);
    const group = groups.get(change.recipient.departmentKey);
    if (group) linkMemberships(group.recipient);
  }

  function record(workspace, level, confirmMembers = false) {
    const access = preview();
    const recipients = audience().filter(target => choicesFor(workspace, target, access).length);
    if (!recipients.length || !recipients.every(target => choicesFor(workspace, target, access).includes(level))) return;
    for (const recipient of recipients) {
      const key = keyFor(workspace, recipient);
      const original = permissionSetting(workspace, config[workspace], recipient);
      if (original === level && !(confirmMembers && needsConfirmation(workspace, recipient, config))) draft.changes.delete(key);
      else stage(workspace, recipient, level);
      if (recipient.departmentKey) linkMemberships(recipient);
    }
  }

  function validate(current = config, directory = staff) {
    const currentScope = current === config ? scope : directoryScope(current);
    const accounts = new Map(directory.map(user => [user.id, user]));
    const access = applyPermissionChanges(current, draft.changes.values());
    for (const change of draft.changes.values()) {
      const { workspace, recipient, level, base } = change;
      if (base !== signature(current[workspace])) return "Permissions changed while you were editing. Discard your draft and review the latest settings.";
      if (recipient.id && !sameAccount(recipient, accounts.get(recipient.id))) return "A selected account changed. Discard your draft and review the recipients.";
      if (recipient.departmentKey) {
        const members = directory.filter(person => isPermissionTarget(person) && person.id !== ownerId
          && currentScope(person) === recipient.departmentKey);
        const ids = memberIds(members);
        const expected = level === "inherit" ? ids : includedIds(current[workspace], recipient.departmentKey, ids);
        if (recipient.roster !== roster(members) || !sameMembers(expected, recipient.members)) {
          return "Department membership changed. Discard your draft and review the current members.";
        }
        if (!validDepartmentMap(access[workspace].departments)) {
          return "Check the staff department assignments before saving.";
        }
      }
      if (!choicesFor(workspace, recipient, access).includes(level)) {
        if (workspace === "academy") return "Check Schedule and Squad Room access before saving Academy changes.";
        if (workspace === "exercise-library") return "Check Sessions access before saving Exercise Library changes.";
        return "This access level is unavailable.";
      }
    }
    return "";
  }
  return { draft, choices, staff, groups, scope, workspaces, label, audience, validate, record, undo, pendingModules, approvedRosters, renderIcon,
    preview, choicesFor, effective, before: (id, user) => effective(id, user, config) };
}
