import { experimentList } from "./experiments.mjs";
import { journey } from "./journey.mjs";
import { areaFields, owners, profileFields } from "./library.mjs";
import { avatar, button, displayDate, e, empty, facts, header, lines } from "./ui.mjs";

function focusPanel(row, slot, today) {
  const { areas, staff } = row;
  const focus = areas.find(a => a.slot === slot);
  const label = slot === "primary" ? "Primary focus" : "Secondary focus";
  if (!focus) return `<div class="sd-line sd-spare"><small>${label} · Optional</small>
    ${button("area", "Add focus", slot, "quiet", staff.id)}</div>`;
  return `<section class="sd-focus">${header(focus.name, button("area", "Edit focus", focus.id, "quiet", staff.id))}
    <p><span class="sd-tag">${e(focus.status)}</span> ${label}${focus.strength ? " · Strength" : ""}</p>
    <small>${displayDate(focus.startDate)} · Review ${displayDate(focus.reviewDate)}</small>
    ${focus.desired ? `<p>${preview(focus.desired)}</p>` : ""}
    ${experimentList(row, focus, today)}
    <details><summary>Plan & evidence</summary>${facts(areaFields, focus) || empty("No details recorded yet.")}
      <div class="sd-tools">${focus.competencyId ? button("competency", "Question guide", focus.competencyId, "quiet") : ""}
      ${button("archive", "Complete & archive", focus.id, "quiet", staff.id)}</div></details></section>`;
}

// Full values stay available in the plan, profile and commitment editor.
function preview(value) {
  const text = value.trim().replace(/\s+/g, " ");
  return e(text.length > 120 ? text.slice(0, 119).trimEnd() + "…" : text);
}

function snapshot(row) {
  const { profile } = row.plan;
  const areas = [...row.areas].sort((a, b) => a.slot.localeCompare(b.slot));
  const open = [...row.open].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const step = open.find(c => c.owner !== "manager");
  const mine = new Set(row.attention.filter(i => i.mine).map(i => i.ref));
  const promise = open.find(c => mine.has(c.id));
  const first = areas[0];
  const summary = (title, text, placeholder) => `<div>
    <dt>${title}</dt><dd>${text ? preview(text) : `<small>${placeholder}</small>`}</dd></div>`;
  const commitment = item => {
    const owner = item.owner === "shared" ? owners.shared : mine.has(item.id) ? "My Responsibility" : owners[item.owner];
    const late = row.attention.some(i => i.ref === item.id && i.overdue);
    return `<button class="sd-step" type="button" data-action="followUp" data-ref="${e(item.id)}">
      <small>${owner} · ${late ? "Overdue" : "Due"} ${displayDate(item.dueDate)}</small>${preview(item.action)}</button>`;
  };
  const actions = [...new Set([step, promise].filter(Boolean))].map(commitment).join("");
  const fallback = first?.actions ? preview(first.actions) : "<small>Agree on a next step.</small>";
  const focus = areas.length ? preview(areas.map(a => a.name).join(" · ")) :
    button("area", "Add focus", "primary", "quiet", row.staff.id);
  return `<dl class="sd-portrait">
    ${summary("Ambition", profile.ambitions, "Discuss their ambition.")}
    ${summary("Super Strength", profile.strengths || areas.filter(a => a.strength).map(a => a.name).join(" · "), "Identify a strength.")}
    <div><dt>Current Focus</dt><dd>${focus}</dd></div>
    <div><dt>Next Step</dt><dd>${actions || fallback}</dd></div>
  </dl>`;
}

function nextAction(model, row) {
  const { scheduled, staff, suggestion } = row;
  const today = scheduled.find(m => m.date === model.today);
  const overdue = row.attention.filter(i => i.overdue).sort((a, b) => a.date.localeCompare(b.date))[0];
  const next = today || scheduled[0] || suggestion;
  const template = model.library.templates.find(t => t.id === next.templateId);
  const start = ["conversation", "Start conversation", today?.id || "new"];
  const prepare = ["prepare", "Prepare conversation", next.id];
  const booking = ["meeting", next.id ? "Open meeting" : "Schedule meeting", next.id];
  const follow = overdue && [overdue.action, "Follow up", overdue.ref];
  const primary = today ? start : follow || (next.id ? prepare : start);
  const label = primary === follow ? "Overdue · " + displayDate(overdue.date)
    : today ? "Today · " + today.time : next.id ? displayDate(next.date) + " · " + next.time
      : row.last ? "Suggested · " + displayDate(next.date) : "First conversation";
  const options = [start, prepare, booking].filter(item =>
    item !== primary && !(item[0] === primary[0] && item[2] === primary[2]));
  if (next.id) options.push(["meeting", "Schedule another meeting", "new"]);
  options.push(["commitment", "Add commitment", ""]);
  const render = ([action, name, ref], style = "") => button(action, name, ref, style, staff.id);
  return `<div class="sd-panel sd-next">
    <div><small>${e(label)}</small><strong>${preview(primary === follow ? overdue.label : template.name)}</strong></div>
    <div class="sd-tools">${render(primary, "primary")}
      <details class="sd-options"><summary aria-label="More options" title="More options">•••</summary>
        <div>${options.map(item => render(item)).join("")}</div>
      </details>
    </div></div>`;
}

