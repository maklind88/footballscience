import { squadEditRoles, squadViewRoles } from "../../core/platform-contracts.mjs";
import { platformDefaultTeamId } from "../../core/app-runtime-constants.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import { workspaceLevel, departmentLevel } from "../../core/workspace-person-access.mjs";
import { defaultEscapeHtml as esc } from "../../core/default-escape-html.mjs";
import { normalizeAcademyAccess, academyAccessLevel } from "../academy/academy-access.mjs";

const team = user => user?.teamId === "team-ncc-first" ? platformDefaultTeamId : user?.teamId;
const eligible = user => user?.id && user.status === "active" && isStaffPlatformAccount(user);
const label = { none: "Hidden", view: "View", edit: "Edit" };
const hubKey = "football-workspace-hub-v3";
const roles = ["coach", "scout", ...squadViewRoles.filter(role => !["coach", "scout"].includes(role))];
const displayedName = user => [user.firstName, user.lastName].filter(Boolean).join(" ") ||
  user.name || user.username || user.email || "Staff member";

function levels(role, access, user) {
  const source = id => workspaceLevel(id, access[id], user || { role });
  const readable = id => source(id) !== "none";
  if (!squadViewRoles.includes(role) || !readable("schedule") || !readable("player-profiles")) return ["none"];
  const writable = squadEditRoles.includes(role) && source("player-profiles") === "edit";
  return writable ? ["none", "view", "edit"] : ["none", "view"];
}

function teamStaff(users, currentUser) {
  const active = new Map();
  for (const user of [...users, currentUser]) {
    if (!eligible(user) || !team(user) || team(user) !== team(currentUser) || !squadViewRoles.includes(user.role)) continue;
    if (currentUser.organizationId && user.organizationId && user.organizationId !== currentUser.organizationId) continue;
    active.set(user.id, user);
  }
  return active;
}

function control(role, name, selected, access, user, inherited = "") {
  const userId = user?.id;
  const group = userId && departmentLevel("academy", access.academy, user);
  const allowed = levels(role, access, user);
  if (userId && allowed.length === 1) return "<small>Requires Schedule and Squad Room</small>";
  const options = userId ? ["inherit", ...allowed] : allowed;
  const inheritedLabel = group
    ? "Use department · " + label[allowed.includes(group) ? group : "view"]
    : "Use role · " + label[inherited];
  const value = options.includes(selected) ? selected : "none";
  return `<select aria-label="${esc(name)}" data-academy-access-role="${esc(role)}" ${group ? 'data-from-department="true"' : ""}
    ${userId ? `data-academy-access-user="${esc(userId)}"` : ""} data-initial="${value}"
    ${allowed.length === 1 && !userId ? "disabled" : ""}>
      ${options.map(key => `<option value="${key}"${value === key ? " selected" : ""}>${key === "inherit" ? inheritedLabel : label[key]}</option>`).join("")}
    </select>`;
}

export function renderAcademyAccess({ users = [], currentUser, access, getRoleLabel }) {
  if (!eligible(currentUser) || !team(currentUser) || currentUser.role !== "admin") {
    return '<p class="admin-directory-empty">Platform admin access for the team is required.</p>';
  }
  const entry = normalizeAcademyAccess(access.academy);
  const defaults = {};
  const controls = roles.map(role => {
    const level = academyAccessLevel({ role }, entry);
    defaults[role] = levels(role, access).includes(level) ? level : "none";
    return `<label><span>${esc(getRoleLabel(role))}</span>
      ${control(role, getRoleLabel(role) + " default", defaults[role], access)}</label>`;
  });
  const list = Array.from(teamStaff(users, currentUser).values())
    .sort((a, b) => displayedName(a).localeCompare(displayedName(b)));
  const rows = list.map(user => {
    const name = displayedName(user);
    const role = getRoleLabel(user.role);
    const current = user.id === currentUser.id ? " (you)" : "";
    const info = [role, user.title && ![role, "Coach"].includes(user.title) && user.title].filter(Boolean).join(" · ");
    return `<label data-academy-access-row>
      <span><strong>${esc(name + current)}</strong><small>${esc(info)}</small></span>
      ${control(user.role, name + current, entry.users[user.id] || "inherit", access, user, academyAccessLevel({ role: user.role }, entry))}
    </label>`;
  });
  return `<form id="adminAcademyAccessForm" class="admin-access-card admin-academy" aria-label="Academy access"
    data-actor="${esc(currentUser.id)}" data-team="${esc(team(currentUser))}">
    <div><h3>Role defaults</h3>
      <p>Academy requires access to Schedule and Squad Room. Only Squad Room editors can edit Academy.</p></div>
    <div class="admin-academy-roles">${controls.join("")}</div>
    <div class="admin-directory-heading admin-academy-heading">
      <h3>Staff access <span class="admin-directory-count" data-academy-access-count>${list.length}</span></h3>
      <input type="search" aria-label="Search Academy staff" placeholder="Search name or role" data-academy-access-search>
    </div>
    <p>Individual choices override department and role settings. Choose the inherited option to remove an exception.</p>
    <div class="admin-academy-list">${rows.join("")}
      <p data-academy-access-empty hidden>No staff match your search.</p></div>
    <div class="profile-form-footer admin-access-footer">
      <span role="status" data-academy-access-feedback></span>
      <button type="submit" disabled>Save Academy access</button>
    </div>
  </form>`;
}

