import { watchPanel } from "./observation-plan.mjs";
import { avatar, button, displayDate, e, empty, filter, header, select } from "./ui.mjs";

export function groupAttention(model, filterBy = "") {
  const { today, horizon, attention } = model;
  const result = { today: [], week: [], mine: [], later: [], plans: [], initial: [] };
  for (const item of attention) {
    if (filterBy === "mine" && !item.mine) continue;
    if (filterBy === "due" && (!item.date || item.date > today)) continue;
    if (filterBy && !["mine", "due", item.kind].includes(filterBy)) continue;
    if (item.kind === "plan") result.plans.push(item);
    else if (!item.date) result.initial.push(item);
    else if (item.mine && !filterBy) result.mine.push(item);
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
  const section = (title, people) => !people.length ? "" : `<details class="sd-start" ${group || people.length <= 3 ? "open" : ""}><summary>${title} · ${people.length}</summary>
    ${people.map(({ staff }) => `<div class="sd-line">
      <button type="button" class="sd-person" data-action="person" data-ref="${e(staff.id)}">${avatar(staff)}
        <span><strong>${e(staff.name)}</strong><small>${e(staff.role)}</small></span></button>
      ${firstIds.has(staff.id) ? button("meeting", "Arrange first meeting", "", "quiet", staff.id)
        : button("person", "Open profile", staff.id, "quiet")}</div>`).join("")}</details>`;
  return section("Staff without a plan", plans) +
    section("First conversations", initial.filter(i => !planIds.has(i.staff.id)));
}

function agenda(items, today, group) {
  // Keep direct starts visible ahead of the backlog, in appointment order.
  const booked = item => item.kind === "meeting" && item.date === today && Boolean(item.ref);
  const now = [...items.today].sort((a,b) => {
    if (booked(a) && booked(b)) return (a.time || "").localeCompare(b.time || "");
    return Number(booked(b)) - Number(booked(a));
  });
  const rows = entries => entries.map(item => row(item, today)).join("");
  const section = (title, entries, placeholder = "") => {
    if (!entries.length && !placeholder) return "";
    const extra = entries.length - 3;
    return `<section class="sd-agenda"><h3>${title}${entries.length ? `<span>${entries.length}</span>` : ""}</h3>
      ${rows(entries.slice(0, 3)) || empty(placeholder)}
      ${extra > 0 ? `<details><summary>Show ${extra} more</summary>${rows(entries.slice(3))}</details>` : ""}</section>`;
  };
  const later = (label, entries) => entries.length ?
    `<details ${group ? "open" : ""}><summary>${label} · ${entries.length}</summary>${rows(entries)}</details>` : "";
  return section("Today", now, group ? "" : "No meetings or follow-ups due today.") +
    section("My commitments", items.mine, group ? "" : "No open commitments.") +
    later("Next 7 days", items.week) + later("Later", items.later);
}

export function overview(model, filters) {
  const { counts, today, managed, rows } = model;
  const own = rows.find(r => !r.staff.canManage);
  const feedback = own ? `<section class="sd-panel">${header("My shared feedback", button("person", "My profile", own.staff.id))}
    <p>${e(own.plan.sharedFeedback || "Your manager has not shared feedback yet.")}</p></section>` : "";
  if (!managed.length) return feedback || empty("No active staff memberships were found.");
  const group = filters.attention || "";
  const items = groupAttention(model, group);
  const controls = filter("attention", "Show", [["due", "Due now"], ["mine", "My commitments"],
    ["meeting", "Meetings"], ["review", "Reviews"], ["retention", "Observe again"], ["experiment", "Experiments"],
    ["commitment", "Commitments"], ["plan", "Missing plans"]], filters);
  const jump = select("staffJump", "Open a profile", [["", "Choose a staff member…"],
    ...managed.map(r => [r.staff.id, [r.staff.name, r.role].filter(Boolean).join(" · ")])], "", "data-jump");
  const pending = agenda(items, today, group) + (group ? startingPoints(items, group) : "");
  return `<div class="sd-split sd-dashboard">
    <section class="sd-panel sd-day">
      <div class="sd-line"><h2>Requires Attention</h2>${controls}</div>
      ${pending || empty("Nothing matches this filter.")}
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
