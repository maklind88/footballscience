import { overview } from "./overview.mjs";
import { e, avatar, button, displayDate, empty, filter, header, matches, search, unique } from "./ui.mjs";
import { profileView } from "./profile.mjs";

const tabs = { overview: "Overview", staff: "Staff", meetings: "Development Meetings", library: "Competency Library" };
export function renderPage(model, state) {
  const { page, person, filters } = state;
  const selected = model.rows.find(r => r.staff.id === person);
  const content = selected ? profileView(model, selected, filters)
    : ({ overview, staff: directory, meetings, library })[page](model, filters);
  return `<header class="sd-header">
      <div><span class="sd-eyebrow">SDP</span><h1>Staff Development</h1></div>
      <div class="sd-tools">${model.managed.length ? button("observation", "Add observation", "", selected ? "" : "primary") : ""}
        ${button("refresh", "Refresh", "", page === "overview" ? "quiet" : "")}</div></header>
    <nav aria-label="Staff Development">${Object.entries(tabs).map(([id, label]) =>
      `<button type="button" data-action="page" data-ref="${id}" ${page === id ? 'aria-current="page"' : ""}>${label}</button>`
    ).join("")}</nav>
    <div class="sd-message" role="status" aria-live="polite"></div>
    <section class="sd-content" tabindex="-1">${content}</section>`;
}

function directory({ rows, today }, f) {
  const visible = rows.filter(({ staff, department, role, attention }) =>
    matches(f, staff.name, department, role, staff.managerName) && (!f.department || f.department === department) &&
    (!f.manager || staff.managerId === f.manager) && (!f.follow || attention.some(i => f.follow === "overdue" ?
      i.date && i.date < today : i.kind === f.follow)));
  return `<div class="sd-tools sd-filters">${search("Find staff", f)}
    ${filter("department", "Department", unique(rows.map(r => r.department)).sort(), f)}
    ${filter("manager", "Manager", [...new Map(rows.filter(r => r.staff.managerId)
      .map(r => [r.staff.managerId, r.staff.managerName]))], f)}
    ${filter("follow", "Follow-up", [["overdue", "Overdue"], ["plan", "No plan"], ["meeting", "Meeting needed"],
      ["review", "Review due soon"], ["retention", "Observe again"], ["experiment", "Experiment review"], ["commitment", "Open commitment"]], f)}</div>
    <section class="sd-panel sd-directory">
    <div class="sd-columns sd-labels"><span>Staff member</span><span>Department / Manager</span>
      <span>Primary focus</span><span>Secondary focus</span><span>Last meeting</span><span>Next meeting</span></div>
    ${visible.map(({ staff, department, role, areas, last, scheduled }) =>
      `<button type="button" class="sd-columns" data-action="person" data-ref="${e(staff.id)}">
      <span class="sd-person">${avatar(staff)}<span><strong>${e(staff.name)}</strong><small>${e(role)}</small></span></span>
      <span data-label="Department / Manager">${e(department || "—")}<small>${e(staff.managerName || "Unassigned")}</small></span>
      ${staff.canManage ? ["primary", "secondary"].map(slot =>
        `<span data-label="${slot} focus">${e(areas.find(a => a.slot === slot)?.name || "—")}</span>`).join("") +
        `<span data-label="Last meeting">${displayDate(last?.date)}</span><span data-label="Next meeting">${displayDate(scheduled[0]?.date)}</span>`
        : "<span>Shared feedback only</span>"}</button>`).join("") || empty("No staff match these filters.")}</section>`;
}

function meetingRow(model, staff, meeting) {
  const type = model.library.templates.find(t => t.id === meeting.templateId);
  return `<button type="button" class="sd-row" data-action="meeting" data-person="${e(staff.id)}" data-ref="${e(meeting.id)}">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong><span>${e(type.name)} · ${meeting.duration} min</span></span>
    <small class="${meeting.date < model.today && meeting.status === "scheduled" ? "late" : ""}">${displayDate(meeting.date)}<br>
    ${e(meeting.time)} · ${e(meeting.status)}</small></button>`;
}

function meetings(model, f) {
  const entries = model.managed.flatMap(r => r.plan.meetings.map(m => ({ ...m, staff: r.staff })))
    .filter(m => matches(f, m.staff.name) && (!f.type || f.type === m.templateId) && (!f.status || f.status === m.status));
  const group = (scheduled) => entries.filter(m => (m.status === "scheduled") === scheduled)
    .sort((a, b) => (scheduled ? 1 : -1) * (a.date + a.time).localeCompare(b.date + b.time))
    .map(m => meetingRow(model, m.staff, m)).join("");
  return `<div class="sd-tools sd-filters">${search("Find staff", f)}
    ${filter("type", "Meeting type", model.library.templates.map(t => [t.id, t.name]), f)}
    ${filter("status", "Status", ["scheduled", "completed", "cancelled"], f)}
    ${model.managed.length ? button("meeting", "Schedule meeting", "", "primary") : ""}</div>
    <div class="sd-split"><div class="sd-stack"><section class="sd-panel">${header("Scheduled")}
      ${group(true) || empty("No scheduled meetings match.")}</section>
      <section class="sd-panel">${header("Past conversations")}${group(false) || empty("No past conversations match.")}</section></div>
    <section class="sd-panel">${header("Meeting templates")}${model.library.templates.map(t =>
      `<button type="button" class="sd-row" data-action="template" data-ref="${e(t.id)}"><span>
      <strong>${e(t.name)}</strong><small>${e(t.frequency)} · ${t.duration} min</small></span><small>›</small></button>`).join("")}
    <p class="sd-hint">A quarterly review replaces the monthly check-in for that month.</p></section></div>`;
}

function library({ library, admin }, f) {
  const entries = library.competencies.filter(c => matches(f, c.name, c.definition, ...c.departments) &&
    (!f.category || f.category === c.category) && (!f.department || c.category === "Core" || c.departments.includes(f.department)));
  return `<div class="sd-tools sd-filters">${search("Find a competency", f)}
    ${filter("category", "Category", ["Core", "Professional"], f)}${filter("department", "Department", library.departments, f)}
    ${admin ? button("taxonomy", "Departments & roles") + button("competencyEdit", "New competency", "", "primary") : ""}</div>
    <section class="sd-panel">${["Core", "Professional"].map(category => {
      const list = entries.filter(c => c.category === category);
      if (!list.length) return "";
      return header(category + " Competencies") + list.map(c =>
        `<button type="button" class="sd-row" data-action="competency" data-ref="${e(c.id)}">
          <span><strong>${e(c.name)}</strong><span>${e(c.definition)}</span></span>
          <small>${e(c.departments.join(" · ") || "All departments")} ›</small></button>`).join("");
    }).join("") || empty("No competencies match your search.")}</section>`;
}