const searchText = text => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function refreshAcademyForm(form) {
  const controls = [...form.querySelectorAll("select")];
  const defaults = {};
  for (const control of controls) {
    if (!control.dataset.academyAccessUser) defaults[control.dataset.academyAccessRole] = control.value;
  }
  const terms = searchText(form.querySelector("[data-academy-access-search]").value).trim().split(/\s+/);
  let count = 0;
  for (const row of form.querySelectorAll("[data-academy-access-row]")) {
    const input = row.querySelector("select");
    if (input) {
      const role = input.dataset.academyAccessRole;
      const root = controls.find(item => !item.dataset.academyAccessUser && item.dataset.academyAccessRole === role);
      if (!input.dataset.fromDepartment && !root?.disabled) input.querySelector('[value="inherit"]').textContent = "Use role · " + label[defaults[role]];
    }
    const name = searchText(row.querySelector("span").textContent);
    row.hidden = !terms.every(word => name.includes(word));
    if (!row.hidden) count++;
  }
  form.querySelector("[data-academy-access-count]").textContent = String(count);
  form.querySelector("[data-academy-access-empty]").hidden = count !== 0;
  const dirty = controls.some(item => item.value !== item.dataset.initial);
  form.querySelector('button[type="submit"]').disabled = !dirty;
  form.querySelector("[data-academy-access-feedback]").textContent = dirty ? "Unsaved changes" : "";
}

function updateEntry(form, users, access) {
  const previous = normalizeAcademyAccess(access.academy);
  const view = new Set(previous.view);
  const edit = new Set(previous.edit);
  const overrides = { ...previous.users };
  for (const { value, dataset } of form.querySelectorAll("select")) {
    const { academyAccessRole: role, academyAccessUser: id, initial } = dataset;
    if (value === initial) continue;
    const permitted = levels(role, access, id && users.get(id));
    if (!roles.includes(role) || !(permitted.includes(value) || (id && value === "inherit"))) return null;
    if (id) {
      if (users.get(id)?.role !== role || (previous.users[id] || "inherit") !== initial) return null;
      if (value === "inherit") delete overrides[id];
      else overrides[id] = value;
    } else {
      if (academyAccessLevel({ role }, previous) !== initial) return null;
      if (value !== "none") view.add(role);
      else view.delete(role);
      if (value === "edit") edit.add(role);
      else edit.delete(role);
    }
  }
  return normalizeAcademyAccess({ ...previous, version: 1, users: overrides, view: [...view], edit: [...edit] });
}

export async function submitAcademyAccess(form, actions, state, win) {
  const actor = actions.getCurrentPlatformUser?.();
  const report = message => { form.querySelector("[data-academy-access-feedback]").textContent = message; };
  if (!eligible(actor) || !actions.isPlatformAdminUser?.(actor) || actor.id !== form.dataset.actor ||
    !team(actor) || team(actor) !== form.dataset.team) return report("Platform admin access required.");
  const bridge = win?.footballScienceCentralState;
  const central = bridge?.isCentralKey?.(hubKey) && !actions.getPlatformAuthStore?.()?.isDevMode?.();
  const scope = bridge?.getReadScope?.();
  const revision = () => bridge?.getStatus?.()?.metadata?.[hubKey]?.revision ?? 0;
  const before = revision();
  if (central && (!scope || !bridge.isKeyHydrated(hubKey))) return report("Wait for access settings to load before saving.");
  const previous = state.getHubState?.();
  const access = actions.getWorkspaceAccessConfig();
  const academy = updateEntry(form, teamStaff(actions.getPlatformUsers(), actor), access);
  if (!previous || !academy) return report("Staff or access changed. Reload before saving.");
  const next = actions.repairWorkspaceState({ ...previous, workspaceAccess: { ...access, academy } });
  state.setHubState(next);
  if (actions.writeWorkspaceHubState() === false) {
    state.setHubState(previous);
    return report("Could not save Academy access. Try again.");
  }
  if (central) {
    const controls = form.querySelectorAll("input:enabled, select:enabled, button:enabled");
    controls.forEach(input => { input.disabled = true; });
    report("Saving…");
    const unconfirmed = () => {
      if (scope !== bridge.getReadScope()) return;
      if (state.getHubState() === next) state.setHubState(previous);
      report("Save not confirmed. Reload to check Academy access.");
    };
    try {
      await state.flushCentralStateWrites();
      if (scope !== bridge.getReadScope()) return;
      const saved = state.getAccessSaveEntry?.();
      const stored = JSON.parse(bridge.getCachedValue(hubKey))?.workspaceAccess?.academy;
      if (revision() <= before || Number(saved?.serverRevision) !== revision() ||
          saved.pendingCentralSync !== false || saved.localWritePrepared || stored?.version !== 1 ||
          JSON.stringify(normalizeAcademyAccess(stored)) !== JSON.stringify(academy)) return unconfirmed();
    } catch {
      return unconfirmed();
    } finally {
      controls.forEach(input => { input.disabled = false; });
    }
    // The roster revision stays the same when only access changes.
    if (academyAccessLevel(actor, access.academy) !== academyAccessLevel(actor, academy)) {
      try {
        await bridge.hydrate({ fresh: true, keys: ["football-player-profiles-v1"] });
      } catch {
        return report("Access saved. Reload to refresh your roster.");
      }
      if (scope !== bridge.getReadScope()) return;
    }
  }
  actions.renderWorkspaceChrome();
  if (state.getHubState()?.activeWorkspaceId === "admin") actions.renderAdminWorkspace("Academy access saved.");
}
