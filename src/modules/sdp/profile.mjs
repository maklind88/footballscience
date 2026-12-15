import { experimentList } from "./experiments.mjs";
import { journey } from "./journey.mjs";
import { areaFields, owners, profileFields } from "./library.mjs";
import { avatar, button, displayDate, e, empty, facts, header, lines } from "./ui.mjs";

function focusPanel(row, slot, today) {
  const { areas, staff } = row;
  const focus = areas.find(a => a.slot === slot);
  if (!focus && slot === "secondary" && !areas.length) return "";
  if (!focus && areas.length) return `<div class="sd-line sd-spare"><small>${slot === "primary" ? "Primary" : "Secondary"} focus · Optional</small>
    ${button("area", "Add focus", slot, "quiet", staff.id)}</div>`;
  const label = slot === "primary" ? "Primary Focus" : "Secondary Focus";
  return `<section class="sd-panel">${header(label, button("area", focus ? "Edit focus" : "Add focus", focus?.id || slot, "", staff.id))}
    ${focus ? `<h2>${e(focus.name)}</h2><p><span class="sd-tag">${e(focus.status)}</span>
      ${focus.strength ? " Build on a strength" : ""}</p>
      <small>${displayDate(focus.startDate)} · Review ${displayDate(focus.reviewDate)}</small>
      ${focus.desired ? `<p>${preview(focus.desired)}</p>` : ""}
      ${experimentList(row, focus, today)}
      <details><summary>Plan & evidence</summary>${facts(areaFields, focus) || empty("No details recorded yet.")}
        <div class="sd-tools">${focus.competencyId ? button("competency", "Question guide", focus.competencyId, "quiet") : ""}
        ${button("archive", "Complete & archive", focus.id, "quiet", staff.id)}</div></details>`
      : empty("Identify one skill or strength to develop.")}</section>`;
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
  const promises = open.filter(c => mine.has(c.id));
  const first = areas[0];
  const summary = (title, text, placeholder) => `<div>
    <dt>${title}</dt><dd>${text ? preview(text) : `<small>${placeholder}</small>`}</dd></div>`;
  const commitment = item => `<button class="sd-step" type="button" data-action="followUp" data-ref="${e(item.id)}">
    ${preview(item.action)}<small>${owners[item.owner]} · ${row.attention.some(i => i.ref === item.id && i.overdue) ? "Overdue" : "Due"} ${displayDate(item.dueDate)} ›</small></button>`;
  const next = step ? commitment(step) : first?.actions ? preview(first.actions) :
    `<small>${first ? "Agree on a next step." : "Choose a focus together."}</small>`;
  return `<dl class="sd-portrait">
    ${summary("Ambition", profile.ambitions, "Discuss their ambition.")}
    ${summary("Super Strength", profile.strengths || areas.filter(a => a.strength).map(a => a.name).join(" · "), "Identify a strength.")}
    ${summary("Current Focus", areas.map(a => a.name).join(" · "), "No active focus.")}
    <div><dt>Next Step</dt><dd>${next}</dd></div>
    <div><dt>My Responsibility</dt><dd>${promises.length ? commitment(promises[0]) : "<small>No open commitments.</small>"}
      ${promises.length > 1 ? `<small>+ ${promises.length - 1} more below</small>` : ""}</dd></div>
  </dl>`;
}

function planSections(model, row) {
  const { plan, staff, open, scheduled, suggestion } = row;
  const next = scheduled[0] || suggestion;
  const upcoming = next.date > model.today;
  const template = model.library.templates.find(t => t.id === next.templateId);
  const archived = plan.areas.filter(a => a.archivedAt);
  const privateNotes = (model.privateNotes[staff.id]?.notes || []).filter(n => n.kind !== "leadershipFocus");
  return `${snapshot(row)}<div class="sd-panel sd-next">
    <div><small>${scheduled.length ? "Next meeting" : "Suggested conversation"}</small>
      <strong>${e(template.name)} · ${scheduled.length || row.last ? displayDate(next.date) : "Not scheduled"} ${e(next.time)}</strong></div>
    <div class="sd-tools">${button("meeting", scheduled.length ? "Open meeting" : "Schedule meeting", next.id, "", staff.id)}
      ${button("prepare", "Prepare Conversation", next.id, upcoming ? "primary" : "", staff.id)}
      ${button("conversation", "Conversation Mode", next.id || "new", upcoming ? "" : "primary", staff.id)}</div></div>
    <div class="${row.areas.length === 2 ? "sd-grid" : "sd-solo"}">${focusPanel(row, "primary", model.today)}${focusPanel(row, "secondary", model.today)}</div>
    ${open.length ? `<section class="sd-panel">${header("Open commitments", button("commitment", "Add commitment", "", "", staff.id))}
      ${open.map(item => `<button type="button" class="sd-row" data-action="followUp" data-person="${e(staff.id)}" data-ref="${e(item.id)}">
        <span><strong>${e(item.action)}</strong><small>${owners[item.owner]} · ${e(plan.areas.find(a => a.id === item.areaId)?.name || "General")}</small></span>
        <small class="${item.dueDate < model.today ? "late" : ""}">Due ${displayDate(item.dueDate)} ›</small></button>`).join("")}</section>` : ""}
    ${journey(model, row, model.filters)}
    <details class="sd-panel"><summary>Professional Profile & settings</summary>
      <div class="sd-tools">${button("profile", "Edit profile", "", "", staff.id)}
        ${model.admin ? button("assign", "Assign manager", "", "", staff.id) : ""}
        ${button("meeting", "New meeting", "new", "", staff.id)}</div>
      <div class="sd-grid">${facts(profileFields, plan.profile) || empty("Start with ambitions, strengths and the support this person needs.")}</div>
      <p class="sd-hint">Formal records are visible to the assigned manager and team administrators. The staff member sees only the feedback you share.</p>
      ${facts({ sharedFeedback: "Shared feedback" }, plan)}
      ${button("share", "Manage shared feedback", "", "quiet", staff.id)}</details>
    ${privateNotes.length ? `<details class="sd-panel"><summary>Private leadership notes · Only you (${privateNotes.length})</summary>
      ${[...privateNotes].reverse().map(n => `<details><summary>${displayDate(n.createdAt)} · ${e(n.kind)}</summary>${n.questions ? lines(n.questions) : ""}<p>${e(n.body)}</p></details>`).join("")
        }</details>` : ""}
    ${archived.length ? `<details class="sd-panel"><summary>Completed areas (${archived.length})</summary>
      ${archived.map(a => `<details><summary>${e(a.name)} · ${displayDate(a.archivedAt)}</summary>
        <small>${e(a.status)} · Started ${displayDate(a.startDate)}</small>${facts(areaFields, a)}</details>`).join("")}</details>` : ""}`;
}

export function profileView(model, row, filters) {
  const { staff, role, department, plan } = row;
  return `<div class="sd-stack">
    <div class="sd-tools">${button("page", "‹ Staff", "staff", "quiet")}</div>
    <div class="sd-line sd-identity"><div class="sd-person">${avatar(staff)}<div><h2>${e(staff.name)}</h2>
    <small>${e([role, department].filter(Boolean).join(" · "))} · Manager ${e(staff.managerName || "unassigned")}</small></div></div>
    <div class="sd-tools">${staff.canManage && !row.open.length ? button("commitment", "Add commitment", "", "quiet", staff.id) : ""}</div></div>
    ${staff.canManage ? planSections({ ...model, filters }, row) : `<section class="sd-panel">${header("My shared feedback")}
      <p>${e(plan.sharedFeedback || "No feedback has been shared yet.")}</p></section>`}</div>`;
}
