import { defaultEscapeHtml as esc } from "../../core/default-escape-html.mjs";
import { adjustableWorkspaces, personalLevel, roleLevel, supportedLevels } from "../../core/workspace-person-access.mjs";
import { platformSidebarMoreOrder, platformSidebarPrimaryOrder } from "../../core/workspace-defaults.mjs";
import { createPermissionModel } from "./admin-permission-model.mjs";
import { academyAccessLevel } from "../academy/academy-access.mjs";

const mounted = new WeakMap();
export const permissionModelFor = form => mounted.get(form);

const modes = { role: "Roles", department: "Departments", person: "People" };
const levels = { none: "Hidden", view: "View", edit: "Edit", mixed: "Mixed", inherit: "Use role" };
const titleFor = ({ id, title }) => ({ "analysis-room": "Analysis", "player-profiles": "Squad Room",
  periodization: "Period", "medical-team": "Medical", "set-pieces-room": "Set Pieces" })[id] || title;
const option = (value, text, selected, disabled = false) =>
  `<option value="${esc(value)}"${selected === value ? " selected" : ""}${disabled ? " disabled" : ""}>${esc(text)}</option>`;
const unique = values => new Set(values).size === 1 ? values[0] : "mixed";
const lock = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5"/></svg>';
const count = (n, singular, plural = singular + "s") => n + " " + (n === 1 ? singular : plural);

function audiencePicker(model) {
  const { draft: { mode, selected, excluded }, choices, staff, groups, label } = model;
  const value = selected[mode];
  const tabs = Object.entries(modes).map(([id, title]) =>
    `<button type="button" data-permission-mode="${id}" aria-pressed="${mode === id}">${title}</button>`).join("");
  const selector = choices[mode].map(([id, title]) => option(id, title, value)).join("");
  let description = "";
  let members = "";
  if (mode === "department") {
    const group = groups.get(value);
    if (group) {
      const rows = group.members.map(user => `<label>
        <input type="checkbox" data-permission-member="${esc(user.id)}" ${excluded.has(user.id) ? "" : "checked"}>
        <span>${esc(user.name)}<small>${esc(label(user.role))} · ${esc(user.email)}</small></span>
      </label>`).join("");
      members = `<div class="permission-members" role="group" aria-label="Department members">${rows}</div>`;
      description = `${model.audience().length} of ${group.members.length} selected. Changes apply to these accounts only. Future members keep their role settings.`;
    } else description = "No active staff accounts with a department.";
  } else if (mode === "person") {
    const user = staff.find(u => u.id === value);
    description = user ? [label(user.role), user.department, user.team, "Personal settings override the role"].filter(Boolean).join(" · ")
      : "No active staff accounts to manage.";
  } else {
    const matching = staff.filter(user => user.role === value);
    description = value === "admin" ? "Platform admin access is protected. Academy and owner-only workspaces have separate rules."
      : count(matching.length, "active staff account") + " · Applies across teams. Personal settings take priority.";
  }
  return `<div class="permission-toolbar">
      <div class="permission-modes" role="group" aria-label="Choose who to manage">${tabs}</div>
      <select data-permission-audience aria-label="Select ${mode}" ${selector ? "" : "disabled"}>${selector || '<option>None available</option>'}</select>
    </div>
    <p class="permission-context">${esc(description)}</p>${members}`;
}

function effective(config, id, user) {
  if (id !== "academy") return personalLevel(config[id], user) ?? roleLevel(config[id], user.role);
  const raw = academyAccessLevel(user, config.academy);
  const squad = effective(config, "player-profiles", user);
  if (squad === "none" || effective(config, "schedule", user) === "none") return "none";
  return raw === "edit" && squad !== "edit" ? "view" : raw;
}

