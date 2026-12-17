import { watchPanel } from "./observation-plan.mjs";
import { avatar, button, displayDate, e, empty, header, options, select } from "./ui.mjs";

export function groupAttention(model, filterBy = "") {
  const { today, horizon, attention } = model;
  const result = { today: [], week: [], later: [], plans: [], initial: [] };
  for (const item of attention) {
    if (filterBy === "mine" && !item.mine) continue;
    if (filterBy === "due" && (!item.date || item.date > today)) continue;
    if (filterBy && !["mine", "due", item.kind].includes(filterBy)) continue;
    if (item.kind === "plan") result.plans.push(item);
    else if (!item.date) result.initial.push(item);
    else if (item.date <= today) result.today.push(item);
    else if (item.date <= horizon) result.week.push(item);
    else result.later.push(item);
  }
  return result;
}

function row(item, today) {
  const { staff, date, ref, action, overdue, label, mine } = item;
  const when = date === today ? "Today" : date ? displayDate(date) : "Schedule";
  const main = `<button type="button" class="sd-row" data-action="${action}" data-ref="${e(ref)}" data-person="${e(staff.id)}">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong><span>${mine ? "My commitment · " : ""}${e(label)}</span></span>
    <small class="${overdue ? "late" : ""}">${overdue ? "Overdue · " : ""}${when} ›</small></button>`;
  if (action !== "meeting" || date !== today || !ref) return main;
  return `<div class="sd-meeting-now">${main}${button("conversation", "Start conversation", ref, "primary", staff.id)}</div>`;
}

function startingPoints({ plans, initial }, group) {
  const planIds = new Set(plans.map(i => i.staff.id));
  const firstIds = new Set(initial.map(i => i.staff.id));
  const section = (title, people) => !people.length ? "" : `<details class="sd-start" ${group ? "open" : ""}><summary>${title} · ${people.length}</summary>
    ${people.map(({ staff }) => `<div class="sd-line">
      <button type="button" class="sd-person" data-action="person" data-ref="${e(staff.id)}">${avatar(staff)}
        <span><strong>${e(staff.name)}</strong><small>${e(staff.role)}</small></span></button>
      ${firstIds.has(staff.id) ? button("meeting", "Arrange first meeting", "", "quiet", staff.id)
        : button("person", "Open profile", staff.id, "quiet")}</div>`).join("")}</details>`;
  return section("Staff without a plan", plans) +
    section("First conversations", initial.filter(i => !planIds.has(i.staff.id)));
}

function agendaFilter(group) {
  const choices = [["", group ? "All" : "Filter"], ["due", "Due now"], ["mine", "My commitments"],
    ["meeting", "Meetings"], ["review", "Reviews"], ["retention", "Observe again"], ["experiment", "Experiments"],
    ["commitment", "Commitments"], ["plan", "Missing plans"]];
  return `<select class="sd-agenda-filter" aria-label="Filter agenda" name="attention" data-filter>
    ${options(choices, group)}</select>`;
}

function agenda(items, today, group) {
  // Keep direct starts visible ahead of the backlog, in appointment order.
  const booked = item => item.kind === "meeting" && item.date === today && Boolean(item.ref);
  const now = [...items.today].sort((a,b) => {
    if (booked(a) && booked(b)) return (a.time || "").localeCompare(b.time || "");
    return Number(booked(b)) - Number(booked(a));
  });
  const rows = entries => entries.map(item => row(item, today)).join("");
  const extra = now.length - 3;
  const title = now.length ? `Today <span>${now.length}</span>` : group ? "Agenda" :
    `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="10"/><path d="m7.5 12 3 3 6-6"/></svg>You're all caught up`;
  const later = (label, entries) => entries.length ?
    `<details ${group ? "open" : ""}><summary>${label} · ${entries.length}</summary>${rows(entries)}</details>` : "";
  const content = rows(now.slice(0, 3)) +
    (extra > 0 ? `<details><summary>Show ${extra} more</summary>${rows(now.slice(3))}</details>` : "") +
    later("Next 7 days", items.week) + later("Later", items.later) +
    (group ? startingPoints(items, group) : "");
  return `<div class="sd-line"><h2>${title}</h2>${agendaFilter(group)}</div>
    ${group && !content ? empty("Nothing matches this filter.") : content}`;
}

export function overview(model, filters) {
  const { counts, today, managed, rows } = model;
  const own = rows.find(r => !r.staff.canManage);
  const feedback = own ? `<section class="sd-panel">${header("My shared feedback", button("person", "My profile", own.staff.id))}
    <p>${e(own.plan.sharedFeedback || "Your manager has not shared feedback yet.")}</p></section>` : "";
  if (!managed.length) return feedback || empty("No active staff memberships were found.");
  const group = filters.attention || "";
  const items = groupAttention(model, group);
  const jump = select("staffJump", "Open a profile", [["", "Choose a staff member…"],
    ...managed.map(r => [r.staff.id, [r.staff.name, r.role].filter(Boolean).join(" · ")])], "", "data-jump");
  return `<div class="sd-split sd-dashboard">
    <section class="sd-panel sd-day">
      ${agenda(items, today, group)}
      ${!group ? watchPanel(model) : ""}
    </section>
    <aside class="sd-stack">
      <section class="sd-panel sd-staff-quick">
        ${header("Staff", button("meeting", "Schedule meeting", "", "quiet"))}
        ${jump}
        ${!group ? startingPoints(items, group) : ""}
      </section>
      ${feedback}
      <div class="sd-secondary">
        <details class="sd-numbers"><summary>Team summary · ${rows.length} staff</summary>
          <dl class="sd-counts">${counts.map(([label, count]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join("")}</dl>
        </details>
        ${button("leadership", "My leadership · Private", "", "quiet")}
      </div>
    </aside>
  </div>`;
}
