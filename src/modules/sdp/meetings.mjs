import { icon, personSearch } from "./day-identity.mjs";
import { listResults, listSearch, panelToggle } from "./list-tools.mjs";
import { conversationRoster } from "./roster.mjs";
import { avatar, displayDate, e, empty, filter, matches } from "./ui.mjs";

function actions(first = false) {
  return `<div class="sd-meeting-actions">
    <button type="button" data-action="pickConversation" class="${first ? "primary" : ""}">${icon("talk")}Start now</button>
    <button type="button" data-action="meeting" class="${first ? "" : "primary"}">${icon("calendar")}Schedule meeting</button>
  </div>`;
}

function picker(model, f) {
  return `<div class="sd-directory-tools sd-meeting-picker">
    <button type="button" class="quiet" data-action="pickConversation">${icon("next")}Back to conversations</button>
    ${personSearch(f, "Find by name or role…", "picker")}
  </div>
  ${conversationRoster(model, { search: f.picker }, false)}`;
}

function templateButton(f) {
  return `<button type="button" class="sd-template-toggle" aria-label="Meeting templates" title="Meeting templates" ${panelToggle(f, "templates")}>
    ${icon("book")}Meeting templates${icon("down")}
  </button>`;
}

function templateList(templates, f) {
  return `<div id="sd-templates" ${f.panel === "templates" ? "" : "hidden"}>
    <div class="sd-template-list">${templates.map(t =>
      `<button type="button" data-action="template" data-ref="${e(t.id)}">
        <span><strong>${e(t.name)}</strong><small>${e(t.frequency)} · ${e(t.duration)} min</small></span>${icon("next")}
      </button>`).join("")}</div>
    <p class="sd-hint">A quarterly review replaces the monthly check-in for that month.</p>
  </div>`;
}

function firstConversation(model, f, paused) {
  const available = model.managed.length && !paused;
  return `${available ? `<div class="sd-meeting-intro">
      <h2>Your first conversation</h2>
      <p>Keep your notes, agreements and next steps together.</p>
      ${actions(true)}
    </div>` : paused ? "" : empty("No staff available for conversations.")}
    <div class="sd-meeting-library">${templateButton(f)}${templateList(model.library.templates, f)}</div>`;
}

function toolbar(templates, f, count, total, paused) {
  const active = [f.type, f.status].filter(Boolean).length;
  return `<div class="sd-directory-tools">
    ${listSearch(f, active, "Name or type…")}
    ${templateButton(f)}
    ${paused ? "" : actions()}
    <div id="sd-filters" class="sd-directory-options" ${f.panel === "filters" ? "" : "hidden"}>
      ${filter("type", "Meeting type", templates.map(t => [t.id, t.name]), f)}
      ${filter("status", "Status", [["scheduled", "Scheduled"], ["completed", "Completed"], ["cancelled", "Cancelled"]], f)}
    </div>
    ${listResults(f, active, count, total, "conversations")}
  </div>
  ${templateList(templates, f)}`;
}

function meetingRow({ admin, today }, { staff, meeting, type }, paused) {
  const { id, date, time, duration, status } = meeting;
  const scheduled = status === "scheduled";
  const start = scheduled && date === today && !paused;
  const canDelete = !paused && admin && staff.canManage && ["completed", "cancelled"].includes(status);
  const target = `data-person="${e(staff.id)}" data-ref="${e(id)}"`;
  const label = `${staff.name} on ${displayDate(date)} at ${time}`;
  const when = date === today ? "Today" : displayDate(date);
  const style = scheduled && date <= today ? (date === today ? "sd-meeting-today" : "sd-meeting-overdue") : "";
  const statusText = status === "cancelled" ? "Cancelled" : "Completed";
  return `<div class="sd-meeting-item">
    <button type="button" class="sd-meeting-link" data-action="meeting" ${target}>
      ${avatar(staff)}
      <span class="sd-meeting-person"><strong>${e(staff.name)}</strong>
        <small>${e(type.name)} · <span>${e(duration)} min</span></small>
      </span>
      <time datetime="${e(date)}" class="${style}">
        ${when} · ${e(time)}${scheduled ? "" : `<small>${statusText}</small>`}
      </time>
      ${!start && !canDelete ? icon("next") : ""}
    </button>
    ${start ? `<button type="button" class="sd-meeting-start" data-action="conversation" ${target}
      aria-label="Start conversation with ${e(label)}">${icon("talk")}Start</button>` : ""}
    ${canDelete ? `<button type="button" data-action="deleteMeeting" ${target} title="Delete conversation"
      aria-label="Delete conversation with ${e(label)} · ${e(status)}">${icon("trash")}</button>` : ""}
  </div>`;
}

function agenda(model, f, entries, paused) {
  const visible = entries.filter(({ staff, meeting, type }) =>
    matches(f, staff.name, type.name) && (!f.type || f.type === meeting.templateId) && (!f.status || f.status === meeting.status));
  const scheduled = [], overdue = [], past = [];
  for (const item of visible) {
    if (item.meeting.status !== "scheduled") past.push(item);
    else if (item.meeting.date < model.today) overdue.push(item);
    else scheduled.push(item);
  }
  const group = (heading, items, order = 1) => {
    if (!items.length) return "";
    items.sort(({ meeting: a }, { meeting: b }) => order * (a.date + a.time).localeCompare(b.date + b.time));
    return `<section class="sd-panel sd-meeting-group">
      <h3>${heading}</h3>${items.map(item => meetingRow(model, item, paused)).join("")}
    </section>`;
  };
  return toolbar(model.library.templates, f, visible.length, entries.length, paused) +
    (visible.length ? group("Scheduled", scheduled) + group("Overdue conversations", overdue) + group("Past conversations", past, -1)
      : empty("No matching conversations. Try another name or clear your filters."));
}

export function meetings(model, f, paused) {
  const entries = model.managed.flatMap(({ staff, plan }) => plan.meetings.map(meeting => ({
    staff, meeting, type: model.library.templates.find(t => t.id === meeting.templateId),
  })));
  const picking = f.picking && model.managed.length && !paused;
  const body = picking ? picker(model, f) :
    entries.length ? agenda(model, f, entries, paused) : firstConversation(model, f, paused);
  return `<section class="sd-list-sheet sd-sheet sd-conversations" aria-label="Conversations">${body}</section>`;
}
