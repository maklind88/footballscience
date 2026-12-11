export const e = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function displayDate(value) {
  return value ? new Date(value.slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  }) : "—";
}
export function button(action, label, ref = "", style = "", person = "") {
  return `<button type="button" data-action="${e(action)}" data-ref="${e(ref)}" data-person="${e(person)}" class="${e(style)}">${e(label)}</button>`;
}
export function avatar(staff) {
  const initials = staff.name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join("");
  const image = /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(staff.avatarUrl) ?
    `<img src="${e(staff.avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "";
  return `<span class="sd-avatar" aria-hidden="true">${e(initials)}${image}</span>`;
}
export const empty = label => `<p class="sd-empty">${e(label)}</p>`;
export const unique = array => [...new Set(array.filter(Boolean))];
export const lines = values => `<ul>${values.map(value => `<li>${e(value)}</li>`).join("")}</ul>`;
export const grid = content => `<div class="sd-grid">${content}</div>`;
export const stack = content => `<div class="sd-stack">${content}</div>`;
export const header = (label, actions = "") =>
  `<div class="sd-line"><h3>${e(label)}</h3><div class="sd-tools">${actions}</div></div>`;
export function options(values, value) {
  return values.map(item => {
    const [id, name] = Array.isArray(item) ? item : [item, item];
    return `<option value="${e(id)}" ${value === id ? "selected" : ""}>${e(name)}</option>`;
  }).join("");
}
export const select = (name, label, values, value = "", attrs = "") =>
  `<label>${e(label)}<select name="${e(name)}" ${attrs}>${options(values, value)}</select></label>`;
export const field = (name, label, value = "", type = "text", attrs = "") =>
  `<label>${e(label)}<input type="${type}" name="${e(name)}" value="${e(value)}" ${attrs}></label>`;
export const area = (name, label, value = "", attrs = 'maxlength="4000"') =>
  `<label>${e(label)}<textarea name="${e(name)}" rows="3" ${attrs}>${e(value)}</textarea></label>`;
export const check = (name, label, selected) =>
  `<label class="sd-check"><input type="checkbox" name="${e(name)}" ${selected ? "checked" : ""}>${e(label)}</label>`;
export const notes = (labels, item) => Object.entries(labels).map(([k, label]) => area(k, label, item[k])).join("");
export function facts(labels, item) {
  return Object.entries(labels).filter(([key]) => item[key]).map(([key, label]) =>
    `<div class="sd-fact"><small>${e(label)}</small><p>${e(item[key])}</p></div>`).join("");
}
export function focusSelect(plan, value = "", name = "areaId") {
  return select(name, "Development area", [["", "General"], ...plan.areas.filter(a => !a.archivedAt || a.id === value)
    .map(a => [a.id, a.name])], value);
}
export const filter = (key, label, entries, filters) => select(key, label, [["", "All"], ...entries], filters[key], "data-filter");
export const search = (label, filters) => field("search", label, filters.search, "search", 'data-filter placeholder="Search…"');
export const matches = (filters, ...values) => !filters.search ||
  values.join(" ").toLowerCase().includes(filters.search.trim().toLowerCase());