function planSections(model, row) {
  const { plan, staff, open } = row;
  const archived = plan.areas.filter(a => a.archivedAt);
  const privateNotes = (model.privateNotes[staff.id]?.notes || []).filter(n => n.kind !== "leadershipFocus");
  return `${nextAction(model, row)}${snapshot(row)}
    <section class="sd-panel sd-profile-details" data-profile="${e(staff.id)}">
    ${row.areas.length ? `<details data-section="focus"><summary>Focus & experiments</summary>
      <div class="${row.areas.length === 2 ? "sd-grid" : "sd-solo"}">
        ${focusPanel(row, "primary", model.today)}${focusPanel(row, "secondary", model.today)}
      </div></details>` : ""}
    ${open.length ? `<details data-section="commitments"><summary>Open commitments · ${open.length}</summary>
      ${open.map(item => `<button type="button" class="sd-row" data-action="followUp" data-person="${e(staff.id)}" data-ref="${e(item.id)}">
        <span><strong>${e(item.action)}</strong><small>${owners[item.owner]} · ${e(plan.areas.find(a => a.id === item.areaId)?.name || "General")}</small></span>
        <small class="${item.dueDate < model.today ? "late" : ""}">Due ${displayDate(item.dueDate)} ›</small></button>`).join("")}</details>` : ""}
    ${journey(model, row, model.filters)}
    <details><summary>Professional Profile & settings</summary>
      <div class="sd-tools">${button("profile", "Edit profile", "", "", staff.id)}
        ${model.admin ? button("assign", "Assign manager", "", "", staff.id) : ""}</div>
      <div class="sd-grid">${facts(profileFields, plan.profile) || empty("Start with ambitions, strengths and the support this person needs.")}</div>
      <p class="sd-hint">Formal records are visible to the assigned manager and team administrators. The staff member sees only the feedback you share.</p>
      ${facts({ sharedFeedback: "Shared feedback" }, plan)}
      ${button("share", "Manage shared feedback", "", "quiet", staff.id)}</details>
    ${privateNotes.length ? `<details><summary>Private leadership notes · Only you (${privateNotes.length})</summary>
      ${[...privateNotes].reverse().map(n => `<details><summary>${displayDate(n.createdAt)} · ${e(n.kind)}</summary>${n.questions ? lines(n.questions) : ""}<p>${e(n.body)}</p></details>`).join("")
        }</details>` : ""}
    ${archived.length ? `<details><summary>Completed areas (${archived.length})</summary>
      ${archived.map(a => `<details><summary>${e(a.name)} · ${displayDate(a.archivedAt)}</summary>
        <small>${e(a.status)} · Started ${displayDate(a.startDate)}</small>${facts(areaFields, a)}</details>`).join("")}</details>` : ""}</section>`;
}

export function profileView(model, row, filters) {
  const { staff, role, department, plan } = row;
  return `<div class="sd-stack">
    <div class="sd-tools">${button("page", "‹ Staff", "staff", "quiet")}</div>
    <div class="sd-line sd-identity"><div class="sd-person">${avatar(staff)}<div><h2>${e(staff.name)}</h2>
    <small>${e([role, department, "Manager " + (staff.managerName || "unassigned")].filter(Boolean).join(" · "))}</small></div></div></div>
    ${staff.canManage ? planSections({ ...model, filters }, row) : `<section class="sd-panel">${header("My shared feedback")}
      <p>${e(plan.sharedFeedback || "No feedback has been shared yet.")}</p></section>`}</div>`;
}

export function bindProfileOptions(root, signal) {
  function dismissOptions(event) {
    const menu = root.querySelector(".sd-options[open]");
    if (!menu || (event.type === "keydown" && event.key !== "Escape")) return;
    if (event.type === "click" && menu.contains(event.target) && !event.target.closest("button")) return;
    menu.open = false;
    if (menu.contains(event.target)) menu.querySelector("summary").focus({ preventScroll: true });
  }
  root.ownerDocument.addEventListener("click", dismissOptions, { signal, capture: true });
  root.addEventListener("keydown", dismissOptions, { signal });
}
