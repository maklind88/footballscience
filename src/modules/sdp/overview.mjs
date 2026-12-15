import { watchPanel } from "./observation-plan.mjs";
import { avatar, button, displayDate, e, empty, filter, header } from "./ui.mjs";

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
  return `<button type="button" class="sd-row" data-action="${action}" data-ref="${e(ref)}" data-person="${e(staff.id)}">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong><span>${mine ? "My commitment · " : ""}${e(label)}</span></span>
    <small class="${overdue ? "late" : ""}">${overdue ? "Overdue · " : ""}${when} ›</small></button>`;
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

export function overview(model, filters) {
  const { counts, today, managed, rows } = model;
  const own = rows.find(r => !r.staff.canManage);
  const feedback = own ? `<section class="sd-panel">${header("My shared feedback", button("person", "My profile", own.staff.id))}
    <p>${e(own.plan.sharedFeedback || "Your manager has not shared feedback yet.")}</p></section>` : "";
  if (!managed.length) return feedback || empty("No active staff memberships were found.");
  const group = filters.attention || "";
  const items = groupAttention(model, group);
  const list = (title, entries, none) => {
    if (!entries.length && (group || !none)) return "";
    return `<section class="sd-agenda"><h4>${title}<span>${entries.length}</span></h4>
      ${entries.map(item => row(item, today)).join("") || empty(none)}</section>`;
  };
  const controls = filter("attention", "Show", [["due", "Due now"], ["mine", "My commitments"],
    ["meeting", "Meetings"], ["review", "Reviews"], ["experiment", "Experiments"], ["commitment", "Commitments"], ["plan", "Missing plans"]], filters);
  const pending = Object.values(items).some(entries => entries.length);
  const personal = items.mine.filter(i => i.date <= today).length;
  const dueMessage = personal ? `${personal} due or overdue under My commitments.` : "No follow-ups due today.";
  return `<div class="sd-split sd-dashboard">
    <section class="sd-panel sd-day">
      ${header("Requires Attention", controls)}
      ${list("Today", items.today, dueMessage)}
      ${!group ? watchPanel(model) : ""}
      ${list("This week", items.week, "No other follow-ups in the next seven days.")}
      ${items.later.length ? `<details><summary>Later · ${items.later.length}</summary>${items.later.map(i => row(i, today)).join("")}</details>` : ""}
      ${startingPoints(items, group)}
      ${group && !pending ? empty("Nothing matches this filter.") : ""}
    </section>
    <aside class="sd-stack">
      <section class="sd-panel sd-promises">
        ${list("My commitments", items.mine, "You have no open commitments.")}
        <div class="sd-tools">${button("meeting", "Schedule meeting")}${button("page", "All meetings", "meetings", "quiet")}</div>
      </section>
      ${feedback}
      <button type="button" data-action="leadership" class="sd-panel sd-leadership">
        <span class="sd-eyebrow">Private · Only you</span><strong>My leadership ›</strong>
        <small>See who needs a check-in and what to try next month</small></button>
      <details class="sd-panel sd-numbers"><summary>Team summary · ${rows.length} staff</summary>
        <dl class="sd-counts">${counts.map(([label, count]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join("")}</dl>
      </details>
    </aside>
  </div>`;
}
