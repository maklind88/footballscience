import { adjustableWorkspaces, isPermissionTarget, personalLevel, roleLevel, supportedLevels } from "../../core/workspace-person-access.mjs";
import { platformRoles } from "../../core/platform-contracts.mjs";

const fullName = person => [person.firstName, person.lastName].filter(Boolean).join(" ") || person.username || person.email || "Staff";
const department = person => String(person.department || "").trim().replace(/\s+/g, " ");
const groupKey = person => JSON.stringify([person.clubId || person.club_id, person.teamId || person.team_id, department(person).toLowerCase()]);
const keyFor = (id, recipient) => id + "::" + (recipient.id || recipient.role);
const signature = entry => JSON.stringify([entry?.view, entry?.edit, entry?.people ?? {}]);
const sameAccount = (a, b) => isPermissionTarget(b) && a.id === b.id && a.role === b.role && groupKey(a) === groupKey(b);

export function patchRole(entry, role, level) {
  const update = (list = [], include) => include ? [...new Set([...list, role])] : list.filter(value => value !== role);
  return { ...entry, view: update(entry?.view, level !== "none"), edit: update(entry?.edit, level === "edit") };
}

export function applyPermissionChanges(config, changes) {
  const result = { ...config };
  for (const { recipient, workspace, level } of changes) {
    const { id, role } = recipient;
    const entry = result[workspace];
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
    if (!Array.isArray(entry?.view) || !Array.isArray(entry?.edit)) return false;
    if (!recipient.id) return roleLevel(entry, recipient.role) === level;
    if (level === "inherit") return !entry.people?.[recipient.id];
    return personalLevel(entry, recipient) === level;
  });
}

export function createPermissionModel({ users, roles, config, workspaces, label, ownerId, previous, renderIcon = () => "" }) {
  const staff = users.filter(user => isPermissionTarget(user) && user.id !== ownerId)
    .map(user => ({ id: user.id, role: user.role, name: fullName(user), department: department(user), status: user.status,
      email: user.email || user.username || "", clubId: user.clubId || user.club_id, teamId: user.teamId || user.team_id,
      team: user.teamName || "" }))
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

  function record(workspace, level) {
    const recipients = audience().filter(target => supportedLevels(workspace, target.role).length);
    if (!recipients.length || !recipients.every(target => (target.id && level === "inherit")
        || supportedLevels(workspace, target.role).includes(level))) return;
    for (const recipient of recipients) {
      const key = keyFor(workspace, recipient);
      const original = recipient.id ? personalLevel(config[workspace], recipient) ?? "inherit" : roleLevel(config[workspace], recipient.role);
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
    for (const change of draft.changes.values()) {
      const { workspace, recipient, level, base } = change;
      if (base !== signature(current[workspace])) return "Permissions changed while you were editing. Discard your draft and review the latest settings.";
      if (recipient.id && !sameAccount(recipient, accounts.get(recipient.id))) return "A selected account changed. Discard your draft and review the recipients.";
      if (!adjustableWorkspaces.includes(workspace) || !workspaces.some(w => w.id === workspace && !w.requiresAdmin)
        || !(recipient.id && level === "inherit") && !supportedLevels(workspace, recipient.role).includes(level)) return "This access level is unavailable.";
    }
    return "";
  }
  return { draft, choices, staff, groups, workspaces, label, audience, validate, record, toggleMember, renderIcon,
    preview: () => applyPermissionChanges(config, draft.changes.values()) };
}