function controls(model, workspace, config, targets) {
  const { id } = workspace;
  const { mode, selected } = model.draft;
  const eligible = targets.filter(user => supportedLevels(id, user.role).length);
  const actual = unique(targets.map(user => effective(config, id, user)));
  const fixed = !eligible.length || workspace.requiresAdmin;
  const total = targets.length;
  const options = ["none", "view", "edit"].filter(level => eligible.every(user => supportedLevels(id, user.role).includes(level)));
  const current = mode === "role" ? roleLevel(config[id], selected.role)
    : unique(eligible.map(user => personalLevel(config[id], user) ?? "inherit"));
  let source = workspace.meta;
  if (fixed) source = adjustableWorkspaces.includes(id) ? "Role limit" : "Module policy";
  else if (mode === "person") source = current === "inherit" ? model.label(targets[0].role) : "Personal setting";
  else if (mode === "department") source = eligible.length === total ? count(total, "account") : eligible.length + " of " + total + " eligible";
  else {
    const exceptions = model.staff.filter(user => user.role === selected.role && personalLevel(config[id], user));
    if (exceptions.length) source = count(exceptions.length, "exception");
  }
  if (id === "academy") source = targets.every(person => effective(config, "schedule", person) === "none")
    ? "Requires Schedule access" : "Requires team, Schedule and Squad access";
  let input = id === "academy" ? '<button type="button" data-permission-academy>Manage ›</button>'
    : `<span class="permission-locked">${lock} Fixed</span>`;
  if (!fixed) {
    if (mode !== "role") options.unshift("inherit");
    if (!options.includes(current)) options.unshift(current);
    const attrs = mode === "role" ? `name="${esc(id)}::${esc(selected.role)}" data-admin-access-role="${esc(selected.role)}"` : "";
    input = `<select aria-label="${esc(titleFor(workspace))} access" data-permission-level="${esc(id)}" data-admin-access-workspace="${esc(id)}" ${attrs}>
      ${options.map(level => option(level, levels[level], current, level === "mixed" ||
        (level !== "inherit" && !eligible.every(u => supportedLevels(id, u.role).includes(level))))).join("")}
    </select>`;
  }
  const members = mode === "role" ? model.staff.filter(person => person.role === selected.role) : targets;
  const canInspect = members.length > 0 && mode !== "person";
  const expanded = canInspect && model.draft.expanded === id;
  const detail = expanded ? members.map(person => {
    const access = effective(config, id, person);
    const origin = (id === "academy" ? config.academy.users?.[person.id] : personalLevel(config[id], person)) ? "Personal" : model.label(person.role);
    return `<li><button type="button" data-permission-person="${esc(person.id)}">${esc(person.name)}
      <small>${esc(person.email)}</small></button>
      <span class="permission-effective" data-level="${access}">${levels[access]}</span><small>${esc(origin)}</small></li>`;
  }).join("") : "";
  const effectiveLabel = `<span class="permission-effective" data-level="${actual}">${levels[actual]}</span>`;
  return `<div class="permission-row">
    <div class="permission-subject">${model.renderIcon(id)}<span>${esc(titleFor(workspace))}<small>${esc(source)}</small></span></div>
    ${canInspect ? `<button type="button" data-permission-inspect="${esc(id)}" aria-expanded="${expanded}" aria-label="${esc(titleFor(workspace))} · ${levels[actual]} · Show staff">${effectiveLabel}<span aria-hidden="true">›</span></button>` : effectiveLabel}
    ${input}
  </div>${detail ? `<ul class="permission-breakdown">${detail}</ul>` : ""}`;
}

function rows(model) {
  const targets = model.audience();
  if (!targets.length) return "";
  const config = model.preview();
  const get = id => model.workspaces.find(w => w.id === id);
  const main = adjustableWorkspaces.map(get).filter(Boolean);
  const fixed = platformSidebarPrimaryOrder.filter(id => !adjustableWorkspaces.includes(id)).map(get).filter(Boolean);
  const extra = platformSidebarMoreOrder.map(get).filter(Boolean);
  const section = (items, title) => items.length ? `<div class="permission-columns">
      <strong>${title}</strong><span>Access</span><span>Setting</span></div>
    ${items.map(item => controls(model, item, config, targets)).join("")}` : "";
  return `${section(main, "Workspace")}
    <p class="permission-note">These settings control Staff workspaces. Team membership, private data and FS Player library rules still apply.</p>
    ${section(fixed, "Protected workspaces")}
    ${extra.length ? `<div class="permission-owner">${lock}<span><strong>Owner only · More</strong><small>${extra.map(w => esc(titleFor(w))).join(" · ")}</small></span></div>` : ""}`;
}

function review(model) {
  const changes = model.draft.changes;
  const error = model.validate();
  const list = Array.from(changes, ([key, change]) => {
    const title = model.workspaces.find(w => w.id === change.workspace)?.title || change.workspace;
    const recipient = change.recipient;
    return `<li><span>${esc(recipient.name)}${recipient.id && recipient.email ? " · " + esc(recipient.email) : ""} · ${esc(title)}</span>
      <span>${levels[change.original]} → ${levels[change.level]}</span>
      <button type="button" data-permission-undo="${esc(key)}" aria-label="Undo ${esc(title)} for ${esc(recipient.name)}">Undo</button></li>`;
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
  return audiencePicker(model) + rows(model) + review(model);
}

function mount(form, model) {
  if (!form) return;
  mounted.set(form, model);
  const { draft } = model;
  function repaint(target) {
    const focusKey = target && [...target.attributes].find(attr => attr.name.startsWith("data-permission-"));
    const scroll = form.querySelector(".permission-members")?.scrollTop;
    form.innerHTML = contents(model);
    const members = form.querySelector(".permission-members");
    if (members && scroll && focusKey?.name === "data-permission-member") members.scrollTop = scroll;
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
    } else if (button.dataset.permissionPerson) {
      draft.selected.person = button.dataset.permissionPerson;
      draft.mode = "person";
      draft.expanded = "";
    } else if (button.hasAttribute("data-permission-review")) draft.review = !draft.review;
    else if (button.dataset.permissionUndo) draft.changes.delete(button.dataset.permissionUndo);
    else if (button.hasAttribute("data-permission-discard")) draft.changes.clear();
    else return;
    if (!draft.changes.size) draft.review = false;
    repaint(button);
    if (button.dataset.permissionPerson) form.querySelector("[data-permission-audience]").scrollIntoView({ block: "nearest" });
  });
  form.addEventListener("change", ({ target }) => {
    if (target.hasAttribute("data-permission-audience")) draft.selected[draft.mode] = target.value;
    else if (target.dataset.permissionMember) model.toggleMember(target.dataset.permissionMember, target.checked);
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
