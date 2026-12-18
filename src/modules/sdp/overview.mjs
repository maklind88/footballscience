import { dayCard } from "./day-card.mjs";
import { icon, welcomeBanner } from "./day-identity.mjs";
import { watchPanel } from "./observation-plan.mjs";
import { avatar, button, displayDate, e, empty, header, matches, options, select } from "./ui.mjs";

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

function row(item) {
  const { staff, date, ref, action, label, mine } = item;
  return `<button type="button" class="sd-row" data-action="${action}" data-ref="${e(ref)}" data-person="${e(staff.id)}">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong><span>${mine ? "My commitment · " : ""}${e(label)}</span></span>
    <small>${displayDate(date)} ›</small></button>`;
}

const dayKey = item => JSON.stringify([item.staff.id, item.kind, item.ref]);

function dayRow(item, selected) {
  const { staff, overdue, mine, time } = item;
  const label = time && !overdue ? "Conversation" : item.label;
  return `<button type="button" class="sd-row" data-action="selectDay" data-ref="${e(dayKey(item))}"
    aria-pressed="${item === selected}" aria-controls="sd-selection">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong>
      <span>${overdue ? '<b>Overdue</b> · ' : ""}${mine ? "My commitment · " : ""}${e(label)}</span></span>
    ${time && !overdue ? `<time>${e(time)}</time>` : icon("next")}</button>`;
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

function welcome({ managed, actorId }, filters) {
  const others = managed.filter(r => r.staff.id !== actorId);
  const people = others.length ? others : managed;
  const visible = people.filter(r => matches(filters, r.staff.name, r.role));
  const start = ({ staff, role }) => `<button type="button" class="sd-row" data-action="conversation"
    aria-label="Start conversation with ${e(staff.name)}" data-ref="new" data-person="${e(staff.id)}">${avatar(staff)}
    <span><strong>${e(staff.name)}</strong><small>${e(role)}</small></span>
    <span class="sd-start-now">Start<em> conversation</em> ${icon("arrow")}</span></button>`;
  return `<section class="sd-sheet sd-welcome">
    ${welcomeBanner()}
    <div class="sd-day-body">
      ${people.length > 4 ? `<input data-filter type="search" name="search" value="${e(filters.search)}"
        aria-label="Find staff" placeholder="Find by name or role…">` : ""}
      ${visible.slice(0, 4).map(start).join("") || empty("No staff match your search.")}
      ${visible.length > 4 ? `<details><summary>Show all ${visible.length} people</summary>
        ${visible.slice(4).map(start).join("")}</details>` : ""}
    </div>
  </section>`;
}

function agenda(model, items, filters) {
  const { today, managed } = model;
  const group = filters.attention;
  const booked = item => item.kind === "meeting" && item.date === today && Boolean(item.ref);
  const now = [...items.today].sort((a,b) => {
    if (booked(a) && booked(b)) return (a.time || "").localeCompare(b.time || "");
    return Number(booked(b)) - Number(booked(a));
  });
  const active = now.find(item => dayKey(item) === filters.dayKey) || now[0];
  const period = new Date(today + "T12:00:00").toLocaleDateString("en-GB", {
    weekday: "long", month: "long", day: "numeric",
  });
  const later = (label, entries) => entries.length ?
    `<details ${group ? "open" : ""}><summary>${label} · ${entries.length}</summary>${entries.map(row).join("")}</details>` : "";
  const choices = now.map(item => dayRow(item, active));
  const content = choices.slice(0, 3).join("") +
    (now.length > 3 ? `<details ${now.indexOf(active) >= 3 ? "open" : ""}>
      <summary>Show ${now.length - 3} more</summary>${choices.slice(3).join("")}</details>` : "") +
    later("Next 7 days", items.week) + later("Later", items.later) +
    (group ? startingPoints(items, group) : "");
  const first = !group && !active && managed.every(r => !r.last && !r.scheduled.length && !r.areas.length && !r.plan.commitments.length);
  const clear = !active && !group && !first;
  const expanded = !active || !!filters.dayOpen || !!group;
  const list = `<section class="sd-day">
    <div class="sd-line sd-day-heading">
      <div><h2>Today ${active ? `<span>${now.length}</span>` : ""}</h2><time datetime="${today}">${period}</time></div>
      ${active && !group ? `<button type="button" class="quiet" data-action="toggleDay" aria-controls="sd-items"
        aria-expanded="${expanded}">Today (${now.length}) ${icon("down")}</button>` : ""}
    </div>
    <div id="sd-items" data-expanded="${expanded}">
      ${agendaFilter(group)}
      ${clear ? `<h3 class="sd-clear">${icon("tick")}You're all caught up</h3>` : ""}
      ${group && !content ? empty("Nothing matches this filter.") : content}
    </div>
  </section>`;
  const selection = active ? dayCard(model, active) : first ? welcome(model, filters) : "";
  return { list, selection };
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
  const { list, selection } = agenda(model, items, filters);
  return `<div class="sd-dashboard ${selection ? "" : "sd-no-selection"}">
    <aside class="sd-stack sd-side">
      ${list}
      <div class="sd-stack sd-support">
        ${!group ? watchPanel(model) : ""}
        <section class="sd-staff-quick">
          ${jump}
          ${button("meeting", "Schedule meeting", "", "quiet")}
          ${!group ? startingPoints(items, group) : ""}
        </section>
        ${feedback}
        <div class="sd-secondary">
          <details class="sd-numbers"><summary>Team summary · ${rows.length} staff</summary>
            <dl class="sd-counts">${counts.map(([label, count]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join("")}</dl>
          </details>
          ${button("leadership", "My leadership · Private", "", "quiet")}
        </div>
      </div>
    </aside>
    ${selection ? `<div id="sd-selection" tabindex="-1">${selection}</div>` : ""}
  </div>`;
}
