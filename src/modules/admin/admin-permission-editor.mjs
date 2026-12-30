import { defaultEscapeHtml as esc } from "../../core/default-escape-html.mjs";
import { departmentKey, departmentLevel, supportedLevels } from "../../core/workspace-person-access.mjs";
import { departmentMatch } from "../../core/department-access.mjs";
import { platformSidebarMoreOrder, platformSidebarPrimaryOrder } from "../../core/workspace-defaults.mjs";
import { createPermissionModel, permissionSetting } from "./admin-permission-model.mjs";

const mounted = new WeakMap();
export const permissionModelFor = form => mounted.get(form);

const modes = { role: "Roles", department: "Departments", person: "People" };
const levels = { none: "Hidden", view: "View", edit: "Edit", mixed: "Mixed", inherit: "Inherit", default: "Default", empty: "No staff" };
const choiceLabel = (level, target) => level === "inherit" && target.departmentKey ? "Use role" : levels[level];
const titleFor = ({ id, title }) => ({ "analysis-room": "Analysis", "player-profiles": "Squad Room",
  periodization: "Period", "medical-team": "Medical", "set-pieces-room": "Set Pieces", staff: "Team",
  "session-planner": "Sessions", home: "Home", chat: "Staff Chat" })[id] || title;
const toolIcons = {
  leaderboard: '<path d="M3 20V10h6v10m0 0V4h6v16m0 0v-7h6v7M2 20h20"/>',
  chat: '<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H10l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm4 6h.1m3.9 0h.1m3.9 0h.1"/>',
  lift: '<path d="M1 10v4m22-4v4M7 12h10"/><rect x="3" y="6" width="4" height="12" rx="1"/><rect x="17" y="6" width="4" height="12" rx="1"/>',
  "exercise-library": '<path d="M4 4v16m5-16v16m5-15 5 14M3 8h2m3 7h2"/>',
};
const iconFor = (model, id) => toolIcons[id] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${toolIcons[id]}</svg>` : model.renderIcon(id);
const option = (value, text, selected, disabled = false) =>
  `<option value="${esc(value)}"${selected === value ? " selected" : ""}${disabled ? " disabled" : ""}>${esc(text)}</option>`;
const lock = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5"/></svg>';
const count = (n, singular, plural = singular + "s") => n + " " + (n === 1 ? singular : plural);

function audiencePicker(model) {
  const { draft: { mode, selected }, choices, staff, groups, label } = model;
  const value = selected[mode];
  const tabs = Object.entries(modes).map(([id, title]) =>
    `<button type="button" data-permission-mode="${id}" aria-pressed="${mode === id}">${title}</button>`).join("");
  const selector = choices[mode].map(([id, title]) => option(id, title, value)).join("");
  let description = "";
  let members = "";
  if (mode === "department") {
    const group = groups.get(value);
    if (group) {
      const preview = model.preview();
      const pending = model.pendingModules(group.recipient, preview);
      const approved = model.approvedRosters(group.recipient);
      const status = user => {
        const automatic = user.staffDepartment !== undefined || (approved.length && approved.every(ids => ids.has(user.id)));
        const exceptions = model.workspaces.filter(({ id }) => permissionSetting(id, preview[id], user) !== "inherit");
        return [automatic ? "Automatic" : "Confirm on save", exceptions.length && count(exceptions.length, "exception")]
          .filter(Boolean).join(" · ");
      };
      const rows = group.members.map(user => `<button type="button" data-permission-member="${esc(user.id)}">
        <span>${esc(user.name)}<small>${esc([label(user.role), user.email].filter(Boolean).join(" · "))}</small>
          ${model.scope(user) !== departmentKey(user) ? "<small>Profile differs. Update in Staff accounts.</small>" : ""}</span>
        <small>${esc(status(user))}</small>
      </button>`).join("");
      if (rows) members = `<div class="permission-members" role="group" aria-label="Department members">${rows}</div>`;
      description = count(group.members.length, "active member")
        + " · Save once to include everyone listed in this department’s configured modules. New members join automatically. Personal settings take priority.";
      if (pending.length) members += `<button type="button" data-permission-confirm="${esc(pending[0])}">Include existing staff in ${count(pending.length, "module")}</button>`;
    } else description = "No active staff accounts with a department.";
  } else if (mode === "person") {
    const user = staff.find(u => u.id === value);
    description = user ? [label(user.role), groups.get(model.scope(user))?.name, user.team, "Inherit follows department, then role"].filter(Boolean).join(" · ")
      : "No active staff accounts to manage.";
  } else {
    const matching = staff.filter(user => user.role === value);
    description = value === "admin" ? "Platform admin access is protected. Academy and owner-only workspaces have separate rules."
      : count(matching.length, "active staff account") + " · Applies across teams. Department and personal settings take priority.";
  }
  return `<div class="permission-toolbar">
      <div class="permission-modes" role="group" aria-label="Choose who to manage">${tabs}</div>
      <select data-permission-audience aria-label="Select ${mode}" ${selector ? "" : "disabled"}>${selector || '<option>None available</option>'}</select>
    </div>
    <p class="permission-context">${esc(description)}</p>${members}`;
}

function restriction(id, targets) {
  if (id === "admin") return "Only the owner can manage platform permissions";
  if (id === "season-review" || id === "sdp") return "Private to the owner";
  if (targets.length && targets.every(user => user.role === "admin")) return "Platform admin access is protected";
  if (id === "staff") return "Requires club or team administration";
  if (id === "transfer-room") return "Requires team administration and room access";
  if (id === "lift") return "Requires Performance or team administration";
  if (id === "academy") return "Requires an eligible role in your team";
  return "Outside the selected role’s permissions";
}

function sourceLabel(model, id, entry, user) {
  if (permissionSetting(id, entry, user) !== "inherit") return "Personal setting";
  const group = model.groups.get(departmentMatch(entry, user)?.[0]);
  if (group) return "Department · " + group.label;
  return model.label(user.role);
}

function describe(model, workspace, config, targets, options) {
  const { id, meta } = workspace;
  const { mode, selected } = model.draft;
  if (!options.length) return restriction(id, targets);
  if (!targets.length) return "Applies to future members within their role limits";
  const eligible = targets.map(user => ({ user, levels: model.choicesFor(id, user, config) })).filter(set => set.levels.length);
  const hints = [];
  if (mode === "person") hints.push(sourceLabel(model, id, config[id], targets[0]));
  else {
    const people = mode === "department" ? targets : model.staff.filter(user => user.role === selected.role);
    const exceptions = people.filter(user => permissionSetting(id, config[id], user) !== "inherit");
    if (exceptions.length) hints.push(count(exceptions.length, "exception"));
    if (mode === "role") {
      const overrides = people.filter(user => !exceptions.includes(user) && departmentLevel(id, config[id], user) !== undefined);
      if (overrides.length) hints.push(overrides.length + " by department");
    } else if (eligible.length !== targets.length) hints.push(eligible.length + " of " + targets.length + " eligible");
  }
  if (id === "academy") {
    if (targets.every(user => model.effective("schedule", user, config) === "none")) hints.push("Requires Schedule access");
    else hints.push("Requires Schedule and Squad Room");
  } else if (id === "exercise-library") {
    const blocked = eligible.filter(set => !set.levels.includes("view")).length;
    if (blocked) hints.push((mode === "department" ? blocked + " need" : "Requires") + " Sessions access");
    else if (eligible.some(set => !set.levels.includes("edit") && supportedLevels(id, set.user.role).includes("edit"))) hints.push("Limited by Sessions");
  } else if (id === "transfer-room") hints.push("Also requires selection in Transfer Room or team admin access");
  else if (id === "medical-team") hints.push("Private records stay restricted");
  const warmUp = ["session-planner", "exercise-library"].includes(id) && eligible.some(({ user }) =>
    user.role === "performance" && ![id, "session-planner"].some(key =>
      config[key]?.rules?.roles?.[user.role] || config[key]?.rules?.people?.[user.id]?.role === user.role ||
      departmentLevel(key, config[key], user) !== undefined));
  if (warmUp) hints.push("Performance warm-up follows its own grant");
  const readers = eligible.filter(set => !set.levels.includes("edit") && set.levels.includes("view")).length;
  if (readers && (!warmUp || mode === "department")) {
    hints.push(mode === "department" ? readers + " limited to View" : "View only");
  }
  return hints.join(" · ") || meta || "";
}

function controls(model, workspace, config, target) {
  const { id } = workspace;
  const { mode, selected } = model.draft;
  const targets = target.departmentKey ? model.groups.get(target.departmentKey).members : [target];
  const actual = model.effective(id, target, config);
  const options = model.choicesFor(id, target, config);
  const current = permissionSetting(id, config[id], target);
  const source = describe(model, workspace, config, targets, options);
  const ownerOnly = id === "admin" || id === "season-review" || id === "sdp";
  let input = `<span class="permission-locked">${lock} ${ownerOnly ? "Owner only" : selected.role === "admin" && mode === "role" ? "Protected" : "Role limit"}</span>`;
  if (options.length) {
    const values = options.includes(current) ? options : [current, ...options];
    const attrs = mode === "role" ? `name="${esc(id)}::${esc(selected.role)}" data-admin-access-role="${esc(selected.role)}"` : "";
    input = `<select aria-label="${esc(titleFor(workspace))} access" data-permission-level="${esc(id)}" data-admin-access-workspace="${esc(id)}" ${attrs}>
      ${values.map(level => option(level, choiceLabel(level, target), current, !options.includes(level))).join("")}
    </select>`;
  }
  const members = mode === "role" ? model.staff.filter(person => person.role === selected.role) : targets;
  const canInspect = members.length > 0 && mode !== "person";
  const expanded = canInspect && model.draft.expanded === id;
  const detail = expanded ? members.map(person => {
    const access = model.effective(id, person, config);
    const available = model.choicesFor(id, person, config);
    const origin = !available.length ? (ownerOnly ? "Owner only" : "Role limit")
      : sourceLabel(model, id, config[id], person)
      + (!available.includes("view") ? " · Hidden" : available.includes("edit") ? "" : " · View only");
    return `<li><button type="button" data-permission-person="${esc(person.id)}">${esc(person.name)}
      <small>${esc(person.email)}</small></button>
      <span class="permission-effective" data-level="${access}">${levels[access]}</span><small>${esc(origin)}</small></li>`;
  }).join("") : "";
  const effectiveLabel = `<span class="permission-effective" data-level="${actual}">${levels[actual]}</span>`;
  const academy = id === "academy" ? '<button type="button" data-permission-academy>Team settings ›</button>' : "";
  return `<div class="permission-row" data-permission-row="${esc(id)}">
    <div class="permission-subject">${iconFor(model, id)}<span>${esc(titleFor(workspace))}<small>${esc(source)}</small>${academy}</span></div>
    ${canInspect ? `<button type="button" data-permission-inspect="${esc(id)}" aria-expanded="${expanded}" aria-label="${esc(titleFor(workspace))} · ${levels[actual]} · Show staff">${effectiveLabel}<span aria-hidden="true">›</span></button>` : effectiveLabel}
    ${input}
  </div>${detail ? `<ul class="permission-breakdown">${detail}</ul>` : ""}`;
}

function visibleGroups(model) {
  const query = (model.draft.query || "").toLowerCase().trim().split(/\s+/);
  const workspaces = model.workspaces.filter(workspace => {
    const name = [workspace.title, titleFor(workspace), workspace.meta, workspace.id].join(" ").toLowerCase();
    return query.every(term => name.includes(term));
  });
  const get = id => workspaces.find(workspace => workspace.id === id);
  return [
    { title: "Main menu", items: platformSidebarPrimaryOrder.map(get).filter(Boolean) },
    { title: "More", items: platformSidebarMoreOrder.map(get).filter(Boolean) },
    { title: "Staff tools", items: workspaces.filter(({ id }) => !platformSidebarPrimaryOrder.includes(id) && !platformSidebarMoreOrder.includes(id)) },
  ];
}

function rows(model) {
  const [target] = model.audience();
  if (!target) return "";
  const config = model.preview();
  const groups = visibleGroups(model).filter(group => group.items.length);
  if (!groups.length) return '<p class="permission-note" role="status">No matching modules.</p>';
  return groups.map(({ title, items }) => `<section class="permission-group" aria-label="${title}">
    <div class="permission-columns"><strong>${title}</strong><span>Access</span><span>Setting</span></div>
    ${items.map(item => controls(model, item, config, target)).join("")}</section>`).join("");
}

function review(model) {
  const changes = model.draft.changes;
  const error = model.validate();
  const preview = model.preview();
  const list = Array.from(changes, ([key, change]) => {
    const workspace = model.workspaces.find(w => w.id === change.workspace);
    const title = workspace ? titleFor(workspace) : change.workspace;
    const recipient = change.recipient;
    const description = (choice, actual) => choiceLabel(choice, recipient) + (!actual || actual === choice ? "" : " (" + levels[actual] + ")");
    const group = model.groups.get(recipient.departmentKey);
    const names = group?.members.filter(member => recipient.members.includes(member.id)).map(member => member.name);
    const note = names?.length && change.level !== "inherit" && !change.linked
      ? `<small>Confirm on save · ${esc(names.join(", "))}</small>` : "";
    return `<li><span>${group ? "Department · " : ""}${esc(recipient.name)}${recipient.id && recipient.email ? " · " + esc(recipient.email) : ""} · ${esc(title)}${note}</span>
      <span>${change.original === change.level ? "Include existing staff · " : description(change.original, model.before(change.workspace, recipient)) + " → "}${description(change.level, model.effective(change.workspace, recipient, preview))}</span>
      ${change.linked ? "<small>Included with department</small>" :
        `<button type="button" data-permission-undo="${esc(key)}" aria-label="Undo ${esc(title)} for ${esc(recipient.name)}">Undo</button>`}</li>`;
  }).join("");
  return `<div class="permission-bar">
    <div role="status" data-permission-feedback></div>
    ${list && model.draft.review ? `<ul class="permission-changes" aria-label="Unsaved changes">${list}</ul>` : ""}
    ${error ? `<p role="alert">${esc(error)}</p>` : ""}
    <div class="permission-actions">
      <span role="status">${list ? `<button type="button" data-permission-review aria-expanded="${!!model.draft.review}">${count(changes.size, "change")} · ${model.draft.review ? "Close" : "Review"}</button>` : "No unsaved changes"}</span>
      ${list ? '<button type="button" data-permission-discard>Discard</button>' : ""}
      <button type="submit" ${!list || error ? "disabled" : ""}>Save access</button>
    </div></div>`;
}

function contents(model) {
  const search = `<div class="permission-tools">
    <input type="search" data-permission-search aria-label="Find a module" placeholder="Find a module" value="${esc(model.draft.query || "")}">
    <span>Team membership and private data rules still apply.</span>
  </div>`;
  return audiencePicker(model) + search + `<div data-permission-results>${rows(model)}</div>` + review(model);
}

function mount(form, model) {
  if (!form) return;
  mounted.set(form, model);
  const { draft } = model;
  form.addEventListener("input", ({ target }) => {
    if (!target.hasAttribute("data-permission-search")) return;
    draft.query = target.value;
    form.querySelector("[data-permission-results]").innerHTML = rows(model);
  });
  form.addEventListener("keydown", event => {
    if (!event.target.hasAttribute("data-permission-search")) return;
    // Searching must never submit pending changes.
    if (event.key === "Enter") event.preventDefault();
  });
  function repaint(target) {
    const focusKey = target && [...target.attributes].find(attr => attr.name.startsWith("data-permission-"));
    const scroll = form.querySelector(".permission-members")?.scrollTop;
    form.innerHTML = contents(model);
    const members = form.querySelector(".permission-members");
    if (members && scroll && focusKey?.name !== "data-permission-audience") members.scrollTop = scroll;
    const focus = focusKey && Array.from(form.querySelectorAll("[" + focusKey.name + "]"))
      .find(item => item.getAttribute(focusKey.name) === focusKey.value);
    (focus || form.querySelector("[data-permission-audience]"))?.focus({ preventScroll: true });
  }
  form.addEventListener("click", event => {
    const button = event.target.closest("button[type=button]");
    if (!button) return;
    if (button.hasAttribute("data-permission-academy")) {
      const panel = form.closest("[data-admin-panel]")?.querySelector('[data-admin-permission-panel="academy"]');
      if (panel) {
        panel.open = true;
        panel.querySelector("summary")?.focus();
        panel.scrollIntoView({ block: "start" });
      }
      return;
    }
    if (button.dataset.permissionMode) {
      draft.mode = button.dataset.permissionMode;
      draft.expanded = "";
    } else if (button.dataset.permissionInspect) {
      draft.expanded = draft.expanded === button.dataset.permissionInspect ? "" : button.dataset.permissionInspect;
    } else if (button.dataset.permissionConfirm) {
      const id = button.dataset.permissionConfirm;
      const [recipient] = model.audience();
      model.record(id, permissionSetting(id, model.preview()[id], recipient), true);
    } else if (button.dataset.permissionPerson || button.dataset.permissionMember) {
      draft.selected.person = button.dataset.permissionPerson || button.dataset.permissionMember;
      draft.mode = "person";
      draft.expanded = "";
    } else if (button.hasAttribute("data-permission-review")) draft.review = !draft.review;
    else if (button.dataset.permissionUndo) model.undo(button.dataset.permissionUndo);
    else if (button.hasAttribute("data-permission-discard")) draft.changes.clear();
    else return;
    if (!draft.changes.size) draft.review = false;
    repaint(button);
    if (button.dataset.permissionPerson || button.dataset.permissionMember) form.querySelector("[data-permission-audience]").scrollIntoView({ block: "nearest" });
  });
  form.addEventListener("change", ({ target }) => {
    if (target.hasAttribute("data-permission-audience")) draft.selected[draft.mode] = target.value;
    else if (target.dataset.permissionLevel) model.record(target.dataset.permissionLevel, target.value);
    else return;
    repaint(target);
  });
}

export function renderPermissionEditor(options, binding = {}) {
  const model = createPermissionModel({ ...options, previous: binding.previous, ownerId: binding.ownerId });
  binding.mount = form => mount(form, model);
  return `<form id="adminAccessForm" class="permission-editor" aria-label="Workspace access">${contents(model)}</form>`;
}
