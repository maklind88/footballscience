import { icon, personSearch, rosterIdentity } from "./day-identity.mjs";
import { avatar, displayDate, e, empty, filter, matches, unique } from "./ui.mjs";

const followUps = [
  ["overdue", "Overdue"], ["plan", "No plan"], ["first", "First conversation"], ["meeting", "Meeting needed"],
  ["review", "Review due soon"], ["retention", "Observe again"], ["experiment", "Experiment review"], ["commitment", "Open commitment"],
];

function staffFilters({ rows, managed }, f) {
  const departments = unique(rows.map(r => r.department)).sort();
  const managers = [...new Map(rows.filter(r => r.staff.managerId).map(r => [r.staff.managerId, r.staff.managerName]))];
  return `<div id="sd-filters" class="sd-directory-options" ${f.panel === "filters" ? "" : "hidden"}>
    ${filter("department", "Department", departments, f)}
    ${filter("manager", "Manager", managers, f)}
    ${managed.length ? filter("follow", "Follow-up", followUps, f) : ""}
  </div>`;
}

function toolbar(model, f, count) {
  const { rows, managed, counts } = model;
  const active = [f.department, f.manager, f.follow].filter(Boolean).length;
  const filtered = active || f.search?.trim();
  const toggle = ref => `data-action="staffPanel" data-ref="${ref}" aria-controls="sd-${ref}" aria-expanded="${f.panel === ref}"`;
  return `<div class="sd-directory-tools">
    <div class="sd-find">
      ${personSearch(f, "Name or role…")}
      <button type="button" ${toggle("filters")}>${icon("filters")}<span>Filters</span>${active ? `<b>${active}</b>` : ""}</button>
    </div>
    ${managed.length ? `<div class="sd-team-tools">
      <button type="button" ${toggle("summary")}>${icon("summary")}<span>Team summary<span> · ${rows.length} staff</span></span>${icon("down")}</button>
      <button type="button" data-action="leadership" aria-label="My leadership · Private" title="My leadership · Private">
        ${icon("lock")}My leadership</button>
    </div>` : ""}
    ${staffFilters(model, f)}
    ${managed.length ? `<dl class="sd-counts" id="sd-summary" ${f.panel === "summary" ? "" : "hidden"}>
      ${counts.map(([label, n]) => `<div><dt>${e(label)}</dt><dd>${n}</dd></div>`).join("")}
    </dl>` : ""}
    ${filtered ? `<div class="sd-directory-result"><span role="status">${count} of ${rows.length} staff</span>
      <button type="button" data-action="staffPanel" data-ref="clear">Clear all</button></div>` : ""}
  </div>`;
}

function context({ staff, areas, nextBooked, attention }, today) {
  if (!staff.canManage) return "<small>Shared feedback only</small>";
  const focus = areas.map(a => a.name).join(" · ");
  const date = nextBooked?.date === today ? "Today" : displayDate(nextBooked?.date);
  const overdue = attention.some(item => item.overdue);
  return `${focus ? `<span class="sd-staff-focus" data-label="Focus"><span class="sd-context-label">Focus · </span>${icon("focus")}<span title="${e(focus)}">${e(focus)}</span></span>` : ""}
    ${nextBooked ? `<span class="sd-staff-date" data-label="Next conversation"><span class="sd-context-label">Next conversation · </span>${icon("clock")}
      <time datetime="${e(nextBooked.date)}">${date} · ${e(nextBooked.time)}</time></span>` : ""}
    ${overdue ? `<span class="sd-staff-due">Overdue follow-up</span>` : ""}`;
}

function person(row, model, index) {
  const { staff } = row;
  const { title, tone, booking } = rosterIdentity(row, model.actorId, model.today);
  const nameId = "sd-staff-name-" + index;
  return `<li data-tone="${tone}">
    <button type="button" class="sd-columns" data-action="person" data-ref="${e(staff.id)}" title="Open profile">
      ${avatar(staff)}<span class="sd-staff-info">
        <strong id="${nameId}">${e(staff.name)}</strong>${title ? `<small>${e(title)}</small>` : ""}
        ${context(row, model.today)}
      </span>
    </button>
    ${staff.canManage ? `<button type="button" class="sd-talk" data-action="conversation"
      data-person="${e(staff.id)}" data-ref="${e(booking?.id || "new")}" aria-describedby="${nameId}"
      aria-label="Start conversation" title="Start conversation with ${e(staff.name)}">${icon("talk")}Start</button>` : ""}
  </li>`;
}

export function directory(model, f) {
  const follows = item => {
    if (f.follow === "overdue") return item.overdue;
    if (f.follow === "first") return item.staff.id !== model.actorId && item.kind === "meeting" && !item.date;
    return item.kind === f.follow;
  };
  const visible = model.rows.filter(({ staff, department, role, attention }) =>
    matches(f, staff.name, department, role, staff.managerName) && (!f.department || f.department === department) &&
    (!f.manager || staff.managerId === f.manager) && (!f.follow || attention.some(follows)));
  return `<section class="sd-staff-list sd-sheet" aria-label="Staff directory">
    ${toolbar(model, f, visible.length)}
    ${visible.length ? `<ul class="sd-directory" role="list">${visible.map((row, i) => person(row, model, i)).join("")}</ul>` :
      empty(model.rows.length ? "No matching staff. Try another name or clear your filters." : "No staff to show.")}
  </section>`;
}
