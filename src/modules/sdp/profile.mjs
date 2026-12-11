import { isDateInHomeSeason } from "../home/home-season-dates.mjs";
import { areaFields, owners, profileFields } from "./library.mjs";
import { avatar, button, displayDate, e, empty, facts, filter, header, unique } from "./ui.mjs";

function journey(model, row, f) {
  const { plan, staff } = row;
  const years = unique(plan.history.map(i => i.date.slice(0, 4))).sort().reverse();
  const seasons = model.seasons || [];
  const season = seasons.find(s => s.id === f.season);
  const events = plan.history.filter(item =>
    (!f.season || (season ? isDateInHomeSeason(item.date, season) : item.date.startsWith(f.season))) &&
    (!f.focus || item.areaId === f.focus) && (!f.event || item.type === f.event))
    .reverse().sort((a, b) => b.date.localeCompare(a.date));
  return `<section class="sd-panel">${header("Development Journey")}
    <div class="sd-tools sd-filters">
      ${filter("season", "Season", [...seasons.map(s => [s.id, s.label]), ...years.map(y => [y, "Calendar year " + y])], f)}
      ${filter("focus", "Development area", plan.areas.map(a => [a.id, a.name + (a.archivedAt ? " · Archived" : "")]), f)}
      ${filter("event", "Event", unique(plan.history.map(i => i.type)).sort(), f)}
    </div>
    <ol class="sd-timeline">${events.map(item => {
      const observation = plan.observations.find(o => o.id === item.reference);
      const focus = plan.areas.find(a => a.id === item.areaId);
      const actor = model.staff.find(s => s.id === item.actorId);
      return `<li><small>${displayDate(item.date)} · ${e(item.type)}${focus ? " · " + e(focus.name) : ""}${actor ? " · " + e(actor.name) : ""}</small>
        <strong>${e(item.title)}</strong><p>${e(item.details)}</p>
        ${observation?.question && item.type === "Observation" ? "<p>Follow up · " + e(observation.question) + "</p>" : ""}
        ${observation?.attachment ? button("download", observation.attachment.name, observation.attachment.id, "quiet", staff.id) : ""}
        ${item.type === "Meeting" && item.reference ? button("meeting", "View meeting", item.reference, "quiet", staff.id) : ""}
      </li>`;
    }).join("")}</ol>${events.length ? "" : empty("Your development history will appear here.")}</section>`;
}

function focusPanel({ areas, staff }, slot) {
  const focus = areas.find(a => a.slot === slot);
  const label = slot === "primary" ? "Primary Focus" : "Secondary Focus";
  return `<section class="sd-panel">${header(label, button("area", focus ? "Edit focus" : "Add focus", focus?.id || slot, "", staff.id))}
    ${focus ? `<h2>${e(focus.name)}</h2><p><span class="sd-tag">${e(focus.status)}</span>
      ${focus.strength ? " Build on a strength" : ""}</p>
      <small>${displayDate(focus.startDate)} · Review ${displayDate(focus.reviewDate)}</small>
      ${facts(areaFields, focus)}
      <div class="sd-tools">${focus.competencyId ? button("competency", "Question guide", focus.competencyId, "quiet") : ""}
        ${button("archive", "Complete & archive", focus.id, "quiet", staff.id)}</div>`
      : empty("Identify one skill or strength to develop.")}</section>`;
}

function planSections(model, row) {
  const { plan, staff, open, scheduled, suggestion } = row;
  const next = scheduled[0] || suggestion;
  const template = model.library.templates.find(t => t.id === next.templateId);
  const archived = plan.areas.filter(a => a.archivedAt);
  const privateNotes = model.privateNotes[staff.id]?.notes || [];
  return `<div class="sd-panel sd-next">
    <div><small>${scheduled.length ? "Next meeting" : "Suggested conversation"}</small>
      <strong>${e(template.name)} · ${displayDate(next.date)} ${e(next.time)}</strong></div>
    <div class="sd-tools">${button("meeting", scheduled.length ? "Open meeting" : "Schedule meeting", next.id, "", staff.id)}
      ${button("prepare", "Prepare Conversation", next.id, "primary", staff.id)}</div></div>
    <div class="sd-grid">${focusPanel(row, "primary")}${focusPanel(row, "secondary")}</div>
    <section class="sd-panel">${header("Open commitments", button("commitment", "Add commitment", "", "", staff.id))}
      ${open.map(item => `<button type="button" class="sd-row" data-action="followUp" data-person="${e(staff.id)}" data-ref="${e(item.id)}">
        <span><strong>${e(item.action)}</strong><small>${owners[item.owner]} · ${e(plan.areas.find(a => a.id === item.areaId)?.name || "General")}</small></span>
        <small class="${item.dueDate < model.today ? "late" : ""}">Due ${displayDate(item.dueDate)} ›</small></button>`).join("") || empty("No open commitments.")}</section>
    <section class="sd-panel">${header("Professional Profile", button("profile", "Edit profile", "", "", staff.id))}
      <div class="sd-grid">${facts(profileFields, plan.profile) || empty("Start with ambitions, strengths and the support this person needs.")}</div>
      <p class="sd-hint">Formal records are visible to the assigned manager and team administrators. The staff member sees only the feedback you share.</p>
      ${facts({ sharedFeedback: "Shared feedback" }, plan)}
      ${button("share", "Manage shared feedback", "", "quiet", staff.id)}</section>
    <details class="sd-panel"><summary>Private leadership notes · Only you (${privateNotes.length})</summary>
      ${[...privateNotes].reverse().map(n => `<details><summary>${displayDate(n.createdAt)} · ${e(n.kind)}</summary><p>${e(n.body)}</p></details>`).join("")
        || empty("Saved conversation drafts and leadership reflections stay here.")}</details>
    ${archived.length ? `<details class="sd-panel"><summary>Completed areas (${archived.length})</summary>
      ${archived.map(a => `<details><summary>${e(a.name)} · ${displayDate(a.archivedAt)}</summary>
        <small>${e(a.status)} · Started ${displayDate(a.startDate)}</small>${facts(areaFields, a)}</details>`).join("")}</details>` : ""}
    ${journey(model, row, model.filters)}`;
}

export function profileView(model, row, filters) {
  const { staff, role, department, plan } = row;
  return `<div class="sd-stack">
    <div class="sd-tools">${button("page", "‹ Staff", "staff", "quiet")}</div>
    <div class="sd-line"><div class="sd-person">${avatar(staff)}<div><h2>${e(staff.name)}</h2>
    <small>${e([role, department].filter(Boolean).join(" · "))} · Manager ${e(staff.managerName || "unassigned")}</small></div></div>
    <div class="sd-tools">${model.admin ? button("assign", "Assign manager", "", "", staff.id) : ""}
      ${staff.canManage ? button("meeting", "New meeting", "new", "", staff.id) : ""}</div></div>
    ${staff.canManage ? planSections({ ...model, filters }, row) : `<section class="sd-panel">${header("My shared feedback")}
      <p>${e(plan.sharedFeedback || "No feedback has been shared yet.")}</p></section>`}</div>`;
}
